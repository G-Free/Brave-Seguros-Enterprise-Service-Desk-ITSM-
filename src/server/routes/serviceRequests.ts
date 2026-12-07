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
  db,
  departments,
  desc,
  eq,
  hasPermission,
  nextYearCode,
  notifications,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  serviceRequests,
  sql,
  users,
  sendMailViaGateway,
  sendPage,
  nextSeq,
  notifyModuleTeam,
  tickets,
  canAccessTicket,
  serviceCatalog,
  slaPolicies,
} from './shared.ts';
import { addTicketHistory, createLinkedTicket, syncTicketStatus } from '../ticketLinks.ts';
import type { AuthRequest } from './shared.ts';
import { and, inArray } from 'drizzle-orm';
import { requestTasks } from '../../db/schema.ts';
import { initFulfilment } from './delivery.ts';

export const router = Router();

// ============================================================================
// 8. MODULE 05 — SERVICE REQUESTS
// ============================================================================

router.get('/service-requests', requireAuth, requirePermission('service-requests', 'view'), async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const where =
    user.dataScope === 'own'
      ? eq(serviceRequests.requesterId, user.id)
      : user.dataScope === 'department' && user.departmentId
      ? eq(serviceRequests.departmentId, user.departmentId)
      : user.dataScope === 'department'
      ? eq(serviceRequests.requesterId, user.id)
      : undefined;
  await sendPage(req, res, serviceRequests, desc(serviceRequests.createdAt), where);
});

/** Published catalogue for the request form: services and the requests each one offers. */
router.get('/service-requests/catalog', requireAuth, requirePermission('service-requests', 'create'), async (_req, res) => {
  const rows = await db
    .select({
      id: serviceCatalog.id,
      code: serviceCatalog.code,
      name: serviceCatalog.name,
      category: serviceCatalog.category,
      description: serviceCatalog.description,
      approvalRequired: serviceCatalog.approvalRequired,
      estimatedCost: serviceCatalog.estimatedCost,
      requestOfferings: serviceCatalog.requestOfferingsJson,
      fulfillmentTasks: serviceCatalog.fulfillmentTasksJson,
      slaName: slaPolicies.name,
      slaResolutionMinutes: slaPolicies.resolutionMinutes,
    })
    .from(serviceCatalog)
    .leftJoin(slaPolicies, eq(serviceCatalog.slaPolicyId, slaPolicies.id))
    .where(eq(serviceCatalog.publicationStatus, 'Publicado'))
    .orderBy(serviceCatalog.category, serviceCatalog.name);
  res.json(rows.map((r) => ({ ...r, fulfillmentTasks: r.fulfillmentTasks.length })));
});

