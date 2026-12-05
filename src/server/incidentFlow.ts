/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { and, asc, eq, inArray, lt, notInArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { roles, routingRules, teams, ticketHistory, tickets, users } from '../db/schema.ts';
import { hasPermission, notifyUsers } from './security.ts';

/**
 * Incident lifecycle (EasyVista-style):
 *   1. Abertura        - portal, email, Service Desk
 *   2. Classificação   - Service Desk sets type/category/impact/urgency -> priority + SLA
 *   3. Atribuição      - automatic routing to the responsible team / least-loaded technician
 *   4. Investigação    - technical checklist: logs, integrations, database, availability
 *   5. Resolução/Fecho - documented resolution, requester confirmation or auto-close
 *   6. Indicadores     - SLA, MTTR, backlog, productivity
 */

export const CLOSED_STATUSES = ['Resolvido', 'Encerrado', 'Cancelado'];
export const CHECK_STATUSES = ['Por verificar', 'Sem anomalia', 'Anomalia detectada', 'Não aplicável'];
export const RESOLUTION_CODES = [
  'Corrigido (correcção aplicada)',
  'Contornado (solução alternativa)',
  'Configuração alterada',
  'Reposição / reinício do serviço',
  'Substituição de equipamento',
  'Resolvido pelo fornecedor',
  'Formação / esclarecimento ao utilizador',
  'Não reproduzível',
  'Duplicado',
];
export const AUTO_CLOSE_HOURS = 72;

export const DEFAULT_CHECKS = [
  { key: 'logs', label: 'Logs da aplicação e do servidor' },
  { key: 'integrations', label: 'Integrações e interfaces' },
  { key: 'database', label: 'Base de dados' },
  { key: 'availability', label: 'Disponibilidade da aplicação e infra-estrutura' },
];

export type InvestigationCheck = { key: string; label: string; status: string; notes: string; checkedBy?: string; checkedAt?: string };

export function defaultInvestigation(): InvestigationCheck[] {
  return DEFAULT_CHECKS.map((c) => ({ ...c, status: 'Por verificar', notes: '' }));
}

type Actor = { id: number | null; fullName: string };
type Ticket = typeof tickets.$inferSelect;

async function history(ticketId: number, actor: Actor, field: string, oldValue: string, newValue: string) {
  await db.insert(ticketHistory).values({ ticketId, actorId: actor.id, actorName: actor.fullName, field, oldValue, newValue });
}

/** Active technicians of a team: users of the team whose role can work Service Desk tickets. */
async function teamTechnicians(teamId: number) {
  const rows = await db
    .select({ id: users.id, fullName: users.fullName, status: users.status, perms: roles.permissionsJson, code: roles.code })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.teamId, teamId));
  return rows.filter((u) => u.status === 'Activo' && (u.code === 'super_admin' || hasPermission(u.perms, 'service-desk', 'edit')));
}

/** Technician with the fewest open tickets (ties: alphabetical) — simple, predictable load balancing. */
async function leastLoaded(techs: Array<{ id: number; fullName: string }>) {
  if (!techs.length) return null;
  const open = await db
    .select({ assigneeId: tickets.assigneeId })
    .from(tickets)
    .where(and(inArray(tickets.assigneeId, techs.map((t) => t.id)), notInArray(tickets.status, CLOSED_STATUSES)));
  const load = new Map<number, number>();
  for (const o of open) if (o.assigneeId) load.set(o.assigneeId, (load.get(o.assigneeId) || 0) + 1);
  return [...techs].sort((a, b) => (load.get(a.id) || 0) - (load.get(b.id) || 0) || a.fullName.localeCompare(b.fullName))[0];
}

/** First matching active rule (by order); falls back to N3 for critical tickets, N1 otherwise. */
export async function findRoute(t: Pick<Ticket, 'category' | 'priority' | 'type' | 'serviceId'>) {
  const rules = await db.select().from(routingRules).where(eq(routingRules.active, true)).orderBy(asc(routingRules.sortOrder), asc(routingRules.id));
  const typeKey = t.type.startsWith('Pedido') ? 'Pedido' : t.type;
  const rule = rules.find(
    (r) =>
      (!r.matchCategory || r.matchCategory === t.category) &&
      (!r.matchPriority || r.matchPriority === t.priority) &&
      (!r.matchType || r.matchType === typeKey) &&
      (!r.matchServiceId || r.matchServiceId === t.serviceId)
  );
  const allTeams = await db.select().from(teams);
  let team = rule ? allTeams.find((x) => x.id === rule.teamId) : undefined;
  if (!team) {
    const level = t.priority === 'Crítica' ? 'N3' : 'N1';
    team = allTeams.find((x) => x.supportLevel === level) || allTeams[0];
  }
  return { rule: rule || null, team: team || null, autoAssign: rule ? rule.autoAssign : true };
}

/**
 * Step 3 — routes the ticket to the responsible team and, when the rule allows,
 * to the least-loaded technician of that team. Notifies whoever must act.
 */
