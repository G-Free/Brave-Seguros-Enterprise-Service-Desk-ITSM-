/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { incidents, serviceRequests, ticketHistory, tickets } from '../db/schema.ts';
import { calculatePriorityMatrix, computeSlaDeadlines } from './security.ts';
import { nextSeq, nextYearCode } from './routes/shared.ts';

/**
 * The Service Desk ticket is the single entry point: every incident and service
 * request is linked to a ticket, so the Service Desk queue shows everything.
 */

type Actor = { id: number | null; fullName: string };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const SEVERITY_TO_MATRIX: Record<string, { impact: string; urgency: string }> = {
  Crítica: { impact: 'Alto', urgency: 'Alta' },
  Alta: { impact: 'Alto', urgency: 'Média' },
  Média: { impact: 'Médio', urgency: 'Média' },
  Baixa: { impact: 'Baixo', urgency: 'Baixa' },
};

export function matrixForSeverity(severity: string) {
  return SEVERITY_TO_MATRIX[severity] || SEVERITY_TO_MATRIX.Média;
}

/** Numbering and SLA use their own queries, so compute them before opening a transaction. */
export async function prepareTicket(impact = 'Médio', urgency = 'Média') {
  const priority = calculatePriorityMatrix(impact, urgency);
  const sla = await computeSlaDeadlines(priority);
  const total = (await nextSeq('tickets')) - 1;
  return { impact, urgency, priority, sla, ticketNumber: nextYearCode('TKT', total + 1) };
}
type Prepared = Awaited<ReturnType<typeof prepareTicket>>;

export async function createLinkedTicket(
  input: {
    type: 'Incidente' | 'Pedido';
    title: string;
    description: string;
    category: string;
    impact?: string;
    urgency?: string;
    requesterId: number | null;
    requesterName: string;
    departmentId: number | null;
    origin: string;
  },
  actor: Actor,
  tx?: Tx,
  prepared?: Prepared
) {
  if (tx && !prepared) throw new Error('prepareTicket() must run before the transaction');
  const p = prepared || (await prepareTicket(input.impact, input.urgency));
  const run = async (t: Tx | typeof db) => {
    const { impact, urgency, priority, sla, ticketNumber } = p;
    const [ticket] = await t
      .insert(tickets)
      .values({
        ticketNumber,
        type: input.type,
        title: input.title.slice(0, 300),
        description: input.description || input.title,
        requesterId: input.requesterId,
        requesterName: input.requesterName,
        departmentId: input.departmentId,
        category: input.category,
        subcategory: input.origin,
        impact,
        urgency,
        priority,
        status: 'Em análise',
        supportGroup: priority === 'Crítica' ? 'Engenharia & Sistemas N3' : 'Service Desk N1',
        slaPolicyId: sla.slaPolicyId,
        responseDueAt: sla.responseDueAt,
        resolutionDueAt: sla.resolutionDueAt,
        classifiedAt: new Date(),
        classifiedById: actor.id,
        channel: input.origin === 'Service Desk Externo' ? 'Integração' : 'Service Desk',
      })
      .returning();
    await t.insert(ticketHistory).values({
      ticketId: ticket.id,
      actorId: actor.id,
      actorName: actor.fullName,
      field: 'Criação',
      oldValue: '',
      newValue: `${ticketNumber} criado a partir de ${input.origin}`,
    });
    return ticket;
  };
  return tx ? run(tx) : run(db);
}

export async function addTicketHistory(ticketId: number, actor: Actor, field: string, oldValue: string, newValue: string, tx?: Tx) {
  await (tx || db).insert(ticketHistory).values({ ticketId, actorId: actor.id, actorName: actor.fullName, field, oldValue, newValue });
}

const CLOSED = ['Resolvido', 'Encerrado', 'Cancelado'];

/** Moves the linked ticket to Resolvido/Encerrado when the incident or request finishes. */
export async function syncTicketStatus(ticketId: number | null | undefined, target: 'Resolvido' | 'Encerrado', actor: Actor, reason: string) {
  if (!ticketId) return;
  const [t] = await db.select().from(tickets).where(eq(tickets.id, ticketId));
  if (!t || t.status === target || (target === 'Resolvido' && CLOSED.includes(t.status))) return;
  const now = new Date();
  await db
    .update(tickets)
    .set({
      status: target,
      resolvedAt: t.resolvedAt || now,
      closedAt: target === 'Encerrado' ? t.closedAt || now : t.closedAt,
      resolutionSummary: t.resolutionSummary || reason,
      updatedAt: now,
    })
    .where(eq(tickets.id, ticketId));
  await addTicketHistory(ticketId, actor, 'Estado', t.status, `${target} (${reason})`);
}

/** Incident and request linked to a ticket, for the ticket dossier. */
export async function linkedRecords(ticketId: number) {
  const [inc] = await db
    .select({ id: incidents.id, code: incidents.incidentCode, status: incidents.status, severity: incidents.severity, isMajor: incidents.isMajor })
    .from(incidents)
    .where(eq(incidents.ticketId, ticketId));
  const [req] = await db
    .select({ id: serviceRequests.id, code: serviceRequests.requestCode, approvalStatus: serviceRequests.approvalStatus, fulfillmentStatus: serviceRequests.fulfillmentStatus })
    .from(serviceRequests)
    .where(eq(serviceRequests.ticketId, ticketId));
  return { incident: inc || null, serviceRequest: req || null };
}
