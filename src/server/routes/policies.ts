/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { validate } from '../validation.ts';
import { departments, policyAcknowledgements, policyDocuments, policyDocumentVersions, roles } from '../../db/schema.ts';
import {
  and,
  db,
  desc,
  eq,
  hasPermission,
  nextSeq,
  notifyUsers,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  users,
} from './shared.ts';
import type { AuthRequest, AuthenticatedUser } from './shared.ts';

export const router = Router();

// ============================================================================
// POLÍTICAS & NORMATIVOS (Risk & Compliance)
// Lifecycle: Rascunho -> Em revisão -> Aprovado -> Publicado (-> nova versão) | Obsoleto
// Readers always see the latest *published* snapshot, so drafting a new version
// never hides the version in force.
// ============================================================================

export const DOC_TYPES = ['Política', 'Memorando', 'Norma', 'Procedimento', 'Circular', 'Regulamento'];
const AUDIENCES = ['Todos', 'Departamento', 'Área de TI'];
const DATE_RE = /^(\d{4}-\d{2}-\d{2})?$/;
const NON_IT_ROLES = ['employee', 'dept_manager'];
const TYPE_PREFIX: Record<string, string> = {
  Política: 'POL',
  Memorando: 'MEM',
  Norma: 'NOR',
  Procedimento: 'PRO',
  Circular: 'CIR',
  Regulamento: 'REG',
};

type Doc = typeof policyDocuments.$inferSelect;
type Audience = { audience: string; departmentId: number | null };

function badRequest(message: string) {
  return Object.assign(new Error(message), { status: 400 });
}

function appliesTo(doc: Audience, u: { departmentId: number | null; roleCode: string }) {
  if (doc.audience === 'Departamento') return !!doc.departmentId && u.departmentId === doc.departmentId;
  if (doc.audience === 'Área de TI') return !NON_IT_ROLES.includes(u.roleCode);
  return true;
}

async function audienceUsers(doc: Audience) {
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, email: users.email, status: users.status, departmentId: users.departmentId, roleCode: roles.code })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id));
  return rows.filter((u) => u.status === 'Activo' && appliesTo(doc, u));
}

async function latestPublished(documentId: number) {
  const [v] = await db
    .select()
    .from(policyDocumentVersions)
    .where(eq(policyDocumentVersions.documentId, documentId))
    .orderBy(desc(policyDocumentVersions.version))
    .limit(1);
  return v || null;
}

function docValues(b: any, creating: boolean) {
  const v: Record<string, unknown> = {};
  for (const k of ['title', 'summary', 'content', 'framework', 'changeNote']) {
    if (b[k] !== undefined && b[k] !== null) v[k] = String(b[k]);
  }
  if (typeof v.title === 'string') v.title = (v.title as string).trim();
  if (creating && !v.title) throw badRequest('Indique o título do documento.');
  if (v.title === '') throw badRequest('O título não pode ficar vazio.');
  if (typeof v.content === 'string' && (v.content as string).length > 200_000) throw badRequest('Conteúdo demasiado longo (máx. 200 000 caracteres).');
  if (b.docType !== undefined) {
    if (!DOC_TYPES.includes(b.docType)) throw badRequest('Tipo de documento inválido.');
    v.docType = b.docType;
  }
  if (b.audience !== undefined) {
    if (!AUDIENCES.includes(b.audience)) throw badRequest('Destinatários inválidos.');
    v.audience = b.audience;
  }
  for (const k of ['effectiveDate', 'reviewDate']) {
    if (b[k] !== undefined) {
      if (!DATE_RE.test(String(b[k] ?? ''))) throw badRequest('Data inválida (use AAAA-MM-DD).');
      v[k] = String(b[k] ?? '');
    }
  }
  if (b.requiresAck !== undefined) v.requiresAck = Boolean(b.requiresAck);
  for (const k of ['departmentId', 'ownerId']) if (b[k] !== undefined) v[k] = b[k] ? Number(b[k]) : null;
  if (b.linkedRiskIds !== undefined) {
    if (!Array.isArray(b.linkedRiskIds)) throw badRequest('Riscos associados inválidos.');
    v.linkedRiskIds = b.linkedRiskIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 50);
  }
  const aud = (v.audience as string) ?? b.audience;
  const dep = (v.departmentId as number | null | undefined) ?? b.departmentId;
  if (aud === 'Departamento' && !dep) throw badRequest('Escolha o departamento destinatário.');
  return v;
}

