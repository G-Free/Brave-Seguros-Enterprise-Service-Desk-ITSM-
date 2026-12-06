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
import {
  changes,
  db,
  desc,
  eq,
  evaluateWorkflows,
  hasPermission,
  incidents,
  parseId,
  problems,
  recordAuditLog,
  requireAuth,
  requirePermission,
  sql,
  sendPage,
  nextSeq,
  tickets,
  canAccessTicket,
} from './shared.ts';
import { addTicketHistory, createLinkedTicket, matrixForSeverity, prepareTicket, syncTicketStatus } from '../ticketLinks.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 5. MODULE 02 — INCIDENTS & MAJOR INCIDENT WAR ROOM
// ============================================================================

router.get('/incidents', requireAuth, requirePermission('incident-management', 'view'), async (req, res) => {
  await sendPage(req, res, incidents, desc(incidents.createdAt));
});

export type IncidentInput = {
  title: string;
  description: string;
  severity?: string;
  isMajor?: boolean;
  serviceId?: number | null;
  impactAnalysis?: string;
  commanderName?: string;
  teamsInvolved?: string;
  commPlan?: string;
  recoveryPlan?: string;
};

/**
 * Creates an incident always linked to a Service Desk ticket: the given ticket
 * (escalation) or a new one, so the Service Desk queue remains the single entry point.
 */
export async function createIncident(body: IncidentInput, user: Pick<AuthRequest["authUser"] & {}, "id" | "fullName" | "departmentId">, ticketId: number | null, origin: string) {
  const total = (await nextSeq('incidents')) - 1; // concurrency-safe numbering
  const incidentCode = `INC-${new Date().getFullYear()}-${String(total + 15).padStart(3, '0')}`;
  const isMajor = Boolean(body.isMajor);
  const severity = body.severity || 'Alta';
  const actor = { id: user.id, fullName: user.fullName };
  const m = matrixForSeverity(severity);
  const prepared = ticketId ? undefined : await prepareTicket(m.impact, m.urgency);
  return db.transaction(async (tx) => {
    let linkedTicketId = ticketId;
    let ticketNumber = '';
    if (!linkedTicketId) {
      const t = await createLinkedTicket(
        {
          type: 'Incidente',
          title: body.title,
          description: body.description,
          category: 'Incidente',
          impact: m.impact,
          urgency: m.urgency,
          requesterId: user.id,
          requesterName: user.fullName,
          departmentId: user.departmentId,
          origin,
        },
        actor,
        tx,
        prepared
      );
      linkedTicketId = t.id;
      ticketNumber = t.ticketNumber;
    }
    const [created] = await tx
      .insert(incidents)
      .values({
        incidentCode,
        ticketId: linkedTicketId,
        title: body.title,
        description: body.description,
        serviceId: body.serviceId ? Number(body.serviceId) : null,
        severity,
        impactAnalysis: body.impactAnalysis || '',
        isMajor,
        warRoomCode: isMajor ? `WAR-${new Date().getFullYear()}-${String(total + 15).padStart(3, '0')}` : '',
        commanderName: body.commanderName || user.fullName,
        teamsInvolved: body.teamsInvolved || 'Service Desk N1, Engenharia N3',
        timelineJson: [
          {
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
            author: user.fullName,
            entry: isMajor ? 'Sala de coordenação Major Incident iniciada.' : 'Incidente registado.',
          },
        ],
        commPlan: body.commPlan || 'Actualizações periódicas às unidades afectadas.',
        status: 'Em Curso',
        recoveryPlan: body.recoveryPlan || '',
      })
      .returning();
    await addTicketHistory(linkedTicketId!, actor, 'Incidente', '', `${created.incidentCode}${isMajor ? ' (Major Incident)' : ''} ligado ao ticket`, tx);
    return { incident: created, ticketNumber };
  });
}

