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
import { trainingParticipants, trainings } from '../../db/schema.ts';
import {
  db,
  desc,
  eq,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  sql,
  users,
  nextSeq,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// TRAINING CONTROL — training actions of the IT area and their participants
// ============================================================================

const TRAINING_STATUSES = ['Planeada', 'Inscrições', 'Em curso', 'Concluída', 'Cancelada'];
const MODALITIES = ['Presencial', 'Online', 'Híbrido', 'E-learning'];
const ATTENDANCE = ['Inscrito', 'Presente', 'Faltou', 'Concluiu', 'Desistiu'];
const DATE_RE = /^(\d{4}-\d{2}-\d{2})?$/;

function badRequest(message: string) {
  return Object.assign(new Error(message), { status: 400 });
}

function trainingValues(b: any, creating: boolean) {
  const v: Record<string, unknown> = {};
  for (const k of ['title', 'area', 'objective', 'provider', 'location', 'certification', 'currency']) {
    if (b[k] !== undefined && b[k] !== null) v[k] = String(b[k]).trim();
  }
  if (creating && !v.title) throw badRequest('Indique o título da formação.');
  if (v.title === '') throw badRequest('O título não pode ficar vazio.');
  if (b.status !== undefined) {
    if (!TRAINING_STATUSES.includes(b.status)) throw badRequest('Estado de formação inválido.');
    v.status = b.status;
  }
  if (b.modality !== undefined) {
    if (!MODALITIES.includes(b.modality)) throw badRequest('Modalidade inválida.');
    v.modality = b.modality;
  }
  for (const k of ['startDate', 'endDate']) {
    if (b[k] !== undefined) {
      if (!DATE_RE.test(String(b[k] ?? ''))) throw badRequest('Data inválida (use AAAA-MM-DD).');
      v[k] = String(b[k] ?? '');
    }
  }
  const start = (v.startDate as string) ?? b.startDate;
  const end = (v.endDate as string) ?? b.endDate;
  if (start && end && end < start) throw badRequest('A data de fim é anterior à data de início.');
  for (const k of ['hours', 'cost']) {
    if (b[k] !== undefined && b[k] !== '') {
      const n = Number(b[k]);
      if (!Number.isFinite(n) || n < 0) throw badRequest(`Valor inválido em ${k === 'hours' ? 'horas' : 'custo'}.`);
      v[k] = String(n);
    }
  }
  if (b.capacity !== undefined && b.capacity !== '') v.capacity = Math.max(0, Math.round(Number(b.capacity) || 0));
  for (const k of ['vendorId', 'departmentId']) if (b[k] !== undefined) v[k] = b[k] ? Number(b[k]) : null;
  return v;
}

router.get('/trainings', requireAuth, requirePermission('training', 'view'), async (_req, res) => {
  const rows = await db.select().from(trainings).orderBy(desc(trainings.startDate), desc(trainings.id));
  const counts = await db
    .select({
      trainingId: trainingParticipants.trainingId,
      total: sql<number>`count(*)::int`,
      completed: sql<number>`count(*) filter (where ${trainingParticipants.attendance} = 'Concluiu')::int`,
      certified: sql<number>`count(*) filter (where ${trainingParticipants.certificateCode} <> '')::int`,
    })
    .from(trainingParticipants)
    .groupBy(trainingParticipants.trainingId);
  const byId = new Map(counts.map((c) => [c.trainingId, c]));
  res.json(
    rows.map((r) => ({
      ...r,
      participants: byId.get(r.id)?.total ?? 0,
      completed: byId.get(r.id)?.completed ?? 0,
      certified: byId.get(r.id)?.certified ?? 0,
    }))
  );
});

router.get('/trainings/:id', requireAuth, requirePermission('training', 'view'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [training] = await db.select().from(trainings).where(eq(trainings.id, id));
  if (!training) return res.status(404).json({ error: 'Formação não encontrada.' });
  const participants = await db
    .select()
    .from(trainingParticipants)
    .where(eq(trainingParticipants.trainingId, id))
    .orderBy(trainingParticipants.participantName);
  res.json({ training, participants });
});

router.post('/trainings', validate('POST /trainings'), requireAuth, requirePermission('training', 'create'), async (req: AuthRequest, res) => {
  try {
    const v = trainingValues(req.body, true);
    const seq = await nextSeq('trainings');
    const [created] = await db
      .insert(trainings)
      .values({
        ...(v as any),
        code: `FORM-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`,
        title: String(v.title),
        createdById: req.authUser!.id,
      })
      .returning();
    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Training',
      entityId: created.code,
    });
    res.status(201).json(created);
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST training error:', err);
    res.status(500).json({ error: 'Erro ao registar formação.' });
  }
});

