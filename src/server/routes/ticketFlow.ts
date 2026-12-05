/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { asc, gte, inArray, or } from 'drizzle-orm';
import { validate } from '../validation.ts';
import { knowledgeArticles, routingRules, serviceCatalog, teams, ticketComments, ticketHistory } from '../../db/schema.ts';
import {
  and,
  calculatePriorityMatrix,
  canAccessTicket,
  computeSlaDeadlines,
  db,
  desc,
  eq,
  hasPermission,
  nextSeq,
  nextYearCode,
  notifyUsers,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  tickets,
  ticketScopeWhere,
} from './shared.ts';
import type { AuthRequest, AuthenticatedUser } from './shared.ts';
import {
  AUTO_CLOSE_HOURS,
  CHECK_STATUSES,
  CLOSED_STATUSES,
  RESOLUTION_CODES,
  defaultInvestigation,
  lifecycleOf,
  type InvestigationCheck,
  routeTicket,
} from '../incidentFlow.ts';

export const router = Router();

const IMPACTS = ['Alto', 'Médio', 'Baixo'];
const URGENCIES = ['Alta', 'Média', 'Baixa'];
const actorOf = (u: AuthenticatedUser) => ({ id: u.id, fullName: u.fullName });

function fail(res: any, err: any, fallback: string) {
  if (err?.status) return res.status(err.status).json({ error: err.message });
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
}

async function loadTicket(req: AuthRequest, res: any) {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return null;
  }
  const [t] = await db.select().from(tickets).where(eq(tickets.id, id));
  if (!t || !canAccessTicket(req.authUser!, t)) {
    res.status(404).json({ error: 'Ticket não encontrado.' });
    return null;
  }
  return t;
}

async function addHistory(ticketId: number, u: AuthenticatedUser, field: string, oldValue: string, newValue: string) {
  await db.insert(ticketHistory).values({ ticketId, actorId: u.id, actorName: u.fullName, field, oldValue, newValue });
}

// ---------------------------------------------------------------------------
// Reference data for the flow (resolution codes, checklist states, teams)
// ---------------------------------------------------------------------------
router.get('/ticket-flow/meta', requireAuth, async (_req, res) => {
  res.json({ resolutionCodes: RESOLUTION_CODES, checkStatuses: CHECK_STATUSES, autoCloseHours: AUTO_CLOSE_HOURS });
});

// ---------------------------------------------------------------------------
// 2. Classification and priority (Service Desk)
// ---------------------------------------------------------------------------
router.post('/tickets/:id/classify', validate('POST /tickets/:id/classify'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const t = await loadTicket(req, res);
    if (!t) return;
    if (CLOSED_STATUSES.includes(t.status)) return res.status(409).json({ error: 'O ticket já está fechado.' });
    const b = req.body;
    if (!IMPACTS.includes(b.impact) || !URGENCIES.includes(b.urgency)) return res.status(400).json({ error: 'Indique impacto e urgência.' });
    if (!String(b.category || '').trim()) return res.status(400).json({ error: 'Indique a categoria.' });
    const user = req.authUser!;
    const priority = b.critical ? 'Crítica' : calculatePriorityMatrix(b.impact, b.urgency);
    // SLA deadlines count from the moment the ticket was opened, not from classification.
    const sla = await computeSlaDeadlines(priority, t.createdAt);
    const now = new Date();
    await db
      .update(tickets)
      .set({
        type: b.type || t.type,
        category: String(b.category).trim(),
        subcategory: String(b.subcategory || t.subcategory || 'Geral').trim(),
        serviceId: b.serviceId ? Number(b.serviceId) : t.serviceId,
        assetId: b.assetId ? Number(b.assetId) : t.assetId,
        impact: b.critical ? 'Alto' : b.impact,
        urgency: b.critical ? 'Alta' : b.urgency,
        priority,
        slaPolicyId: sla.slaPolicyId,
        responseDueAt: sla.responseDueAt,
        resolutionDueAt: sla.resolutionDueAt,
        classifiedAt: now,
        classifiedById: user.id,
        firstRespondedAt: t.firstRespondedAt || now,
        investigationJson: t.investigationJson?.length ? t.investigationJson : defaultInvestigation(),
        status: t.status === 'Novo' ? 'Aberto' : t.status,
        updatedAt: now,
      })
      .where(eq(tickets.id, t.id));
    await addHistory(
      t.id,
      user,
      'Classificação',
      `${t.type} / ${t.category} / ${t.priority}`,
      `${b.type || t.type} / ${b.category}${b.subcategory ? ` > ${b.subcategory}` : ''} / impacto ${b.critical ? 'Alto' : b.impact}, urgência ${b.critical ? 'Alta' : b.urgency} → prioridade ${priority}`
    );
    // 3. Automatic assignment straight after classification (unless asked not to).
    const routed = b.route === false ? null : await routeTicket(t.id, actorOf(user));
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'CLASSIFY',
      entityType: 'Ticket',
      entityId: t.ticketNumber,
      newValue: { priority, category: b.category, team: routed?.team?.name, assignee: routed?.assignee?.fullName },
    });
    const [fresh] = await db.select().from(tickets).where(eq(tickets.id, t.id));
    res.json({ ticket: fresh, team: routed?.team?.name || null, assignee: routed?.assignee?.fullName || null });
  } catch (err) {
    fail(res, err, 'Erro ao classificar o ticket.');
  }
});

