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
  and,
  auditLogs,
  clearRateLimit,
  crypto,
  db,
  departments,
  desc,
  eq,
  hashPassword,
  isPrivilegedRole,
  or,
  parseId,
  recordAuditLog,
  requireAuth,
  requirePermission,
  roles,
  sql,
  teams,
  users,
  validatePasswordPolicy,
} from './shared.ts';
import type { AuthRequest, AuthenticatedUser } from './shared.ts';

export const router = Router();

// ============================================================================
// MODULE 11 — USER & ACCESS MANAGEMENT + RBAC
// Corporate platform: accounts exist only when an administrator creates them.
// ============================================================================

const USER_STATUSES = ['Activo', 'Bloqueado', 'Desactivado', 'Suspenso'] as const;

const safeUserColumns = {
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
  failedLoginAttempts: users.failedLoginAttempts,
  lockedUntil: users.lockedUntil,
  lastLoginAt: users.lastLoginAt,
  mustChangePassword: users.mustChangePassword,
  hasPassword: sql<boolean>`${users.passwordHash} IS NOT NULL`,
  createdAt: users.createdAt,
};

/** Temporary password satisfying the platform policy (shown once to the administrator). */
function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const symbols = '#@%&*!?';
  let core = '';
  for (const b of crypto.randomBytes(12)) core += alphabet[b % alphabet.length];
  const sym = symbols[crypto.randomInt(symbols.length)];
  const digit = String(crypto.randomInt(10));
  return `Bs${sym}${core}${digit}`;
}

async function loadTarget(id: number) {
  const [target] = await db.select().from(users).where(eq(users.id, id));
  if (!target) return null;
  const [role] = await db.select().from(roles).where(eq(roles.id, target.roleId));
  return { target, role };
}

/** Non-super administrators cannot act on privileged accounts; nobody acts on themselves here. */
function guardTarget(actor: AuthenticatedUser, target: { id: number }, targetRole: Parameters<typeof isPrivilegedRole>[0]) {
  if (target.id === actor.id) return 'Utilize "Configurações" no seu perfil para alterar a sua própria conta.';
  if (actor.roleCode !== 'super_admin' && isPrivilegedRole(targetRole)) {
    return 'Apenas o Super Administrador pode gerir contas privilegiadas.';
  }
  return null;
}

function audit(actor: AuthenticatedUser, operation: string, entityId: string, oldValue?: Record<string, unknown> | null, newValue?: Record<string, unknown> | null) {
  return recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.roleName,
    operation,
    entityType: 'User',
    entityId,
    oldValue: oldValue ?? null,
    newValue: newValue ?? null,
    origin: 'Gestão de Utilizadores & Acessos',
  });
}

// ---------------------------------------------------------------------------
// Directory
// ---------------------------------------------------------------------------
router.get('/users', requireAuth, requirePermission('user-access', 'view'), async (_req, res) => {
  const [userRows, roleRows, deptRows, teamRows, roleCounts] = await Promise.all([
    db.select(safeUserColumns).from(users).orderBy(users.fullName),
    db.select().from(roles).orderBy(roles.id),
    db.select().from(departments).orderBy(departments.name),
    db.select().from(teams).orderBy(teams.name),
    db.select({ roleId: users.roleId, total: sql<number>`count(*)::int` }).from(users).groupBy(users.roleId),
  ]);
  const counts = Object.fromEntries(roleCounts.map((r) => [r.roleId, r.total]));
  res.json({
    users: userRows,
    roles: roleRows.map((r) => ({ ...r, userCount: counts[r.id] || 0 })),
    departments: deptRows,
    teams: teamRows,
  });
});

router.get('/users/:id', requireAuth, requirePermission('user-access', 'view'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [row] = await db.select(safeUserColumns).from(users).where(eq(users.id, id));
  if (!row) return res.status(404).json({ error: 'Utilizador não encontrado.' });
  res.json(row);
});