router.patch('/trainings/:id', validate('PATCH /trainings/:id'), requireAuth, requirePermission('training', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(trainings).where(eq(trainings.id, id));
    if (!existing) return res.status(404).json({ error: 'Formação não encontrada.' });
    const v = trainingValues({ startDate: existing.startDate, endDate: existing.endDate, ...req.body }, false);
    const [updated] = await db
      .update(trainings)
      .set({ ...(v as any), updatedAt: new Date() })
      .where(eq(trainings.id, id))
      .returning();
    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'UPDATE',
      entityType: 'Training',
      entityId: updated.code,
      newValue: { fields: Object.keys(req.body || {}) },
    });
    res.json(updated);
  } catch (err: any) {
    if (err?.status === 400) return res.status(400).json({ error: err.message });
    console.error('PATCH training error:', err);
    res.status(500).json({ error: 'Erro ao actualizar formação.' });
  }
});

router.post(
  '/trainings/:id/participants',
  validate('POST /trainings/:id/participants'),
  requireAuth,
  requirePermission('training', 'edit'),
  async (req: AuthRequest, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [training] = await db.select().from(trainings).where(eq(trainings.id, id));
    if (!training) return res.status(404).json({ error: 'Formação não encontrada.' });

    const b = req.body;
    let userId: number | null = b.userId ? Number(b.userId) : null;
    let name = String(b.participantName || '').trim();
    if (userId) {
      const [u] = await db.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.id, userId));
      if (!u) return res.status(400).json({ error: 'Utilizador inexistente.' });
      name = u.fullName;
    } else {
      userId = null;
    }
    if (!name) return res.status(400).json({ error: 'Seleccione um utilizador ou indique o nome do participante.' });
    if (b.attendance && !ATTENDANCE.includes(b.attendance)) return res.status(400).json({ error: 'Estado de presença inválido.' });

    const existing = await db.select().from(trainingParticipants).where(eq(trainingParticipants.trainingId, id));
    if (existing.some((p) => (userId && p.userId === userId) || (!userId && p.participantName.toLowerCase() === name.toLowerCase()))) {
      return res.status(409).json({ error: `${name} já está inscrito nesta formação.` });
    }
    if (training.capacity > 0 && existing.length >= training.capacity) {
      return res.status(409).json({ error: `Lotação esgotada (${training.capacity} lugares).` });
    }
    const [created] = await db
      .insert(trainingParticipants)
      .values({ trainingId: id, userId, participantName: name, attendance: b.attendance || 'Inscrito', notes: String(b.notes || '') })
      .returning();
    res.status(201).json(created);
  }
);

router.patch(
  '/training-participants/:id',
  validate('PATCH /training-participants/:id'),
  requireAuth,
  requirePermission('training', 'edit'),
  async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const b = req.body;
    const set: Record<string, unknown> = {};
    if (b.attendance !== undefined) {
      if (!ATTENDANCE.includes(b.attendance)) return res.status(400).json({ error: 'Estado de presença inválido.' });
      set.attendance = b.attendance;
    }
    if (b.score !== undefined) {
      if (b.score === '' || b.score === null) set.score = null;
      else {
        const n = Number(b.score);
        if (!Number.isFinite(n) || n < 0 || n > 100) return res.status(400).json({ error: 'Classificação entre 0 e 100.' });
        set.score = String(n);
      }
    }
    if (b.certificateCode !== undefined) set.certificateCode = String(b.certificateCode).trim().slice(0, 120);
    if (b.certificateExpiry !== undefined) {
      if (!DATE_RE.test(String(b.certificateExpiry || ''))) return res.status(400).json({ error: 'Data de validade inválida.' });
      set.certificateExpiry = String(b.certificateExpiry || '');
    }
    if (b.notes !== undefined) set.notes = String(b.notes).slice(0, 2000);
    if (!Object.keys(set).length) return res.status(400).json({ error: 'Nada para actualizar.' });
    const [updated] = await db.update(trainingParticipants).set(set).where(eq(trainingParticipants.id, id)).returning();
    if (!updated) return res.status(404).json({ error: 'Participante não encontrado.' });
    res.json(updated);
  }
);

router.delete('/training-participants/:id', requireAuth, requirePermission('training', 'edit'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [deleted] = await db.delete(trainingParticipants).where(eq(trainingParticipants.id, id)).returning();
  if (!deleted) return res.status(404).json({ error: 'Participante não encontrado.' });
  res.json({ ok: true });
});