async function assertDepartment(v: Record<string, unknown>) {
  if (v.departmentId) {
    const [d] = await db.select({ id: departments.id }).from(departments).where(eq(departments.id, Number(v.departmentId)));
    if (!d) throw badRequest('Departamento inexistente.');
  }
}

async function audit(req: AuthRequest, operation: string, doc: Doc, extra?: Record<string, unknown>) {
  await recordAuditLog({
    actorId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: req.authUser!.roleName,
    operation,
    entityType: 'PolicyDocument',
    entityId: doc.code,
    newValue: { status: doc.status, version: doc.version, ...extra },
  });
}

async function loadDoc(id: number) {
  const [doc] = await db.select().from(policyDocuments).where(eq(policyDocuments.id, id));
  return doc || null;
}

function canManage(user: AuthenticatedUser, op: string) {
  return user.roleCode === 'super_admin' || hasPermission(user.permissions, 'risk-compliance', op);
}

// ---------------------------------------------------------------------------
// Reader side: every authenticated user, limited to documents addressed to them
// ---------------------------------------------------------------------------
router.get('/policies/published', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const docs = await db.select().from(policyDocuments).orderBy(desc(policyDocuments.publishedAt));
  const acks = await db.select().from(policyAcknowledgements).where(eq(policyAcknowledgements.userId, user.id));
  const out = [];
  for (const d of docs) {
    if (d.status === 'Obsoleto' || !d.publishedAt || !appliesTo(d, user)) continue;
    const v = await latestPublished(d.id);
    if (!v) continue;
    const acked = acks.find((a) => a.documentId === d.id && a.version === v.version);
    out.push({
      id: d.id,
      code: d.code,
      docType: d.docType,
      title: v.title,
      summary: d.summary,
      version: v.version,
      publishedAt: v.publishedAt,
      effectiveDate: d.effectiveDate,
      requiresAck: d.requiresAck,
      acknowledgedAt: acked?.acknowledgedAt || null,
    });
  }
  res.json(out);
});

router.get('/policies/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const doc = await loadDoc(id);
  const user = req.authUser!;
  if (!doc || doc.status === 'Obsoleto' || !doc.publishedAt || !appliesTo(doc, user)) {
    return res.status(404).json({ error: 'Documento não encontrado.' });
  }
  const v = await latestPublished(id);
  if (!v) return res.status(404).json({ error: 'Documento não encontrado.' });
  const [ack] = await db
    .select()
    .from(policyAcknowledgements)
    .where(and(eq(policyAcknowledgements.documentId, id), eq(policyAcknowledgements.version, v.version), eq(policyAcknowledgements.userId, user.id)));
  res.json({
    id: doc.id,
    code: doc.code,
    docType: doc.docType,
    summary: doc.summary,
    framework: doc.framework,
    effectiveDate: doc.effectiveDate,
    reviewDate: doc.reviewDate,
    requiresAck: doc.requiresAck,
    title: v.title,
    content: v.content,
    version: v.version,
    changeNote: v.changeNote,
    approvedByName: v.approvedByName,
    publishedAt: v.publishedAt,
    acknowledgedAt: ack?.acknowledgedAt || null,
  });
});

router.post('/policies/:id/acknowledge', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const doc = await loadDoc(id);
  const user = req.authUser!;
  if (!doc || doc.status === 'Obsoleto' || !doc.publishedAt || !appliesTo(doc, user)) {
    return res.status(404).json({ error: 'Documento não encontrado.' });
  }
  const v = await latestPublished(id);
  if (!v) return res.status(404).json({ error: 'Documento não encontrado.' });
  await db
    .insert(policyAcknowledgements)
    .values({ documentId: id, version: v.version, userId: user.id })
    .onConflictDoNothing();
  await recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    actorRole: user.roleName,
    operation: 'ACKNOWLEDGE',
    entityType: 'PolicyDocument',
    entityId: `${doc.code} v${v.version}`,
  });
  res.json({ ok: true, version: v.version });
});