router.post('/incidents', validate('POST /incidents'), requireAuth, requirePermission('incident-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.title || !body.description) {
      return res.status(400).json({ error: 'Título e descrição do incidente são obrigatórios.' });
    }
    const user = req.authUser!;
    let ticketId: number | null = body.ticketId ? Number(body.ticketId) : null;
    if (ticketId) {
      const [t] = await db.select().from(tickets).where(eq(tickets.id, ticketId));
      if (!t || !canAccessTicket(user, t)) return res.status(400).json({ error: 'Ticket inexistente.' });
      const [already] = await db.select({ code: incidents.incidentCode }).from(incidents).where(eq(incidents.ticketId, ticketId));
      if (already) return res.status(409).json({ error: `O ticket já está ligado ao incidente ${already.code}.` });
    }
    const { incident: created, ticketNumber } = await createIncident(body, user, ticketId, 'Incident Management');

    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'CREATE',
      entityType: 'Incident',
      entityId: created.incidentCode,
      newValue: { severity: created.severity, isMajor: created.isMajor, ticketId: created.ticketId },
    });

    res.status(201).json({ ...created, ticketNumber: ticketNumber || undefined });
  } catch (err) {
    console.error('POST incident error:', err);
    res.status(500).json({ error: 'Erro ao registar incidente.' });
  }
});

/** Escalate a Service Desk ticket to an incident (optionally a Major Incident with War Room). */
router.post('/tickets/:id/escalate-incident', validate('POST /tickets/:id/escalate-incident'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    if (user.roleCode !== 'super_admin' && !hasPermission(user.permissions, 'incident-management', 'create')) {
      return res.status(403).json({ error: 'Sem permissão para registar incidentes.' });
    }
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [t] = await db.select().from(tickets).where(eq(tickets.id, id));
    if (!t || !canAccessTicket(user, t)) return res.status(404).json({ error: 'Ticket não encontrado.' });
    if (['Resolvido', 'Encerrado', 'Cancelado'].includes(t.status)) return res.status(409).json({ error: 'O ticket já está fechado.' });
    const [already] = await db.select({ code: incidents.incidentCode }).from(incidents).where(eq(incidents.ticketId, id));
    if (already) return res.status(409).json({ error: `Já escalado para ${already.code}.` });
    const severity = req.body.severity || (t.priority === 'Crítica' ? 'Crítica' : t.priority === 'Alta' ? 'Alta' : 'Média');
    const { incident } = await createIncident(
      {
        title: t.title,
        description: t.description,
        severity,
        isMajor: Boolean(req.body.isMajor),
        serviceId: t.serviceId,
        impactAnalysis: req.body.impactAnalysis || '',
      },
      user,
      id,
      'Service Desk'
    );
    await db.update(tickets).set({ type: 'Incidente', status: t.status === 'Novo' ? 'Em progresso' : t.status, updatedAt: new Date() }).where(eq(tickets.id, id));
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'ESCALATE',
      entityType: 'Ticket',
      entityId: t.ticketNumber,
      newValue: { incident: incident.incidentCode, isMajor: incident.isMajor },
    });
    res.status(201).json(incident);
  } catch (err) {
    console.error('Escalate ticket error:', err);
    res.status(500).json({ error: 'Erro ao escalar o ticket.' });
  }
});

router.patch('/incidents/:id', validate('PATCH /incidents/:id'), requireAuth, requirePermission('incident-management', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(incidents).where(eq(incidents.id, id));
    if (!existing) return res.status(404).json({ error: 'Incidente não encontrado.' });

    const body = req.body;
    const timeline = Array.isArray(existing.timelineJson) ? [...existing.timelineJson] : [];
    if (body.timelineEntry) {
      timeline.push({
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        author: req.authUser!.fullName,
        entry: String(body.timelineEntry),
      });
    }

    const nextStatus = body.status ?? existing.status;
    const [updated] = await db
      .update(incidents)
      .set({
        status: nextStatus,
        severity: body.severity ?? existing.severity,
        isMajor: body.isMajor ?? existing.isMajor,
        warRoomCode: body.isMajor && !existing.warRoomCode ? `WAR-${existing.incidentCode}` : existing.warRoomCode,
        recoveryPlan: body.recoveryPlan ?? existing.recoveryPlan,
        knownError: body.knownError ?? existing.knownError,
        commPlan: body.commPlan ?? existing.commPlan,
        postIncidentReport: body.postIncidentReport ?? existing.postIncidentReport,
        timelineJson: timeline,
        resolvedAt: nextStatus === 'Resolvido' && !existing.resolvedAt ? new Date() : existing.resolvedAt,
      })
      .where(eq(incidents.id, id))
      .returning();

    if (updated.status !== existing.status && ['Resolvido', 'Encerrado'].includes(updated.status)) {
      await syncTicketStatus(updated.ticketId, updated.status as 'Resolvido' | 'Encerrado', { id: req.authUser!.id, fullName: req.authUser!.fullName }, `incidente ${existing.incidentCode} ${updated.status.toLowerCase()}`);
    }

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'UPDATE',
      entityType: 'Incident',
      entityId: existing.incidentCode,
      oldValue: { status: existing.status },
      newValue: { status: updated.status },
    });

    res.json(updated);
  } catch (err) {
    console.error('PATCH incident error:', err);
    res.status(500).json({ error: 'Erro ao actualizar incidente.' });
  }
});

