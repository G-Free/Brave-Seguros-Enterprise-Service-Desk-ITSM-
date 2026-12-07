/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { alertOverdueActions, refreshAutomaticKris } from './routes/grc.ts';
import { and, eq, gte, inArray, isNull, notInArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  complianceObligations,
  contracts,
  slaEvents,
  slaPolicies,
  softwareLicenses,
  systemSettings,
  teams,
  ticketHistory,
  tickets,
} from '../db/schema.ts';
import { CLOSED_STATUSES, autoCloseResolvedTickets, routeTicket } from './incidentFlow.ts';
import { notifyModuleTeam, notifyUsers, resolveModuleRecipients } from './security.ts';

const SYSTEM = { id: null, fullName: 'Automação BRAVE' };
const ESCALATION_TIERS = ['Service Desk N1', 'Suporte Especializado N2', 'Engenharia & Sistemas N3'];

// ---------------------------------------------------------------------------
// SLA: pre-breach escalation (hierarchical) and breach escalation (functional)
export function slaProgress(t: { createdAt: Date; resolutionDueAt: Date | null }, now = Date.now()) {
  if (!t.resolutionDueAt) return null;
  const total = t.resolutionDueAt.getTime() - t.createdAt.getTime();
  if (total <= 0) return 100;
  return Math.round(((now - t.createdAt.getTime()) / total) * 1000) / 10;
}

export async function escalateSla(now = new Date()) {
  const open = await db
    .select()
    .from(tickets)
    .where(and(notInArray(tickets.status, CLOSED_STATUSES), eq(tickets.slaPaused, false), eq(tickets.isArchived, false)));
  const policies = await db.select({ id: slaPolicies.id, pct: slaPolicies.escalationPercent }).from(slaPolicies);
  const pctOf = new Map(policies.map((p) => [p.id, p.pct]));
  const managers = await resolveModuleRecipients('service-desk', 'admin');
  let warned = 0;
  let breached = 0;
  for (const t of open) {
    const pct = slaProgress(t, now.getTime());
    if (pct === null) continue;
    const threshold = (t.slaPolicyId && pctOf.get(t.slaPolicyId)) || 75;

    if (pct >= 100 && !t.slaBreachedAt) {
      breached++;
      await db.update(tickets).set({ slaBreachedAt: now, slaWarnedAt: t.slaWarnedAt ?? now }).where(eq(tickets.id, t.id));
      await db.insert(slaEvents).values({ ticketId: t.id, policyId: t.slaPolicyId, eventType: 'Incumprimento', targetAt: t.resolutionDueAt, breached: true, notes: 'Prazo de resolução ultrapassado' });
      await db.insert(ticketHistory).values({ ticketId: t.id, actorId: null, actorName: SYSTEM.fullName, field: 'SLA', oldValue: `${threshold}%`, newValue: 'Prazo de resolução ultrapassado' });
      // Functional escalation: N1 work that is still not under investigation moves to the next tier.
      const tier = ESCALATION_TIERS.indexOf(t.supportGroup);
      if (tier >= 0 && tier < ESCALATION_TIERS.length - 1 && !t.investigationStartedAt) {
        const [next] = await db.select().from(teams).where(eq(teams.name, ESCALATION_TIERS[tier + 1]));
        if (next) await routeTicket(t.id, SYSTEM, { teamId: next.id }).catch((e) => console.error('sla escalation route:', e));
      }
      await notifyUsers([...managers, t.assigneeId], {
        eventType: 'SLA incumprido',
        title: `${t.ticketNumber}: SLA incumprido`,
        message: `${t.title} (prioridade ${t.priority}) ultrapassou o prazo de resolução.`,
        linkModule: 'service-desk',
        linkEntityId: t.ticketNumber,
      });
    } else if (pct >= threshold && !t.slaWarnedAt) {
      warned++;
      await db.update(tickets).set({ slaWarnedAt: now }).where(eq(tickets.id, t.id));
      await db.insert(slaEvents).values({ ticketId: t.id, policyId: t.slaPolicyId, eventType: `Alerta ${threshold}%`, targetAt: t.resolutionDueAt, notes: `${pct}% do prazo consumido` });
      await db.insert(ticketHistory).values({ ticketId: t.id, actorId: null, actorName: SYSTEM.fullName, field: 'SLA', oldValue: '', newValue: `Escalonamento preventivo: ${pct}% do prazo consumido` });
      if (!t.assigneeId) await routeTicket(t.id, SYSTEM).catch((e) => console.error('sla pre-breach route:', e));
      await notifyUsers([t.assigneeId, ...managers], {
        eventType: 'SLA em risco',
        title: `${t.ticketNumber}: SLA em risco (${Math.round(pct)}%)`,
        message: `${t.title} — resolução até ${t.resolutionDueAt!.toISOString().slice(0, 16).replace('T', ' ')}.`,
        linkModule: 'service-desk',
        linkEntityId: t.ticketNumber,
      });
    }
  }
  return { warned, breached };
}