router.get('/users/:id/activity', requireAuth, requirePermission('user-access', 'view'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [target] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, id));
  if (!target) return res.status(404).json({ error: 'Utilizador não encontrado.' });
  const rows = await db
    .select()
    .from(auditLogs)
    .where(
      or(
        eq(auditLogs.actorId, id),
        and(eq(auditLogs.entityType, 'User'), or(eq(auditLogs.entityId, String(id)), eq(auditLogs.entityId, target.email))),
        and(eq(auditLogs.entityType, 'Session'), eq(auditLogs.entityId, target.email)),
        and(eq(auditLogs.entityType, 'Auth'), eq(auditLogs.entityId, target.email))
      )
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(60);
  res.json(rows);
});

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------
router.post('/users', validate('POST /users'), requireAuth, requirePermission('user-access', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const actor = req.authUser!;
    const [targetRole] = await db.select().from(roles).where(eq(roles.id, Number(body.roleId)));
    if (!targetRole) return res.status(400).json({ error: 'Perfil RBAC inexistente.' });
    if (isPrivilegedRole(targetRole) && actor.roleCode !== 'super_admin') {
      return res.status(403).json({ error: 'Apenas o Super Administrador pode atribuir perfis privilegiados.' });
    }
    const email = String(body.email).trim().toLowerCase();
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (dup) return res.status(409).json({ error: 'Já existe um utilizador com este email.' });

    let temporaryPassword: string | undefined;
    let password = body.initialPassword ? String(body.initialPassword) : '';
    if (password) {
      const pErr = validatePasswordPolicy(password);
      if (pErr) return res.status(400).json({ error: pErr });
    } else {
      temporaryPassword = generateTemporaryPassword();
      password = temporaryPassword;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid: `corp-${crypto.randomUUID()}`,
        email,
        fullName: String(body.fullName).trim(),
        roleId: Number(body.roleId),
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        teamId: body.teamId ? Number(body.teamId) : null,
        jobTitle: body.jobTitle || 'Colaborador',
        phone: body.phone || '',
        mfaEnabled: false, // MFA is enrolled by the user (QR code); policy flag below
        passwordHash: hashPassword(password),
        mustChangePassword: true, // always: an administrator knows this password
        status: 'Activo',
      })
      .returning(safeUserColumns);

    await audit(actor, 'CREATE', created.email, null, { roleId: created.roleId, departmentId: created.departmentId });
    res.status(201).json({ ...created, temporaryPassword });
  } catch (err) {
    console.error('POST user error:', err);
    res.status(500).json({ error: 'Erro ao criar utilizador.' });
  }
});

// ---------------------------------------------------------------------------
// Update profile & access
// ---------------------------------------------------------------------------
router.patch('/users/:id', validate('PATCH /users/:id'), requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const loaded = await loadTarget(id);
    if (!loaded) return res.status(404).json({ error: 'Utilizador não encontrado.' });
    const { target: existing, role: currentRole } = loaded;
    const body = req.body;
    const actor = req.authUser!;

    const [nextRole] = body.roleId ? await db.select().from(roles).where(eq(roles.id, Number(body.roleId))) : [currentRole];
    if (!nextRole) return res.status(400).json({ error: 'Perfil RBAC inexistente.' });
    if (actor.roleCode !== 'super_admin' && (isPrivilegedRole(currentRole) || isPrivilegedRole(nextRole))) {
      return res.status(403).json({ error: 'Apenas o Super Administrador pode alterar contas ou perfis privilegiados.' });
    }
    const roleChanged = body.roleId !== undefined && Number(body.roleId) !== existing.roleId;
    const statusChanged = body.status !== undefined && body.status !== existing.status;
    if (existing.id === actor.id && (roleChanged || (statusChanged && body.status !== 'Activo'))) {
      return res.status(400).json({ error: 'Não pode alterar o seu próprio perfil ou estado (evita perda de acesso).' });
    }
    if (body.status !== undefined && !USER_STATUSES.includes(body.status)) {
      return res.status(400).json({ error: 'Estado inválido.' });
    }

    let email = existing.email;
    if (body.email !== undefined) {
      email = String(body.email).trim().toLowerCase();
      if (email !== existing.email) {
        const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
        if (dup) return res.status(409).json({ error: 'Já existe um utilizador com este email.' });
      }
    }

    // Removing the last active Super Administrator would lock everyone out
    if (currentRole?.code === 'super_admin' && (roleChanged || (statusChanged && body.status !== 'Activo'))) {
      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(users)
        .where(and(eq(users.roleId, existing.roleId), eq(users.status, 'Activo')));
      if (total <= 1) return res.status(400).json({ error: 'Não é possível retirar o último Super Administrador activo.' });
    }

    const emailChanged = email !== existing.email;
    const [updated] = await db
      .update(users)
      .set({
        fullName: body.fullName !== undefined ? String(body.fullName).trim() : existing.fullName,
        email,
        jobTitle: body.jobTitle !== undefined ? String(body.jobTitle) : existing.jobTitle,
        phone: body.phone !== undefined ? String(body.phone) : existing.phone,
        roleId: roleChanged ? Number(body.roleId) : existing.roleId,
        departmentId: body.departmentId !== undefined ? (body.departmentId ? Number(body.departmentId) : null) : existing.departmentId,
        teamId: body.teamId !== undefined ? (body.teamId ? Number(body.teamId) : null) : existing.teamId,
        status: statusChanged ? body.status : existing.status,
        lockedUntil: statusChanged && body.status === 'Activo' ? null : existing.lockedUntil,
        failedLoginAttempts: statusChanged && body.status === 'Activo' ? 0 : existing.failedLoginAttempts,
        // Any change to who the person is or what they may do invalidates open sessions
        tokenVersion: roleChanged || statusChanged || emailChanged ? existing.tokenVersion + 1 : existing.tokenVersion,
      })
      .where(eq(users.id, id))
      .returning(safeUserColumns);

    await audit(
      actor,
      roleChanged || statusChanged ? 'UPDATE_ACCESS' : 'UPDATE_PROFILE',
      existing.email,
      { status: existing.status, roleId: existing.roleId, email: existing.email, departmentId: existing.departmentId },
      { status: updated.status, roleId: updated.roleId, email: updated.email, departmentId: updated.departmentId }
    );
    res.json(updated);
  } catch (err) {
    console.error('PATCH user error:', err);
    res.status(500).json({ error: 'Erro ao actualizar utilizador.' });
  }
});

