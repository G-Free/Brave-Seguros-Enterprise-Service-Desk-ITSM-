/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { asc, inArray, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import { validateBody } from '../validation.ts';
import {
  eventRules,
  monitoringEvents,
  projectCosts,
  projectRisks,
  purchaseOrders,
  requestTasks,
} from '../../db/schema.ts';
import {
  and,
  changes,
  configurationItems,
  crypto,
  db,
  departments,
  desc,
  eq,
  getSettingValue,
  hasPermission,
  incidents,
  itOperations,
  nextSeq,
  nextYearCode,
  notifyModuleTeam,
  notifyUsers,
  parseId,
  problems,
  projects,
  projectTasks,
  recordAuditLog,
  risks as riskRegister,
  requireAuth,
  requirePermission,
  serviceCatalog,
  serviceRequests,
  slaEvents,
  teams,
  ticketHistory,
  tickets,
  timingSafeSecretEqual,
  users,
} from './shared.ts';
import type { AuthRequest, AuthenticatedUser } from './shared.ts';
import { CLOSED_STATUSES, routeTicket } from '../incidentFlow.ts';
import { createLinkedTicket, syncTicketStatus } from '../ticketLinks.ts';
import { createIncident } from './itilCore.ts';
import { findRecurrence, runHousekeeping, slaProgress, writeSetting } from '../housekeeping.ts';

export const router = Router();

const id = z.union([z.number().int().positive(), z.string().regex(/^\d{1,12}$/).transform(Number)]);
const optId = z.union([id, z.null(), z.literal('').transform(() => null)]).optional();
const str = (max = 300) => z.string().trim().max(max);
const date = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]);
const money = z.union([z.number().finite().nonnegative(), z.string().regex(/^\d{1,13}(\.\d{1,2})?$/).transform(Number)]);
const n = (v: unknown) => Number(v) || 0;
const isAdmin = (u: AuthenticatedUser) => u.roleCode === 'super_admin';
const actorOf = (u: AuthenticatedUser) => ({ id: u.id, fullName: u.fullName });

async function audit(req: AuthRequest, operation: string, entityType: string, entityId: string, newValue?: unknown) {
  const u = req.authUser!;
  await recordAuditLog({ actorId: u.id, actorEmail: u.email, actorRole: u.roleName, operation, entityType, entityId, newValue: newValue as any });
}

// ===========================================================================
// SLA: tickets at risk and escalation log
// ===========================================================================
router.get('/sla/at-risk', requireAuth, requirePermission('service-desk', 'edit'), async (_req, res) => {
  const open = await db
    .select()
    .from(tickets)
    .where(and(notInArray(tickets.status, CLOSED_STATUSES), eq(tickets.isArchived, false)));
  const now = Date.now();
  const rows = open
    .map((t) => ({
      id: t.id,
      ticketNumber: t.ticketNumber,
      title: t.title,
      priority: t.priority,
      status: t.status,
      supportGroup: t.supportGroup,
      assigneeName: t.assigneeName,
      resolutionDueAt: t.resolutionDueAt,
      consumedPct: slaProgress(t, now),
      minutesLeft: t.resolutionDueAt ? Math.round((t.resolutionDueAt.getTime() - now) / 60_000) : null,
      paused: t.slaPaused,
      warned: Boolean(t.slaWarnedAt),
      breached: Boolean(t.slaBreachedAt) || (t.resolutionDueAt ? t.resolutionDueAt.getTime() < now : false),
    }))
    .filter((r) => r.consumedPct !== null && r.consumedPct >= 50)
    .sort((a, b) => (b.consumedPct || 0) - (a.consumedPct || 0));
  const events = await db
    .select({ id: slaEvents.id, eventType: slaEvents.eventType, triggeredAt: slaEvents.triggeredAt, notes: slaEvents.notes, breached: slaEvents.breached, ticketNumber: tickets.ticketNumber, title: tickets.title })
    .from(slaEvents)
    .innerJoin(tickets, eq(slaEvents.ticketId, tickets.id))
    .orderBy(desc(slaEvents.triggeredAt))
    .limit(40);
  res.json({
    rows,
    events,
    totals: { atRisk: rows.filter((r) => !r.breached && (r.consumedPct || 0) >= 75).length, breached: rows.filter((r) => r.breached).length, watch: rows.filter((r) => !r.breached && (r.consumedPct || 0) < 75).length },
  });
});

/** Runs the automatic jobs now (SLA escalation, renewals, recurrence, auto-close). */
router.post('/automation/run', requireAuth, requirePermission('service-desk', 'admin'), async (req: AuthRequest, res) => {
  const result = await runHousekeeping();
  await audit(req, 'RUN', 'Automation', 'housekeeping', result);
  res.json(result);
});

// ===========================================================================
// PROBLEMS: recurring incidents
// ===========================================================================
router.get('/problems/recurrence', requireAuth, requirePermission('problem-management', 'view'), async (req, res) => {
  const days = Math.min(180, Math.max(7, Number(req.query.days) || 30));
  const clusters = await findRecurrence(days, 3);
  const svc = await db.select({ id: serviceCatalog.id, name: serviceCatalog.name }).from(serviceCatalog);
  const sName = new Map(svc.map((s) => [s.id, s.name]));
  res.json(clusters.map((c) => ({ ...c, serviceName: c.serviceId ? sName.get(c.serviceId) || '' : '' })));
});

router.post(
  '/problems/from-recurrence',
  validateBody(z.object({ ticketIds: z.array(id).min(2).max(200), title: str(250).optional(), problemId: optId }).strip()),
  requireAuth,
  requirePermission('problem-management', 'create'),
  async (req: AuthRequest, res) => {
    const u = req.authUser!;
    const list = await db.select().from(tickets).where(inArray(tickets.id, req.body.ticketIds));
    if (list.length < 2) return res.status(400).json({ error: 'Seleccione pelo menos dois incidentes.' });
    if (list.some((t) => t.problemId && t.problemId !== req.body.problemId)) return res.status(409).json({ error: 'Algum incidente já está ligado a outro problema.' });
    let problem: typeof problems.$inferSelect;
    if (req.body.problemId) {
      const [p] = await db.select().from(problems).where(eq(problems.id, req.body.problemId));
      if (!p) return res.status(404).json({ error: 'Problema não encontrado.' });
      const merged = [...new Set([...(p.linkedIncidentIds || []), ...list.map((t) => t.ticketNumber)])];
      [problem] = await db.update(problems).set({ linkedIncidentIds: merged, updatedAt: new Date() }).where(eq(problems.id, p.id)).returning();
    } else {
      const total = (await nextSeq('problems')) - 1;
      const first = [...list].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
      const top = list.some((t) => t.priority === 'Crítica') ? 'Crítica' : 'Alta';
      [problem] = await db
        .insert(problems)
        .values({
          problemCode: `PRB-${new Date().getFullYear()}-${String(total + 1).padStart(3, '0')}`,
          title: req.body.title || `Recorrência: ${first.title}`,
          description: `Problema aberto por recorrência de ${list.length} incidentes entre ${first.createdAt.toISOString().slice(0, 10)} e ${new Date().toISOString().slice(0, 10)}:\n${list.map((t) => `- ${t.ticketNumber} ${t.title}`).join('\n')}`,
          status: 'Identificado',
          priority: top,
          category: first.category,
          serviceId: first.serviceId,
          ownerName: u.fullName,
          linkedIncidentIds: list.map((t) => t.ticketNumber),
          fiveWhysJson: ['1. Porquê? '],
          ishikawaJson: { Método: [], Máquina: [], Meio: [], Medida: [] },
        })
        .returning();
    }
    await db.update(tickets).set({ problemId: problem.id }).where(inArray(tickets.id, list.map((t) => t.id)));
    await db.insert(ticketHistory).values(list.map((t) => ({ ticketId: t.id, actorId: u.id, actorName: u.fullName, field: 'Problema', oldValue: '', newValue: `Ligado a ${problem.problemCode}` })));
    await notifyModuleTeam('problem-management', { eventType: 'Problema', title: `${problem.problemCode} — ${list.length} incidentes ligados`, message: problem.title, linkModule: 'problem-management', linkEntityId: problem.problemCode });
    await audit(req, 'LINK', 'Problem', problem.problemCode, { tickets: list.map((t) => t.ticketNumber) });
    res.status(201).json(problem);
  }
);

