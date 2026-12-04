import { Router } from 'express';
import { validate } from '../validation.ts';
import {
  calculatePriorityMatrix,
  canAccessTicket,
  computeSlaDeadlines,
  db,
  desc,
  eq,
  evaluateWorkflows,
  knowledgeArticles,
  nextYearCode,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  slaEvents,
  sql,
  ticketComments,
  ticketHistory,
  tickets,
  sendPage,
  ticketScopeWhere,
  and,
  nextSeq,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 4. MODULE 01 — SERVICE DESK / TICKETS
// ============================================================================

router.get('/tickets', requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const scope = ticketScopeWhere(user);
    await sendPage(req, res, tickets, desc(tickets.createdAt), scope ? and(eq(tickets.isArchived, false), scope) : eq(tickets.isArchived, false));
  } catch (err) {
    console.error('GET tickets error:', err);
    res.status(500).json({ error: 'Erro ao carregar tickets.' });
  }
});

router.post('/tickets', validate('POST /tickets'), requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const body = req.body;
    if (!body.title || !body.description || !body.category) {
      return res.status(400).json({ error: 'Título, descrição e categoria são obrigatórios.' });
    }

    const impact = body.impact || 'Médio';
    const urgency = body.urgency || 'Média';
    const priority = calculatePriorityMatrix(impact, urgency);
    const sla = await computeSlaDeadlines(priority);

    const total = (await nextSeq('tickets')) - 1; // concurrency-safe numbering
    const ticketNumber = nextYearCode('TKT', total + 1);

    const created = await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(tickets)
        .values({
          ticketNumber,
          type: body.type || 'Incidente',
          title: body.title.trim(),
          description: body.description.trim(),
          requesterId: user.id,
          requesterName: body.requesterName || user.fullName,
          departmentId: body.departmentId ? Number(body.departmentId) : user.departmentId,
          category: body.category,
          subcategory: body.subcategory || 'Geral',
          serviceId: body.serviceId ? Number(body.serviceId) : null,
          assetId: body.assetId ? Number(body.assetId) : null,
          impact,
          urgency,
          priority,
          status: body.assigneeId ? 'Atribuído' : 'Novo',
          assigneeId: body.assigneeId ? Number(body.assigneeId) : null,
          assigneeName: body.assigneeName || '',
          teamId: body.teamId ? Number(body.teamId) : null,
          supportGroup: body.supportGroup || (priority === 'Crítica' ? 'Engenharia & Sistemas N3' : 'Service Desk N1'),
          slaPolicyId: sla.slaPolicyId,
          responseDueAt: sla.responseDueAt,
          resolutionDueAt: sla.resolutionDueAt,
          relatedTicketId: body.relatedTicketId ? Number(body.relatedTicketId) : null,
        })
        .returning();

      await tx.insert(ticketHistory).values({
        ticketId: inserted.id,
        actorId: user.id,
        actorName: user.fullName,
        field: 'Criação',
        oldValue: '',
        newValue: `${inserted.ticketNumber} criado com prioridade ${priority}`,
      });

      return inserted;
    });

    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'CREATE',
      entityType: 'Ticket',
      entityId: created.ticketNumber,
      newValue: { title: created.title, priority: created.priority },
    });

    await evaluateWorkflows({
      triggerEntity: 'Ticket',
      entityRef: created.ticketNumber,
      context: { priority: created.priority, status: created.status },
      notifyUserId: user.id,
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('POST ticket error:', err);
    res.status(500).json({ error: 'Erro ao criar ticket.' });
  }
});

router.get('/tickets/:id/dossier', requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const [ticket] = await db.select().from(tickets).where(eq(tickets.id, id));
    if (!ticket || !canAccessTicket(req.authUser!, ticket)) return res.status(404).json({ error: 'Ticket não encontrado.' });

    const [allComments, history, slaEv, kbSuggestions] = await Promise.all([
      db.select().from(ticketComments).where(eq(ticketComments.ticketId, id)).orderBy(desc(ticketComments.createdAt)),
      db.select().from(ticketHistory).where(eq(ticketHistory.ticketId, id)).orderBy(desc(ticketHistory.createdAt)),
      db.select().from(slaEvents).where(eq(slaEvents.ticketId, id)).orderBy(desc(slaEvents.triggeredAt)),
      db.select().from(knowledgeArticles).where(eq(knowledgeArticles.editorialStatus, 'Publicado')),
    ]);

    const matchedKb = kbSuggestions
      .filter((k) => k.category === ticket.category || k.tags.toLowerCase().includes(ticket.subcategory.toLowerCase()))
      .slice(0, 3);

    const canSeeInternal = req.authUser!.dataScope !== 'own' || ticket.assigneeId === req.authUser!.id;
    const comments = canSeeInternal ? allComments : allComments.filter((c) => !c.isInternal);
    res.json({ ticket, comments, history, slaEvents: slaEv, suggestedArticles: matchedKb });
  } catch (err) {
    console.error('Ticket dossier error:', err);
    res.status(500).json({ error: 'Erro ao carregar dossiê 360º do ticket.' });
  }
});