export async function routeTicket(ticketId: number, actor: Actor, manual?: { teamId?: number | null; assigneeId?: number | null }) {
  const [t] = await db.select().from(tickets).where(eq(tickets.id, ticketId));
  if (!t) throw Object.assign(new Error('Ticket não encontrado.'), { status: 404 });

  let team: typeof teams.$inferSelect | null = null;
  let ruleId: number | null = null;
  let assignee: { id: number; fullName: string } | null = null;
  let how: string;

  if (manual && (manual.teamId || manual.assigneeId)) {
    if (manual.teamId) {
      [team] = await db.select().from(teams).where(eq(teams.id, manual.teamId));
      if (!team) throw Object.assign(new Error('Equipa inexistente.'), { status: 400 });
    }
    if (manual.assigneeId) {
      const [u] = await db.select({ id: users.id, fullName: users.fullName, teamId: users.teamId, status: users.status }).from(users).where(eq(users.id, manual.assigneeId));
      if (!u || u.status !== 'Activo') throw Object.assign(new Error('Técnico inexistente ou inactivo.'), { status: 400 });
      assignee = { id: u.id, fullName: u.fullName };
      if (!team && u.teamId) [team] = await db.select().from(teams).where(eq(teams.id, u.teamId));
    } else if (team) {
      assignee = await leastLoaded(await teamTechnicians(team.id));
    }
    how = 'manual';
  } else {
    const route = await findRoute(t);
    team = route.team;
    ruleId = route.rule?.id ?? null;
    if (team && route.autoAssign) assignee = await leastLoaded(await teamTechnicians(team.id));
    how = route.rule ? `regra "${route.rule.name}"` : 'regra por omissão';
  }

  const now = new Date();
  const status = CLOSED_STATUSES.includes(t.status) ? t.status : assignee ? 'Atribuído' : t.status === 'Novo' ? 'Aberto' : t.status;
  const [updated] = await db
    .update(tickets)
    .set({
      teamId: team?.id ?? t.teamId,
      supportGroup: team?.name ?? t.supportGroup,
      assigneeId: assignee?.id ?? (manual ? t.assigneeId : null),
      assigneeName: assignee?.fullName ?? (manual ? t.assigneeName : ''),
      assignedAt: assignee || team ? now : t.assignedAt,
      routingRuleId: ruleId ?? t.routingRuleId,
      status,
      updatedAt: now,
    })
    .where(eq(tickets.id, ticketId))
    .returning();

  await history(
    ticketId,
    actor,
    'Atribuição',
    [t.supportGroup, t.assigneeName].filter(Boolean).join(' / ') || 'Sem atribuição',
    `${team?.name || 'Sem equipa'}${assignee ? ` / ${assignee.fullName}` : ' (fila da equipa)'} — ${how === 'manual' ? 'encaminhamento manual' : `automático por ${how}`}`
  );
  if (status !== t.status) await history(ticketId, actor, 'Estado', t.status, status);

  const recipients = assignee ? [assignee.id] : team ? (await teamTechnicians(team.id)).map((x) => x.id) : [];
  await notifyUsers(recipients, {
    eventType: t.priority === 'Crítica' ? 'Incidente crítico atribuído' : 'Ticket atribuído',
    title: `${t.ticketNumber} ${t.priority === 'Crítica' ? 'CRÍTICO ' : ''}atribuído${assignee ? ' a si' : ` à equipa ${team?.name}`}`,
    message: `${t.title} (prioridade ${t.priority})`,
    linkModule: 'service-desk',
    linkEntityId: t.ticketNumber,
  });
  return { ticket: updated, team, assignee, ruleId };
}

/** Step 5 — resolved tickets the requester did not confirm are closed after AUTO_CLOSE_HOURS. */
export async function autoCloseResolvedTickets() {
  const limit = new Date(Date.now() - AUTO_CLOSE_HOURS * 3600_000);
  const due = await db
    .select({ id: tickets.id, ticketNumber: tickets.ticketNumber })
    .from(tickets)
    .where(and(eq(tickets.status, 'Resolvido'), lt(tickets.resolvedAt, limit)))
    .limit(200);
  const now = new Date();
  for (const t of due) {
    await db.update(tickets).set({ status: 'Encerrado', closedAt: now, updatedAt: now }).where(eq(tickets.id, t.id));
    await history(t.id, { id: null, fullName: 'Sistema' }, 'Estado', 'Resolvido', `Encerrado automaticamente (sem resposta do colaborador em ${AUTO_CLOSE_HOURS}h)`);
  }
  return due.length;
}

/** Stage of a ticket in the 6-step lifecycle, with the timestamp of each step. */
export function lifecycleOf(t: Ticket) {
  return [
    { key: 'opened', label: 'Abertura', at: t.createdAt },
    { key: 'classified', label: 'Classificação', at: t.classifiedAt },
    { key: 'assigned', label: 'Atribuição', at: t.assignedAt },
    { key: 'investigating', label: 'Investigação', at: t.investigationStartedAt },
    { key: 'resolved', label: 'Resolução', at: t.resolvedAt },
    { key: 'closed', label: 'Encerramento', at: t.closedAt },
  ];
}