// ===========================================================================
// EVENT MANAGEMENT (ITOM)
// ===========================================================================
const SEVERITIES = ['Crítico', 'Maior', 'Menor', 'Aviso', 'Informação'];
const SEV_TO_INCIDENT: Record<string, string> = { Crítico: 'Crítica', Maior: 'Alta', Menor: 'Média', Aviso: 'Baixa', Informação: 'Baixa' };
const SEV_TO_MATRIX: Record<string, [string, string]> = { Crítico: ['Alto', 'Alta'], Maior: ['Alto', 'Média'], Menor: ['Médio', 'Média'], Aviso: ['Baixo', 'Média'], Informação: ['Baixo', 'Baixa'] };
const SEV_RANK = (s: string) => SEVERITIES.length - SEVERITIES.indexOf(s);
const MONITOR: { id: number; fullName: string; departmentId: number | null } = { id: null as unknown as number, fullName: 'Monitorização automática', departmentId: null };

const eventSchema = z
  .object({
    source: str(60).optional(),
    node: str(200).min(1),
    severity: z.enum(SEVERITIES as [string, ...string[]]).optional(),
    message: str(2000).min(3),
    ciCode: str(60).optional(),
    dedupeKey: str(300).optional(),
    state: z.enum(['problem', 'ok']).optional(),
  })
  .strip();
type EventInput = z.infer<typeof eventSchema>;

async function matchRule(e: { source: string; severity: string; message: string; nodeName: string }) {
  const rules = await db.select().from(eventRules).where(eq(eventRules.active, true)).orderBy(asc(eventRules.sortOrder), asc(eventRules.id));
  const text = `${e.nodeName} ${e.message}`.toLowerCase();
  const hit = rules.find(
    (r) =>
      (!r.matchSource || r.matchSource.toLowerCase() === e.source.toLowerCase()) &&
      (!r.matchSeverity || r.matchSeverity.split(',').map((x) => x.trim()).includes(e.severity)) &&
      (!r.matchText || text.includes(r.matchText.toLowerCase()))
  );
  if (hit) return hit;
  return { id: null, name: 'Por omissão', action: SEV_RANK(e.severity) >= SEV_RANK('Maior') ? 'Criar incidente' : 'Apenas registar', category: 'Infra-estrutura' } as const;
}

async function syncOperationStatus(itOperationId: number | null) {
  if (!itOperationId) return;
  const open = await db
    .select({ severity: monitoringEvents.severity, message: monitoringEvents.message })
    .from(monitoringEvents)
    .where(and(eq(monitoringEvents.itOperationId, itOperationId), inArray(monitoringEvents.status, ['Aberto', 'Reconhecido'])));
  const worst = open.sort((a, b) => SEV_RANK(b.severity) - SEV_RANK(a.severity))[0];
  const status = !worst ? 'Operacional' : worst.severity === 'Crítico' ? 'Crítico' : ['Maior', 'Menor'].includes(worst.severity) ? 'Degradado' : 'Operacional';
  await db.update(itOperations).set({ status, alertMessage: worst?.message || '' }).where(eq(itOperations.id, itOperationId));
}

/** Opens a ticket/incident for the event, or correlates with an open ticket for the same node. */
async function raiseForEvent(ev: typeof monitoringEvents.$inferSelect, action: string, category: string, actor = MONITOR) {
  const [sibling] = await db
    .select({ ticketId: monitoringEvents.ticketId, incidentId: monitoringEvents.incidentId })
    .from(monitoringEvents)
    .innerJoin(tickets, eq(monitoringEvents.ticketId, tickets.id))
    .where(and(eq(monitoringEvents.nodeName, ev.nodeName), inArray(monitoringEvents.status, ['Aberto', 'Reconhecido']), notInArray(tickets.status, CLOSED_STATUSES)))
    .limit(1);
  if (sibling?.ticketId && sibling.ticketId !== ev.ticketId) {
    await db.update(monitoringEvents).set({ ticketId: sibling.ticketId, incidentId: sibling.incidentId }).where(eq(monitoringEvents.id, ev.id));
    await db.insert(ticketHistory).values({ ticketId: sibling.ticketId, actorId: null, actorName: actor.fullName, field: 'Evento correlacionado', oldValue: '', newValue: `${ev.code} ${ev.severity}: ${ev.message}`.slice(0, 500) });
    return { ticketId: sibling.ticketId, correlated: true };
  }
  const ci = ev.ciId ? (await db.select().from(configurationItems).where(eq(configurationItems.id, ev.ciId)))[0] : null;
  const title = `[${ev.source}] ${ev.nodeName}: ${ev.message}`.slice(0, 280);
  const description = `Alerta ${ev.code} recebido de ${ev.source}.\nNó: ${ev.nodeName}${ci ? ` (${ci.ciCode} ${ci.name})` : ''}\nSeveridade: ${ev.severity}\nMensagem: ${ev.message}`;
  let ticketId: number;
  let incidentId: number | null = null;
  if (action === 'Criar incidente') {
    const { incident } = await createIncident({ title, description, severity: SEV_TO_INCIDENT[ev.severity], serviceId: ci?.serviceId ?? null, impactAnalysis: ci ? `CI afectado: ${ci.ciCode} ${ci.name}` : '' }, actor, null, 'Gestão de eventos');
    ticketId = incident.ticketId!;
    incidentId = incident.id;
  } else {
    const [impact, urgency] = SEV_TO_MATRIX[ev.severity];
    const t = await createLinkedTicket({ type: 'Incidente', title, description, category, impact, urgency, requesterId: null, requesterName: actor.fullName, departmentId: null, origin: 'Gestão de eventos' }, actor);
    ticketId = t.id;
  }
  await db.update(tickets).set({ channel: 'Integração', serviceId: ci?.serviceId ?? null, category }).where(eq(tickets.id, ticketId));
  await routeTicket(ticketId, actor).catch((e) => console.error('event route:', e));
  await db.update(monitoringEvents).set({ ticketId, incidentId }).where(eq(monitoringEvents.id, ev.id));
  return { ticketId, incidentId, correlated: false };
}

