/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { requireAnyPermission } from '../authMiddleware.ts';
import { Router } from 'express';
import { validate } from '../validation.ts';
import {
  and,
  auditLogs,
  db,
  departments,
  desc,
  eq,
  integrations,
  notificationScope,
  users,
  ownNotificationScope,
  isMasterUser,
  notifications,
  parseId,
  recordAuditLog,
  redactSecrets,
  requireAuth,
  requirePermission,
  roles,
  slaPolicies,
  sql,
  systemSettings,
  teams,
  workflowExecutions,
  workflows,
  nextSeq,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 21. MODULE 18 — SYSTEM ADMINISTRATION, WORKFLOWS, INTEGRATIONS, AUDIT & BACKUP
// ============================================================================

router.get('/admin/overview', requireAuth, requirePermission('system-admin', 'view'), async (_req, res) => {
  const [settings, wfRows, wfExecs, integRows, auditRows, deptRows, teamRows, roleRows] = await Promise.all([
    db.select().from(systemSettings),
    db.select().from(workflows).orderBy(workflows.code),
    db.select().from(workflowExecutions).orderBy(desc(workflowExecutions.executedAt)).limit(30),
    db.select().from(integrations).orderBy(integrations.code),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(500),
    db.select().from(departments),
    db.select().from(teams),
    db.select().from(roles),
  ]);
  res.json({
    settings: redactSecrets(settings),
    workflows: wfRows,
    workflowExecutions: wfExecs,
    integrations: integRows,
    auditLogs: auditRows,
    departments: deptRows,
    teams: teamRows,
    roles: roleRows,
  });
});

router.patch('/admin/settings/:key', validate('PATCH /admin/settings/:key'), requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const key = String(req.params.key);
    const { value, category } = req.body;
    if (['external_servicedesk_config', 'email_gateway_config'].includes(key)) {
      return res.status(400).json({ error: 'Use Integrações & Comunicação para alterar esta configuração.' });
    }
    const [existing] = await db.select().from(systemSettings).where(eq(systemSettings.settingKey, key));
    const [saved] = await db
      .insert(systemSettings)
      .values({
        settingKey: key,
        category: category || 'Configuração Geral',
        settingValueJson: value,
        updatedBy: req.authUser!.fullName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValueJson: value,
          updatedBy: req.authUser!.fullName,
          updatedAt: new Date(),
        },
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CONFIG',
      entityType: 'SystemSettings',
      entityId: key,
      oldValue: existing?.settingValueJson || null,
      newValue: value,
    });
    res.json(saved);
  } catch (err) {
    console.error('PATCH settings error:', err);
    res.status(500).json({ error: 'Erro ao guardar configurações.' });
  }
});

router.post('/admin/workflows', validate('POST /admin/workflows'), requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const total = (await nextSeq('workflows')) - 1; // concurrency-safe numbering
    const [created] = await db
      .insert(workflows)
      .values({
        code: `WF-${String(total + 1).padStart(3, '0')}`,
        name: body.name,
        triggerEntity: body.triggerEntity || 'Ticket',
        conditionExpr: body.conditionExpr,
        actionExpr: body.actionExpr,
        description: body.description || '',
        active: true,
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Workflow',
      entityId: created.code,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST workflow error:', err);
    res.status(500).json({ error: 'Erro ao criar regra de automação.' });
  }
});

router.patch('/admin/workflows/:id/toggle', validate('PATCH /admin/workflows/:id/toggle'), requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [existing] = await db.select().from(workflows).where(eq(workflows.id, id));
  if (!existing) return res.status(404).json({ error: 'Workflow não encontrado.' });

  const [updated] = await db.update(workflows).set({ active: !existing.active }).where(eq(workflows.id, id)).returning();
  await recordAuditLog({
    actorId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: req.authUser!.roleName,
    operation: 'UPDATE',
    entityType: 'Workflow',
    entityId: existing.code,
    oldValue: { active: existing.active },
    newValue: { active: updated.active },
  });
  res.json(updated);
});

router.post('/admin/departments', validate('POST /admin/departments'), requireAuth, requireAnyPermission(['user-access', 'system-admin'], 'admin'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [created] = await db
      .insert(departments)
      .values({
        code: body.code,
        name: body.name,
        branch: body.branch || 'Sede Luanda',
        unit: body.unit || 'Corporativo',
        costCenter: body.costCenter || 'CC-9000',
        managerName: body.managerName || req.authUser!.fullName,
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST department error:', err);
    res.status(500).json({ error: 'Erro ao criar departamento.' });
  }
});

router.get('/admin/backup', requireAuth, requirePermission('system-admin', 'export'), async (req: AuthRequest, res) => {
  const [settings, wfRows, roleRows, slaRows, integRows] = await Promise.all([
    db.select().from(systemSettings),
    db.select().from(workflows),
    db.select().from(roles),
    db.select().from(slaPolicies),
    db.select().from(integrations),
  ]);
  await recordAuditLog({
    actorId: req.authUser!.id,
    actorEmail: req.authUser!.email,
    actorRole: req.authUser!.roleName,
    operation: 'EXPORT',
    entityType: 'SystemBackup',
    entityId: new Date().toISOString().slice(0, 10),
  });
  res.json({
    exportedAt: new Date().toISOString(),
    exportedBy: req.authUser!.email,
    settings: redactSecrets(settings),
    workflows: wfRows,
    roles: roleRows,
    slaPolicies: slaRows,
    integrations: redactSecrets(integRows),
  });
});

// ============================================================================
// 22. NOTIFICATIONS
// ============================================================================


router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const master = isMasterUser(user);
  const rows = await db
    .select({
      id: notifications.id,
      userId: notifications.userId,
      channel: notifications.channel,
      eventType: notifications.eventType,
      title: notifications.title,
      message: notifications.message,
      linkModule: notifications.linkModule,
      linkEntityId: notifications.linkEntityId,
      isRead: notifications.isRead,
      createdAt: notifications.createdAt,
      recipientName: users.fullName,
    })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.userId))
    .where(notificationScope(user))
    .orderBy(desc(notifications.createdAt))
    .limit(master ? 100 : 30);
  res.json(
    rows.map((r) => ({
      ...r,
      isOwn: r.userId === user.id,
      recipientName: master ? r.recipientName || 'Sem destinatário' : undefined,
    }))
  );
});

router.patch('/notifications/:id/read', validate('PATCH /notifications/:id/read'), requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [updated] = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, id), ownNotificationScope(req.authUser!)))
    .returning();
  if (!updated) return res.status(404).json({ error: 'Notificação não encontrada.' });
  res.json(updated);
});

router.post('/notifications/read-all', validate('POST /notifications/read-all'), requireAuth, async (req: AuthRequest, res) => {
  await db.update(notifications).set({ isRead: true }).where(ownNotificationScope(req.authUser!));
  res.json({ ok: true });
});