// ---------------------------------------------------------------------------
// 3. Assignment: automatic (routing rules) or manual
// ---------------------------------------------------------------------------
router.post('/tickets/:id/route', validate('POST /tickets/:id/route'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const t = await loadTicket(req, res);
    if (!t) return;
    if (CLOSED_STATUSES.includes(t.status)) return res.status(409).json({ error: 'O ticket já está fechado.' });
    const b = req.body;
    const manual = b.teamId || b.assigneeId ? { teamId: b.teamId ? Number(b.teamId) : null, assigneeId: b.assigneeId ? Number(b.assigneeId) : null } : undefined;
    const r = await routeTicket(t.id, actorOf(req.authUser!), manual);
    res.json({ ticket: r.ticket, team: r.team?.name || null, assignee: r.assignee?.fullName || null });
  } catch (err) {
    fail(res, err, 'Erro ao encaminhar o ticket.');
  }
});

// ---------------------------------------------------------------------------
// 4. Technical investigation checklist
// ---------------------------------------------------------------------------
router.patch('/tickets/:id/investigation', validate('PATCH /tickets/:id/investigation'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const t = await loadTicket(req, res);
    if (!t) return;
    if (CLOSED_STATUSES.includes(t.status)) return res.status(409).json({ error: 'O ticket já está fechado.' });
    const user = req.authUser!;
    const current: InvestigationCheck[] = t.investigationJson?.length ? t.investigationJson.map((c) => ({ ...c })) : defaultInvestigation();
    const changes: string[] = [];
    for (const c of req.body.checks || []) {
      if (!CHECK_STATUSES.includes(c.status)) return res.status(400).json({ error: 'Estado de verificação inválido.' });
      let item = current.find((x) => x.key === c.key);
      if (!item) {
        if (!c.label) continue;
        item = { key: String(c.key).slice(0, 40), label: String(c.label).slice(0, 120), status: 'Por verificar', notes: '' };
        current.push(item);
      }
      if (item.status !== c.status || (c.notes !== undefined && item.notes !== c.notes)) {
        item.status = c.status;
        if (c.notes !== undefined) item.notes = String(c.notes).slice(0, 4000);
        item.checkedBy = user.fullName;
        item.checkedAt = new Date().toISOString();
        changes.push(`${item.label}: ${item.status}`);
      }
    }
    if (!changes.length) return res.json(t);
    const now = new Date();
    const status = ['Novo', 'Aberto', 'Atribuído', 'Em análise', 'Reaberto'].includes(t.status) ? 'Em progresso' : t.status;
    const [updated] = await db
      .update(tickets)
      .set({
        investigationJson: current,
        investigationStartedAt: t.investigationStartedAt || now,
        firstRespondedAt: t.firstRespondedAt || now,
        status,
        updatedAt: now,
      })
      .where(eq(tickets.id, t.id))
      .returning();
    await addHistory(t.id, user, 'Investigação', '', changes.join('; '));
    if (status !== t.status) await addHistory(t.id, user, 'Estado', t.status, status);
    res.json(updated);
  } catch (err) {
    fail(res, err, 'Erro ao registar a investigação.');
  }
});