// ============================================================================
// 6. MODULE 03 — PROBLEM MANAGEMENT (5 Whys & Ishikawa)
// ============================================================================

router.get('/problems', requireAuth, requirePermission('problem-management', 'view'), async (req, res) => {
  await sendPage(req, res, problems, desc(problems.createdAt));
});

router.post('/problems', validate('POST /problems'), requireAuth, requirePermission('problem-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.title || !body.description) return res.status(400).json({ error: 'Título e descrição obrigatórios.' });
    const total = (await nextSeq('problems')) - 1; // concurrency-safe numbering
    const problemCode = `PRB-${new Date().getFullYear()}-${String(total + 1).padStart(3, '0')}`;

    const [created] = await db
      .insert(problems)
      .values({
        problemCode,
        title: body.title,
        description: body.description,
        status: body.status || 'Em Análise',
        priority: body.priority || 'Alta',
        category: body.category || 'Sistemas e aplicações',
        serviceId: body.serviceId ? Number(body.serviceId) : null,
        ownerName: body.ownerName || req.authUser!.fullName,
        linkedIncidentIds: body.linkedIncidentIds || [],
        fiveWhysJson: body.fiveWhysJson || ['1. Porquê? '],
        ishikawaJson: body.ishikawaJson || { Método: [], Máquina: [], Meio: [], Medida: [] },
        rootCause: body.rootCause || '',
        knownErrorCode: body.knownErrorCode || '',
        workaround: body.workaround || '',
        remediationPlan: body.remediationPlan || '',
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Problem',
      entityId: created.problemCode,
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('POST problem error:', err);
    res.status(500).json({ error: 'Erro ao criar problema.' });
  }
});

router.patch('/problems/:id', validate('PATCH /problems/:id'), requireAuth, requirePermission('problem-management', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(problems).where(eq(problems.id, id));
    if (!existing) return res.status(404).json({ error: 'Problema não encontrado.' });

    const body = req.body;
    const [updated] = await db
      .update(problems)
      .set({
        status: body.status ?? existing.status,
        rootCause: body.rootCause ?? existing.rootCause,
        knownErrorCode: body.knownErrorCode ?? existing.knownErrorCode,
        workaround: body.workaround ?? existing.workaround,
        remediationPlan: body.remediationPlan ?? existing.remediationPlan,
        effectivenessRating: body.effectivenessRating ?? existing.effectivenessRating,
        fiveWhysJson: body.fiveWhysJson ?? existing.fiveWhysJson,
        ishikawaJson: body.ishikawaJson ?? existing.ishikawaJson,
        updatedAt: new Date(),
      })
      .where(eq(problems.id, id))
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'UPDATE',
      entityType: 'Problem',
      entityId: existing.problemCode,
    });

    res.json(updated);
  } catch (err) {
    console.error('PATCH problem error:', err);
    res.status(500).json({ error: 'Erro ao actualizar problema.' });
  }
});

// ============================================================================
// 7. MODULE 04 — CHANGE MANAGEMENT & CAB
// ============================================================================

router.get('/changes', requireAuth, requirePermission('change-management', 'view'), async (req, res) => {
  await sendPage(req, res, changes, desc(changes.createdAt));
});

