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

function envList(name: string): string[] {
  return String(process.env[name] || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

/** Emails that receive super_admin on first verified SSO login (bootstrap only). */
export function initialAdminEmails(): string[] {
  const list = envList('INITIAL_ADMIN_EMAILS');
  return list.length ? list : ['admin@braveseguros.co.ao'];
}

/**
 * Self-service SSO provisioning policy. When ALLOWED_SSO_DOMAINS is set, only verified
 * Google identities from those domains (or pre-provisioned/invited users) may enter.
 * Set SSO_AUTO_PROVISION=false to require every user to be invited by an administrator.
 */
function canAutoProvision(email: string): boolean {
  if (process.env.SSO_AUTO_PROVISION === 'false') return initialAdminEmails().includes(email);
  const domains = envList('ALLOWED_SSO_DOMAINS');
  if (!domains.length) return true;
  const domain = email.split('@')[1] || '';
  return domains.includes(domain) || initialAdminEmails().includes(email);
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

async function loadUserFromFirebase(
  uid: string,
  email: string | undefined,
  emailVerified: boolean,
  displayName?: string
): Promise<AuthenticatedUser | null> {
  let rows = await db.select().from(users).where(eq(users.uid, uid));

  if (rows.length === 0) {
    // Never bind or create accounts from an unverified e-mail claim (account takeover vector).
    if (!email || !emailVerified) return null;
    const normalized = email.toLowerCase();

    rows = await db.select().from(users).where(eq(users.email, normalized));
    if (rows.length > 0) {
      // Bind Firebase UID to pre-provisioned institutional account (only if not bound to another UID)
      const existing = rows[0];
      if (!existing.uid.startsWith('seed-') && !existing.uid.startsWith('corp-') && existing.uid !== uid) {
        return null;
      }
      await db.update(users).set({ uid, lastLoginAt: new Date() }).where(eq(users.id, existing.id));
      rows = await db.select().from(users).where(eq(users.id, existing.id));
    } else {
      if (!canAutoProvision(normalized)) return null;
      const allRoles = await db.select().from(roles);
      const superAdminRole = allRoles.find((r) => r.code === 'super_admin');
      const employeeRole = allRoles.find((r) => r.code === 'employee') || allRoles[0];
      const isInitialOwner = initialAdminEmails().includes(normalized);
      const assignedRole = isInitialOwner && superAdminRole ? superAdminRole : employeeRole;
      const [defaultDept] = await db.select().from(departments).limit(1);

      rows = await db
        .insert(users)
        .values({
          uid,
          email: normalized,
          fullName: displayName || normalized.split('@')[0],
          roleId: assignedRole.id,
          departmentId: defaultDept ? defaultDept.id : null,
          jobTitle: isInitialOwner ? 'Director de TI & Governação' : 'Colaborador Corporativo',
          status: 'Activo',
          lastLoginAt: new Date(),
          notificationPrefsJson: { inApp: true, email: true, teams: false, slaAlerts: true, approvals: true },
        })
        .onConflictDoUpdate({ target: users.uid, set: { lastLoginAt: new Date() } })
        .returning();
    }
  }

  if (rows.length === 0) return null;
  return buildContext(rows[0]);
}

/**
 * Resolves a bearer token (local `bs_` session or Firebase ID token) into a user context.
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
  const decoded = await adminAuth.verifyIdToken(token);
  return loadUserFromFirebase(decoded.uid, decoded.email, Boolean(decoded.email_verified), decoded.name);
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