// ---------------------------------------------------------------------------
// 5. Resolution (documented) and closure
// ---------------------------------------------------------------------------
router.post('/tickets/:id/resolve', validate('POST /tickets/:id/resolve'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const t = await loadTicket(req, res);
    if (!t) return;
    if (CLOSED_STATUSES.includes(t.status)) return res.status(409).json({ error: 'O ticket já está resolvido ou fechado.' });
    const b = req.body;
    const user = req.authUser!;
    if (!RESOLUTION_CODES.includes(b.resolutionCode)) return res.status(400).json({ error: 'Escolha o código de resolução.' });
    if (String(b.resolutionSummary || '').trim().length < 10) return res.status(400).json({ error: 'Descreva a solução aplicada (mínimo 10 caracteres).' });
    const pending = (t.investigationJson || []).filter((c) => c.status === 'Por verificar');
    if (t.type === 'Incidente' && (t.priority === 'Crítica' || t.priority === 'Alta') && pending.length && !b.skipPendingChecks) {
      return res.status(409).json({ error: `Faltam verificações da investigação: ${pending.map((c) => c.label).join(', ')}.`, pendingChecks: pending.map((c) => c.key) });
    }
    const now = new Date();
    let kbId: number | null = null;
    if (b.createKb) {
      const total = (await nextSeq('knowledge_articles')) - 1;
      const [kb] = await db
        .insert(knowledgeArticles)
        .values({
          articleCode: `KB-${String(total + 1).padStart(3, '0')}`,
          title: `${t.title} — solução`,
          category: t.category,
          tags: [t.category, t.subcategory, t.ticketNumber].filter(Boolean).join(', '),
          summary: String(b.resolutionSummary).slice(0, 300),
          content: `Sintoma\n${t.description}\n\nCausa\n${b.rootCause || 'Não identificada'}\n\nSolução\n${b.resolutionSummary}\n\nOrigem: ${t.ticketNumber}`,
          authorName: user.fullName,
          editorialStatus: 'Em revisão',
          reviewDate: new Date(Date.now() + 180 * 86400_000).toISOString().slice(0, 10),
        })
        .returning({ id: knowledgeArticles.id, articleCode: knowledgeArticles.articleCode });
      kbId = kb.id;
      await addHistory(t.id, user, 'Base de conhecimento', '', `Artigo ${kb.articleCode} criado para revisão`);
    }
    const [updated] = await db
      .update(tickets)
      .set({
        status: 'Resolvido',
        resolvedAt: now,
        resolvedById: user.id,
        resolutionCode: b.resolutionCode,
        rootCause: b.rootCause ?? t.rootCause,
        resolutionSummary: String(b.resolutionSummary).trim(),
        investigationStartedAt: t.investigationStartedAt || now,
        firstRespondedAt: t.firstRespondedAt || now,
        kbArticleId: kbId ?? t.kbArticleId,
        slaPaused: false,
        updatedAt: now,
      })
      .where(eq(tickets.id, t.id))
      .returning();
    await addHistory(t.id, user, 'Estado', t.status, `Resolvido (${b.resolutionCode})`);
    if (t.requesterId && t.requesterId !== user.id) {
      await notifyUsers([t.requesterId], {
        eventType: 'Ticket resolvido',
        title: `${t.ticketNumber} resolvido`,
        message: `Confirme se o problema ficou resolvido. Sem resposta, fecha automaticamente em ${AUTO_CLOSE_HOURS / 24} dias.`,
        linkModule: 'support-portal',
        linkEntityId: t.ticketNumber,
      });
    }
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'RESOLVE',
      entityType: 'Ticket',
      entityId: t.ticketNumber,
      newValue: { resolutionCode: b.resolutionCode, kbArticleId: kbId },
    });
    res.json(updated);
  } catch (err) {
    fail(res, err, 'Erro ao resolver o ticket.');
  }
});

router.post('/tickets/:id/close', requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  const t = await loadTicket(req, res);
  if (!t) return;
  if (t.status !== 'Resolvido') return res.status(409).json({ error: 'Só pode encerrar um ticket resolvido.' });
  const now = new Date();
  const [updated] = await db.update(tickets).set({ status: 'Encerrado', closedAt: now, updatedAt: now }).where(eq(tickets.id, t.id)).returning();
  await addHistory(t.id, req.authUser!, 'Estado', 'Resolvido', 'Encerrado');
  res.json(updated);
});

