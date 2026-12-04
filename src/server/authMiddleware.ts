import { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { departments, roles, teams, users } from '../db/schema.ts';
import { ensureSeeded } from './seed.ts';
import { hasPermission, verifySessionToken } from './security.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  jobTitle: string;
  avatarUrl: string;
  status: string;
  mfaEnabled: boolean;
  roleId: number;
  roleCode: string;
  roleName: string;
  dataScope: string;
  permissions: Record<string, string[]>;
  departmentId: number | null;
  departmentName: string;
  teamId: number | null;
  teamName: string;
  notificationPrefs: {
    inApp: boolean;
    email: boolean;
    teams: boolean;
    slaAlerts: boolean;
    approvals: boolean;
  };
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

async function loadUserContextByUidOrEmail(uid: string, email?: string, displayName?: string): Promise<AuthenticatedUser | null> {
  let rows = await db.select().from(users).where(eq(users.uid, uid));
  if (rows.length === 0 && email) {
    rows = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
    if (rows.length > 0) {
      // Bind Firebase UID to existing pre-provisioned institutional account
      await db.update(users).set({ uid, lastLoginAt: new Date() }).where(eq(users.id, rows[0].id));
      rows = await db.select().from(users).where(eq(users.id, rows[0].id));
    }
  }

  if (rows.length === 0 && email) {
    // Upsert new authenticated Google Workspace user with default 'employee' or 'super_admin' if first admin email
    const allRoles = await db.select().from(roles);
    const superAdminRole = allRoles.find((r) => r.code === 'super_admin');
    const employeeRole = allRoles.find((r) => r.code === 'employee') || allRoles[0];
    const isInitialOwner = email.toLowerCase() === 'geiger.carlos15@gmail.com';
    const assignedRole = isInitialOwner && superAdminRole ? superAdminRole : employeeRole;

    const allDepts = await db.select().from(departments);
    const defaultDept = allDepts[0] ?? null;

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: email.toLowerCase(),
        fullName: displayName || email.split('@')[0],
        roleId: assignedRole.id,
        departmentId: defaultDept ? defaultDept.id : null,
        jobTitle: isInitialOwner ? 'Director de TI & Governação' : 'Colaborador Corporativo',
        status: 'Activo',
        lastLoginAt: new Date(),
        notificationPrefsJson: { inApp: true, email: true, teams: false, slaAlerts: true, approvals: true },
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { lastLoginAt: new Date() },
      })
      .returning();

    rows = inserted;
  }

  if (rows.length === 0) return null;
  const user = rows[0];

  const [roleRow] = await db.select().from(roles).where(eq(roles.id, user.roleId));
  const deptRow = user.departmentId
    ? (await db.select().from(departments).where(eq(departments.id, user.departmentId)))[0]
    : undefined;
  const teamRow = user.teamId
    ? (await db.select().from(teams).where(eq(teams.id, user.teamId)))[0]
    : undefined;

  const roleCode = roleRow?.code || 'employee';
  const isSuperUser = roleCode === 'super_admin' || user.email.toLowerCase() === 'geiger.carlos15@gmail.com';
  const effectivePermissions = isSuperUser
    ? { '*': ['*', 'view', 'create', 'edit', 'delete', 'approve', 'export', 'admin'] }
    : roleRow?.permissionsJson || {};

  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    fullName: user.fullName,
    jobTitle: user.jobTitle,
    avatarUrl: user.avatarUrl || '',
    status: user.status,
    mfaEnabled: user.mfaEnabled,
    roleId: user.roleId,
    roleCode: isSuperUser ? 'super_admin' : roleCode,
    roleName: roleRow?.name || (isSuperUser ? 'Super Administrador' : 'Colaborador'),
    dataScope: isSuperUser ? 'all' : roleRow?.dataScope || 'own',
    permissions: effectivePermissions,
    departmentId: user.departmentId ?? null,
    departmentName: deptRow?.name || 'Corporativo',
    teamId: user.teamId ?? null,
    teamName: teamRow?.name || 'Geral',
    notificationPrefs: user.notificationPrefsJson || {
      inApp: true,
      email: true,
      teams: false,
      slaAlerts: true,
      approvals: true,
    },
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await ensureSeeded();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Sessão não autenticada. Inicie sessão para continuar.' });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Token de autenticação inválido.' });
    }

    let authUser: AuthenticatedUser | null = null;

    if (token.startsWith('bs_')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        return res.status(401).json({ error: 'Sessão expirada ou token inválido.' });
      }
      authUser = await loadUserContextByUidOrEmail(payload.uid, payload.email);
    } else {
      const decoded = await adminAuth.verifyIdToken(token);
      authUser = await loadUserContextByUidOrEmail(
        decoded.uid,
        decoded.email,
        decoded.name
      );
    }

    if (!authUser) {
      return res.status(401).json({ error: 'Utilizador não encontrado no directório.' });
    }

    if (authUser.status !== 'Activo') {
      return res.status(403).json({
        error: `Acesso interdito: conta encontra-se no estado "${authUser.status}". Contacte a Segurança de TI.`,
      });
    }

    req.authUser = authUser;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(401).json({ error: 'Falha na validação da sessão corporativa.' });
  }
};

export const requirePermission = (moduleKey: string, operation: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'Utilizador não autenticado.' });
    }
    if (
      req.authUser.roleCode === 'super_admin' ||
      hasPermission(req.authUser.permissions, moduleKey, operation)
    ) {
      return next();
    }
    return res.status(403).json({
      error: `Permissão insuficiente: o perfil "${req.authUser.roleName}" não possui autorização "${operation}" em ${moduleKey}.`,
    });
  };
};