// ---------------------------------------------------------------------------
// Management side (Risk & Compliance permissions)
// ---------------------------------------------------------------------------
router.get('/policies', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const docs = await db.select().from(policyDocuments).orderBy(desc(policyDocuments.updatedAt));
  const allAcks = await db.select().from(policyAcknowledgements);
  const people = await audienceUsers({ audience: 'Todos', departmentId: null });
  const out = [];
  for (const d of docs) {
    const v = d.publishedAt ? await latestPublished(d.id) : null;
    const audience = people.filter((u) => appliesTo(d, u));
    const acked = v ? allAcks.filter((a) => a.documentId === d.id && a.version === v.version && audience.some((u) => u.id === a.userId)).length : 0;
    out.push({ ...d, content: undefined, publishedVersion: v?.version ?? null, audienceCount: audience.length, ackCount: acked });
  }
  res.json(out);
});

router.get('/policies/:id', requireAuth, requirePermission('risk-compliance', 'view'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const doc = await loadDoc(id);
  if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });
  const versions = await db
    .select()
    .from(policyDocumentVersions)
    .where(eq(policyDocumentVersions.documentId, id))
    .orderBy(desc(policyDocumentVersions.version));
  const current = versions[0] || null;
  const audience = await audienceUsers(doc);
  const acks = current
    ? await db
        .select()
        .from(policyAcknowledgements)
        .where(and(eq(policyAcknowledgements.documentId, id), eq(policyAcknowledgements.version, current.version)))
    : [];
  const ackMap = new Map(acks.map((a) => [a.userId, a.acknowledgedAt]));
  const nameOf = async (uid: number | null) => {
    if (!uid) return null;
    const [u] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, uid));
    return u?.fullName || null;
  };
  res.json({
    document: doc,
    ownerName: await nameOf(doc.ownerId),
    approverName: await nameOf(doc.approverId),
    createdByName: await nameOf(doc.createdById),
    versions: versions.map((v) => ({ ...v, content: undefined })),
    publishedVersion: current?.version ?? null,
    readers: audience.map((u) => ({ userId: u.id, fullName: u.fullName, email: u.email, acknowledgedAt: ackMap.get(u.id) || null })),
  });
});

router.post('/policies', validate('POST /policies'), requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  try {
    const v = docValues(req.body, true);
    await assertDepartment(v);
    const type = (v.docType as string) || 'Política';
    const seq = await nextSeq('policy_documents');
    const [created] = await db
      .insert(policyDocuments)
      .values({
        ...(v as any),
        docType: type,
        title: String(v.title),
        code: `${TYPE_PREFIX[type] || 'DOC'}-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`,
        status: 'Rascunho',
        version: 1,
        ownerId: (v.ownerId as number | null) ?? req.authUser!.id,
        createdById: req.authUser!.id,
      })
      .returning();
    await audit(req, 'CREATE', created);
    res.status(201).json(created);
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST policy error:', err);
    res.status(500).json({ error: 'Erro ao criar documento.' });
  }
});

router.patch('/policies/:id', validate('PATCH /policies/:id'), requireAuth, requirePermission('risk-compliance', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const doc = await loadDoc(id);
    if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });
    const v = docValues({ audience: doc.audience, departmentId: doc.departmentId, ...req.body }, false);
    await assertDepartment(v);
    const touchesText = ['title', 'content', 'docType'].some((k) => req.body[k] !== undefined);
    if (touchesText && !['Rascunho', 'Em revisão'].includes(doc.status)) {
      return res.status(409).json({ error: 'Só pode alterar o texto em rascunho ou em revisão. Crie uma nova versão.' });
    }
    const [updated] = await db
      .update(policyDocuments)
      .set({ ...(v as any), updatedAt: new Date() })
      .where(eq(policyDocuments.id, id))
      .returning();
    await audit(req, 'UPDATE', updated, { fields: Object.keys(req.body || {}) });
    res.json(updated);
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('PATCH policy error:', err);
    res.status(500).json({ error: 'Erro ao actualizar documento.' });
  }
});