// ---------------------------------------------------------------------------
// Security actions
// ---------------------------------------------------------------------------
router.post('/users/:id/reset-password', validate('POST /users/:id/reset-password'), requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const loaded = await loadTarget(id);
  if (!loaded) return res.status(404).json({ error: 'Utilizador não encontrado.' });
  const blocked = guardTarget(req.authUser!, loaded.target, loaded.role);
  if (blocked) return res.status(403).json({ error: blocked });

  let password = req.body?.newPassword ? String(req.body.newPassword) : '';
  let temporaryPassword: string | undefined;
  if (password) {
    const pErr = validatePasswordPolicy(password);
    if (pErr) return res.status(400).json({ error: pErr });
  } else {
    temporaryPassword = generateTemporaryPassword();
    password = temporaryPassword;
  }
  await db
    .update(users)
    .set({
      passwordHash: hashPassword(password),
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: loaded.target.tokenVersion + 1,
    })
    .where(eq(users.id, id));
  await clearRateLimit(`login-acct:${loaded.target.email}`);
  await audit(req.authUser!, 'PASSWORD_RESET_BY_ADMIN', loaded.target.email);
  res.json({ ok: true, temporaryPassword });
});

router.post('/users/:id/unlock', validate('POST /users/:id/unlock'), requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const loaded = await loadTarget(id);
  if (!loaded) return res.status(404).json({ error: 'Utilizador não encontrado.' });
  const blocked = guardTarget(req.authUser!, loaded.target, loaded.role);
  if (blocked) return res.status(403).json({ error: blocked });
  await db.update(users).set({ failedLoginAttempts: 0, lockedUntil: null }).where(eq(users.id, id));
  await clearRateLimit(`login-acct:${loaded.target.email}`);
  await audit(req.authUser!, 'ACCOUNT_UNLOCK', loaded.target.email);
  res.json({ ok: true });
});

router.post('/users/:id/reset-mfa', validate('POST /users/:id/reset-mfa'), requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const loaded = await loadTarget(id);
  if (!loaded) return res.status(404).json({ error: 'Utilizador não encontrado.' });
  const blocked = guardTarget(req.authUser!, loaded.target, loaded.role);
  if (blocked) return res.status(403).json({ error: blocked });
  await db
    .update(users)
    .set({ mfaEnabled: false, mfaSecret: null, tokenVersion: loaded.target.tokenVersion + 1 })
    .where(eq(users.id, id));
  await audit(req.authUser!, 'MFA_RESET_BY_ADMIN', loaded.target.email);
  res.json({ ok: true });
});