router.post('/service-requests', validate('POST /service-requests'), requireAuth, requirePermission('service-requests', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const user = req.authUser!;
    // A catalogue item fixes what can be asked: one of its offerings, or the service itself.
    if (body.catalogItemId) {
      const [item] = await db.select().from(serviceCatalog).where(eq(serviceCatalog.id, Number(body.catalogItemId)));
      if (!item || item.publicationStatus !== 'Publicado') return res.status(400).json({ error: 'Serviço inexistente ou não publicado no catálogo.' });
      const offerings = item.requestOfferingsJson || [];
      if (offerings.length) {
        if (!offerings.includes(String(body.requestType || ''))) return res.status(400).json({ error: `Escolha um dos pedidos disponíveis para ${item.name}.` });
      } else body.requestType = item.name;
    }
    if (!body.requestType) return res.status(400).json({ error: 'Tipo de pedido é obrigatório.' });

    const total = (await nextSeq('service_requests')) - 1; // concurrency-safe numbering
    const requestCode = nextYearCode('REQ', total + 103);

    const targetDeptId = body.targetDepartmentId ? Number(body.targetDepartmentId) : user.departmentId;
    const targetUserId = body.targetUserId ? Number(body.targetUserId) : null;
    let targetUserName = '';
    let targetDeptName = '';

    if (targetUserId) {
      const [tu] = await db.select().from(users).where(eq(users.id, targetUserId));
      if (tu) targetUserName = tu.fullName;
    }
    if (targetDeptId) {
      const [td] = await db.select().from(departments).where(eq(departments.id, targetDeptId));
      if (td) targetDeptName = td.name;
    }

    const enrichedFormData: Record<string, string> = {
      ...(body.formDataJson || {}),
      'Origem do Pedido': 'Portal Corporativo',
      ...(body.priority ? { Prioridade: String(body.priority) } : {}),
      ...(targetUserName ? { 'Destinatário (Utilizador)': targetUserName } : {}),
      ...(targetDeptName ? { 'Área / Departamento Destino': targetDeptName } : {}),
    };

    const linkedTicket = await createLinkedTicket(
      {
        type: 'Pedido',
        title: body.requestType,
        description: Object.entries(enrichedFormData).map(([k, v]) => `${k}: ${v}`).join('\n'),
        category: 'Pedido de Serviço',
        requesterId: user.id,
        requesterName: user.fullName,
        departmentId: user.departmentId,
        origin: 'Pedidos de Serviço',
      },
      { id: user.id, fullName: user.fullName }
    );

    const [created] = await db
      .insert(serviceRequests)
      .values({
        requestCode,
        ticketId: linkedTicket.id,
        catalogItemId: body.catalogItemId ? Number(body.catalogItemId) : null,
        requesterId: user.id,
        requesterName: user.fullName,
        departmentId: targetDeptId,
        requestType: body.requestType,
        formDataJson: enrichedFormData,
        approvalStatus: 'Pendente',
        fulfillmentStatus: 'Em Fila',
        workflowStage: targetUserName
          ? `Encaminhado para ${targetUserName}`
          : targetDeptName
          ? `Aprovação · ${targetDeptName}`
          : 'Aprovação do Responsável',
      })
      .returning();

    if (targetUserId) {
      await db.insert(notifications).values({
        userId: targetUserId,
        channel: 'In-App',
        eventType: 'Novo Pedido Submetido',
        title: `Pedido ${created.requestCode} atribuído a si`,
        message: `${user.fullName} submeteu "${created.requestType}" para a sua análise.`,
        linkModule: 'service-requests',
        linkEntityId: created.requestCode,
        isRead: false,
      });
    }

    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'CREATE',
      entityType: 'ServiceRequest',
      entityId: created.requestCode,
    });

    await addTicketHistory(linkedTicket.id, { id: user.id, fullName: user.fullName }, 'Pedido de serviço', '', `${created.requestCode} ligado ao ticket`);
    await initFulfilment(created, body.estimatedCost !== undefined && body.estimatedCost !== '' ? Number(body.estimatedCost) : null);
    const [fresh] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, created.id));
    res.status(201).json({ ...fresh, ticketNumber: linkedTicket.ticketNumber });
  } catch (err) {
    console.error('POST service request error:', err);
    res.status(500).json({ error: 'Erro ao submeter pedido de serviço.' });
  }
});