// ---------------------------------------------------------------------------
// 1. Support portal (requester side)
// ---------------------------------------------------------------------------
const PORTAL_IMPACT: Record<string, string> = { 'Só eu': 'Baixo', 'A minha equipa ou área': 'Médio', 'Vários departamentos ou clientes': 'Alto' };
const PORTAL_URGENCY: Record<string, string> = { 'Consigo continuar a trabalhar': 'Baixa', 'O trabalho está dificultado': 'Média', 'Não consigo trabalhar': 'Alta' };

router.get('/portal/options', requireAuth, requirePermission('service-desk', 'create'), async (_req, res) => {
  const services = await db
    .select({ id: serviceCatalog.id, name: serviceCatalog.name, category: serviceCatalog.category })
    .from(serviceCatalog)
    .where(eq(serviceCatalog.publicationStatus, 'Publicado'))
    .orderBy(asc(serviceCatalog.name));
  res.json({ impacts: Object.keys(PORTAL_IMPACT), urgencies: Object.keys(PORTAL_URGENCY), services });
});

router.post('/portal/tickets', validate('POST /portal/tickets'), requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const b = req.body;
    const impact = PORTAL_IMPACT[b.impact] || 'Médio';
    const urgency = PORTAL_URGENCY[b.urgency] || 'Média';
    const priority = calculatePriorityMatrix(impact, urgency);
    const sla = await computeSlaDeadlines(priority);
    let category = 'Suporte ao utilizador';
    if (b.serviceId) {
      const [svc] = await db.select({ category: serviceCatalog.category }).from(serviceCatalog).where(eq(serviceCatalog.id, Number(b.serviceId)));
      if (!svc) return res.status(400).json({ error: 'Serviço inexistente.' });
    }
    const total = (await nextSeq('tickets')) - 1;
    const ticketNumber = nextYearCode('TKT', total + 1);
    const [t] = await db
      .insert(tickets)
      .values({
        ticketNumber,
        type: b.type === 'Pedido' ? 'Pedido' : 'Incidente',
        title: String(b.title).trim(),
        description: String(b.description).trim(),
        requesterId: user.id,
        requesterName: user.fullName,
        departmentId: user.departmentId,
        category,
        subcategory: 'Por classificar',
        serviceId: b.serviceId ? Number(b.serviceId) : null,
        impact,
        urgency,
        priority,
        status: 'Novo',
        supportGroup: 'Service Desk N1',
        channel: 'Portal',
        slaPolicyId: sla.slaPolicyId,
        responseDueAt: sla.responseDueAt,
        resolutionDueAt: sla.resolutionDueAt,
      })
      .returning();
    await addHistory(t.id, user, 'Criação', '', `${ticketNumber} aberto no portal de suporte (prioridade indicativa ${priority})`);
    // Service Desk agents are told a new ticket is waiting for classification.
    const { notifyModuleTeam } = await import('../security.ts');
    await notifyModuleTeam('service-desk', {
      eventType: 'Novo ticket no portal',
      title: `${ticketNumber} aguarda classificação`,
      message: `${user.fullName}: ${t.title}`,
      linkModule: 'service-desk',
      linkEntityId: ticketNumber,
    });
    await recordAuditLog({ actorId: user.id, actorEmail: user.email, actorRole: user.roleName, operation: 'CREATE', entityType: 'Ticket', entityId: ticketNumber, newValue: { channel: 'Portal' } });
    res.status(201).json(t);
  } catch (err) {
    fail(res, err, 'Erro ao abrir o pedido.');
  }
});

function portalView(t: typeof tickets.$inferSelect) {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    type: t.type,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    category: t.category,
    supportGroup: t.supportGroup,
    assigneeName: t.assigneeName,
    resolutionSummary: t.status === 'Resolvido' || t.status === 'Encerrado' ? t.resolutionSummary : '',
    resolutionDueAt: t.resolutionDueAt,
    resolvedAt: t.resolvedAt,
    closedAt: t.closedAt,
    satisfactionScore: t.satisfactionScore,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    lifecycle: lifecycleOf(t),
  };
}

router.get('/portal/tickets', requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  const rows = await db.select().from(tickets).where(eq(tickets.requesterId, req.authUser!.id)).orderBy(desc(tickets.createdAt)).limit(200);
  res.json(rows.map(portalView));
});