router.post('/users/:id/revoke-sessions', validate('POST /users/:id/revoke-sessions'), requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const loaded = await loadTarget(id);
  if (!loaded) return res.status(404).json({ error: 'Utilizador não encontrado.' });
  const blocked = guardTarget(req.authUser!, loaded.target, loaded.role);
  if (blocked) return res.status(403).json({ error: blocked });
  await db.update(users).set({ tokenVersion: loaded.target.tokenVersion + 1 }).where(eq(users.id, id));
  await audit(req.authUser!, 'SESSIONS_REVOKED', loaded.target.email);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// RBAC roles & permission matrix
// ---------------------------------------------------------------------------
function validatePermissions(permissionsJson: unknown, actor: AuthenticatedUser): string | null {
  if (permissionsJson === undefined) return null;
  if (!permissionsJson || typeof permissionsJson !== 'object' || Array.isArray(permissionsJson)) {
    return 'permissionsJson deve ser { módulo: [operações] }.';
  }
  const entries = Object.entries(permissionsJson as Record<string, unknown>);
  if (entries.some(([, v]) => !Array.isArray(v) || (v as unknown[]).some((op) => typeof op !== 'string'))) {
    return 'permissionsJson deve ser { módulo: [operações] }.';
  }
  if ((permissionsJson as Record<string, unknown>)['*'] && actor.roleCode !== 'super_admin') {
    return 'Apenas o Super Administrador pode conceder permissões globais.';
  }
  return null;
}

router.post('/roles', validate('POST /roles'), requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const { name, code, description, dataScope, permissionsJson } = req.body;
    const actor = req.authUser!;
    const permErr = validatePermissions(permissionsJson, actor);
    if (permErr) return res.status(permErr.startsWith('Apenas') ? 403 : 400).json({ error: permErr });
    if (code === 'super_admin') return res.status(400).json({ error: 'Código reservado.' });
    const finalCode = code || `custom_${Date.now()}`;
    const [dup] = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, finalCode));
    if (dup) return res.status(409).json({ error: 'Já existe um perfil com este código.' });
    const [created] = await db
      .insert(roles)
      .values({
        code: finalCode,
        name,
        description: description || 'Perfil personalizado',
        isSystem: false,
        dataScope: dataScope || 'own',
        permissionsJson: permissionsJson || { 'service-desk': ['view', 'create'] },
      })
      .returning();
    await recordAuditLog({ actorId: actor.id, actorEmail: actor.email, actorRole: actor.roleName, operation: 'CREATE', entityType: 'RBACRole', entityId: created.code, newValue: { permissions: created.permissionsJson } });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST role error:', err);
    res.status(500).json({ error: 'Erro ao criar perfil RBAC.' });
  }
});

router.patch('/roles/:id', validate('PATCH /roles/:id'), requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const actor = req.authUser!;
    const [existing] = await db.select().from(roles).where(eq(roles.id, id));
    if (!existing) return res.status(404).json({ error: 'Perfil não encontrado.' });
    if (existing.code === 'super_admin') return res.status(400).json({ error: 'O perfil Super Administrador não pode ser alterado.' });
    if (existing.isSystem && actor.roleCode !== 'super_admin') {
      return res.status(403).json({ error: 'Apenas o Super Administrador pode alterar perfis de sistema.' });
    }
    const { name, description, dataScope, permissionsJson } = req.body;
    const permErr = validatePermissions(permissionsJson, actor);
    if (permErr) return res.status(permErr.startsWith('Apenas') ? 403 : 400).json({ error: permErr });
    const [updated] = await db
      .update(roles)
      .set({
        name: name ?? existing.name,
        description: description ?? existing.description,
        dataScope: dataScope ?? existing.dataScope,
        permissionsJson: permissionsJson ?? existing.permissionsJson,
      })
      .where(eq(roles.id, id))
      .returning();
    // Permissions are read on every request, so changes apply immediately (no session revocation needed)
    await recordAuditLog({
      actorId: actor.id, actorEmail: actor.email, actorRole: actor.roleName, operation: 'UPDATE', entityType: 'RBACRole', entityId: existing.code,
      oldValue: { dataScope: existing.dataScope, permissions: existing.permissionsJson },
      newValue: { dataScope: updated.dataScope, permissions: updated.permissionsJson },
    });
    res.json(updated);
  } catch (err) {
    console.error('PATCH role error:', err);
    res.status(500).json({ error: 'Erro ao actualizar perfil RBAC.' });
  }
});

router.delete('/roles/:id', requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const actor = req.authUser!;
  const [existing] = await db.select().from(roles).where(eq(roles.id, id));
  if (!existing) return res.status(404).json({ error: 'Perfil não encontrado.' });
  if (existing.isSystem) return res.status(400).json({ error: 'Perfis de sistema não podem ser removidos.' });
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(users).where(eq(users.roleId, id));
  if (total > 0) return res.status(409).json({ error: `Perfil atribuído a ${total} utilizador(es). Reatribua-os antes de remover.` });
  await db.delete(roles).where(eq(roles.id, id));
  await recordAuditLog({ actorId: actor.id, actorEmail: actor.email, actorRole: actor.roleName, operation: 'DELETE', entityType: 'RBACRole', entityId: existing.code });
  res.json({ ok: true });
});