export async function ingestEvent(input: EventInput, actor = MONITOR) {
  const source = input.source || 'API';
  const severity = input.severity || 'Aviso';
  const dedupeKey = (input.dedupeKey || `${source}|${input.node}|${input.message.replace(/\d+/g, '#').slice(0, 120)}`).toLowerCase().slice(0, 300);
  const [open] = await db
    .select()
    .from(monitoringEvents)
    .where(and(eq(monitoringEvents.dedupeKey, dedupeKey), inArray(monitoringEvents.status, ['Aberto', 'Reconhecido'])))
    .orderBy(desc(monitoringEvents.id))
    .limit(1);

  if (input.state === 'ok') {
    if (!open) return { outcome: 'ignored' as const };
    const [ev] = await db.update(monitoringEvents).set({ status: 'Resolvido', resolvedAt: new Date(), lastSeenAt: new Date() }).where(eq(monitoringEvents.id, open.id)).returning();
    if (ev.ticketId) await db.insert(ticketHistory).values({ ticketId: ev.ticketId, actorId: null, actorName: actor.fullName, field: 'Evento recuperado', oldValue: ev.severity, newValue: `${ev.code}: a monitorização indica recuperação` });
    await syncOperationStatus(ev.itOperationId);
    return { outcome: 'resolved' as const, event: ev };
  }

  if (open) {
    const escalated = SEV_RANK(severity) > SEV_RANK(open.severity);
    const [ev] = await db
      .update(monitoringEvents)
      .set({ occurrences: open.occurrences + 1, lastSeenAt: new Date(), severity: escalated ? severity : open.severity, message: input.message })
      .where(eq(monitoringEvents.id, open.id))
      .returning();
    let raised = null;
    if (escalated && !ev.ticketId) {
      const rule = await matchRule({ ...ev, source: ev.source });
      if (rule.action === 'Criar incidente' || rule.action === 'Criar ticket') raised = await raiseForEvent(ev, rule.action, rule.category, actor);
    }
    await syncOperationStatus(ev.itOperationId);
    return { outcome: 'deduplicated' as const, event: { ...ev, ticketId: raised?.ticketId ?? ev.ticketId } };
  }

  const ci = input.ciCode
    ? (await db.select().from(configurationItems).where(eq(configurationItems.ciCode, input.ciCode)))[0]
    : (await db.select().from(configurationItems).where(eq(configurationItems.name, input.node)))[0];
  const [op] = await db.select().from(itOperations).where(eq(itOperations.targetName, ci?.name || input.node));
  const rule = await matchRule({ source, severity, message: input.message, nodeName: input.node });
  const [ev] = await db
    .insert(monitoringEvents)
    .values({
      code: nextYearCode('EVT', await nextSeq('monitoring_events')),
      source,
      nodeName: input.node,
      ciId: ci?.id ?? null,
      itOperationId: op?.id ?? null,
      severity,
      message: input.message,
      dedupeKey,
      ruleId: rule.id,
      status: rule.action === 'Ignorar' ? 'Ignorado' : 'Aberto',
    })
    .returning();
  let raised: Awaited<ReturnType<typeof raiseForEvent>> | null = null;
  if (rule.action === 'Criar incidente' || rule.action === 'Criar ticket') raised = await raiseForEvent(ev, rule.action, rule.category, actor);
  await syncOperationStatus(ev.itOperationId);
  return { outcome: 'created' as const, rule: rule.name, action: rule.action, event: { ...ev, ticketId: raised?.ticketId ?? null, incidentId: raised?.incidentId ?? null }, correlated: raised?.correlated ?? false };
}

router.get('/events', requireAuth, requirePermission('it-operations', 'view'), async (req, res) => {
  const status = String(req.query.status || '');
  const rows = await db
    .select({ e: monitoringEvents, ticketNumber: tickets.ticketNumber, ticketStatus: tickets.status, incidentCode: incidents.incidentCode, ciCode: configurationItems.ciCode })
    .from(monitoringEvents)
    .leftJoin(tickets, eq(monitoringEvents.ticketId, tickets.id))
    .leftJoin(incidents, eq(monitoringEvents.incidentId, incidents.id))
    .leftJoin(configurationItems, eq(monitoringEvents.ciId, configurationItems.id))
    .where(status === 'open' ? inArray(monitoringEvents.status, ['Aberto', 'Reconhecido']) : undefined)
    .orderBy(desc(monitoringEvents.lastSeenAt))
    .limit(300);
  res.json(rows.map((r) => ({ ...r.e, ticketNumber: r.ticketNumber, ticketStatus: r.ticketStatus, incidentCode: r.incidentCode, ciCode: r.ciCode })));
});

router.post('/events', validateBody(eventSchema), requireAuth, requirePermission('it-operations', 'create'), async (req: AuthRequest, res) => {
  const u = req.authUser!;
  const result = await ingestEvent({ ...req.body, source: req.body.source || 'Manual' }, { id: u.id, fullName: u.fullName, departmentId: u.departmentId });
  res.status(result.outcome === 'created' ? 201 : 200).json(result);
});

/** Machine-to-machine ingestion (Zabbix, PRTG, Azure Monitor…) with the X-Event-Key header. */
router.post('/events/ingest', validateBody(z.union([eventSchema, z.object({ events: z.array(eventSchema).min(1).max(100) }).strip()])), async (req, res) => {
  const key = String(req.headers['x-event-key'] || '');
  const stored = await getSettingValue('event_ingest_key', { sha256: '' });
  const ok = Boolean(key && stored.sha256) && timingSafeSecretEqual(crypto.createHash('sha256').update(key).digest('hex'), String(stored.sha256));
  if (!ok) return res.status(401).json({ error: 'Chave de integração inválida.' });
  const list: EventInput[] = 'events' in req.body ? req.body.events : [req.body];
  const results = [];
  for (const e of list) results.push(await ingestEvent(e));
  res.status(202).json({ received: list.length, results: results.map((r) => ({ outcome: r.outcome, code: 'event' in r ? r.event?.code : undefined, ticketId: 'event' in r ? r.event?.ticketId : undefined })) });
});

router.post('/events/ingest-key', requireAuth, requirePermission('it-operations', 'edit'), async (req: AuthRequest, res) => {
  const u = req.authUser!;
  if (!isAdmin(u) && !hasPermission(u.permissions, 'it-operations', 'admin')) return res.status(403).json({ error: 'Só administradores de operações geram a chave.' });
  const key = `evk_${crypto.randomBytes(24).toString('base64url')}`;
  await writeSetting('event_ingest_key', { sha256: crypto.createHash('sha256').update(key).digest('hex'), rotatedAt: new Date().toISOString(), rotatedBy: u.email }, 'Integrações');
  await audit(req, 'ROTATE', 'EventIngestKey', 'event_ingest_key');
  res.json({ key, header: 'X-Event-Key', endpoint: '/api/events/ingest' });
});

router.post(
  '/events/:id/:action',
  validateBody(z.object({ note: str(1000).optional() }).strip()),
  requireAuth,
  requirePermission('it-operations', 'edit'),
  async (req: AuthRequest, res) => {
    const eid = parseId(req.params.id);
    const action = String(req.params.action);
    if (!eid || !['acknowledge', 'resolve', 'ignore', 'raise'].includes(action)) return res.status(400).json({ error: 'Pedido inválido.' });
    const [ev] = await db.select().from(monitoringEvents).where(eq(monitoringEvents.id, eid));
    if (!ev) return res.status(404).json({ error: 'Evento não encontrado.' });
    const u = req.authUser!;
    if (['Resolvido', 'Ignorado'].includes(ev.status)) return res.status(409).json({ error: 'O evento já está fechado.' });
    if (action === 'raise') {
      if (ev.ticketId) return res.status(409).json({ error: 'O evento já tem ticket.' });
      const r = await raiseForEvent(ev, 'Criar incidente', 'Infra-estrutura', { id: u.id, fullName: u.fullName, departmentId: u.departmentId });
      await audit(req, 'RAISE', 'MonitoringEvent', ev.code, r);
      return res.json({ ...ev, ...r });
    }
    const set =
      action === 'acknowledge'
        ? { status: 'Reconhecido', acknowledgedById: u.id, acknowledgedAt: new Date() }
        : action === 'resolve'
        ? { status: 'Resolvido', resolvedAt: new Date() }
        : { status: 'Ignorado', resolvedAt: new Date() };
    const [row] = await db.update(monitoringEvents).set(set).where(eq(monitoringEvents.id, eid)).returning();
    if (row.ticketId && action !== 'acknowledge')
      await db.insert(ticketHistory).values({ ticketId: row.ticketId, actorId: u.id, actorName: u.fullName, field: 'Evento', oldValue: ev.status, newValue: `${ev.code} ${row.status}${req.body.note ? `: ${req.body.note}` : ''}` });
    await syncOperationStatus(row.itOperationId);
    await audit(req, action.toUpperCase(), 'MonitoringEvent', ev.code);
    res.json(row);
  }
);