async function ownTicket(req: AuthRequest, res: any) {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'ID inválido.' });
    return null;
  }
  const [t] = await db.select().from(tickets).where(eq(tickets.id, id));
  if (!t || t.requesterId !== req.authUser!.id) {
    res.status(404).json({ error: 'Pedido não encontrado.' });
    return null;
  }
  return t;
}

router.get('/portal/tickets/:id', requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  const t = await ownTicket(req, res);
  if (!t) return;
  const comments = await db
    .select({ id: ticketComments.id, authorName: ticketComments.authorName, body: ticketComments.body, createdAt: ticketComments.createdAt })
    .from(ticketComments)
    .where(and(eq(ticketComments.ticketId, t.id), eq(ticketComments.isInternal, false)))
    .orderBy(asc(ticketComments.createdAt));
  res.json({ ticket: portalView(t), comments });
});

router.post('/portal/tickets/:id/comments', validate('POST /portal/tickets/:id/comments'), requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  const t = await ownTicket(req, res);
  if (!t) return;
  if (t.status === 'Encerrado') return res.status(409).json({ error: 'O pedido está encerrado. Abra um novo pedido se precisar.' });
  const user = req.authUser!;
  const [c] = await db.insert(ticketComments).values({ ticketId: t.id, authorId: user.id, authorName: user.fullName, body: String(req.body.body).trim(), isInternal: false }).returning();
  if (t.status === 'Pendente do utilizador') {
    await db.update(tickets).set({ status: 'Em progresso', slaPaused: false, updatedAt: new Date() }).where(eq(tickets.id, t.id));
    await addHistory(t.id, user, 'Estado', t.status, 'Em progresso (resposta do colaborador)');
  }
  if (t.assigneeId) {
    await notifyUsers([t.assigneeId], { eventType: 'Resposta do colaborador', title: `${t.ticketNumber}: nova mensagem`, message: String(req.body.body).slice(0, 140), linkModule: 'service-desk', linkEntityId: t.ticketNumber });
  }
  res.status(201).json(c);
});

router.post('/portal/tickets/:id/confirm', validate('POST /portal/tickets/:id/confirm'), requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  const t = await ownTicket(req, res);
  if (!t) return;
  if (t.status !== 'Resolvido') return res.status(409).json({ error: 'Só pode confirmar um pedido resolvido.' });
  const now = new Date();
  const score = req.body.satisfactionScore ? Math.max(1, Math.min(5, Number(req.body.satisfactionScore))) : t.satisfactionScore;
  const [u] = await db
    .update(tickets)
    .set({ status: 'Encerrado', closedAt: now, requesterConfirmedAt: now, satisfactionScore: score, updatedAt: now })
    .where(eq(tickets.id, t.id))
    .returning();
  await addHistory(t.id, req.authUser!, 'Estado', 'Resolvido', `Encerrado (resolução confirmada pelo colaborador${score ? `, satisfação ${score}/5` : ''})`);
  res.json(portalView(u));
});

router.post('/portal/tickets/:id/reopen', validate('POST /portal/tickets/:id/reopen'), requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  const t = await ownTicket(req, res);
  if (!t) return;
  if (t.status !== 'Resolvido') return res.status(409).json({ error: 'Só pode reabrir um pedido resolvido (ainda não encerrado).' });
  const user = req.authUser!;
  const reason = String(req.body.reason || '').trim();
  const now = new Date();
  const [u] = await db
    .update(tickets)
    .set({ status: 'Reaberto', resolvedAt: null, resolvedById: null, reopenCount: t.reopenCount + 1, updatedAt: now })
    .where(eq(tickets.id, t.id))
    .returning();
  await db.insert(ticketComments).values({ ticketId: t.id, authorId: user.id, authorName: user.fullName, body: `Pedido reaberto: ${reason}`, isInternal: false });
  await addHistory(t.id, user, 'Estado', 'Resolvido', `Reaberto pelo colaborador: ${reason}`);
  if (t.assigneeId) {
    await notifyUsers([t.assigneeId], { eventType: 'Ticket reaberto', title: `${t.ticketNumber} reaberto`, message: reason, linkModule: 'service-desk', linkEntityId: t.ticketNumber });
  }
  res.json(portalView(u));
});

