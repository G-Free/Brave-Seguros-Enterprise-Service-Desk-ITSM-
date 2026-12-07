/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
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
  mustChangePassword: boolean;
  /** Administration rights (super admin, `*`, system or identity administration). */
  privileged: boolean;
  /** Privileged account without a second factor: only MFA enrolment is allowed until it is set up. */
  mfaSetupRequired: boolean;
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

async function buildContext(user: typeof users.$inferSelect): Promise<AuthenticatedUser> {
  const [roleRow] = await db.select().from(roles).where(eq(roles.id, user.roleId));
  const deptRow = user.departmentId
    ? (await db.select().from(departments).where(eq(departments.id, user.departmentId)))[0]
    : undefined;
  const teamRow = user.teamId
    ? (await db.select().from(teams).where(eq(teams.id, user.teamId)))[0]
    : undefined;

  // Authorisation is derived ONLY from the stored role — never from the email address.
  const roleCode = roleRow?.code || 'employee';
  const isSuperUser = roleCode === 'super_admin';
  const perms = roleRow?.permissionsJson || {};
  const privileged =
    isSuperUser || Boolean(perms['*']) || hasPermission(perms, 'system-admin', 'admin') || hasPermission(perms, 'user-access', 'admin');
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
    mustChangePassword: user.mustChangePassword,
    privileged,
    mfaSetupRequired: privileged && !user.mfaEnabled,
    roleId: user.roleId,
    roleCode,
    roleName: roleRow?.name || 'Colaborador',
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

/**
 * Resolves a local session token (`bs_…`, from the HttpOnly cookie or a Bearer header) into a
 * user context. Corporate platform: there is no self-service/SSO login — accounts are created
 * by administrators in the User & Access module.
 * Returns null for invalid, expired or revoked credentials.
 */
export async function resolveBearerToken(token: string): Promise<AuthenticatedUser | null> {
  if (!token) return null;
  if (token.startsWith('bs_')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const [row] = await db.select().from(users).where(eq(users.id, payload.userId));
    if (!row || row.uid !== payload.uid) return null;
    if ((payload.ver ?? 0) !== (row.tokenVersion ?? 0)) return null; // revoked
    return buildContext(row);
  }
  return null; // any other token type (e.g. third-party ID tokens) is rejected
}

export function readCookie(header: string | undefined, name: string): string {
  if (!header) return '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.authUser) return next(); // already authenticated by authenticateFirst for this request
  try {
    await ensureSeeded();
    const authHeader = req.headers.authorization;
    let token = '';
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else {
      token = readCookie(req.headers.cookie, 'bs_session');
      // CSRF: cookie-authenticated writes must carry a custom header (cannot be sent cross-site
      // without a CORS preflight, which this API never grants) on top of SameSite=Strict.
      if (token && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'XMLHttpRequest') {
        return res.status(403).json({ error: 'Pedido bloqueado pela protecção CSRF.' });
      }
    }
    if (!token) {
      return res.status(401).json({ error: 'Sessão não autenticada. Inicie sessão para continuar.' });
    }

    const authUser = token ? await resolveBearerToken(token).catch(() => null) : null;

    if (!authUser) {
      return res.status(401).json({ error: 'Sessão expirada, revogada ou utilizador não autorizado.' });
    }

    if (authUser.status !== 'Activo') {
      return res.status(403).json({
        error: `Acesso interdito: conta encontra-se no estado "${authUser.status}". Contacte a Segurança de TI.`,
      });
    }

    // Temporary password set by an administrator: only the password-change flow is allowed.
    if (authUser.mustChangePassword) {
      const path = (req.originalUrl || '').split('?')[0];
      const allowed = ['/api/auth/me', '/api/auth/preferences', '/api/auth/logout'];
      if (!allowed.includes(path)) {
        return res.status(403).json({ error: 'Defina uma nova palavra-passe para continuar.', code: 'PASSWORD_CHANGE_REQUIRED' });
      }
    }

    // Privileged accounts must have a second factor: until it is enrolled, only enrolment is allowed.
    if (authUser.mfaSetupRequired) {
      const path = (req.originalUrl || '').split('?')[0];
      const allowed = ['/api/auth/me', '/api/auth/logout', '/api/auth/mfa/setup', '/api/auth/mfa/confirm', '/api/auth/preferences'];
      if (!allowed.includes(path)) {
        return res.status(403).json({ error: 'Perfis de administração exigem MFA. Configure o segundo factor para continuar.', code: 'MFA_SETUP_REQUIRED' });
      }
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

/** Grants access when the profile holds the operation in ANY of the given areas (areas shared by two modules). */
export const requireAnyPermission = (moduleKeys: string[], operation: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) return res.status(401).json({ error: 'Utilizador não autenticado.' });
    if (req.authUser.roleCode === 'super_admin' || moduleKeys.some((m) => hasPermission(req.authUser!.permissions, m, operation))) return next();
    return res.status(403).json({ error: `Permissão insuficiente: o perfil "${req.authUser.roleName}" não possui autorização "${operation}" em ${moduleKeys.join(' / ')}.` });
  };
};

/**
 * Paths that authenticate by other means (login itself, machine keys checked inside the handler).
 * Everything else is authenticated BEFORE body validation, so anonymous callers learn nothing
 * about request schemas and cost no parsing work.
 */
const PUBLIC_PATHS = new Set([
  '/auth/status',
  '/auth/login',
  '/auth/bootstrap-admin',
  '/auth/demo-login',
  '/auth/recover-password',
  '/integrations/inbound-request',
  '/integrations/inbound-email',
  '/integrations/email/poll',
  '/events/ingest',
  '/inventory/ingest',
]);

export const authenticateFirst = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.method === 'OPTIONS' || PUBLIC_PATHS.has(req.path)) return next();
  return requireAuth(req, res, next);
};