router.post('/changes', validate('POST /changes'), requireAuth, requirePermission('change-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.title || !body.implementationPlan || !body.rollbackPlan) {
      return res.status(400).json({ error: 'Título, plano de implementação e plano de rollback são obrigatórios.' });
    }
    const total = (await nextSeq('changes')) - 1; // concurrency-safe numbering
    const rfcCode = `RFC-${new Date().getFullYear()}-${String(total + 21).padStart(3, '0')}`;

    const existingChanges = await db.select().from(changes);
    const conflictDetected = existingChanges.some(
      (c) => c.maintenanceWindow === body.maintenanceWindow && c.status !== 'Concluída' && c.status !== 'Rejeitada'
    );

    const isStandard = body.changeType === 'Standard';
    const [created] = await db
      .insert(changes)
      .values({
        rfcCode,
        title: body.title,
        description: body.description || '',
        changeType: body.changeType || 'Normal',
        riskLevel: body.riskLevel || 'Médio',
        impactAnalysis: body.impactAnalysis || '',
        implementationPlan: body.implementationPlan,
        rollbackPlan: body.rollbackPlan,
        technicalApproval: isStandard ? 'Aprovada' : 'Pendente',
        businessApproval: isStandard ? 'Aprovada' : 'Pendente',
        cabStatus: isStandard ? 'Pré-aprovada (Standard)' : 'Aguarda CAB',
        cabMembers: body.cabMembers || 'Comité CAB BRAVE',
        scheduledStart: body.scheduledStart || '2026-12-12 02:00',
        scheduledEnd: body.scheduledEnd || '2026-12-12 04:00',
        maintenanceWindow: body.maintenanceWindow || 'Fim-de-semana (02:00–04:00 WAT)',
        conflictDetected,
        status: isStandard ? 'Agendada' : 'Avaliação',
        requesterName: req.authUser!.fullName,
        serviceId: body.serviceId ? Number(body.serviceId) : null,
      })
      .returning();

    await evaluateWorkflows({
      triggerEntity: 'Mudança',
      entityRef: created.rfcCode,
      context: { riskLevel: created.riskLevel },
      notifyUserId: req.authUser!.id,
    });

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Change',
      entityId: created.rfcCode,
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('POST change error:', err);
    res.status(500).json({ error: 'Erro ao submeter RFC.' });
  }
});

router.patch('/changes/:id', validate('PATCH /changes/:id'), requireAuth, requirePermission('change-management', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(changes).where(eq(changes.id, id));
    if (!existing) return res.status(404).json({ error: 'Mudança não encontrada.' });

    const body = req.body;
    const approving =
      body.technicalApproval !== undefined || body.businessApproval !== undefined || body.cabStatus !== undefined;
    if (approving && !hasPermission(req.authUser!.permissions, 'change-management', 'approve')) {
      return res.status(403).json({ error: 'O seu perfil não tem permissão para aprovar mudanças.' });
    }

    const nextTech = body.technicalApproval ?? existing.technicalApproval;
    const nextBiz = body.businessApproval ?? existing.businessApproval;
    let nextStatus = body.status ?? existing.status;

    if (nextTech === 'Aprovada' && nextBiz === 'Aprovada' && existing.status === 'Avaliação' && !body.status) {
      nextStatus = 'Aprovada';
    }
    if (['Concluída', 'Falhada'].includes(existing.status) && body.status && body.status !== existing.status) {
      return res.status(409).json({ error: 'A mudança já está fechada.' });
    }
    if (['Agendada', 'Em Execução'].includes(body.status)) {
      if (nextTech !== 'Aprovada' || nextBiz !== 'Aprovada') return res.status(409).json({ error: 'A mudança precisa das aprovações técnica e de negócio antes de ser agendada ou executada.' });
      if (!existing.rollbackPlan?.trim()) return res.status(409).json({ error: 'Registe o plano de reversão antes de agendar ou executar.' });
      if (existing.changeType !== 'Emergency' && !existing.testPlan?.trim()) return res.status(409).json({ error: 'Registe o plano de testes antes de agendar ou executar.' });
    }
    if (body.status === 'Concluída' && (existing.changeType !== 'Emergency' && existing.testStatus !== 'Aprovado em testes')) {
      return res.status(409).json({ error: 'Feche a mudança em "Testes & fecho": é preciso o resultado dos testes e da implementação.' });
    }

    const [updated] = await db
      .update(changes)
      .set({
        technicalApproval: nextTech,
        businessApproval: nextBiz,
        cabStatus: body.cabStatus ?? existing.cabStatus,
        status: nextStatus,
        executionNotes: body.executionNotes ?? existing.executionNotes,
        postValidation: body.postValidation ?? existing.postValidation,
      })
      .where(eq(changes.id, id))
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: approving ? 'APPROVE' : 'UPDATE',
      entityType: 'Change',
      entityId: existing.rfcCode,
      oldValue: { status: existing.status },
      newValue: { status: updated.status },
    });

    res.json(updated);
  } catch (err) {
    console.error('PATCH change error:', err);
    res.status(500).json({ error: 'Erro ao actualizar mudança.' });
  }
});