const ruleSchema = z
  .object({
    name: str(120).min(2),
    sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
    matchSource: str(60).optional(),
    matchSeverity: str(120).optional(),
    matchText: str(200).optional(),
    action: z.enum(['Criar incidente', 'Criar ticket', 'Apenas registar', 'Ignorar']),
    category: str(120).optional(),
    active: z.boolean().optional(),
  })
  .strip();

router.get('/event-rules', requireAuth, requirePermission('it-operations', 'view'), async (_req, res) => {
  res.json(await db.select().from(eventRules).orderBy(asc(eventRules.sortOrder), asc(eventRules.id)));
});
router.post('/event-rules', validateBody(ruleSchema), requireAuth, requirePermission('it-operations', 'edit'), async (req: AuthRequest, res) => {
  const [row] = await db.insert(eventRules).values(req.body).returning();
  await audit(req, 'CREATE', 'EventRule', row.name);
  res.status(201).json(row);
});
router.patch('/event-rules/:id', validateBody(ruleSchema.partial()), requireAuth, requirePermission('it-operations', 'edit'), async (req: AuthRequest, res) => {
  const rid = parseId(req.params.id);
  if (!rid) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.update(eventRules).set(req.body).where(eq(eventRules.id, rid)).returning();
  if (!row) return res.status(404).json({ error: 'Regra não encontrada.' });
  res.json(row);
});
router.delete('/event-rules/:id', requireAuth, requirePermission('it-operations', 'edit'), async (req: AuthRequest, res) => {
  const rid = parseId(req.params.id);
  if (!rid) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.delete(eventRules).where(eq(eventRules.id, rid)).returning();
  if (!row) return res.status(404).json({ error: 'Regra não encontrada.' });
  res.json({ ok: true });
});

// ===========================================================================
// CHANGES: test plan, test results, closure with outcome and rollback
// ===========================================================================
router.patch(
  '/changes/:id/testing',
  validateBody(z.object({ testPlan: str(20000).optional(), testResults: str(20000).optional(), testStatus: z.enum(['Por testar', 'Aprovado em testes', 'Falhou nos testes']).optional() }).strip()),
  requireAuth,
  requirePermission('change-management', 'edit'),
  async (req: AuthRequest, res) => {
    const cid = parseId(req.params.id);
    if (!cid) return res.status(400).json({ error: 'ID inválido.' });
    const [c] = await db.select().from(changes).where(eq(changes.id, cid));
    if (!c) return res.status(404).json({ error: 'Mudança não encontrada.' });
    if (['Concluída', 'Rejeitada', 'Falhada'].includes(c.status)) return res.status(409).json({ error: 'A mudança já está fechada.' });
    const b = req.body;
    const plan = b.testPlan ?? c.testPlan;
    if (b.testStatus && b.testStatus !== 'Por testar') {
      if (plan.trim().length < 10) return res.status(400).json({ error: 'Registe o plano de testes antes do resultado.' });
      if (String(b.testResults ?? c.testResults).trim().length < 10) return res.status(400).json({ error: 'Descreva os resultados dos testes.' });
    }
    const [row] = await db.update(changes).set(b).where(eq(changes.id, cid)).returning();
    await audit(req, 'TEST', 'Change', c.rfcCode, { testStatus: row.testStatus });
    res.json(row);
  }
);

router.post(
  '/changes/:id/close',
  validateBody(
    z
      .object({
        implementationOutcome: z.enum(['Sucesso', 'Sucesso parcial', 'Falhou', 'Revertida']),
        postValidation: str(10000).min(10),
        rollbackExecuted: z.boolean().optional(),
        rollbackNotes: str(10000).optional(),
        executionNotes: str(10000).optional(),
      })
      .strip()
  ),
  requireAuth,
  requirePermission('change-management', 'edit'),
  async (req: AuthRequest, res) => {
    const cid = parseId(req.params.id);
    if (!cid) return res.status(400).json({ error: 'ID inválido.' });
    const [c] = await db.select().from(changes).where(eq(changes.id, cid));
    if (!c) return res.status(404).json({ error: 'Mudança não encontrada.' });
    if (['Concluída', 'Rejeitada', 'Falhada', 'Submetida'].includes(c.status)) return res.status(409).json({ error: `Não é possível fechar uma mudança em "${c.status}".` });
    if (c.technicalApproval !== 'Aprovada' || c.businessApproval !== 'Aprovada') return res.status(409).json({ error: 'A mudança precisa das aprovações técnica e de negócio.' });
    const b = req.body;
    const emergency = c.changeType === 'Emergency';
    if (!emergency && c.testStatus !== 'Aprovado em testes') return res.status(409).json({ error: 'A mudança só fecha depois de aprovada em testes (excepto mudanças de emergência).' });
    if (['Falhou', 'Revertida'].includes(b.implementationOutcome)) {
      if (b.implementationOutcome === 'Revertida' && !b.rollbackExecuted) return res.status(400).json({ error: 'Uma mudança revertida exige confirmar a execução do plano de reversão.' });
      if (String(b.rollbackNotes || '').trim().length < 10) return res.status(400).json({ error: 'Descreva o que foi feito na reversão ou contenção.' });
    }
    const failed = ['Falhou', 'Revertida'].includes(b.implementationOutcome);
    const [row] = await db
      .update(changes)
      .set({
        implementationOutcome: b.implementationOutcome,
        postValidation: b.postValidation,
        rollbackExecuted: Boolean(b.rollbackExecuted),
        rollbackNotes: b.rollbackNotes || '',
        executionNotes: b.executionNotes ?? c.executionNotes,
        status: failed ? 'Falhada' : 'Concluída',
        closedAt: new Date(),
      })
      .where(eq(changes.id, cid))
      .returning();
    if (failed) {
      await notifyModuleTeam('change-management', { eventType: 'Mudança falhada', title: `${c.rfcCode} ${b.implementationOutcome.toLowerCase()}`, message: `${c.title}. Avalie a revisão pós-implementação.`, linkModule: 'change-management', linkEntityId: c.rfcCode });
    }
    await audit(req, 'CLOSE', 'Change', c.rfcCode, { outcome: b.implementationOutcome });
    res.json(row);
  }
);

// ===========================================================================
// SERVICE REQUESTS: fulfilment tasks and cost-centre approval
// ===========================================================================
async function loadRequest(req: AuthRequest, res: any) {
  const rid = parseId(req.params.id);
  if (!rid) {
    res.status(400).json({ error: 'ID inválido.' });
    return null;
  }
  const [r] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, rid));
  if (!r) {
    res.status(404).json({ error: 'Pedido não encontrado.' });
    return null;
  }
  const u = req.authUser!;
  if (u.dataScope === 'own' && r.requesterId !== u.id && !hasPermission(u.permissions, 'service-requests', 'edit')) {
    res.status(403).json({ error: 'Sem acesso a este pedido.' });
    return null;
  }
  return r;
}