// ---------------------------------------------------------------------------
// Recurring incidents: tickets with the same service/category and similar titles
const STOP = new Set(['para', 'com', 'sem', 'não', 'nao', 'uma', 'por', 'que', 'dos', 'das', 'nos', 'nas', 'está', 'esta', 'erro', 'problema', 'falha', 'ao', 'de', 'do', 'da', 'no', 'na', 'em', 'os', 'as', 'um', 'e', 'o', 'a']);
const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
  );
const jaccard = (a: Set<string>, b: Set<string>) => {
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
};

export async function findRecurrence(days = 30, minCount = 3) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select({ id: tickets.id, ticketNumber: tickets.ticketNumber, title: tickets.title, category: tickets.category, serviceId: tickets.serviceId, priority: tickets.priority, status: tickets.status, createdAt: tickets.createdAt })
    .from(tickets)
    .where(and(eq(tickets.type, 'Incidente'), isNull(tickets.problemId), gte(tickets.createdAt, since), eq(tickets.isArchived, false)));
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = r.serviceId ? `svc:${r.serviceId}` : `cat:${r.category}`;
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  const clusters: Array<{ key: string; label: string; category: string; serviceId: number | null; tickets: typeof rows; keywords: string[] }> = [];
  for (const [k, list] of groups) {
    if (list.length < minCount) continue;
    const toks = list.map((r) => tokens(r.title));
    const used = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      if (used.has(i)) continue;
      const members = [i];
      for (let j = i + 1; j < list.length; j++) if (!used.has(j) && jaccard(toks[i], toks[j]) >= 0.34) members.push(j);
      if (members.length < minCount) continue;
      members.forEach((m) => used.add(m));
      const freq = new Map<string, number>();
      for (const m of members) for (const w of toks[m]) freq.set(w, (freq.get(w) || 0) + 1);
      const keywords = [...freq.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
      const ts = members.map((m) => list[m]).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      clusters.push({ key: `${k}|${keywords.join('-')}`, label: ts[ts.length - 1].title, category: ts[0].category, serviceId: ts[0].serviceId, tickets: ts, keywords });
    }
  }
  return clusters.sort((a, b) => b.tickets.length - a.tickets.length);
}

async function readSetting(key: string): Promise<Record<string, unknown>> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.settingKey, key));
  return (row?.settingValueJson as Record<string, unknown>) || {};
}
export async function writeSetting(key: string, value: Record<string, unknown>, category = 'Automação') {
  await db
    .insert(systemSettings)
    .values({ settingKey: key, category, settingValueJson: value, updatedBy: SYSTEM.fullName })
    .onConflictDoUpdate({ target: systemSettings.settingKey, set: { settingValueJson: value, updatedAt: new Date() } });
}

async function notifyRecurrence() {
  const clusters = await findRecurrence();
  const seen = ((await readSetting('recurrence_notified')).keys as string[]) || [];
  const fresh = clusters.filter((c) => !seen.includes(`${c.key}|${c.tickets.length}`));
  for (const c of fresh) {
    await notifyModuleTeam('problem-management', {
      eventType: 'Incidentes recorrentes',
      title: `${c.tickets.length} incidentes semelhantes em 30 dias`,
      message: `"${c.label}" (${c.category}). Avalie abrir um registo de problema.`,
      linkModule: 'problem-management',
      linkEntityId: c.tickets[0].ticketNumber,
    });
  }
  if (fresh.length) await writeSetting('recurrence_notified', { keys: [...seen, ...fresh.map((c) => `${c.key}|${c.tickets.length}`)].slice(-300) });
  return fresh.length;
}