// ---------------------------------------------------------------------------
// 6. Management indicators
// ---------------------------------------------------------------------------
router.get('/service-desk/kpis', requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const days = Math.max(7, Math.min(365, Number(req.query.days) || 30));
  const since = new Date(Date.now() - days * 86400_000);
  const scope = ticketScopeWhere(user);
  const windowWhere = or(gte(tickets.createdAt, since), gte(tickets.resolvedAt, since));
  const openWhere = inArray(tickets.status, ['Novo', 'Aberto', 'Atribuído', 'Em análise', 'Em progresso', 'Pendente do utilizador', 'Pendente de fornecedor', 'Escalado', 'Reaberto']);
  const rows = await db
    .select()
    .from(tickets)
    .where(and(eq(tickets.isArchived, false), or(windowWhere, openWhere), scope));
  const teamRows = await db.select({ id: teams.id, name: teams.name }).from(teams);

  const now = Date.now();
  const hours = (a?: Date | null, b?: Date | null) => (a && b ? (b.getTime() - a.getTime()) / 3600_000 : null);
  const avg = (xs: Array<number | null>) => {
    const v = xs.filter((x): x is number => x !== null && x >= 0);
    return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null;
  };
  const resolved = rows.filter((t) => t.resolvedAt && t.resolvedAt >= since);
  const open = rows.filter((t) => !CLOSED_STATUSES.includes(t.status));
  const withinSla = resolved.filter((t) => t.resolutionDueAt && t.resolvedAt! <= t.resolutionDueAt);
  const breachedOpen = open.filter((t) => t.resolutionDueAt && t.resolutionDueAt.getTime() < now && !t.slaPaused);
  const opened = rows.filter((t) => t.createdAt >= since);

  // Daily opened vs resolved
  const trend: Array<{ day: string; abertos: number; resolvidos: number }> = [];
  for (let i = Math.min(days, 30) - 1; i >= 0; i--) {
    const d = new Date(now - i * 86400_000).toISOString().slice(0, 10);
    trend.push({
      day: d.slice(5),
      abertos: opened.filter((t) => t.createdAt.toISOString().slice(0, 10) === d).length,
      resolvidos: resolved.filter((t) => t.resolvedAt!.toISOString().slice(0, 10) === d).length,
    });
  }

  const ageBuckets = [
    { name: '< 4h', max: 4 },
    { name: '4–24h', max: 24 },
    { name: '1–3 dias', max: 72 },
    { name: '3–7 dias', max: 168 },
    { name: '> 7 dias', max: Infinity },
  ].map((b, i, all) => ({
    name: b.name,
    value: open.filter((t) => {
      const h = (now - t.createdAt.getTime()) / 3600_000;
      return h < b.max && (i === 0 || h >= all[i - 1].max);
    }).length,
  }));

  const byTech = new Map<string, { name: string; resolved: number; withinSla: number; hours: number[]; open: number }>();
  for (const t of rows) {
    const name = t.assigneeName || '';
    if (!name) continue;
    const e = byTech.get(name) || { name, resolved: 0, withinSla: 0, hours: [], open: 0 };
    if (t.resolvedAt && t.resolvedAt >= since) {
      e.resolved++;
      if (t.resolutionDueAt && t.resolvedAt <= t.resolutionDueAt) e.withinSla++;
      const h = hours(t.createdAt, t.resolvedAt);
      if (h !== null) e.hours.push(h);
    }
    if (!CLOSED_STATUSES.includes(t.status)) e.open++;
    byTech.set(name, e);
  }
  const productivity = [...byTech.values()]
    .map((e) => ({ name: e.name, resolved: e.resolved, open: e.open, slaPct: e.resolved ? Math.round((e.withinSla / e.resolved) * 100) : null, mttrHours: avg(e.hours) }))
    .sort((a, b) => b.resolved - a.resolved || a.open - b.open)
    .slice(0, 15);

  const byTeam = teamRows
    .map((tm) => ({
      name: tm.name,
      open: open.filter((t) => t.teamId === tm.id).length,
      resolved: resolved.filter((t) => t.teamId === tm.id).length,
    }))
    .filter((x) => x.open || x.resolved);

  const byPriority = ['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => ({
    name: p,
    open: open.filter((t) => t.priority === p).length,
    mttrHours: avg(resolved.filter((t) => t.priority === p).map((t) => hours(t.createdAt, t.resolvedAt))),
  }));

  const satisfaction = rows.filter((t) => t.satisfactionScore).map((t) => t.satisfactionScore!);
  res.json({
    days,
    totals: {
      opened: opened.length,
      resolved: resolved.length,
      open: open.length,
      unclassified: open.filter((t) => !t.classifiedAt).length,
      unassigned: open.filter((t) => !t.assigneeId).length,
      criticalOpen: open.filter((t) => t.priority === 'Crítica').length,
      breachedOpen: breachedOpen.length,
      reopened: rows.filter((t) => t.reopenCount > 0 && t.createdAt >= since).length,
    },
    slaCompliancePct: resolved.length ? Math.round((withinSla.length / resolved.length) * 1000) / 10 : null,
    mttrHours: avg(resolved.map((t) => hours(t.createdAt, t.resolvedAt))),
    mttaHours: avg(opened.map((t) => hours(t.createdAt, t.assignedAt || t.firstRespondedAt))),
    firstContactResolutionPct: resolved.length
      ? Math.round((resolved.filter((t) => (t.supportGroup || '').includes('N1') && t.reopenCount === 0).length / resolved.length) * 100)
      : null,
    satisfactionAvg: satisfaction.length ? Math.round((satisfaction.reduce((s, x) => s + x, 0) / satisfaction.length) * 10) / 10 : null,
    trend,
    ageBuckets,
    byPriority,
    byTeam,
    productivity,
    byChannel: ['Portal', 'Email', 'Service Desk', 'Telefone', 'Integração']
      .map((c) => ({ name: c, value: opened.filter((t) => t.channel === c).length }))
      .filter((x) => x.value),
  });
});