/** Called when a request is created: copies the catalogue tasks and opens cost approval when there is a cost. */
export async function initFulfilment(r: typeof serviceRequests.$inferSelect, estimatedCost?: number | null) {
  const item = r.catalogItemId ? (await db.select().from(serviceCatalog).where(eq(serviceCatalog.id, r.catalogItemId)))[0] : null;
  const tasks = item?.fulfillmentTasksJson?.length ? item.fulfillmentTasksJson : [];
  if (tasks.length) await db.insert(requestTasks).values(tasks.slice(0, 30).map((title, i) => ({ requestId: r.id, seq: i + 1, title, dependsOnPrevious: true })));
  const cost = estimatedCost ?? (item?.estimatedCost ? n(item.estimatedCost) : 0);
  if (cost > 0) {
    const dept = r.departmentId ? (await db.select().from(departments).where(eq(departments.id, r.departmentId)))[0] : null;
    await db.update(serviceRequests).set({ estimatedCost: String(cost), costCenter: dept?.costCenter || '', costApprovalStatus: 'Pendente' }).where(eq(serviceRequests.id, r.id));
    await notifyModuleTeam('it-financial', { eventType: 'Aprovação', title: `${r.requestCode}: aprovação de custo`, message: `${r.requestType} — ${cost.toLocaleString('pt-PT')} AOA (centro de custo ${dept?.costCenter || 'n/d'})`, linkModule: 'service-requests', linkEntityId: r.requestCode });
  }
}

/** Who can approve cost: finance approvers, the cost-centre manager, or the super admin — never the requester. */
async function canApproveCost(u: AuthenticatedUser, r: typeof serviceRequests.$inferSelect) {
  if (r.requesterId === u.id && !isAdmin(u)) return false;
  if (isAdmin(u) || hasPermission(u.permissions, 'it-financial', 'approve')) return true;
  // Cost-centre approver: must belong to the requesting department AND hold approval rights there.
  // A matching display name alone is not proof of identity (names are not unique).
  if (!r.departmentId || u.departmentId !== r.departmentId) return false;
  return hasPermission(u.permissions, 'service-requests', 'approve');
}

async function requestTasksView(requestId: number) {
  return db
    .select({ t: requestTasks, teamName: teams.name })
    .from(requestTasks)
    .leftJoin(teams, eq(requestTasks.teamId, teams.id))
    .where(eq(requestTasks.requestId, requestId))
    .orderBy(asc(requestTasks.seq), asc(requestTasks.id))
    .then((rows) => rows.map((r) => ({ ...r.t, teamName: r.teamName || '' })));
}

router.get('/service-requests/:id/fulfilment', requireAuth, requirePermission('service-requests', 'view'), async (req: AuthRequest, res) => {
  const r = await loadRequest(req, res);
  if (!r) return;
  res.json({
    request: r,
    tasks: await requestTasksView(r.id),
    canApproveCost: r.costApprovalStatus === 'Pendente' && (await canApproveCost(req.authUser!, r)),
  });
});

router.post(
  '/service-requests/:id/cost-approval',
  validateBody(z.object({ decision: z.enum(['Aprovada', 'Rejeitada']), note: str(2000).optional(), estimatedCost: money.optional() }).strip()),
  requireAuth,
  requirePermission('service-requests', 'view'),
  async (req: AuthRequest, res) => {
    const r = await loadRequest(req, res);
    if (!r) return;
    const u = req.authUser!;
    if (r.costApprovalStatus !== 'Pendente') return res.status(409).json({ error: 'Este pedido não tem aprovação de custo pendente.' });
    if (!(await canApproveCost(u, r))) return res.status(403).json({ error: 'Só o responsável do centro de custo ou um aprovador financeiro (que não seja o requerente) pode decidir.' });
    if (req.body.decision === 'Rejeitada' && String(req.body.note || '').trim().length < 5) return res.status(400).json({ error: 'Indique o motivo da rejeição.' });
    const set: Partial<typeof serviceRequests.$inferInsert> = { costApprovalStatus: req.body.decision, costApproverId: u.id, costApprovedAt: new Date(), costApprovalNote: req.body.note || '' };
    if (req.body.estimatedCost !== undefined) set.estimatedCost = String(req.body.estimatedCost);
    if (req.body.decision === 'Rejeitada') Object.assign(set, { approvalStatus: 'Rejeitado', fulfillmentStatus: 'Cancelado', workflowStage: 'Custo rejeitado' });
    const [row] = await db.update(serviceRequests).set(set).where(eq(serviceRequests.id, r.id)).returning();
    if (req.body.decision === 'Rejeitada') await syncTicketStatus(r.ticketId, 'Encerrado', actorOf(u), `custo do pedido ${r.requestCode} rejeitado`);
    await notifyUsers([r.requesterId], { eventType: 'Aprovação', title: `${r.requestCode}: custo ${req.body.decision.toLowerCase()}`, message: req.body.note || r.requestType, linkModule: 'service-requests', linkEntityId: r.requestCode });
    await audit(req, 'COST_APPROVAL', 'ServiceRequest', r.requestCode, { decision: req.body.decision });
    res.json(row);
  }
);

router.post(
  '/service-requests/:id/tasks',
  validateBody(z.object({ title: str(200).min(3), teamId: optId, assigneeId: optId, dependsOnPrevious: z.boolean().optional() }).strip()),
  requireAuth,
  requirePermission('service-requests', 'edit'),
  async (req: AuthRequest, res) => {
    const r = await loadRequest(req, res);
    if (!r) return;
    if (['Concluído', 'Cancelado'].includes(r.fulfillmentStatus)) return res.status(409).json({ error: 'O pedido já está fechado.' });
    const current = await db.select({ seq: requestTasks.seq }).from(requestTasks).where(eq(requestTasks.requestId, r.id));
    let assigneeName = '';
    if (req.body.assigneeId) {
      const [a] = await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, req.body.assigneeId));
      if (!a) return res.status(400).json({ error: 'Técnico inexistente.' });
      assigneeName = a.fullName;
    }
    const [row] = await db
      .insert(requestTasks)
      .values({ requestId: r.id, seq: Math.max(0, ...current.map((c) => c.seq)) + 1, title: req.body.title, teamId: req.body.teamId || null, assigneeId: req.body.assigneeId || null, assigneeName, dependsOnPrevious: req.body.dependsOnPrevious ?? true })
      .returning();
    if (row.assigneeId) await notifyUsers([row.assigneeId], { eventType: 'Tarefa', title: `${r.requestCode}: nova tarefa`, message: row.title, linkModule: 'service-requests', linkEntityId: r.requestCode });
    res.status(201).json(row);
  }
);