/** Workflow transitions. Approval and publication need the "approve" permission. */
const TRANSITIONS: Record<string, { from: string[]; to: string; op: string; label: string }> = {
  submit: { from: ['Rascunho'], to: 'Em revisão', op: 'edit', label: 'submetido para revisão' },
  return: { from: ['Em revisão', 'Aprovado'], to: 'Rascunho', op: 'approve', label: 'devolvido para correcção' },
  approve: { from: ['Em revisão'], to: 'Aprovado', op: 'approve', label: 'aprovado' },
  publish: { from: ['Aprovado'], to: 'Publicado', op: 'approve', label: 'publicado' },
  'new-version': { from: ['Publicado'], to: 'Rascunho', op: 'edit', label: 'nova versão em rascunho' },
  obsolete: { from: ['Rascunho', 'Em revisão', 'Aprovado', 'Publicado'], to: 'Obsoleto', op: 'approve', label: 'tornado obsoleto' },
};

router.post('/policies/:id/:action', validate('POST /policies/:id/action'), requireAuth, requirePermission('risk-compliance', 'view'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  const t = TRANSITIONS[String(req.params.action)];
  if (!id || !t) return res.status(404).json({ error: 'Acção desconhecida.' });
  const user = req.authUser!;
  if (!canManage(user, t.op)) return res.status(403).json({ error: 'Sem permissão para esta acção.' });
  const doc = await loadDoc(id);
  if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });
  if (!t.from.includes(doc.status)) return res.status(409).json({ error: `Não é possível: o documento está "${doc.status}".` });
  if (req.params.action === 'submit' && !doc.content.trim()) return res.status(400).json({ error: 'Escreva o conteúdo antes de submeter.' });
  // Segregation of duties: whoever wrote the document cannot approve it (except the master profile).
  if (req.params.action === 'approve' && doc.createdById === user.id && user.roleCode !== 'super_admin') {
    return res.status(403).json({ error: 'Quem redigiu o documento não o pode aprovar.' });
  }
  const note = String(req.body?.note || '').slice(0, 1000);
  const now = new Date();
  const set: Record<string, unknown> = { status: t.to, updatedAt: now };
  if (req.params.action === 'approve') {
    set.approverId = user.id;
    set.approvedAt = now;
  }
  if (req.params.action === 'new-version') {
    set.version = doc.version + 1;
    set.approverId = null;
    set.approvedAt = null;
    set.changeNote = note;
  }

  let updated: Doc;
  if (req.params.action === 'publish') {
    const [approver] = doc.approverId ? await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, doc.approverId)) : [];
    updated = await db.transaction(async (tx) => {
      await tx
        .insert(policyDocumentVersions)
        .values({
          documentId: doc.id,
          version: doc.version,
          title: doc.title,
          content: doc.content,
          changeNote: doc.changeNote,
          approvedByName: approver?.fullName || '',
          publishedAt: now,
        })
        .onConflictDoNothing();
      const [u] = await tx
        .update(policyDocuments)
        .set({ ...set, publishedAt: now, effectiveDate: doc.effectiveDate || now.toISOString().slice(0, 10) })
        .where(eq(policyDocuments.id, id))
        .returning();
      return u;
    });
    const readers = await audienceUsers(doc);
    await notifyUsers(
      readers.map((r) => r.id),
      {
        eventType: 'Normativo publicado',
        title: `${doc.docType} ${doc.code} v${doc.version} publicado`,
        message: doc.requiresAck ? `"${doc.title}" — confirme a leitura.` : `"${doc.title}" está em vigor.`,
        linkModule: 'policies',
        linkEntityId: String(doc.id),
      }
    );
  } else {
    [updated] = await db.update(policyDocuments).set(set).where(eq(policyDocuments.id, id)).returning();
  }
  await audit(req, `POLICY_${String(req.params.action).toUpperCase().replace('-', '_')}`, updated, note ? { note } : undefined);

  // Tell the author when the document comes back or is approved.
  if (['return', 'approve', 'publish'].includes(String(req.params.action)) && doc.createdById && doc.createdById !== user.id) {
    await notifyUsers([doc.createdById], {
      eventType: 'Normativo',
      title: `${doc.code} ${t.label}`,
      message: note ? `${user.fullName}: ${note}` : `${user.fullName} — ${doc.title}`,
      linkModule: 'risk-compliance',
      linkEntityId: doc.code,
    });
  }
  res.json(updated);
});
