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
  desc,
  eq,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  slaEvents,
  slaPolicies,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 9. MODULE 06 — SLA & PERFORMANCE MANAGEMENT
// ============================================================================

router.get('/sla-policies', requireAuth, requirePermission('sla-management', 'view'), async (_req, res) => {
  const [policies, events] = await Promise.all([
    db.select().from(slaPolicies).orderBy(slaPolicies.id),
    db.select().from(slaEvents).orderBy(desc(slaEvents.triggeredAt)).limit(40),
  ]);
  res.json({ policies, events });
});

router.post('/sla-policies', validate('POST /sla-policies'), requireAuth, requirePermission('sla-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [created] = await db
      .insert(slaPolicies)
      .values({
        name: body.name,
        priority: body.priority || 'Média',
        category: body.category || 'Geral',
        requestType: body.requestType || 'Todos',
        firstResponseMinutes: Number(body.firstResponseMinutes || 60),
        resolutionMinutes: Number(body.resolutionMinutes || 480),
        businessHoursOnly: body.businessHoursOnly !== false,
        calendarName: body.calendarName || 'Horário Corporativo (08:00–17:30 WAT)',
        escalationPercent: Number(body.escalationPercent || 75),
        active: true,
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'SLAPolicy',
      entityId: created.name,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST SLA error:', err);
    res.status(500).json({ error: 'Erro ao criar política SLA.' });
  }
});

router.patch('/sla-policies/:id', validate('PATCH /sla-policies/:id'), requireAuth, requirePermission('sla-management', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(slaPolicies).where(eq(slaPolicies.id, id));
    if (!existing) return res.status(404).json({ error: 'Política SLA não encontrada.' });

    const body = req.body;
    const [updated] = await db
      .update(slaPolicies)
      .set({
        active: body.active !== undefined ? Boolean(body.active) : existing.active,
        firstResponseMinutes:
          body.firstResponseMinutes !== undefined ? Number(body.firstResponseMinutes) : existing.firstResponseMinutes,
        resolutionMinutes:
          body.resolutionMinutes !== undefined ? Number(body.resolutionMinutes) : existing.resolutionMinutes,
      })
      .where(eq(slaPolicies.id, id))
      .returning();

    res.json(updated);
  } catch (err) {
    console.error('PATCH SLA error:', err);
    res.status(500).json({ error: 'Erro ao actualizar política SLA.' });
  }
});