router.patch(
  '/request-tasks/:id',
  validateBody(z.object({ status: z.enum(['Pendente', 'Em curso', 'Concluída', 'Cancelada']).optional(), assigneeId: optId, teamId: optId, notes: str(4000).optional() }).strip()),
  requireAuth,
  requirePermission('service-requests', 'edit'),
  async (req: AuthRequest, res) => {
    const tid = parseId(req.params.id);
    if (!tid) return res.status(400).json({ error: 'ID inválido.' });
    const [t] = await db.select().from(requestTasks).where(eq(requestTasks.id, tid));
    if (!t) return res.status(404).json({ error: 'Tarefa não encontrada.' });
    const [r] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, t.requestId));
    const u = req.authUser!;
    const b = req.body;
    if (b.status && ['Em curso', 'Concluída'].includes(b.status)) {
      if (r.approvalStatus !== 'Aprovado') return res.status(409).json({ error: 'O pedido tem de estar aprovado antes da execução.' });
      if (r.costApprovalStatus === 'Pendente') return res.status(409).json({ error: 'Aguarda a aprovação de custo do centro de custo.' });
      if (t.dependsOnPrevious) {
        const all = await db.select().from(requestTasks).where(eq(requestTasks.requestId, t.requestId));
        const blocker = all.filter((x) => x.seq < t.seq && !['Concluída', 'Cancelada'].includes(x.status)).sort((a, b2) => b2.seq - a.seq)[0];
        if (blocker) return res.status(409).json({ error: `Depende da tarefa "${blocker.title}", ainda por concluir.` });
      }
    }
    const set: Partial<typeof requestTasks.$inferInsert> = {};
    if (b.status) set.status = b.status;
    if (b.notes !== undefined) set.notes = b.notes;
    if (b.teamId !== undefined) set.teamId = b.teamId;
    if (b.assigneeId !== undefined) {
      const [a] = b.assigneeId ? await db.select({ fullName: users.fullName }).from(users).where(eq(users.id, b.assigneeId)) : [null];
      set.assigneeId = b.assigneeId;
      set.assigneeName = a?.fullName || '';
    }
    if (b.status === 'Concluída') Object.assign(set, { completedAt: new Date(), completedById: u.id });
    const [row] = await db.update(requestTasks).set(set).where(eq(requestTasks.id, tid)).returning();

    // The request follows its tasks: first started → in execution; all done → fulfilled (and ticket resolved).
    const all = await db.select().from(requestTasks).where(eq(requestTasks.requestId, t.requestId));
    const done = all.every((x) => ['Concluída', 'Cancelada'].includes(x.status)) && all.some((x) => x.status === 'Concluída');
    if (done && r.fulfillmentStatus !== 'Concluído') {
      await db.update(serviceRequests).set({ fulfillmentStatus: 'Concluído', workflowStage: 'Concluído' }).where(eq(serviceRequests.id, r.id));
      await syncTicketStatus(r.ticketId, 'Resolvido', actorOf(u), `todas as tarefas do pedido ${r.requestCode} concluídas`);
      await notifyUsers([r.requesterId], { eventType: 'Pedido concluído', title: `${r.requestCode} concluído`, message: r.requestType, linkModule: 'service-requests', linkEntityId: r.requestCode });
    } else if (!done && b.status === 'Em curso' && r.fulfillmentStatus === 'Em Fila') {
      await db.update(serviceRequests).set({ fulfillmentStatus: 'Em Execução', workflowStage: `Em execução: ${t.title}` }).where(eq(serviceRequests.id, r.id));
    }
    if (b.assigneeId) await notifyUsers([b.assigneeId], { eventType: 'Tarefa', title: `${r.requestCode}: tarefa atribuída`, message: t.title, linkModule: 'service-requests', linkEntityId: r.requestCode });
    res.json({ ...row, requestCompleted: done });
  }
);

// ===========================================================================
// PROJECTS: workspace (plan with dependencies, costs, risks, health)
// ===========================================================================
const DONE = 'Concluído';
const dayMs = 86_400_000;
const toTime = (d: string) => new Date(`${d}T00:00:00Z`).getTime();

export function dependencyBlocker(task: { dependsOnTaskId: number | null }, all: Array<{ id: number; title: string; status: string }>) {
  if (!task.dependsOnTaskId) return null;
  const dep = all.find((x) => x.id === task.dependsOnTaskId);
  return dep && dep.status !== DONE ? dep : null;
}

function createsCycle(taskId: number, dependsOn: number, all: Array<{ id: number; dependsOnTaskId: number | null }>) {
  let cur: number | null = dependsOn;
  const seen = new Set<number>();
  while (cur) {
    if (cur === taskId) return true;
    if (seen.has(cur)) return true;
    seen.add(cur);
    cur = all.find((x) => x.id === cur)?.dependsOnTaskId ?? null;
  }
  return false;
}

/** Progress weighted by planned duration; milestones count as one day. */
export async function recomputeProjectProgress(projectId: number) {
  const tasks = await db.select().from(projectTasks).where(eq(projectTasks.projectId, projectId));
  const weight = (t: (typeof tasks)[number]) => Math.max(1, Math.round((toTime(t.dueDate) - toTime(t.startDate)) / dayMs) + 1);
  const total = tasks.reduce((s, t) => s + weight(t), 0);
  const pct = total ? Math.round(tasks.reduce((s, t) => s + weight(t) * t.progressPct, 0) / total) : 0;
  await db.update(projects).set({ progressPct: pct }).where(eq(projects.id, projectId));
  return pct;
}

router.get('/projects/:id/workspace', requireAuth, requirePermission('projects-tasks', 'view'), async (req, res) => {
  const pid = parseId(req.params.id);
  if (!pid) return res.status(400).json({ error: 'ID inválido.' });
  const [p] = await db.select().from(projects).where(eq(projects.id, pid));
  if (!p) return res.status(404).json({ error: 'Projecto não encontrado.' });
  const [tasks, costs, risks, pos] = await Promise.all([
    db.select().from(projectTasks).where(eq(projectTasks.projectId, pid)).orderBy(asc(projectTasks.startDate), asc(projectTasks.id)),
    db.select().from(projectCosts).where(eq(projectCosts.projectId, pid)).orderBy(asc(projectCosts.costDate)),
    db.select().from(projectRisks).where(eq(projectRisks.projectId, pid)).orderBy(desc(projectRisks.createdAt)),
    db.select().from(purchaseOrders).where(eq(purchaseOrders.projectId, pid)),
  ]);
  const escalatedIds = risks.map((r) => r.escalatedRiskId).filter((x): x is number => Boolean(x));
  const registerCodes = new Map(
    escalatedIds.length ? (await db.select({ id: riskRegister.id, code: riskRegister.riskCode }).from(riskRegister).where(inArray(riskRegister.id, escalatedIds))).map((x) => [x.id, x.code] as [number, string]) : []
  );
  const now = Date.now();
  const todayStr = new Date().toISOString().slice(0, 10);
  const start = toTime(p.startDate);
  const end = toTime(p.endDate);
  const expectedPct = end > start ? Math.max(0, Math.min(100, Math.round(((now - start) / (end - start)) * 100))) : 0;
  const plannedCost = costs.reduce((s, c) => s + n(c.plannedAmount), 0);
  const posReceived = pos.filter((x) => x.status === 'Recebida').reduce((s, x) => s + n(x.totalAmount), 0);
  const posCommitted = pos.filter((x) => ['Aprovada', 'Encomendada'].includes(x.status)).reduce((s, x) => s + n(x.totalAmount), 0);
  const actualCost = costs.reduce((s, c) => s + n(c.actualAmount), 0) + posReceived;
  const budget = n(p.budget);
  const overdue = tasks.filter((t) => t.status !== DONE && t.dueDate < todayStr);
  const milestones = tasks.filter((t) => t.isMilestone);
  const openRisks = risks.filter((r) => ['Aberto', 'Em mitigação'].includes(r.status));
  const topRisk = Math.max(0, ...openRisks.map((r) => r.probability * r.impact));
  const scheduleVariance = p.progressPct - expectedPct;
  const costVariancePct = budget ? Math.round(((actualCost + posCommitted - budget) / budget) * 1000) / 10 : 0;
  const red = scheduleVariance <= -20 || costVariancePct > 10 || overdue.some((t) => t.isMilestone) || topRisk >= 20;
  const amber = !red && (scheduleVariance <= -10 || costVariancePct > 0 || overdue.length > 0 || topRisk >= 12);
  res.json({
    project: p,
    tasks: tasks.map((t) => {
      const blocker = dependencyBlocker(t, tasks);
      return { ...t, blockedBy: blocker ? { id: blocker.id, title: blocker.title } : null, overdue: t.status !== DONE && t.dueDate < todayStr };
    }),
    costs,
    risks: risks.map((r) => ({ ...r, score: r.probability * r.impact, registerCode: r.escalatedRiskId ? registerCodes.get(r.escalatedRiskId) || null : null })),
    purchaseOrders: pos.map((x) => ({ id: x.id, code: x.code, title: x.title, status: x.status, totalAmount: n(x.totalAmount) })),
    metrics: {
      progressPct: p.progressPct,
      expectedPct,
      scheduleVariance,
      budget,
      plannedCost,
      actualCost,
      committed: posCommitted,
      costVariancePct,
      remainingBudget: budget - actualCost - posCommitted,
      tasks: { total: tasks.length, done: tasks.filter((t) => t.status === DONE).length, overdue: overdue.length, blocked: tasks.filter((t) => t.status !== DONE && dependencyBlocker(t, tasks)).length },
      milestones: { total: milestones.length, done: milestones.filter((t) => t.status === DONE).length, overdue: milestones.filter((t) => t.status !== DONE && t.dueDate < todayStr).length },
      openRisks: openRisks.length,
      topRiskScore: topRisk,
      health: red ? 'Vermelho' : amber ? 'Amarelo' : 'Verde',
    },
  });
});