router.patch('/tickets/:id', validate('PATCH /tickets/:id'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db.select().from(tickets).where(eq(tickets.id, id));
    if (!existing || !canAccessTicket(req.authUser!, existing)) return res.status(404).json({ error: 'Ticket não encontrado.' });

    const user = req.authUser!;
    const body = req.body;
    const nextImpact = body.impact ?? existing.impact;
    const nextUrgency = body.urgency ?? existing.urgency;
    const nextPriority =
      body.impact || body.urgency ? calculatePriorityMatrix(nextImpact, nextUrgency) : body.priority ?? existing.priority;
    const nextStatus = body.status ?? existing.status;

    const updates: Record<string, unknown> = {
      title: body.title ?? existing.title,
      description: body.description ?? existing.description,
      impact: nextImpact,
      urgency: nextUrgency,
      priority: nextPriority,
      status: nextStatus,
      assigneeId: body.assigneeId !== undefined ? (body.assigneeId ? Number(body.assigneeId) : null) : existing.assigneeId,
      assigneeName: body.assigneeName !== undefined ? body.assigneeName : existing.assigneeName,
      supportGroup: body.supportGroup ?? existing.supportGroup,
      rootCause: body.rootCause ?? existing.rootCause,
      resolutionSummary: body.resolutionSummary ?? existing.resolutionSummary,
      satisfactionScore: body.satisfactionScore ?? existing.satisfactionScore,
      slaPaused: body.slaPaused ?? (nextStatus.startsWith('Pendente') ? true : false),
      duplicateOfId: body.duplicateOfId ?? existing.duplicateOfId,
      updatedAt: new Date(),
    };

    if (!existing.firstRespondedAt && ['Em análise', 'Em progresso', 'Resolvido'].includes(nextStatus)) {
      updates.firstRespondedAt = new Date();
    }
    if (nextStatus === 'Resolvido' && !existing.resolvedAt) {
      updates.resolvedAt = new Date();
    }
    if (nextStatus === 'Encerrado' && !existing.closedAt) {
      updates.closedAt = new Date();
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(tickets).set(updates).where(eq(tickets.id, id)).returning();
      if (nextStatus !== existing.status) {
        await tx.insert(ticketHistory).values({
          ticketId: id,
          actorId: user.id,
          actorName: user.fullName,
          field: 'Estado',
          oldValue: existing.status,
          newValue: nextStatus,
        });
      }
      if (updates.assigneeName !== existing.assigneeName) {
        await tx.insert(ticketHistory).values({
          ticketId: id,
          actorId: user.id,
          actorName: user.fullName,
          field: 'Técnico Responsável',
          oldValue: existing.assigneeName || 'Não atribuído',
          newValue: String(updates.assigneeName || 'Não atribuído'),
        });
      }
      return row;
    });

    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'UPDATE',
      entityType: 'Ticket',
      entityId: existing.ticketNumber,
      oldValue: { status: existing.status, priority: existing.priority },
      newValue: { status: updated.status, priority: updated.priority },
    });

    await evaluateWorkflows({
      triggerEntity: 'Ticket',
      entityRef: updated.ticketNumber,
      context: { priority: updated.priority, status: updated.status },
      notifyUserId: user.id,
    });

    res.json(updated);
  } catch (err) {
    console.error('PATCH ticket error:', err);
    res.status(500).json({ error: 'Erro ao actualizar ticket.' });
  }
});

router.post('/tickets/:id/comments', validate('POST /tickets/:id/comments'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const { body, isInternal, attachmentName, attachmentSize } = req.body;
    if (!body || !String(body).trim()) {
      return res.status(400).json({ error: 'Escreva uma mensagem ou nota.' });
    }
    const user = req.authUser!;
    const [tkt] = await db.select().from(tickets).where(eq(tickets.id, id));
    if (!tkt || !canAccessTicket(user, tkt)) return res.status(404).json({ error: 'Ticket não encontrado.' });
    const [comment] = await db
      .insert(ticketComments)
      .values({
        ticketId: id,
        authorId: user.id,
        authorName: user.fullName,
        body: String(body).trim().slice(0, 10000),
        isInternal: user.dataScope === 'own' && tkt.assigneeId !== user.id ? false : Boolean(isInternal),
        attachmentName: attachmentName || null,
        attachmentSize: attachmentSize || null,
      })
      .returning();

    res.status(201).json(comment);
  } catch (err) {
    console.error('Ticket comment error:', err);
    res.status(500).json({ error: 'Erro ao adicionar comentário.' });
  }
});

router.delete('/tickets/:id', requireAuth, requirePermission('service-desk', 'delete'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const user = req.authUser!;
    const [toArchive] = await db.select().from(tickets).where(eq(tickets.id, id));
    if (!toArchive || !canAccessTicket(user, toArchive)) return res.status(404).json({ error: 'Ticket não encontrado.' });
    // Controlled archival rather than physical delete for audit retention
    const [archived] = await db
      .update(tickets)
      .set({ isArchived: true, updatedAt: new Date() })
      .where(eq(tickets.id, id))
      .returning();
    if (!archived) return res.status(404).json({ error: 'Ticket não encontrado.' });

    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'ARCHIVE',
      entityType: 'Ticket',
      entityId: archived.ticketNumber,
    });

    res.json({ ok: true, archived });
  } catch (err) {
    console.error('Archive ticket error:', err);
    res.status(500).json({ error: 'Erro ao arquivar ticket.' });
  }
});