router.post('/service-requests/:id/forward', validate('POST /service-requests/:id/forward'), requireAuth, requirePermission('service-requests', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });

    const [existing] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, id));
    if (!existing) return res.status(404).json({ error: 'Pedido não encontrado.' });

    const { targetUserId, targetDepartmentId, note, notifyByEmail } = req.body as {
      targetUserId?: number | string | null;
      targetDepartmentId?: number | string | null;
      note?: string;
      notifyByEmail?: boolean;
    };

    if (!targetUserId && !targetDepartmentId) {
      return res.status(400).json({ error: 'Seleccione pelo menos um utilizador ou uma área/departamento de destino.' });
    }

    const parsedUserId = targetUserId ? Number(targetUserId) : null;
    const parsedDeptId = targetDepartmentId ? Number(targetDepartmentId) : existing.departmentId;

    let targetUser: typeof users.$inferSelect | undefined;
    if (parsedUserId) {
      const [u] = await db.select().from(users).where(eq(users.id, parsedUserId));
      if (!u) return res.status(404).json({ error: 'Utilizador de destino não encontrado.' });
      targetUser = u;
    }

    let targetDept: typeof departments.$inferSelect | undefined;
    if (parsedDeptId) {
      const [d] = await db.select().from(departments).where(eq(departments.id, parsedDeptId));
      if (!d) return res.status(404).json({ error: 'Área/departamento de destino não encontrado.' });
      targetDept = d;
    }

    const actor = req.authUser!;
    const prevData = existing.formDataJson || {};
    const prevHistory = prevData['Histórico de Encaminhamentos'] ? `${prevData['Histórico de Encaminhamentos']}\n` : '';
    const destLabel = [targetUser?.fullName, targetDept?.name].filter(Boolean).join(' · ');
    const stamp = new Date().toLocaleString('pt-PT');
    const historyLine = `[${stamp}] ${actor.fullName} submeteu para ${destLabel}${note ? ` — "${note.trim()}"` : ''}`;

    const nextFormData: Record<string, string> = {
      ...prevData,
      ...(targetUser ? { 'Destinatário (Utilizador)': targetUser.fullName, 'Destinatário Email': targetUser.email } : {}),
      ...(targetDept ? { 'Área / Departamento Destino': targetDept.name } : {}),
      ...(note?.trim() ? { 'Nota de Encaminhamento': note.trim() } : {}),
      'Último Encaminhamento': `${stamp} por ${actor.fullName}`,
      'Histórico de Encaminhamentos': `${prevHistory}${historyLine}`,
    };

    const [updated] = await db
      .update(serviceRequests)
      .set({
        departmentId: parsedDeptId,
        workflowStage: `Submetido para ${destLabel}`,
        formDataJson: nextFormData,
      })
      .where(eq(serviceRequests.id, id))
      .returning();

    await notifyModuleTeam(
      'service-requests',
      {
        channel: notifyByEmail ? 'In-App + Email' : 'In-App',
        eventType: 'Encaminhamento de Pedido',
        title: `Pedido ${existing.requestCode} submetido para ${destLabel}`,
        message: `${actor.fullName} encaminhou "${existing.requestType}"${note ? `: ${note.trim()}` : '.'}`,
        linkModule: 'service-requests',
        linkEntityId: existing.requestCode,
      },
      targetUser?.id ?? null
    );

    await recordAuditLog({
      actorId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.roleName,
      operation: 'FORWARD_REQUEST',
      entityType: 'ServiceRequest',
      entityId: existing.requestCode,
      newValue: {
        targetUser: targetUser?.email || null,
        targetDepartment: targetDept?.name || null,
        note: note || '',
        notifyByEmail: Boolean(notifyByEmail),
      },
    });

    if (notifyByEmail && targetUser?.email) {
      const delivery = await sendMailViaGateway({
        to: targetUser.email,
        subject: `[Brave Service Desk] Pedido ${existing.requestCode} encaminhado para si`,
        text: `Olá ${targetUser.fullName},\n\n${actor.fullName} encaminhou-lhe o pedido ${existing.requestCode} (${existing.requestType}).\n${note ? `\nNota: ${note}\n` : ''}\nAceda ao Service Desk para dar seguimento.`,
      });
      await recordAuditLog({
        result: delivery.delivered ? 'Sucesso' : 'Registado',
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.roleName,
        operation: 'EMAIL_OUTBOUND',
        entityType: 'EmailGateway',
        entityId: targetUser.email,
        newValue: {
          to: targetUser.email,
          subject: `[Brave Service Desk] Pedido ${existing.requestCode} encaminhado para si`,
          requestCode: existing.requestCode,
        },
      });
    }

    res.json(updated);
  } catch (err) {
    console.error('POST forward service request error:', err);
    res.status(500).json({ error: 'Erro ao encaminhar pedido para o utilizador ou área.' });
  }
});