// ---------------------------------------------------------------------------
// Renewal and due-date alerts (contracts, licences, obligations)
const daysUntil = (d: string) => (d ? Math.ceil((new Date(`${d}T00:00:00Z`).getTime() - Date.now()) / 86_400_000) : null);

async function renewalAlerts() {
  let count = 0;
  for (const c of await db.select().from(contracts).where(inArray(contracts.status, ['Vigente', 'A Vencer']))) {
    const left = daysUntil(c.endDate);
    if (left === null) continue;
    const next = left < 0 ? 'Expirado' : left <= c.alertDaysBefore ? 'A Vencer' : c.status;
    if (next !== c.status) {
      await db.update(contracts).set({ status: next }).where(eq(contracts.id, c.id));
      await notifyModuleTeam('contracts-vendors', {
        eventType: 'Renovação de contrato',
        title: `${c.contractCode} ${next === 'Expirado' ? 'expirou' : `expira em ${left} dias`}`,
        message: `${c.title} — termina a ${c.endDate}.`,
        linkModule: 'contracts-vendors',
        linkEntityId: c.contractCode,
      });
      count++;
    }
  }
  for (const l of await db.select().from(softwareLicenses).where(isNull(softwareLicenses.alertedAt))) {
    const left = daysUntil(l.endDate);
    if (left === null || l.status === 'Cancelada' || left > l.renewalAlertDays) continue;
    await db.update(softwareLicenses).set({ alertedAt: new Date(), status: left < 0 ? 'Expirada' : 'A expirar' }).where(eq(softwareLicenses.id, l.id));
    // Licences are managed in Activos & Configuração → Licenças; both teams are told.
    const recipients = [...new Set([...(await resolveModuleRecipients('asset-management')), ...(await resolveModuleRecipients('contracts-vendors'))])];
    await notifyUsers(recipients, {
      eventType: 'Renovação de licença',
      title: `${l.code} ${left < 0 ? 'expirada' : `expira em ${left} dias`}`,
      message: `${l.name} (${l.quantity} direitos) — fim a ${l.endDate}.`,
      linkModule: 'asset-management',
      linkEntityId: l.code,
    });
    count++;
  }
  for (const o of await db.select().from(complianceObligations).where(isNull(complianceObligations.alertedAt))) {
    const left = daysUntil(o.nextDueDate);
    if (left === null || ['Não aplicável', 'Cumprida'].includes(o.status) || left > 15) continue;
    await db.update(complianceObligations).set({ alertedAt: new Date(), status: left < 0 ? 'Em atraso' : o.status }).where(eq(complianceObligations.id, o.id));
    await notifyModuleTeam('risk-compliance', {
      eventType: 'Obrigação de conformidade',
      title: `${o.code} ${left < 0 ? 'em atraso' : `vence em ${left} dias`}`,
      message: `${o.title}${o.regulator ? ` (${o.regulator})` : ''} — prazo ${o.nextDueDate}.`,
      linkModule: 'risk-compliance',
      linkEntityId: o.code,
    });
    count++;
  }
  return count;
}

/** Runs every scheduled tick (pg_cron → poll endpoint). Each job is isolated so one failure doesn't stop the rest. */
export async function runHousekeeping() {
  const safe = async <T>(name: string, fn: () => Promise<T>): Promise<T | { error: string }> => {
    try {
      return await fn();
    } catch (e) {
      console.error(`housekeeping ${name}:`, e);
      return { error: String((e as Error).message || e) };
    }
  };
  return {
    sla: await safe('sla', () => escalateSla()),
    autoClosed: await safe('auto-close', () => autoCloseResolvedTickets()),
    recurrenceAlerts: await safe('recurrence', notifyRecurrence),
    renewalAlerts: await safe('renewals', renewalAlerts),
    grcKris: await safe('grc-kris', () => refreshAutomaticKris()),
    grcOverdueActions: await safe('grc-actions', alertOverdueActions),
  };
}
