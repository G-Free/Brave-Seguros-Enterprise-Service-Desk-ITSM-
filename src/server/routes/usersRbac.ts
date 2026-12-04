import { Router } from 'express';
import { validate } from '../validation.ts';
import {
  crypto,
  db,
  departments,
  eq,
  hashPassword,
  isPrivilegedRole,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  roles,
  teams,
  users,
  validatePasswordPolicy,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 14. MODULE 11 — USER & ACCESS MANAGEMENT + RBAC
// ============================================================================

router.get('/users', requireAuth, requirePermission('user-access', 'view'), async (_req, res) => {
  const [userRows, roleRows, deptRows, teamRows] = await Promise.all([
    db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
        roleId: users.roleId,
        departmentId: users.departmentId,
        teamId: users.teamId,
        jobTitle: users.jobTitle,
        phone: users.phone,
        mfaEnabled: users.mfaEnabled,
        status: users.status,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .orderBy(users.id),
    db.select().from(roles).orderBy(roles.id),
    db.select().from(departments),
    db.select().from(teams),
  ]);
  res.json({ users: userRows, roles: roleRows, departments: deptRows, teams: teamRows });
});

router.post('/users', validate('POST /users'), requireAuth, requirePermission('user-access', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.email || !body.fullName || !body.roleId) {
      return res.status(400).json({ error: 'Nome, email e perfil RBAC são obrigatórios.' });
    }
    const [targetRole] = await db.select().from(roles).where(eq(roles.id, Number(body.roleId)));
    if (!targetRole) return res.status(400).json({ error: 'Perfil RBAC inexistente.' });
    if (isPrivilegedRole(targetRole) && req.authUser!.roleCode !== 'super_admin') {
      return res.status(403).json({ error: 'Apenas o Super Administrador pode atribuir perfis privilegiados.' });
    }
    if (body.initialPassword) {
      const pErr = validatePasswordPolicy(body.initialPassword);
      if (pErr) return res.status(400).json({ error: pErr });
    }
    const [created] = await db
      .insert(users)
      .values({
        uid: `corp-${crypto.randomUUID()}`,
        email: String(body.email).trim().toLowerCase(),
        fullName: body.fullName,
        roleId: Number(body.roleId),
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        teamId: body.teamId ? Number(body.teamId) : null,
        jobTitle: body.jobTitle || 'Colaborador',
        mfaEnabled: Boolean(body.mfaEnabled),
        passwordHash: body.initialPassword ? hashPassword(body.initialPassword) : null,
        status: 'Activo',
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'User',
      entityId: created.email,
    });
    const { passwordHash: _ph, mfaSecret: _ms, ...safeCreated } = created;
    res.status(201).json(safeCreated);
  } catch (err) {
    console.error('POST user error:', err);
    res.status(500).json({ error: 'Erro ao criar utilizador.' });
  }
});

router.patch('/users/:id', validate('PATCH /users/:id'), requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(users).where(eq(users.id, id));
    if (!existing) return res.status(404).json({ error: 'Utilizador não encontrado.' });

    const body = req.body;
    const actor = req.authUser!;
    const [currentRole] = await db.select().from(roles).where(eq(roles.id, existing.roleId));
    const [nextRole] = body.roleId ? await db.select().from(roles).where(eq(roles.id, Number(body.roleId))) : [currentRole];
    if (!nextRole) return res.status(400).json({ error: 'Perfil RBAC inexistente.' });
    if (actor.roleCode !== 'super_admin' && (isPrivilegedRole(currentRole) || isPrivilegedRole(nextRole))) {
      return res.status(403).json({ error: 'Apenas o Super Administrador pode alterar contas ou perfis privilegiados.' });
    }
    if (existing.id === actor.id && (body.status && body.status !== 'Activo' || (body.roleId && Number(body.roleId) !== existing.roleId))) {
      return res.status(400).json({ error: 'Não pode alterar o seu próprio perfil ou estado (evita perda de acesso).' });
    }
    const statusChanged = body.status && body.status !== existing.status;
    const roleChanged = body.roleId && Number(body.roleId) !== existing.roleId;
    const [updated] = await db
      .update(users)
      .set({
        tokenVersion: statusChanged || roleChanged ? existing.tokenVersion + 1 : existing.tokenVersion,
        roleId: body.roleId ? Number(body.roleId) : existing.roleId,
        departmentId: body.departmentId !== undefined ? Number(body.departmentId) : existing.departmentId,
        status: body.status ?? existing.status,
        mfaEnabled: body.mfaEnabled !== undefined ? Boolean(body.mfaEnabled) : existing.mfaEnabled,
        lockedUntil: body.status === 'Activo' ? null : existing.lockedUntil,
        failedLoginAttempts: body.status === 'Activo' ? 0 : existing.failedLoginAttempts,
      })
      .where(eq(users.id, id))
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'UPDATE_ACCESS',
      entityType: 'User',
      entityId: existing.email,
      oldValue: { status: existing.status, roleId: existing.roleId },
      newValue: { status: updated.status, roleId: updated.roleId },
    });

    const { passwordHash: _ph2, mfaSecret: _ms2, ...safeUpdated } = updated;
    res.json(safeUpdated);
  } catch (err) {
    console.error('PATCH user error:', err);
    res.status(500).json({ error: 'Erro ao actualizar utilizador.' });
  }
});

router.post('/roles', validate('POST /roles'), requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const { name, code, description, dataScope, permissionsJson } = req.body;
    if (!name || typeof name !== 'string') return res.status(400).json({ error: 'Nome do perfil é obrigatório.' });
    if (permissionsJson && (typeof permissionsJson !== 'object' || Array.isArray(permissionsJson) ||
        Object.values(permissionsJson).some((v) => !Array.isArray(v) || v.some((op) => typeof op !== 'string')))) {
      return res.status(400).json({ error: 'permissionsJson deve ser { módulo: [operações] }.' });
    }
    if (permissionsJson?.['*'] && req.authUser!.roleCode !== 'super_admin') {
      return res.status(403).json({ error: 'Apenas o Super Administrador pode criar perfis com permissões globais.' });
    }
    if (code === 'super_admin') return res.status(400).json({ error: 'Código reservado.' });
    if (dataScope && !['own', 'department', 'all'].includes(dataScope)) {
      return res.status(400).json({ error: 'dataScope inválido.' });
    }
    const [created] = await db
      .insert(roles)
      .values({
        code: code || `custom_${Date.now()}`,
        name,
        description: description || 'Perfil personalizado',
        isSystem: false,
        dataScope: dataScope || 'department',
        permissionsJson: permissionsJson || { 'service-desk': ['view', 'create'] },
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'RBACRole',
      entityId: created.code,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST role error:', err);
    res.status(500).json({ error: 'Erro ao criar perfil RBAC.' });
  }
});