router.patch('/service-requests/:id', validate('PATCH /service-requests/:id'), requireAuth, requirePermission('service-requests', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, id));
    if (!existing) return res.status(404).json({ error: 'Pedido não encontrado.' });

    const body = req.body;
    if (body.approvalStatus && !hasPermission(req.authUser!.permissions, 'service-requests', 'approve') && req.authUser!.roleCode !== 'super_admin') {
      return res.status(403).json({ error: 'Permissão de aprovação necessária para aprovar pedidos.' });
    }

    // Rule: prevent execution until approved
    if (body.fulfillmentStatus === 'Concluído' && (body.approvalStatus ?? existing.approvalStatus) !== 'Aprovado') {
      return res.status(409).json({ error: 'Regra de negócio: o pedido requer aprovação antes da execução/conclusão.' });
    }
    if (['Em Execução', 'Concluído'].includes(body.fulfillmentStatus) && existing.costApprovalStatus === 'Pendente') {
      return res.status(409).json({ error: 'Aguarda a aprovação de custo do centro de custo.' });
    }
    if (body.fulfillmentStatus === 'Concluído') {
      const open = await db.select({ id: requestTasks.id }).from(requestTasks).where(and(eq(requestTasks.requestId, id), inArray(requestTasks.status, ['Pendente', 'Em curso'])));
      if (open.length) return res.status(409).json({ error: `Há ${open.length} tarefa(s) de execução por concluir.` });
    }

    const [updated] = await db
      .update(serviceRequests)
      .set({
        approvalStatus: body.approvalStatus ?? existing.approvalStatus,
        approverName: body.approvalStatus ? req.authUser!.fullName : existing.approverName,
        fulfillmentStatus: body.fulfillmentStatus ?? existing.fulfillmentStatus,
        workflowStage: body.workflowStage ?? existing.workflowStage,
      })
      .where(eq(serviceRequests.id, id))
      .returning();

    const actor = { id: req.authUser!.id, fullName: req.authUser!.fullName };
    if (updated.fulfillmentStatus === 'Concluído' && existing.fulfillmentStatus !== 'Concluído') {
      await syncTicketStatus(updated.ticketId, 'Resolvido', actor, `pedido ${existing.requestCode} concluído`);
    } else if (updated.approvalStatus === 'Rejeitado' && existing.approvalStatus !== 'Rejeitado') {
      await syncTicketStatus(updated.ticketId, 'Encerrado', actor, `pedido ${existing.requestCode} rejeitado`);
    }

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: body.approvalStatus ? 'APPROVE' : 'UPDATE',
      entityType: 'ServiceRequest',
      entityId: existing.requestCode,
    });

    res.json(updated);
  } catch (err) {
    console.error('PATCH service request error:', err);
    res.status(500).json({ error: 'Erro ao actualizar pedido.' });
  }
});

/** Convert a Service Desk ticket into a service request (catalogue/approval flow), keeping the link. */
router.post('/tickets/:id/convert-request', validate('POST /tickets/:id/convert-request'), requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    if (user.roleCode !== 'super_admin' && !hasPermission(user.permissions, 'service-requests', 'create')) {
      return res.status(403).json({ error: 'Sem permissão para criar pedidos de serviço.' });
    }
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [t] = await db.select().from(tickets).where(eq(tickets.id, id));
    if (!t || !canAccessTicket(user, t)) return res.status(404).json({ error: 'Ticket não encontrado.' });
    if (['Resolvido', 'Encerrado', 'Cancelado'].includes(t.status)) return res.status(409).json({ error: 'O ticket já está fechado.' });
    const [already] = await db.select({ code: serviceRequests.requestCode }).from(serviceRequests).where(eq(serviceRequests.ticketId, id));
    if (already) return res.status(409).json({ error: `Já convertido no pedido ${already.code}.` });
    let catalogItemId: number | null = req.body.catalogItemId ? Number(req.body.catalogItemId) : null;
    let requestType = String(req.body.requestType || '').trim();
    if (catalogItemId) {
      const [item] = await db.select().from(serviceCatalog).where(eq(serviceCatalog.id, catalogItemId));
      if (!item) return res.status(400).json({ error: 'Serviço do catálogo inexistente.' });
      requestType = requestType || item.name;
    } else catalogItemId = null;
    requestType = requestType || t.title;

    const total = (await nextSeq('service_requests')) - 1;
    const requestCode = nextYearCode('REQ', total + 103);
    const [created] = await db
      .insert(serviceRequests)
      .values({
        requestCode,
        ticketId: id,
        catalogItemId,
        requesterId: t.requesterId,
        requesterName: t.requesterName,
        departmentId: t.departmentId,
        requestType,
        formDataJson: { 'Origem do Pedido': `Service Desk (${t.ticketNumber})`, Descrição: t.description.slice(0, 2000) },
        approvalStatus: 'Pendente',
        fulfillmentStatus: 'Em Fila',
        workflowStage: 'Aprovação do Responsável',
      })
      .returning();
    await db.update(tickets).set({ type: 'Pedido', updatedAt: new Date() }).where(eq(tickets.id, id));
    await addTicketHistory(id, { id: user.id, fullName: user.fullName }, 'Pedido de serviço', '', `Convertido em ${created.requestCode}`);
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'CONVERT',
      entityType: 'Ticket',
      entityId: t.ticketNumber,
      newValue: { serviceRequest: created.requestCode },
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('Convert ticket error:', err);
    res.status(500).json({ error: 'Erro ao converter o ticket.' });
  }
});