// ---------------------------------------------------------------------------
// Routing rules (configuration)
// ---------------------------------------------------------------------------
router.get('/routing-rules', requireAuth, requirePermission('service-desk', 'edit'), async (_req, res) => {
  res.json(await db.select().from(routingRules).orderBy(asc(routingRules.sortOrder), asc(routingRules.id)));
});

function ruleValues(b: any) {
  const v: Record<string, unknown> = {};
  if (b.name !== undefined) v.name = String(b.name).trim().slice(0, 120);
  for (const k of ['matchCategory', 'matchPriority', 'matchType']) if (b[k] !== undefined) v[k] = String(b[k] || '');
  if (b.matchServiceId !== undefined) v.matchServiceId = b.matchServiceId ? Number(b.matchServiceId) : null;
  if (b.teamId !== undefined) v.teamId = Number(b.teamId);
  if (b.sortOrder !== undefined) v.sortOrder = Math.max(0, Math.min(9999, Number(b.sortOrder) || 0));
  if (b.autoAssign !== undefined) v.autoAssign = Boolean(b.autoAssign);
  if (b.active !== undefined) v.active = Boolean(b.active);
  return v;
}

const canAdminSd = (u: AuthenticatedUser) => u.roleCode === 'super_admin' || hasPermission(u.permissions, 'service-desk', 'admin');

router.post('/routing-rules', validate('POST /routing-rules'), requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
  if (!canAdminSd(req.authUser!)) return res.status(403).json({ error: 'Sem permissão para configurar o encaminhamento.' });
  const v = ruleValues(req.body);
  if (!v.name || !v.teamId) return res.status(400).json({ error: 'Indique o nome e a equipa.' });
  const [team] = await db.select({ id: teams.id }).from(teams).where(eq(teams.id, Number(v.teamId)));
  if (!team) return res.status(400).json({ error: 'Equipa inexistente.' });
  const [r] = await db.insert(routingRules).values(v as any).returning();
  res.status(201).json(r);
});

router.patch('/routing-rules/:id', validate('PATCH /routing-rules/:id'), requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
  if (!canAdminSd(req.authUser!)) return res.status(403).json({ error: 'Sem permissão para configurar o encaminhamento.' });
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [r] = await db.update(routingRules).set(ruleValues(req.body)).where(eq(routingRules.id, id)).returning();
  if (!r) return res.status(404).json({ error: 'Regra não encontrada.' });
  res.json(r);
});

router.delete('/routing-rules/:id', requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
  if (!canAdminSd(req.authUser!)) return res.status(403).json({ error: 'Sem permissão para configurar o encaminhamento.' });
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [r] = await db.delete(routingRules).where(eq(routingRules.id, id)).returning();
  if (!r) return res.status(404).json({ error: 'Regra não encontrada.' });
  res.json({ ok: true });
});