router.patch(
  '/projects/:id',
  validateBody(
    z
      .object({
        name: str(200).min(3).optional(),
        objective: str(6000).optional(),
        managerName: str(120).optional(),
        sponsorName: str(120).optional(),
        teamName: str(120).optional(),
        status: z.enum(['Planeado', 'Em Curso', 'Em Risco', 'Suspenso', 'Concluído', 'Cancelado']).optional(),
        startDate: date.optional(),
        endDate: date.optional(),
        budget: money.optional(),
        risksSummary: str(6000).optional(),
      })
      .strip()
  ),
  requireAuth,
  requirePermission('projects-tasks', 'edit'),
  async (req: AuthRequest, res) => {
    const pid = parseId(req.params.id);
    if (!pid) return res.status(400).json({ error: 'ID inválido.' });
    const b = { ...req.body } as Record<string, unknown>;
    const [p] = await db.select().from(projects).where(eq(projects.id, pid));
    if (!p) return res.status(404).json({ error: 'Projecto não encontrado.' });
    if ((b.startDate || p.startDate) > (b.endDate || p.endDate)) return res.status(400).json({ error: 'A data de fim tem de ser posterior ao início.' });
    if (b.status === 'Concluído') {
      const open = await db.select({ id: projectTasks.id }).from(projectTasks).where(and(eq(projectTasks.projectId, pid), notInArray(projectTasks.status, [DONE])));
      if (open.length) return res.status(409).json({ error: `Há ${open.length} tarefa(s) por concluir.` });
    }
    if (b.budget !== undefined) b.budget = String(b.budget);
    const [row] = await db.update(projects).set(b).where(eq(projects.id, pid)).returning();
    await audit(req, 'UPDATE', 'Project', p.projectCode, b);
    res.json(row);
  }
);

const taskSchema = z
  .object({
    title: str(200).min(2),
    description: str(4000).optional(),
    assigneeName: str(120).optional(),
    status: z.enum(['Por Fazer', 'Em Progresso', 'Revisão', 'Concluído']).optional(),
    priority: z.enum(['Crítica', 'Alta', 'Média', 'Baixa']).optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    progressPct: z.coerce.number().int().min(0).max(100).optional(),
    isMilestone: z.boolean().optional(),
    dependsOnTaskId: optId,
  })
  .strip();

router.post('/projects/:id/plan-tasks', validateBody(taskSchema), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const pid = parseId(req.params.id);
  if (!pid) return res.status(400).json({ error: 'ID inválido.' });
  const [p] = await db.select().from(projects).where(eq(projects.id, pid));
  if (!p) return res.status(404).json({ error: 'Projecto não encontrado.' });
  const b = req.body;
  if (b.startDate > b.dueDate) return res.status(400).json({ error: 'O prazo tem de ser igual ou posterior ao início.' });
  const all = await db.select().from(projectTasks).where(eq(projectTasks.projectId, pid));
  if (b.dependsOnTaskId) {
    const dep = all.find((t) => t.id === b.dependsOnTaskId);
    if (!dep) return res.status(400).json({ error: 'A dependência tem de ser uma tarefa do mesmo projecto.' });
    if (dep.dueDate > b.startDate) return res.status(400).json({ error: `A tarefa só pode começar depois de "${dep.title}" terminar (${dep.dueDate}).` });
  }
  const status = b.status || 'Por Fazer';
  if (status !== 'Por Fazer' && b.dependsOnTaskId && dependencyBlocker(b, all)) return res.status(409).json({ error: 'A dependência ainda não está concluída.' });
  const [row] = await db
    .insert(projectTasks)
    .values({
      projectId: pid,
      title: b.title,
      description: b.description || '',
      assigneeName: b.assigneeName || req.authUser!.fullName,
      status,
      priority: b.priority || 'Média',
      startDate: b.startDate,
      dueDate: b.isMilestone ? b.startDate : b.dueDate,
      progressPct: status === DONE ? 100 : b.progressPct ?? 0,
      isMilestone: Boolean(b.isMilestone),
      dependsOnTaskId: b.dependsOnTaskId || null,
      completedAt: status === DONE ? new Date() : null,
    })
    .returning();
  await recomputeProjectProgress(pid);
  res.status(201).json(row);
});

router.patch('/project-tasks/:id', validateBody(taskSchema.partial()), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const tid = parseId(req.params.id);
  if (!tid) return res.status(400).json({ error: 'ID inválido.' });
  const [t] = await db.select().from(projectTasks).where(eq(projectTasks.id, tid));
  if (!t) return res.status(404).json({ error: 'Tarefa não encontrada.' });
  const all = await db.select().from(projectTasks).where(eq(projectTasks.projectId, t.projectId));
  const b = { ...req.body } as Record<string, any>;
  const next = { ...t, ...b };
  if (next.startDate > next.dueDate) return res.status(400).json({ error: 'O prazo tem de ser igual ou posterior ao início.' });
  if (b.dependsOnTaskId !== undefined && b.dependsOnTaskId) {
    if (b.dependsOnTaskId === tid || !all.some((x) => x.id === b.dependsOnTaskId)) return res.status(400).json({ error: 'Dependência inválida.' });
    if (createsCycle(tid, b.dependsOnTaskId, all)) return res.status(400).json({ error: 'Esta dependência cria um ciclo.' });
  }
  if (b.status && b.status !== 'Por Fazer') {
    const blocker = dependencyBlocker(next, all);
    if (blocker) return res.status(409).json({ error: `Bloqueada: depende de "${blocker.title}", ainda por concluir.` });
  }
  if (b.status === 'Por Fazer' || b.status === 'Em Progresso') {
    const dependents = all.filter((x) => x.dependsOnTaskId === tid && x.status !== 'Por Fazer');
    if (t.status === DONE && dependents.length) return res.status(409).json({ error: `Não pode reabrir: ${dependents.length} tarefa(s) dependente(s) já começaram.` });
  }
  if (b.status === DONE) Object.assign(b, { progressPct: 100, completedAt: new Date() });
  else if (b.status === 'Por Fazer') Object.assign(b, { progressPct: 0, completedAt: null });
  else if (b.status) b.completedAt = null;
  if (b.dependsOnTaskId === undefined) delete b.dependsOnTaskId;
  const [row] = await db.update(projectTasks).set(b).where(eq(projectTasks.id, tid)).returning();
  const pct = await recomputeProjectProgress(t.projectId);
  res.json({ ...row, projectProgress: pct });
});

router.delete('/project-tasks/:id', requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const tid = parseId(req.params.id);
  if (!tid) return res.status(400).json({ error: 'ID inválido.' });
  const [t] = await db.select().from(projectTasks).where(eq(projectTasks.id, tid));
  if (!t) return res.status(404).json({ error: 'Tarefa não encontrada.' });
  const dependents = await db.select({ id: projectTasks.id }).from(projectTasks).where(eq(projectTasks.dependsOnTaskId, tid));
  if (dependents.length) return res.status(409).json({ error: 'Há tarefas que dependem desta. Retire primeiro a dependência.' });
  await db.delete(projectTasks).where(eq(projectTasks.id, tid));
  await recomputeProjectProgress(t.projectId);
  res.json({ ok: true });
});

const costSchema = z
  .object({
    description: str(300).min(2),
    category: z.enum(['Recursos humanos', 'Serviços', 'Equipamento', 'Licenças', 'Outros']).optional(),
    plannedAmount: money.optional(),
    actualAmount: money.optional(),
    costDate: date.optional(),
    vendorId: optId,
  })
  .strip();
const moneyFields = (b: Record<string, unknown>) => {
  for (const k of ['plannedAmount', 'actualAmount']) if (b[k] !== undefined) b[k] = String(b[k]);
  return b;
};

router.post('/projects/:id/costs', validateBody(costSchema), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const pid = parseId(req.params.id);
  if (!pid) return res.status(400).json({ error: 'ID inválido.' });
  if (!(await db.select({ id: projects.id }).from(projects).where(eq(projects.id, pid)))[0]) return res.status(404).json({ error: 'Projecto não encontrado.' });
  const [row] = await db.insert(projectCosts).values({ ...(moneyFields({ ...req.body }) as any), projectId: pid }).returning();
  res.status(201).json(row);
});
router.patch('/project-costs/:id', validateBody(costSchema.partial()), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const cid = parseId(req.params.id);
  if (!cid) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.update(projectCosts).set(moneyFields({ ...req.body })).where(eq(projectCosts.id, cid)).returning();
  if (!row) return res.status(404).json({ error: 'Custo não encontrado.' });
  res.json(row);
});
router.delete('/project-costs/:id', requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const cid = parseId(req.params.id);
  if (!cid) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.delete(projectCosts).where(eq(projectCosts.id, cid)).returning();
  if (!row) return res.status(404).json({ error: 'Custo não encontrado.' });
  res.json({ ok: true });
});

const pRiskSchema = z
  .object({
    title: str(250).min(3),
    probability: z.coerce.number().int().min(1).max(5).optional(),
    impact: z.coerce.number().int().min(1).max(5).optional(),
    mitigation: str(4000).optional(),
    ownerName: str(120).optional(),
    status: z.enum(['Aberto', 'Em mitigação', 'Fechado', 'Materializado']).optional(),
  })
  .strip();
router.post('/projects/:id/risks', validateBody(pRiskSchema), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const pid = parseId(req.params.id);
  if (!pid) return res.status(400).json({ error: 'ID inválido.' });
  if (!(await db.select({ id: projects.id }).from(projects).where(eq(projects.id, pid)))[0]) return res.status(404).json({ error: 'Projecto não encontrado.' });
  let [row] = await db.insert(projectRisks).values({ ...req.body, projectId: pid, ownerName: req.body.ownerName || req.authUser!.fullName }).returning();
  if (row.probability * row.impact >= ESCALATE_SCORE) row = (await escalateProjectRisk(row.id, req.authUser!)).risk;
  res.status(201).json(row);
});
/** Project risks at or above this score go to the corporate risk register automatically. */
const ESCALATE_SCORE = 12;

/** Creates the corporate register entry for a project risk and links both ways (idempotent). */
async function escalateProjectRisk(riskId: number, actor: { id: number; fullName: string }) {
  const [r] = await db.select().from(projectRisks).where(eq(projectRisks.id, riskId));
  if (!r || r.escalatedRiskId) return { risk: r, created: null as null | typeof riskRegister.$inferSelect };
  const [p] = await db.select().from(projects).where(eq(projects.id, r.projectId));
  const score = r.probability * r.impact;
  const total = (await nextSeq('risks')) - 1;
  const [created] = await db
    .insert(riskRegister)
    .values({
      riskCode: `RSK-TI-${String(total + 10).padStart(3, '0')}`,
      title: `${p?.projectCode || 'Projecto'} — ${r.title}`,
      category: 'Projectos',
      framework: 'Gestão de projectos / ISO 31000',
      likelihood: r.probability,
      impact: r.impact,
      exposureScore: score,
      exposureLevel: score >= 15 ? 'Crítico' : score >= 10 ? 'Alto' : score >= 5 ? 'Médio' : 'Baixo',
      ownerName: r.ownerName || actor.fullName,
      process: 'Projectos',
      status: 'Em Mitigação',
      mitigationPlan: r.mitigation,
      controlDescription: `Escalado do projecto ${p?.projectCode || r.projectId} (${p?.name || ''}).`,
      dueDate: p?.endDate || new Date().toISOString().slice(0, 10),
    })
    .returning();
  const [linked] = await db.update(projectRisks).set({ escalatedRiskId: created.id }).where(eq(projectRisks.id, r.id)).returning();
  await notifyModuleTeam('risk-compliance', { eventType: 'Conformidade', title: `Risco de projecto escalado: ${created.riskCode}`, message: `${created.title} (P×I ${score})`, linkModule: 'risk-compliance', linkEntityId: created.riskCode });
  return { risk: linked, created };
}

router.post('/project-risks/:id/escalate', requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const rid = parseId(req.params.id);
  if (!rid) return res.status(400).json({ error: 'ID inválido.' });
  const [r] = await db.select().from(projectRisks).where(eq(projectRisks.id, rid));
  if (!r) return res.status(404).json({ error: 'Risco não encontrado.' });
  if (r.escalatedRiskId) return res.status(409).json({ error: 'Este risco já está no registo de riscos.' });
  const out = await escalateProjectRisk(rid, req.authUser!);
  await audit(req, 'ESCALATE', 'ProjectRisk', String(rid), { riskCode: out.created?.riskCode });
  res.status(201).json({ ...out.risk, registerCode: out.created?.riskCode });
});

router.patch('/project-risks/:id', validateBody(pRiskSchema.partial()), requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  const rid = parseId(req.params.id);
  if (!rid) return res.status(400).json({ error: 'ID inválido.' });
  let [row] = await db.update(projectRisks).set(req.body).where(eq(projectRisks.id, rid)).returning();
  if (!row) return res.status(404).json({ error: 'Risco não encontrado.' });
  if (!row.escalatedRiskId && ['Aberto', 'Em mitigação'].includes(row.status) && row.probability * row.impact >= ESCALATE_SCORE) row = (await escalateProjectRisk(row.id, req.authUser!)).risk;
  res.json(row);
});

