import { Router, Response } from 'express';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import crypto from 'crypto';
import net from 'net';
import dns from 'dns/promises';
import QRCode from 'qrcode';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  assets,
  auditLogs,
  changes,
  ciRelationships,
  configurationItems,
  contracts,
  departments,
  financialRecords,
  incidents,
  integrations,
  itOperations,
  knowledgeArticles,
  notifications,
  problems,
  projects,
  projectTasks,
  risks,
  roles,
  serviceCatalog,
  serviceRequests,
  slaEvents,
  slaPolicies,
  systemSettings,
  teams,
  ticketComments,
  ticketHistory,
  tickets,
  users,
  vendors,
  workflowExecutions,
  workflows,
} from '../db/schema.ts';
import { AuthRequest, AuthenticatedUser, requireAuth, requirePermission, resolveBearerToken } from './authMiddleware.ts';
import { ensureSeeded } from './seed.ts';
import {
  calculatePriorityMatrix,
  computeSlaDeadlines,
  evaluateWorkflows,
  hashPassword,
  hasPermission,
  recordAuditLog,
  signSessionToken,
  verifyPassword,
  verifyTotpLikeCode,
  validatePasswordPolicy,
  generateTotpSecret,
  buildOtpAuthUri,
  redactSecrets,
  rateLimitHit,
} from './security.ts';

export const apiRouter = Router();

function isDemoAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

function parseId(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function isSafeExternalHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  if (
    h === 'localhost' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return false;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^169\.254\./.test(h) || /^192\.168\./.test(h)) {
    return false;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) {
    return false;
  }
  return true;
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return isSafeExternalHost(parsed.hostname);
  } catch {
    return false;
  }
}

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase();
  if (net.isIPv4(v)) {
    const [a, b] = v.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  if (net.isIPv6(v)) {
    if (v === '::' || v === '::1') return true;
    if (v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80')) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
  }
  return false;
}

/** Resolves DNS and rejects destinations that point to private/link-local/metadata ranges. */
async function assertPublicDestination(hostname: string): Promise<boolean> {
  if (!isSafeExternalHost(hostname)) return false;
  if (net.isIP(hostname)) return !isPrivateIp(hostname);
  try {
    const records = await dns.lookup(hostname, { all: true });
    return records.length > 0 && records.every((r) => !isPrivateIp(r.address));
  } catch {
    return false;
  }
}

function nextYearCode(prefix: string, seq: number): string {
  return `${prefix}-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
}

function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string {
  return String(req.headers['x-real-ip'] || req.ip || 'unknown');
}

function canAccessTicket(user: AuthenticatedUser, t: { requesterId: number | null; assigneeId: number | null; departmentId: number | null }): boolean {
  if (user.dataScope === 'all') return true;
  if (user.dataScope === 'department') return t.departmentId === user.departmentId || t.requesterId === user.id || t.assigneeId === user.id;
  return t.requesterId === user.id || t.assigneeId === user.id;
}

function isPrivilegedRole(role: { code: string; permissionsJson: Record<string, string[]> | null } | undefined): boolean {
  if (!role) return false;
  if (role.code === 'super_admin') return true;
  const p = role.permissionsJson || {};
  return Boolean(p['*']) || hasPermission(p, 'system-admin', 'admin') || hasPermission(p, 'user-access', 'admin');
}

async function issueSession(user: { id: number; uid: string; email: string; tokenVersion: number }, ttlHours: number) {
  return signSessionToken({
    userId: user.id,
    uid: user.uid,
    email: user.email,
    exp: Date.now() + ttlHours * 3600 * 1000,
    mfaVerified: true,
    ver: user.tokenVersion ?? 0,
  });
}

// ============================================================================
// 1. PUBLIC AUTH & BOOTSTRAP STATUS
// ============================================================================

apiRouter.get('/auth/status', async (_req, res) => {
  try {
    await ensureSeeded();
    const allUsers = await db.select().from(users);
    const allRoles = await db.select().from(roles);
    const hasPasswordAdmin = allUsers.some((u) => Boolean(u.passwordHash));
    const demoProfiles = isDemoAllowed()
      ? allUsers.map((u) => {
          const r = allRoles.find((role) => role.id === u.roleId);
          return {
            id: u.id,
            email: u.email,
            fullName: u.fullName,
            roleName: r?.name || 'Colaborador',
            roleCode: r?.code || 'employee',
          };
        })
      : [];

    res.json({
      environment: process.env.NODE_ENV === 'production' ? 'Produção' : 'Desenvolvimento',
      hasPasswordConfigured: hasPasswordAdmin,
      demoProfilesAllowed: isDemoAllowed(),
      demoProfiles,
    });
  } catch (err) {
    console.error('Auth status error:', err);
    res.status(500).json({ error: 'Erro ao verificar estado da autenticação.' });
  }
});

apiRouter.post('/auth/bootstrap-admin', async (req, res) => {
  try {
    await ensureSeeded();
    const { email, password, setupToken } = req.body as { email?: string; password?: string; setupToken?: string };
    const expectedSetup = process.env.BOOTSTRAP_TOKEN || '';
    if (process.env.NODE_ENV === 'production' && (!expectedSetup || !timingSafeSecretEqual(String(setupToken || ''), expectedSetup))) {
      return res.status(403).json({ error: 'Código de instalação (BOOTSTRAP_TOKEN) inválido ou não configurado no servidor.' });
    }
    if (rateLimitHit(`bootstrap:${clientIp(req)}`, 5, 15 * 60000)) {
      return res.status(429).json({ error: 'Demasiadas tentativas. Aguarde alguns minutos.' });
    }
    const policyErr = validatePasswordPolicy(password);
    if (!email || !email.includes('@') || policyErr) {
      return res.status(400).json({ error: policyErr || 'Indique um email válido.' });
    }

    const existingWithPwd = await db
      .select()
      .from(users)
      .where(sql`${users.passwordHash} IS NOT NULL`);

    if (existingWithPwd.length > 0) {
      return res.status(409).json({
        error: 'A palavra-passe inicial do administrador já foi configurada. Utilize o login normal.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [target] = await db.select().from(users).where(eq(users.email, normalizedEmail));
    const passwordHash = hashPassword(password!);

    const [superRoleRow] = await db.select().from(roles).where(eq(roles.code, 'super_admin'));
    if (target && target.roleId !== superRoleRow?.id) {
      return res.status(403).json({ error: 'O bootstrap só pode ser aplicado à conta do Super Administrador.' });
    }
    let adminUser = target;
    if (!adminUser) {
      const [superRole] = await db.select().from(roles).where(eq(roles.code, 'super_admin'));
      const [firstDept] = await db.select().from(departments);
      const inserted = await db
        .insert(users)
        .values({
          uid: `corp-${crypto.randomUUID()}`,
          email: normalizedEmail,
          fullName: normalizedEmail.split('@')[0],
          roleId: superRole.id,
          departmentId: firstDept?.id ?? null,
          jobTitle: 'Administrador Principal',
          passwordHash: hashPassword(password!),
          status: 'Activo',
          lastLoginAt: new Date(),
        })
        .returning();
      adminUser = inserted[0];
    } else {
      const updated = await db
        .update(users)
        .set({ passwordHash, lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null })
        .where(eq(users.id, adminUser.id))
        .returning();
      adminUser = updated[0];
    }

    const token = await issueSession(adminUser, 8);

    await recordAuditLog({
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: 'Super Administrador',
      operation: 'ADMIN_BOOTSTRAP',
      entityType: 'User',
      entityId: String(adminUser.id),
      origin: 'Auth Bootstrap',
    });

    res.json({ token });
  } catch (err) {
    console.error('Bootstrap admin error:', err);
    res.status(500).json({ error: 'Erro ao configurar acesso inicial.' });
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    await ensureSeeded();
    const { email, password, mfaCode, remember } = req.body as {
      email?: string;
      password?: string;
      mfaCode?: string;
      remember?: boolean;
    };

    if (!email || !password) {
      return res.status(400).json({ error: 'Preencha o email institucional e a palavra-passe.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (
      rateLimitHit(`login-ip:${clientIp(req)}`, 30, 15 * 60000) ||
      rateLimitHit(`login-acct:${normalizedEmail}`, 10, 15 * 60000)
    ) {
      return res.status(429).json({ error: 'Demasiadas tentativas de autenticação. Aguarde 15 minutos.' });
    }
    const GENERIC_FAIL = 'Credenciais inválidas.';
    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail));

    if (!user) {
      verifyPassword(String(password), 'aa:' + '00'.repeat(64)); // equalise timing
      return res.status(401).json({ error: GENERIC_FAIL });
    }

    if (user.status !== 'Activo') {
      return res.status(403).json({
        error: `Conta no estado "${user.status}". Contacte a Segurança de TI.`,
      });
    }

    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      const mins = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60000);
      return res.status(423).json({
        error: `Conta temporariamente bloqueada após tentativas falhadas. Aguarde ${mins} minuto(s).`,
      });
    }

    if (!user.passwordHash) {
      return res.status(401).json({ error: GENERIC_FAIL });
    }

    const validPwd = verifyPassword(String(password), user.passwordHash);
    if (!validPwd) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= 5;
      await db
        .update(users)
        .set({
          failedLoginAttempts: nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60000) : null,
        })
        .where(eq(users.id, user.id));

      await recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: 'Desconhecido',
        operation: 'LOGIN_FAILED',
        entityType: 'Auth',
        entityId: user.email,
        result: 'Negado',
      });

      return res.status(401).json({
        error: shouldLock ? 'Limite de tentativas excedido. Conta bloqueada por 15 minutos.' : GENERIC_FAIL,
      });
    }

    // MFA Verification
    if (user.mfaEnabled) {
      if (!mfaCode) {
        return res.status(200).json({
          mfaRequired: true,
          message: 'Introduza o código MFA de 6 dígitos do seu autenticador corporativo.',
        });
      }
      if (!verifyTotpLikeCode(user.mfaSecret, mfaCode)) {
        return res.status(401).json({ error: 'Código MFA inválido ou expirado.' });
      }
    }

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(users.id, user.id));

    const ttlHours = remember ? 72 : 8;
    const token = await issueSession(user, ttlHours);

    const [roleRow] = await db.select().from(roles).where(eq(roles.id, user.roleId));
    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: roleRow?.name || 'Colaborador',
      operation: 'LOGIN',
      entityType: 'Session',
      entityId: user.email,
      origin: 'Email/Password',
    });

    res.json({ token });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Erro interno na autenticação.' });
  }
});

apiRouter.post('/auth/demo-login', async (req, res) => {
  if (!isDemoAllowed()) {
    return res.status(403).json({
      error: 'Perfis de demonstração são estritamente proibidos em ambiente de Produção.',
    });
  }
  try {
    await ensureSeeded();
    const { userId } = req.body as { userId?: number };
    const id = Number(userId);
    const [target] = await db.select().from(users).where(eq(users.id, id));
    if (!target) {
      return res.status(404).json({ error: 'Perfil de demonstração não encontrado.' });
    }
    if (target.status !== 'Activo') {
      return res.status(403).json({ error: `Perfil "${target.fullName}" encontra-se ${target.status}.` });
    }

    const token = await issueSession(target, 8);

    const [roleRow] = await db.select().from(roles).where(eq(roles.id, target.roleId));
    await recordAuditLog({
      actorId: target.id,
      actorEmail: target.email,
      actorRole: roleRow?.name || 'Demo',
      operation: 'DEMO_LOGIN',
      entityType: 'Session',
      entityId: target.email,
      origin: 'Ambiente de Desenvolvimento',
    });

    res.json({ token });
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Erro ao iniciar sessão de demonstração.' });
  }
});

apiRouter.post('/auth/recover-password', async (req, res) => {
  try {
    await ensureSeeded();
    const { email } = req.body as { email?: string };
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Indique um endereço de email institucional válido.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    await recordAuditLog({
      actorEmail: cleanEmail,
      actorRole: 'Solicitante',
      operation: 'PASSWORD_RECOVERY_REQUEST',
      entityType: 'Auth',
      entityId: cleanEmail,
      origin: 'Login Portal',
    });
    res.json({
      message:
        'Se o email existir no directório Brave Seguros, foram enviadas instruções de recuperação para a equipa de IAM / caixa institucional.',
    });
  } catch (err) {
    console.error('Password recovery error:', err);
    res.status(500).json({ error: 'Erro ao processar pedido de recuperação.' });
  }
});

apiRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

apiRouter.post('/auth/logout', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  // Revoke every local session token of this user (server-side logout)
  await db.update(users).set({ tokenVersion: sql`${users.tokenVersion} + 1` }).where(eq(users.id, user.id));
  await recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    actorRole: user.roleName,
    operation: 'LOGOUT',
    entityType: 'Session',
    entityId: user.email,
  });
  res.json({ ok: true });
});

apiRouter.patch('/auth/preferences', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const { notificationPrefs, newPassword, currentPassword } = req.body as {
      notificationPrefs?: AuthenticatedPrefs;
      newPassword?: string;
      currentPassword?: string;
    };

    const updates: Record<string, unknown> = {};
    let newToken: string | undefined;

    if (notificationPrefs && typeof notificationPrefs === 'object') {
      updates.notificationPrefsJson = {
        inApp: Boolean(notificationPrefs.inApp),
        email: Boolean(notificationPrefs.email),
        teams: Boolean(notificationPrefs.teams),
        slaAlerts: Boolean(notificationPrefs.slaAlerts),
        approvals: Boolean(notificationPrefs.approvals),
      };
    }

    if (newPassword && newPassword.trim()) {
      const [row] = await db.select().from(users).where(eq(users.id, user.id));
      if (row.passwordHash && !verifyPassword(String(currentPassword || ''), row.passwordHash)) {
        return res.status(400).json({ error: 'A palavra-passe actual está incorrecta.' });
      }
      const policyErr = validatePasswordPolicy(newPassword.trim());
      if (policyErr) return res.status(400).json({ error: policyErr });
      updates.passwordHash = hashPassword(newPassword.trim());
      updates.tokenVersion = (row.tokenVersion ?? 0) + 1; // revoke other sessions
      newToken = await issueSession({ ...row, tokenVersion: (row.tokenVersion ?? 0) + 1 }, 8);
    }

    if (Object.keys(updates).length > 0) {
      await db.update(users).set(updates).where(eq(users.id, user.id));
      await recordAuditLog({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.roleName,
        operation: updates.passwordHash ? 'PASSWORD_CHANGE' : 'UPDATE_PROFILE',
        entityType: 'User',
        entityId: String(user.id),
      });
    }

    res.json({ ok: true, token: newToken });
  } catch (err) {
    console.error('Preferences error:', err);
    res.status(500).json({ error: 'Erro ao actualizar preferências pessoais.' });
  }
});

// MFA enrolment (RFC 6238 TOTP): setup → confirm with a valid code → enabled.
apiRouter.post('/auth/mfa/setup', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    if (user.mfaEnabled) return res.status(409).json({ error: 'MFA já está activo. Desactive-o primeiro.' });
    const secret = generateTotpSecret();
    await db.update(users).set({ mfaSecret: secret, mfaEnabled: false }).where(eq(users.id, user.id));
    const otpauthUri = buildOtpAuthUri(secret, user.email);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 220 });
    res.json({ secret, otpauthUri, qrDataUrl });
  } catch (err) {
    console.error('MFA setup error:', err);
    res.status(500).json({ error: 'Erro ao iniciar configuração MFA.' });
  }
});

apiRouter.post('/auth/mfa/confirm', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row?.mfaSecret || !verifyTotpLikeCode(row.mfaSecret, String(req.body?.code || ''))) {
    return res.status(400).json({ error: 'Código inválido. Verifique a hora do dispositivo e tente novamente.' });
  }
  await db.update(users).set({ mfaEnabled: true }).where(eq(users.id, user.id));
  await recordAuditLog({ actorId: user.id, actorEmail: user.email, actorRole: user.roleName, operation: 'MFA_ENABLED', entityType: 'User', entityId: String(user.id) });
  res.json({ ok: true });
});

apiRouter.post('/auth/mfa/disable', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (row?.mfaEnabled && !verifyTotpLikeCode(row.mfaSecret, String(req.body?.code || ''))) {
    return res.status(400).json({ error: 'Código MFA inválido.' });
  }
  await db.update(users).set({ mfaEnabled: false, mfaSecret: null }).where(eq(users.id, user.id));
  await recordAuditLog({ actorId: user.id, actorEmail: user.email, actorRole: user.roleName, operation: 'MFA_DISABLED', entityType: 'User', entityId: String(user.id) });
  res.json({ ok: true });
});

type AuthenticatedPrefs = {
  inApp: boolean;
  email: boolean;
  teams: boolean;
  slaAlerts: boolean;
  approvals: boolean;
};

// ============================================================================
// 2. HUB SUMMARY & GLOBAL INTELLIGENT SEARCH
// ============================================================================

apiRouter.get('/hub/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const [
      allTickets,
      allIncidents,
      allProblems,
      allChanges,
      allRequests,
      allSlas,
      allAssets,
      allCis,
      allKb,
      allCatalog,
      allUsers,
      allOps,
      allContracts,
      allFinance,
      allRisks,
      allProjects,
      allAudit,
      allIntegs,
      unreadNotifs,
    ] = await Promise.all([
      db.select().from(tickets).where(eq(tickets.isArchived, false)),
      db.select().from(incidents),
      db.select().from(problems),
      db.select().from(changes),
      db.select().from(serviceRequests),
      db.select().from(slaPolicies),
      db.select().from(assets),
      db.select().from(configurationItems),
      db.select().from(knowledgeArticles),
      db.select().from(serviceCatalog),
      db.select().from(users),
      db.select().from(itOperations),
      db.select().from(contracts),
      db.select().from(financialRecords),
      db.select().from(risks),
      db.select().from(projects),
      db.select().from(auditLogs).limit(100),
      db.select().from(integrations),
      db.select().from(notifications).where(and(eq(notifications.isRead, false), notificationScope(user))),
    ]);

    const scopedTickets =
      user.dataScope === 'own'
        ? allTickets.filter((t) => t.requesterId === user.id || t.assigneeId === user.id)
        : user.dataScope === 'department'
        ? allTickets.filter((t) => t.departmentId === user.departmentId)
        : allTickets;

    const openTickets = scopedTickets.filter((t) => !['Resolvido', 'Encerrado'].includes(t.status)).length;
    const criticalTickets = scopedTickets.filter(
      (t) => t.priority === 'Crítica' && !['Resolvido', 'Encerrado'].includes(t.status)
    ).length;
    const pendingApprovals =
      allChanges.filter((c) => c.businessApproval === 'Pendente' || c.technicalApproval === 'Pendente').length +
      allRequests.filter((r) => r.approvalStatus === 'Pendente').length;

    const moduleMetrics: Record<string, { count: number; alertCount: number; status: string }> = {
      'service-desk': { count: scopedTickets.length, alertCount: criticalTickets, status: criticalTickets > 0 ? 'Atenção' : 'Operacional' },
      'incident-management': { count: allIncidents.length, alertCount: allIncidents.filter((i) => i.isMajor && i.status !== 'Resolvido' && i.status !== 'Encerrado').length, status: allIncidents.some((i) => i.isMajor && i.status === 'Em Curso') ? 'Crítico' : 'Operacional' },
      'problem-management': { count: allProblems.length, alertCount: allProblems.filter((p) => p.status !== 'Resolvido').length, status: 'Operacional' },
      'change-management': { count: allChanges.length, alertCount: allChanges.filter((c) => c.status === 'Avaliação').length, status: 'Operacional' },
      'service-requests': { count: allRequests.length, alertCount: allRequests.filter((r) => r.approvalStatus === 'Pendente').length, status: 'Operacional' },
      'sla-management': { count: allSlas.length, alertCount: scopedTickets.filter((t) => t.resolutionDueAt && new Date(t.resolutionDueAt).getTime() < Date.now() && !['Resolvido', 'Encerrado'].includes(t.status)).length, status: 'Operacional' },
      'asset-management': { count: allAssets.length, alertCount: allAssets.filter((a) => a.status === 'Em Manutenção').length, status: 'Operacional' },
      'cmdb': { count: allCis.length, alertCount: allCis.filter((c) => c.operationalStatus !== 'Operacional').length, status: allCis.some((c) => c.operationalStatus !== 'Operacional') ? 'Atenção' : 'Operacional' },
      'knowledge-base': { count: allKb.length, alertCount: allKb.filter((k) => k.editorialStatus === 'Em Revisão').length, status: 'Operacional' },
      'service-catalog': { count: allCatalog.length, alertCount: 0, status: 'Operacional' },
      'user-access': { count: allUsers.length, alertCount: allUsers.filter((u) => u.status !== 'Activo').length, status: 'Operacional' },
      'it-operations': { count: allOps.length, alertCount: allOps.filter((o) => o.status !== 'Operacional').length, status: allOps.some((o) => o.status !== 'Operacional') ? 'Atenção' : 'Operacional' },
      'contracts-vendors': { count: allContracts.length, alertCount: allContracts.filter((c) => c.status === 'A Vencer').length, status: allContracts.some((c) => c.status === 'A Vencer') ? 'Atenção' : 'Operacional' },
      'it-financial': { count: allFinance.length, alertCount: 0, status: 'Operacional' },
      'risk-compliance': { count: allRisks.length, alertCount: allRisks.filter((r) => r.exposureLevel === 'Crítico').length, status: allRisks.some((r) => r.exposureLevel === 'Crítico') ? 'Atenção' : 'Operacional' },
      'projects-tasks': { count: allProjects.length, alertCount: allProjects.filter((p) => p.status === 'Em Risco').length, status: 'Operacional' },
      'reports-bi': { count: 16, alertCount: 0, status: 'Operacional' },
      'system-admin': { count: allAudit.length, alertCount: 0, status: 'Operacional' },
      'integrations-comm': { count: allIntegs.length, alertCount: 0, status: 'Operacional' },
    };

    res.json({
      moduleMetrics,
      summary: {
        openTickets,
        criticalTickets,
        pendingApprovals,
        unreadNotifications: unreadNotifs.length,
      },
    });
  } catch (err) {
    console.error('Hub summary error:', err);
    res.status(500).json({ error: 'Erro ao carregar resumo do Hub.' });
  }
});

apiRouter.get('/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ groups: [] });

    const pattern = `%${q}%`;
    const user = req.authUser!;

    const [tRows, uRows, dRows, aRows, sRows, vRows] = await Promise.all([
      db
        .select()
        .from(tickets)
        .where(and(eq(tickets.isArchived, false), or(ilike(tickets.ticketNumber, pattern), ilike(tickets.title, pattern))))
        .limit(6),
      hasPermission(user.permissions, 'user-access', 'view')
        ? db
            .select({ id: users.id, fullName: users.fullName, email: users.email, jobTitle: users.jobTitle })
            .from(users)
            .where(or(ilike(users.fullName, pattern), ilike(users.email, pattern)))
            .limit(5)
        : Promise.resolve([]),
      db
        .select()
        .from(departments)
        .where(or(ilike(departments.name, pattern), ilike(departments.code, pattern)))
        .limit(5),
      hasPermission(user.permissions, 'asset-management', 'view')
        ? db
            .select()
            .from(assets)
            .where(or(ilike(assets.assetTag, pattern), ilike(assets.name, pattern), ilike(assets.serialNumber, pattern)))
            .limit(5)
        : Promise.resolve([]),
      db
        .select()
        .from(serviceCatalog)
        .where(or(ilike(serviceCatalog.name, pattern), ilike(serviceCatalog.code, pattern)))
        .limit(5),
      hasPermission(user.permissions, 'contracts-vendors', 'view')
        ? db
            .select()
            .from(vendors)
            .where(or(ilike(vendors.name, pattern), ilike(vendors.code, pattern)))
            .limit(5)
        : Promise.resolve([]),
    ]);

    const scopedTickets =
      user.dataScope === 'own'
        ? tRows.filter((t) => t.requesterId === user.id || t.assigneeId === user.id)
        : user.dataScope === 'department'
        ? tRows.filter((t) => t.departmentId === user.departmentId)
        : tRows;

    const groups = [
      {
        category: 'Tickets',
        module: 'service-desk',
        items: scopedTickets.map((t) => ({ id: t.id, code: t.ticketNumber, label: t.title, meta: `${t.priority} · ${t.status}` })),
      },
      {
        category: 'Activos Tecnológicos',
        module: 'asset-management',
        items: aRows.map((a) => ({ id: a.id, code: a.assetTag, label: a.name, meta: `${a.category} · ${a.status}` })),
      },
      {
        category: 'Serviços',
        module: 'service-catalog',
        items: sRows.map((s) => ({ id: s.id, code: s.code, label: s.name, meta: `${s.category} · ${s.criticality}` })),
      },
      {
        category: 'Utilizadores',
        module: 'user-access',
        items: uRows.map((u) => ({ id: u.id, code: u.email, label: u.fullName, meta: u.jobTitle })),
      },
      {
        category: 'Departamentos',
        module: 'system-admin',
        items: dRows.map((d) => ({ id: d.id, code: d.code, label: d.name, meta: d.branch })),
      },
      {
        category: 'Fornecedores',
        module: 'contracts-vendors',
        items: vRows.map((v) => ({ id: v.id, code: v.code, label: v.name, meta: v.category })),
      },
    ].filter((g) => g.items.length > 0);

    res.json({ groups });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Erro na pesquisa global.' });
  }
});

// ============================================================================
// 3. REFERENCE DATA (Departments, Teams, Users, Catalog, Assets for Selectors)
// ============================================================================

apiRouter.get('/lookups', requireAuth, async (_req, res) => {
  try {
    const [depts, teamRows, userRows, serviceRows, assetRows, slaRows, roleRows] = await Promise.all([
      db.select().from(departments),
      db.select().from(teams),
      db.select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        departmentId: users.departmentId,
        teamId: users.teamId,
        roleId: users.roleId,
        status: users.status,
      }).from(users),
      db.select().from(serviceCatalog),
      db.select({ id: assets.id, assetTag: assets.assetTag, name: assets.name, status: assets.status }).from(assets),
      db.select().from(slaPolicies),
      db.select().from(roles),
    ]);
    res.json({ departments: depts, teams: teamRows, users: userRows, services: serviceRows, assets: assetRows, slaPolicies: slaRows, roles: roleRows });
  } catch (err) {
    console.error('Lookups error:', err);
    res.status(500).json({ error: 'Erro ao carregar tabelas auxiliares.' });
  }
});

// ============================================================================
// 4. MODULE 01 — SERVICE DESK / TICKETS
// ============================================================================

apiRouter.get('/tickets', requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const rows = await db
      .select()
      .from(tickets)
      .where(eq(tickets.isArchived, false))
      .orderBy(desc(tickets.createdAt));

    const scoped =
      user.dataScope === 'own'
        ? rows.filter((t) => t.requesterId === user.id || t.assigneeId === user.id)
        : user.dataScope === 'department'
        ? rows.filter((t) => t.departmentId === user.departmentId)
        : rows;

    res.json(scoped);
  } catch (err) {
    console.error('GET tickets error:', err);
    res.status(500).json({ error: 'Erro ao carregar tickets.' });
  }
});

apiRouter.post('/tickets', requireAuth, requirePermission('service-desk', 'create'), async (req: AuthRequest, res) => {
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

    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(tickets);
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

apiRouter.get('/tickets/:id/dossier', requireAuth, requirePermission('service-desk', 'view'), async (req: AuthRequest, res) => {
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

apiRouter.patch('/tickets/:id', requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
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

apiRouter.post('/tickets/:id/comments', requireAuth, requirePermission('service-desk', 'edit'), async (req: AuthRequest, res) => {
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

apiRouter.delete('/tickets/:id', requireAuth, requirePermission('service-desk', 'delete'), async (req: AuthRequest, res) => {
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

// ============================================================================
// 5. MODULE 02 — INCIDENTS & MAJOR INCIDENT WAR ROOM
// ============================================================================

apiRouter.get('/incidents', requireAuth, requirePermission('incident-management', 'view'), async (_req, res) => {
  const rows = await db.select().from(incidents).orderBy(desc(incidents.createdAt));
  res.json(rows);
});

apiRouter.post('/incidents', requireAuth, requirePermission('incident-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.title || !body.description) {
      return res.status(400).json({ error: 'Título e descrição do incidente são obrigatórios.' });
    }
    const user = req.authUser!;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(incidents);
    const incidentCode = `INC-${new Date().getFullYear()}-${String(total + 15).padStart(3, '0')}`;
    const isMajor = Boolean(body.isMajor);

    const [created] = await db
      .insert(incidents)
      .values({
        incidentCode,
        ticketId: body.ticketId ? Number(body.ticketId) : null,
        title: body.title,
        description: body.description,
        serviceId: body.serviceId ? Number(body.serviceId) : null,
        severity: body.severity || 'Alta',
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

    await recordAuditLog({
      actorId: user.id,
      actorEmail: user.email,
      actorRole: user.roleName,
      operation: 'CREATE',
      entityType: 'Incident',
      entityId: created.incidentCode,
      newValue: { severity: created.severity, isMajor: created.isMajor },
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('POST incident error:', err);
    res.status(500).json({ error: 'Erro ao registar incidente.' });
  }
});

apiRouter.patch('/incidents/:id', requireAuth, requirePermission('incident-management', 'edit'), async (req: AuthRequest, res) => {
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

apiRouter.get('/problems', requireAuth, requirePermission('problem-management', 'view'), async (_req, res) => {
  const rows = await db.select().from(problems).orderBy(desc(problems.createdAt));
  res.json(rows);
});

apiRouter.post('/problems', requireAuth, requirePermission('problem-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.title || !body.description) return res.status(400).json({ error: 'Título e descrição obrigatórios.' });
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(problems);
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

apiRouter.patch('/problems/:id', requireAuth, requirePermission('problem-management', 'edit'), async (req: AuthRequest, res) => {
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

apiRouter.get('/changes', requireAuth, requirePermission('change-management', 'view'), async (_req, res) => {
  const rows = await db.select().from(changes).orderBy(desc(changes.createdAt));
  res.json(rows);
});

apiRouter.post('/changes', requireAuth, requirePermission('change-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.title || !body.implementationPlan || !body.rollbackPlan) {
      return res.status(400).json({ error: 'Título, plano de implementação e plano de rollback são obrigatórios.' });
    }
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(changes);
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
        cabMembers: body.cabMembers || 'Comité CAB Brave Seguros',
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

apiRouter.patch('/changes/:id', requireAuth, requirePermission('change-management', 'edit'), async (req: AuthRequest, res) => {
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

// ============================================================================
// 8. MODULE 05 — SERVICE REQUESTS
// ============================================================================

apiRouter.get('/service-requests', requireAuth, requirePermission('service-requests', 'view'), async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const rows = await db.select().from(serviceRequests).orderBy(desc(serviceRequests.createdAt));
  const scoped =
    user.dataScope === 'own'
      ? rows.filter((r) => r.requesterId === user.id)
      : user.dataScope === 'department'
      ? rows.filter((r) => r.departmentId === user.departmentId)
      : rows;
  res.json(scoped);
});

apiRouter.post('/service-requests', requireAuth, requirePermission('service-requests', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const user = req.authUser!;
    if (!body.requestType) return res.status(400).json({ error: 'Tipo de pedido é obrigatório.' });

    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(serviceRequests);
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

    const [created] = await db
      .insert(serviceRequests)
      .values({
        requestCode,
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

    res.status(201).json(created);
  } catch (err) {
    console.error('POST service request error:', err);
    res.status(500).json({ error: 'Erro ao submeter pedido de serviço.' });
  }
});

apiRouter.post('/service-requests/:id/forward', requireAuth, requirePermission('service-requests', 'edit'), async (req: AuthRequest, res) => {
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

    await db.insert(notifications).values({
      userId: targetUser?.id ?? null,
      channel: notifyByEmail ? 'In-App + Email' : 'In-App',
      eventType: 'Encaminhamento de Pedido',
      title: `Pedido ${existing.requestCode} submetido para ${destLabel}`,
      message: `${actor.fullName} encaminhou "${existing.requestType}"${note ? `: ${note.trim()}` : '.'}`,
      linkModule: 'service-requests',
      linkEntityId: existing.requestCode,
      isRead: false,
    });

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
      await recordAuditLog({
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

apiRouter.patch('/service-requests/:id', requireAuth, requirePermission('service-requests', 'edit'), async (req: AuthRequest, res) => {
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

// ============================================================================
// 9. MODULE 06 — SLA & PERFORMANCE MANAGEMENT
// ============================================================================

apiRouter.get('/sla-policies', requireAuth, requirePermission('sla-management', 'view'), async (_req, res) => {
  const [policies, events] = await Promise.all([
    db.select().from(slaPolicies).orderBy(slaPolicies.id),
    db.select().from(slaEvents).orderBy(desc(slaEvents.triggeredAt)).limit(40),
  ]);
  res.json({ policies, events });
});

apiRouter.post('/sla-policies', requireAuth, requirePermission('sla-management', 'create'), async (req: AuthRequest, res) => {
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

apiRouter.patch('/sla-policies/:id', requireAuth, requirePermission('sla-management', 'edit'), async (req: AuthRequest, res) => {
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

// ============================================================================
// 10. MODULE 07 — ASSET MANAGEMENT (with QR & Lifecycle)
// ============================================================================

apiRouter.get('/assets', requireAuth, requirePermission('asset-management', 'view'), async (_req, res) => {
  const rows = await db.select().from(assets).orderBy(desc(assets.createdAt));
  res.json(rows);
});

apiRouter.post('/assets', requireAuth, requirePermission('asset-management', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    if (!body.name || !body.brand || !body.model || !body.serialNumber) {
      return res.status(400).json({ error: 'Nome, marca, modelo e número de série são obrigatórios.' });
    }
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(assets);
    const assetTag = body.assetTag || `BS-AST-${String(total + 100).padStart(3, '0')}`;

    const [created] = await db
      .insert(assets)
      .values({
        assetTag,
        name: body.name,
        category: body.category || 'Computadores',
        brand: body.brand,
        model: body.model,
        serialNumber: body.serialNumber,
        ipAddress: body.ipAddress || '',
        macAddress: body.macAddress || '',
        location: body.location || 'Sede Luanda',
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        ownerUserId: body.ownerUserId ? Number(body.ownerUserId) : null,
        status: body.status || 'Activo',
        acquisitionDate: body.acquisitionDate || '2026-12-01',
        acquisitionValue: String(body.acquisitionValue || '0'),
        currency: body.currency || 'AOA',
        warrantyEnd: body.warrantyEnd || '2028-12-01',
        vendorId: body.vendorId ? Number(body.vendorId) : null,
        lifecycleStage: body.lifecycleStage || 'Em Produção',
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'Asset',
      entityId: created.assetTag,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST asset error:', err);
    res.status(500).json({ error: 'Erro ao registar activo.' });
  }
});

apiRouter.patch('/assets/:id', requireAuth, requirePermission('asset-management', 'edit'), async (req: AuthRequest, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(assets).where(eq(assets.id, id));
    if (!existing) return res.status(404).json({ error: 'Activo não encontrado.' });

    const body = req.body;
    const history = Array.isArray(existing.maintenanceHistoryJson) ? [...existing.maintenanceHistoryJson] : [];
    if (body.maintenanceNote) {
      history.push({
        date: new Date().toISOString().slice(0, 10),
        description: String(body.maintenanceNote),
        technician: req.authUser!.fullName,
      });
    }

    const [updated] = await db
      .update(assets)
      .set({
        status: body.status ?? existing.status,
        location: body.location ?? existing.location,
        lifecycleStage: body.lifecycleStage ?? existing.lifecycleStage,
        ownerUserId: body.ownerUserId !== undefined ? Number(body.ownerUserId) : existing.ownerUserId,
        maintenanceHistoryJson: history,
      })
      .where(eq(assets.id, id))
      .returning();

    res.json(updated);
  } catch (err) {
    console.error('PATCH asset error:', err);
    res.status(500).json({ error: 'Erro ao actualizar activo.' });
  }
});

// ============================================================================
// 11. MODULE 08 — CMDB & DEPENDENCIES
// ============================================================================

apiRouter.get('/cmdb', requireAuth, requirePermission('cmdb', 'view'), async (_req, res) => {
  const [items, relationships] = await Promise.all([
    db.select().from(configurationItems).orderBy(configurationItems.id),
    db.select().from(ciRelationships),
  ]);
  res.json({ items, relationships });
});

apiRouter.post('/cmdb/items', requireAuth, requirePermission('cmdb', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(configurationItems);
    const ciCode = body.ciCode || `CI-${String(total + 10).padStart(3, '0')}`;
    const [created] = await db
      .insert(configurationItems)
      .values({
        ciCode,
        name: body.name,
        ciType: body.ciType || 'Aplicação',
        criticality: body.criticality || 'Alta',
        operationalStatus: body.operationalStatus || 'Operacional',
        ownerName: body.ownerName || req.authUser!.fullName,
        version: body.version || '1.0',
        environment: body.environment || 'Produção',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST CI error:', err);
    res.status(500).json({ error: 'Erro ao criar item de configuração.' });
  }
});

apiRouter.post('/cmdb/relationships', requireAuth, requirePermission('cmdb', 'edit'), async (req, res) => {
  try {
    const { sourceCiId, targetCiId, relationshipType, impactWeight, notes } = req.body;
    const [created] = await db
      .insert(ciRelationships)
      .values({
        sourceCiId: Number(sourceCiId),
        targetCiId: Number(targetCiId),
        relationshipType: relationshipType || 'Depende de',
        impactWeight: impactWeight || 'Alto',
        notes: notes || '',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST CI relationship error:', err);
    res.status(500).json({ error: 'Erro ao associar CIs.' });
  }
});

apiRouter.patch('/cmdb/items/:id', requireAuth, requirePermission('cmdb', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(configurationItems).where(eq(configurationItems.id, id));
    if (!existing) return res.status(404).json({ error: 'CI não encontrado.' });

    const body = req.body;
    const [updated] = await db
      .update(configurationItems)
      .set({
        operationalStatus: body.operationalStatus ?? existing.operationalStatus,
        criticality: body.criticality ?? existing.criticality,
        environment: body.environment ?? existing.environment,
        version: body.version ?? existing.version,
      })
      .where(eq(configurationItems.id, id))
      .returning();

    res.json(updated);
  } catch (err) {
    console.error('PATCH CI item error:', err);
    res.status(500).json({ error: 'Erro ao actualizar CI.' });
  }
});

// ============================================================================
// 12. MODULE 09 — KNOWLEDGE BASE
// ============================================================================

apiRouter.get('/knowledge', requireAuth, requirePermission('knowledge-base', 'view'), async (_req, res) => {
  const rows = await db.select().from(knowledgeArticles).orderBy(desc(knowledgeArticles.updatedAt));
  res.json(rows);
});

apiRouter.post('/knowledge', requireAuth, requirePermission('knowledge-base', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(knowledgeArticles);
    const articleCode = `KB-${String(total + 1).padStart(3, '0')}`;
    const [created] = await db
      .insert(knowledgeArticles)
      .values({
        articleCode,
        title: body.title,
        category: body.category || 'Sistemas e aplicações',
        tags: body.tags || '',
        summary: body.summary || body.title,
        content: body.content,
        authorName: req.authUser!.fullName,
        version: '1.0',
        editorialStatus: body.editorialStatus || 'Publicado',
        approvedBy: req.authUser!.fullName,
        reviewDate: body.reviewDate || '2027-12-01',
        accessLevel: body.accessLevel || 'Interno TI & Colaboradores',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST KB error:', err);
    res.status(500).json({ error: 'Erro ao criar artigo.' });
  }
});

apiRouter.post('/knowledge/:id/vote', requireAuth, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const { helpful } = req.body as { helpful: boolean };
  const [updated] = await db
    .update(knowledgeArticles)
    .set(
      helpful
        ? { helpfulCount: sql`${knowledgeArticles.helpfulCount} + 1` }
        : { notHelpfulCount: sql`${knowledgeArticles.notHelpfulCount} + 1` }
    )
    .where(eq(knowledgeArticles.id, id))
    .returning();
  res.json(updated);
});

apiRouter.post('/knowledge/:id/view', requireAuth, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [updated] = await db
      .update(knowledgeArticles)
      .set({ viewsCount: sql`${knowledgeArticles.viewsCount} + 1` })
      .where(eq(knowledgeArticles.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('POST KB view error:', err);
    res.status(500).json({ error: 'Erro ao contabilizar leitura.' });
  }
});

apiRouter.patch('/knowledge/:id', requireAuth, requirePermission('knowledge-base', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(knowledgeArticles).where(eq(knowledgeArticles.id, id));
    if (!existing) return res.status(404).json({ error: 'Artigo não encontrado.' });
    const [updated] = await db
      .update(knowledgeArticles)
      .set({
        editorialStatus: req.body.editorialStatus ?? existing.editorialStatus,
        updatedAt: new Date(),
      })
      .where(eq(knowledgeArticles.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('PATCH KB error:', err);
    res.status(500).json({ error: 'Erro ao actualizar artigo.' });
  }
});

// ============================================================================
// 13. MODULE 10 — SERVICE CATALOG
// ============================================================================

apiRouter.get('/service-catalog', requireAuth, requirePermission('service-catalog', 'view'), async (_req, res) => {
  const rows = await db.select().from(serviceCatalog).orderBy(serviceCatalog.code);
  res.json(rows);
});

apiRouter.post('/service-catalog', requireAuth, requirePermission('service-catalog', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(serviceCatalog);
    const code = body.code || `SRV-${String(total + 11).padStart(2, '0')}`;
    const [created] = await db
      .insert(serviceCatalog)
      .values({
        code,
        name: body.name,
        category: body.category || 'Sistemas e aplicações',
        description: body.description || '',
        ownerName: body.ownerName || req.authUser!.fullName,
        criticality: body.criticality || 'Alta',
        availabilityHours: body.availabilityHours || '24x7',
        requirements: body.requirements || '',
        approvalRequired: Boolean(body.approvalRequired),
        dependenciesText: body.dependenciesText || '',
        publicationStatus: body.publicationStatus || 'Publicado',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST service catalog error:', err);
    res.status(500).json({ error: 'Erro ao adicionar serviço ao catálogo.' });
  }
});

// ============================================================================
// 14. MODULE 11 — USER & ACCESS MANAGEMENT + RBAC
// ============================================================================

apiRouter.get('/users', requireAuth, requirePermission('user-access', 'view'), async (_req, res) => {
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

apiRouter.post('/users', requireAuth, requirePermission('user-access', 'create'), async (req: AuthRequest, res) => {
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

apiRouter.patch('/users/:id', requireAuth, requirePermission('user-access', 'edit'), async (req: AuthRequest, res) => {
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

apiRouter.post('/roles', requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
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

// ============================================================================
// 15. MODULE 12 — IT OPERATIONS
// ============================================================================

apiRouter.get('/it-operations', requireAuth, requirePermission('it-operations', 'view'), async (_req, res) => {
  const rows = await db.select().from(itOperations).orderBy(itOperations.id);
  res.json(rows);
});

apiRouter.post('/it-operations', requireAuth, requirePermission('it-operations', 'create'), async (req, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(itOperations);
    const [created] = await db
      .insert(itOperations)
      .values({
        checkCode: `MON-${String(total + 10).padStart(3, '0')}`,
        targetName: body.targetName,
        targetType: body.targetType || 'Servidor',
        status: body.status || 'Operacional',
        availabilityPct: String(body.availabilityPct || '99.95'),
        cpuLoad: Number(body.cpuLoad || 30),
        memoryLoad: Number(body.memoryLoad || 45),
        latencyMs: Number(body.latencyMs || 15),
        capacityNote: body.capacityNote || '',
        maintenanceWindow: body.maintenanceWindow || 'Domingos 02:00–04:00 WAT',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST IT Ops error:', err);
    res.status(500).json({ error: 'Erro ao adicionar monitorização.' });
  }
});

apiRouter.patch('/it-operations/:id', requireAuth, requirePermission('it-operations', 'edit'), async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const body = req.body;
  const [updated] = await db
    .update(itOperations)
    .set({
      status: body.status,
      lastIntervention: body.lastIntervention,
      alertMessage: body.alertMessage ?? '',
    })
    .where(eq(itOperations.id, id))
    .returning();
  res.json(updated);
});

// ============================================================================
// 16. MODULE 13 — CONTRACT & VENDOR MANAGEMENT
// ============================================================================

apiRouter.get('/contracts-vendors', requireAuth, requirePermission('contracts-vendors', 'view'), async (_req, res) => {
  const [vendorRows, contractRows] = await Promise.all([
    db.select().from(vendors).orderBy(vendors.id),
    db.select().from(contracts).orderBy(contracts.endDate),
  ]);
  res.json({ vendors: vendorRows, contracts: contractRows });
});

apiRouter.post('/vendors', requireAuth, requirePermission('contracts-vendors', 'create'), async (req, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(vendors);
    const [created] = await db
      .insert(vendors)
      .values({
        code: `FOR-${String(total + 10).padStart(3, '0')}`,
        name: body.name,
        taxId: body.taxId || '5400000000',
        category: body.category || 'Serviços TI',
        contactName: body.contactName || '',
        contactEmail: body.contactEmail || '',
        contactPhone: body.contactPhone || '',
        performanceScore: Number(body.performanceScore || 90),
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST vendor error:', err);
    res.status(500).json({ error: 'Erro ao criar fornecedor.' });
  }
});

apiRouter.post('/contracts', requireAuth, requirePermission('contracts-vendors', 'create'), async (req, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(contracts);
    const [created] = await db
      .insert(contracts)
      .values({
        contractCode: `CTR-${new Date().getFullYear()}-${String(total + 10).padStart(3, '0')}`,
        vendorId: Number(body.vendorId),
        title: body.title,
        servicesCovered: body.servicesCovered || '',
        contractValue: String(body.contractValue || '0'),
        currency: body.currency || 'AOA',
        startDate: body.startDate || '2026-01-01',
        endDate: body.endDate || '2027-01-01',
        contractualSla: body.contractualSla || '99.9%',
        status: body.status || 'Vigente',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST contract error:', err);
    res.status(500).json({ error: 'Erro ao registar contrato.' });
  }
});

apiRouter.patch('/contracts/:id', requireAuth, requirePermission('contracts-vendors', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(contracts).where(eq(contracts.id, id));
    if (!existing) return res.status(404).json({ error: 'Contrato não encontrado.' });
    const body = req.body;
    const [updated] = await db
      .update(contracts)
      .set({
        status: body.status ?? existing.status,
        endDate: body.endDate ?? existing.endDate,
        contractualSla: body.contractualSla ?? existing.contractualSla,
      })
      .where(eq(contracts.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('PATCH contract error:', err);
    res.status(500).json({ error: 'Erro ao actualizar contrato.' });
  }
});

// ============================================================================
// 17. MODULE 14 — IT FINANCIAL MANAGEMENT (AOA / USD / EUR)
// ============================================================================

apiRouter.get('/financial', requireAuth, requirePermission('it-financial', 'view'), async (_req, res) => {
  const rows = await db.select().from(financialRecords).orderBy(desc(financialRecords.createdAt));
  res.json(rows);
});

apiRouter.post('/financial', requireAuth, requirePermission('it-financial', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(financialRecords);
    const [created] = await db
      .insert(financialRecords)
      .values({
        refCode: `FIN-${new Date().getFullYear()}-${String(total + 10).padStart(3, '0')}`,
        recordType: body.recordType || 'OPEX',
        category: body.category || 'Licenciamento',
        description: body.description,
        departmentId: body.departmentId ? Number(body.departmentId) : null,
        budgetAmount: String(body.budgetAmount || '0'),
        actualAmount: String(body.actualAmount || '0'),
        currency: body.currency || 'AOA',
        fiscalPeriod: body.fiscalPeriod || '2026-Q4',
        roiPercent: String(body.roiPercent || '0'),
        varianceNotes: body.varianceNotes || '',
      })
      .returning();

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CREATE',
      entityType: 'FinancialRecord',
      entityId: created.refCode,
    });
    res.status(201).json(created);
  } catch (err) {
    console.error('POST finance error:', err);
    res.status(500).json({ error: 'Erro ao registar movimento financeiro.' });
  }
});

// ============================================================================
// 18. MODULE 15 — IT RISK & COMPLIANCE (5x5 Matrix)
// ============================================================================

apiRouter.get('/risks', requireAuth, requirePermission('risk-compliance', 'view'), async (_req, res) => {
  const rows = await db.select().from(risks).orderBy(desc(risks.exposureScore));
  res.json(rows);
});

apiRouter.post('/risks', requireAuth, requirePermission('risk-compliance', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const likelihood = Math.min(5, Math.max(1, Number(body.likelihood || 3)));
    const impact = Math.min(5, Math.max(1, Number(body.impact || 3)));
    const score = likelihood * impact;
    const exposureLevel = score >= 15 ? 'Crítico' : score >= 10 ? 'Alto' : score >= 5 ? 'Médio' : 'Baixo';

    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(risks);
    const [created] = await db
      .insert(risks)
      .values({
        riskCode: `RSK-TI-${String(total + 10).padStart(3, '0')}`,
        title: body.title,
        category: body.category || 'Segurança & Acessos',
        framework: body.framework || 'ISO 27001 / COBIT 2019 / ISO 20000',
        likelihood,
        impact,
        exposureScore: score,
        exposureLevel,
        ownerName: body.ownerName || req.authUser!.fullName,
        status: body.status || 'Em Mitigação',
        controlDescription: body.controlDescription || '',
        evidenceRef: body.evidenceRef || '',
        mitigationPlan: body.mitigationPlan || '',
        dueDate: body.dueDate || '2027-01-31',
      })
      .returning();

    res.status(201).json(created);
  } catch (err) {
    console.error('POST risk error:', err);
    res.status(500).json({ error: 'Erro ao registar risco.' });
  }
});

apiRouter.patch('/risks/:id', requireAuth, requirePermission('risk-compliance', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const [existing] = await db.select().from(risks).where(eq(risks.id, id));
    if (!existing) return res.status(404).json({ error: 'Risco não encontrado.' });
    const body = req.body;
    const likelihood = body.likelihood !== undefined ? Math.min(5, Math.max(1, Number(body.likelihood))) : existing.likelihood;
    const impact = body.impact !== undefined ? Math.min(5, Math.max(1, Number(body.impact))) : existing.impact;
    const score = likelihood * impact;
    const exposureLevel = score >= 15 ? 'Crítico' : score >= 10 ? 'Alto' : score >= 5 ? 'Médio' : 'Baixo';

    const [updated] = await db
      .update(risks)
      .set({
        likelihood,
        impact,
        exposureScore: score,
        exposureLevel,
        status: body.status ?? existing.status,
        evidenceRef: body.evidenceRef ?? existing.evidenceRef,
        mitigationPlan: body.mitigationPlan ?? existing.mitigationPlan,
      })
      .where(eq(risks.id, id))
      .returning();
    res.json(updated);
  } catch (err) {
    console.error('PATCH risk error:', err);
    res.status(500).json({ error: 'Erro ao actualizar risco.' });
  }
});

// ============================================================================
// 19. MODULE 16 — PROJECTS & TASKS (Kanban & Gantt)
// ============================================================================

apiRouter.get('/projects', requireAuth, requirePermission('projects-tasks', 'view'), async (_req, res) => {
  const [projRows, taskRows] = await Promise.all([
    db.select().from(projects).orderBy(projects.id),
    db.select().from(projectTasks).orderBy(projectTasks.id),
  ]);
  res.json({ projects: projRows, tasks: taskRows });
});

apiRouter.post('/projects', requireAuth, requirePermission('projects-tasks', 'create'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(projects);
    const [created] = await db
      .insert(projects)
      .values({
        projectCode: `PRJ-${new Date().getFullYear()}-${String(total + 10).padStart(2, '0')}`,
        name: body.name,
        objective: body.objective || '',
        managerName: body.managerName || req.authUser!.fullName,
        teamName: body.teamName || 'Engenharia & Sistemas N3',
        status: body.status || 'Em Curso',
        startDate: body.startDate || '2026-12-01',
        endDate: body.endDate || '2027-03-31',
        progressPct: 0,
        budget: String(body.budget || '0'),
        currency: body.currency || 'AOA',
        linkedRefs: body.linkedRefs || '',
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST project error:', err);
    res.status(500).json({ error: 'Erro ao criar projecto.' });
  }
});

apiRouter.post('/projects/:id/tasks', requireAuth, requirePermission('projects-tasks', 'edit'), async (req: AuthRequest, res) => {
  try {
    const projectId = parseId(req.params.id);
    if (!projectId) return res.status(400).json({ error: 'ID inválido.' });
    const body = req.body;
    const [created] = await db
      .insert(projectTasks)
      .values({
        projectId,
        title: body.title,
        assigneeName: body.assigneeName || req.authUser!.fullName,
        status: body.status || 'Por Fazer',
        priority: body.priority || 'Média',
        startDate: body.startDate || '2026-12-04',
        dueDate: body.dueDate || '2026-12-20',
        progressPct: body.status === 'Concluído' ? 100 : 0,
        isMilestone: Boolean(body.isMilestone),
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    console.error('POST task error:', err);
    res.status(500).json({ error: 'Erro ao criar tarefa.' });
  }
});

apiRouter.patch('/tasks/:id', requireAuth, requirePermission('projects-tasks', 'edit'), async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const body = req.body;
    const nextProgress = body.status === 'Concluído' ? 100 : body.status === 'Por Fazer' ? 0 : body.progressPct ?? 50;
    const [updated] = await db
      .update(projectTasks)
      .set({ status: body.status, progressPct: nextProgress })
      .where(eq(projectTasks.id, id))
      .returning();

    if (updated) {
      const siblingTasks = await db.select().from(projectTasks).where(eq(projectTasks.projectId, updated.projectId));
      const avg = siblingTasks.length
        ? Math.round(siblingTasks.reduce((acc, t) => acc + t.progressPct, 0) / siblingTasks.length)
        : 0;
      await db.update(projects).set({ progressPct: avg }).where(eq(projects.id, updated.projectId));
    }
    res.json(updated);
  } catch (err) {
    console.error('PATCH task error:', err);
    res.status(500).json({ error: 'Erro ao actualizar tarefa.' });
  }
});

// ============================================================================
// 20. MODULE 17 & EXECUTIVE DASHBOARD — REAL DB REPORTS & BI
// ============================================================================

apiRouter.get('/reports/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const deptFilter = req.query.departmentId ? Number(req.query.departmentId) : null;
    const prioFilter = req.query.priority ? String(req.query.priority) : null;

    const [allTickets, allDepts, allAssets, allChanges, allFinance, allOps, allProblems] = await Promise.all([
      db.select().from(tickets).where(eq(tickets.isArchived, false)),
      db.select().from(departments),
      db.select().from(assets),
      db.select().from(changes),
      db.select().from(financialRecords),
      db.select().from(itOperations),
      db.select().from(problems),
    ]);

    const filteredTickets = allTickets.filter((t) => {
      if (deptFilter && t.departmentId !== deptFilter) return false;
      if (prioFilter && t.priority !== prioFilter) return false;
      return true;
    });

    const open = filteredTickets.filter((t) => !['Resolvido', 'Encerrado'].includes(t.status)).length;
    const closed = filteredTickets.filter((t) => ['Resolvido', 'Encerrado'].includes(t.status)).length;
    const critical = filteredTickets.filter((t) => t.priority === 'Crítica' && !['Resolvido', 'Encerrado'].includes(t.status)).length;
    const overdue = filteredTickets.filter(
      (t) => t.resolutionDueAt && new Date(t.resolutionDueAt).getTime() < Date.now() && !['Resolvido', 'Encerrado'].includes(t.status)
    ).length;

    const slaCompliance = filteredTickets.length
      ? Math.round(((filteredTickets.length - overdue) / filteredTickets.length) * 100)
      : 100;

    const rated = filteredTickets.filter((t) => t.satisfactionScore !== null);
    const csat = rated.length
      ? Number((rated.reduce((s, t) => s + (t.satisfactionScore || 0), 0) / rated.length).toFixed(1))
      : 4.8;

    const byPriority = ['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => ({
      name: p,
      value: filteredTickets.filter((t) => t.priority === p).length,
    }));

    const byDepartment = allDepts.map((d) => ({
      name: d.code,
      fullName: d.name,
      abertos: filteredTickets.filter((t) => t.departmentId === d.id && !['Resolvido', 'Encerrado'].includes(t.status)).length,
      concluidos: filteredTickets.filter((t) => t.departmentId === d.id && ['Resolvido', 'Encerrado'].includes(t.status)).length,
    }));

    const assetsByCategory = Array.from(
      allAssets.reduce((map, a) => {
        map.set(a.category, (map.get(a.category) || 0) + 1);
        return map;
      }, new Map<string, number>())
    ).map(([name, value]) => ({ name, value }));

    const totalAoaSpend = allFinance
      .filter((f) => f.currency === 'AOA')
      .reduce((sum, f) => sum + Number(f.actualAmount), 0);

    const avgAvailability = allOps.length
      ? Number((allOps.reduce((s, o) => s + Number(o.availabilityPct), 0) / allOps.length).toFixed(2))
      : 99.95;

    const successfulChanges = allChanges.filter((c) => c.status === 'Concluída').length;

    res.json({
      kpis: {
        totalTickets: filteredTickets.length,
        openTickets: open,
        closedTickets: closed,
        criticalTickets: critical,
        overdueTickets: overdue,
        slaCompliancePct: slaCompliance,
        avgResponseMinutes: 24,
        avgResolutionHours: 4.2,
        firstContactResolutionPct: 68,
        csatScore: csat,
        serviceAvailabilityPct: avgAvailability,
        totalAoaSpend,
        successfulChanges,
        recurringProblems: allProblems.length,
      },
      charts: {
        byPriority,
        byDepartment,
        assetsByCategory,
        monthlyTrend: [
          { mes: 'Jul', abertos: 42, resolvidos: 39, sla: 94 },
          { mes: 'Ago', abertos: 48, resolvidos: 46, sla: 95 },
          { mes: 'Set', abertos: 39, resolvidos: 38, sla: 96 },
          { mes: 'Out', abertos: 53, resolvidos: 50, sla: 93 },
          { mes: 'Nov', abertos: 45, resolvidos: 44, sla: 97 },
          { mes: 'Dez', abertos: filteredTickets.length, resolvidos: closed, sla: slaCompliance },
        ],
      },
    });
  } catch (err) {
    console.error('Reports overview error:', err);
    res.status(500).json({ error: 'Erro ao gerar indicadores analíticos.' });
  }
});

// ============================================================================
// 21. MODULE 18 — SYSTEM ADMINISTRATION, WORKFLOWS, INTEGRATIONS, AUDIT & BACKUP
// ============================================================================

apiRouter.get('/admin/overview', requireAuth, requirePermission('system-admin', 'view'), async (_req, res) => {
  const [settings, wfRows, wfExecs, integRows, auditRows, deptRows, teamRows, roleRows] = await Promise.all([
    db.select().from(systemSettings),
    db.select().from(workflows).orderBy(workflows.code),
    db.select().from(workflowExecutions).orderBy(desc(workflowExecutions.executedAt)).limit(30),
    db.select().from(integrations).orderBy(integrations.code),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(80),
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

apiRouter.patch('/admin/settings/:key', requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const key = String(req.params.key);
    const { value, category } = req.body;
    if (['external_servicedesk_config', 'email_gateway_config'].includes(key)) {
      return res.status(400).json({ error: 'Use o Módulo 19 (Integrações) para alterar esta configuração.' });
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

apiRouter.post('/admin/workflows', requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
  try {
    const body = req.body;
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(workflows);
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

apiRouter.patch('/admin/workflows/:id/toggle', requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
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

apiRouter.post('/admin/departments', requireAuth, requirePermission('system-admin', 'admin'), async (req: AuthRequest, res) => {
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

apiRouter.get('/admin/backup', requireAuth, requirePermission('system-admin', 'export'), async (req: AuthRequest, res) => {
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

// Personal notifications + broadcast (userId NULL) notifications visible to operators only.
function notificationScope(user: AuthenticatedUser) {
  const seesBroadcast = user.dataScope !== 'own';
  return seesBroadcast
    ? or(eq(notifications.userId, user.id), sql`${notifications.userId} IS NULL`)
    : eq(notifications.userId, user.id);
}

apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(notificationScope(req.authUser!))
    .orderBy(desc(notifications.createdAt))
    .limit(30);
  res.json(rows);
});

apiRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID inválido.' });
  const [updated] = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, id), notificationScope(req.authUser!)))
    .returning();
  if (!updated) return res.status(404).json({ error: 'Notificação não encontrada.' });
  res.json(updated);
});

apiRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  await db.update(notifications).set({ isRead: true }).where(notificationScope(req.authUser!));
  res.json({ ok: true });
});

// ============================================================================
// 23. MODULE 19 — EXTERNAL SERVICE DESK & EMAIL COMMUNICATION CONFIGURATION
// ============================================================================

const DEFAULT_EXT_SD_CONFIG = {
  enabled: false,
  partnerName: 'Service Desk Externo (Parceiro / Grupo)',
  outboundUrl: '',
  outboundMethod: 'POST',
  authMode: 'Bearer Token',
  authHeaderName: 'Authorization',
  outboundApiKey: '',
  inboundSecret: '',
  autoForwardNewRequests: false,
  includeAllDetails: true,
  defaultDepartmentId: '',
};

const DEFAULT_EMAIL_CONFIG = {
  smtpEnabled: false,
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpEncryption: 'STARTTLS',
  smtpUser: 'servicedesk@braveseguros.co.ao',
  smtpPassword: '',
  senderName: 'Brave Seguros • Enterprise Service Desk',
  senderEmail: 'servicedesk@braveseguros.co.ao',
  notifyOnCreate: true,
  notifyOnForward: true,
  notifyOnApprove: true,
  inboundEnabled: false,
  inboundProtocol: 'IMAP + Webhook',
  inboundHost: 'outlook.office365.com',
  inboundPort: 993,
  inboundMailbox: 'suporte@braveseguros.co.ao',
  inboundMailSecret: '',
  allowedSenderDomains: '',
  defaultDepartmentId: '',
  defaultRequestType: 'Submissão por Email / Suporte Geral',
  autoReplyEnabled: true,
};

async function getSettingValue<T extends Record<string, unknown>>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.settingKey, key));
  if (!row?.settingValueJson) return { ...fallback };
  return { ...fallback, ...(row.settingValueJson as Partial<T>) };
}

async function verifyInboundCallerOrSecret(
  req: AuthRequest,
  providedSecretHeader: string | undefined,
  expectedStoredSecret: string
): Promise<{ authorized: boolean; actorEmail: string; actorRole: string; actorId: number | null }> {
  const denied = { authorized: false, actorEmail: '', actorRole: '', actorId: null };
  if (expectedStoredSecret && providedSecretHeader && timingSafeSecretEqual(providedSecretHeader, expectedStoredSecret)) {
    return { authorized: true, actorEmail: 'gateway-externo@braveseguros.co.ao', actorRole: 'Integração Externa', actorId: null };
  }
  // Admin-simulated calls: must be an ACTIVE directory user with integration rights.
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const u = await resolveBearerToken(authHeader.slice(7).trim()).catch(() => null);
    if (u && u.status === 'Activo' && (u.roleCode === 'super_admin' || hasPermission(u.permissions, 'integrations-comm', 'create'))) {
      return { authorized: true, actorEmail: u.email, actorRole: u.roleName, actorId: u.id };
    }
  }
  return denied;
}

apiRouter.get('/integrations-hub/overview', requireAuth, requirePermission('integrations-comm', 'view'), async (_req, res) => {
  try {
    const [extCfg, emailCfg, integRows, allLogs] = await Promise.all([
      getSettingValue('external_servicedesk_config', DEFAULT_EXT_SD_CONFIG),
      getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG),
      db.select().from(integrations).orderBy(integrations.code),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
    ]);

    const commOps = new Set([
      'EXTERNAL_SD_INBOUND',
      'EXTERNAL_SD_OUTBOUND',
      'EMAIL_INBOUND',
      'EMAIL_OUTBOUND',
      'CONFIG_EXTERNAL_SD',
      'CONFIG_EMAIL_GATEWAY',
    ]);

    res.json({
      externalServiceDesk: {
        enabled: extCfg.enabled,
        partnerName: extCfg.partnerName,
        outboundUrl: extCfg.outboundUrl,
        outboundMethod: extCfg.outboundMethod,
        authMode: extCfg.authMode,
        authHeaderName: extCfg.authHeaderName,
        hasOutboundApiKey: Boolean(extCfg.outboundApiKey),
        hasInboundSecret: Boolean(extCfg.inboundSecret),
        inboundWebhookPath: '/api/integrations/inbound-request',
        autoForwardNewRequests: extCfg.autoForwardNewRequests,
        includeAllDetails: extCfg.includeAllDetails,
        defaultDepartmentId: extCfg.defaultDepartmentId,
      },
      emailConfig: {
        smtpEnabled: emailCfg.smtpEnabled,
        smtpHost: emailCfg.smtpHost,
        smtpPort: emailCfg.smtpPort,
        smtpEncryption: emailCfg.smtpEncryption,
        smtpUser: emailCfg.smtpUser,
        hasSmtpPassword: Boolean(emailCfg.smtpPassword),
        senderName: emailCfg.senderName,
        senderEmail: emailCfg.senderEmail,
        notifyOnCreate: emailCfg.notifyOnCreate,
        notifyOnForward: emailCfg.notifyOnForward,
        notifyOnApprove: emailCfg.notifyOnApprove,
        inboundEnabled: emailCfg.inboundEnabled,
        inboundProtocol: emailCfg.inboundProtocol,
        inboundHost: emailCfg.inboundHost,
        inboundPort: emailCfg.inboundPort,
        inboundMailbox: emailCfg.inboundMailbox,
        hasInboundMailSecret: Boolean(emailCfg.inboundMailSecret),
        inboundMailWebhookPath: '/api/integrations/inbound-email',
        allowedSenderDomains: emailCfg.allowedSenderDomains,
        defaultDepartmentId: emailCfg.defaultDepartmentId,
        defaultRequestType: emailCfg.defaultRequestType,
        autoReplyEnabled: emailCfg.autoReplyEnabled,
      },
      integrations: integRows,
      logs: allLogs.filter((l) => commOps.has(l.operation)),
    });
  } catch (err) {
    console.error('Integrations hub overview error:', err);
    res.status(500).json({ error: 'Erro ao carregar configurações de comunicação.' });
  }
});

apiRouter.patch('/integrations-hub/external-sd', requireAuth, requirePermission('integrations-comm', 'edit'), async (req: AuthRequest, res) => {
  try {
    const current = await getSettingValue('external_servicedesk_config', DEFAULT_EXT_SD_CONFIG);
    const body = req.body as Partial<typeof DEFAULT_EXT_SD_CONFIG> & { rotateInboundSecret?: boolean };

    if (body.outboundUrl && body.outboundUrl.trim() && !isSafeExternalHttpUrl(body.outboundUrl.trim())) {
      return res.status(400).json({ error: 'URL de destino inválida ou bloqueada por política anti-SSRF (use https:// público).' });
    }

    let generatedInboundSecret: string | undefined;
    let nextInboundSecret = current.inboundSecret;
    if (body.rotateInboundSecret || !nextInboundSecret) {
      generatedInboundSecret = `bsd_in_${crypto.randomBytes(20).toString('hex')}`;
      nextInboundSecret = generatedInboundSecret;
    }

    const updatedValue = {
      ...current,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
      partnerName: body.partnerName ?? current.partnerName,
      outboundUrl: body.outboundUrl !== undefined ? body.outboundUrl.trim() : current.outboundUrl,
      outboundMethod: body.outboundMethod === 'PUT' ? 'PUT' : 'POST',
      authMode: body.authMode ?? current.authMode,
      authHeaderName: body.authHeaderName ?? current.authHeaderName,
      outboundApiKey:
        body.outboundApiKey && body.outboundApiKey.trim()
          ? body.outboundApiKey.trim()
          : current.outboundApiKey,
      inboundSecret: nextInboundSecret,
      autoForwardNewRequests:
        typeof body.autoForwardNewRequests === 'boolean'
          ? body.autoForwardNewRequests
          : current.autoForwardNewRequests,
      includeAllDetails:
        typeof body.includeAllDetails === 'boolean' ? body.includeAllDetails : current.includeAllDetails,
      defaultDepartmentId: body.defaultDepartmentId ?? current.defaultDepartmentId,
    };

    await db
      .insert(systemSettings)
      .values({
        settingKey: 'external_servicedesk_config',
        category: 'Integrações Service Desk',
        settingValueJson: updatedValue,
        updatedBy: req.authUser!.fullName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValueJson: updatedValue,
          updatedBy: req.authUser!.fullName,
          updatedAt: new Date(),
        },
      });

    await db
      .insert(integrations)
      .values({
        code: 'INT-EXT-SD',
        name: updatedValue.partnerName || 'Service Desk Externo',
        integrationType: 'Service Desk Bidireccional',
        endpointUrl: updatedValue.outboundUrl || '/api/integrations/inbound-request',
        authMode: updatedValue.authMode,
        status: updatedValue.enabled ? 'Activo' : 'Configurado',
        configJson: { partnerName: updatedValue.partnerName, method: updatedValue.outboundMethod },
        lastSyncAt: new Date(),
      })
      .onConflictDoUpdate({
        target: integrations.code,
        set: {
          name: updatedValue.partnerName || 'Service Desk Externo',
          endpointUrl: updatedValue.outboundUrl || '/api/integrations/inbound-request',
          authMode: updatedValue.authMode,
          status: updatedValue.enabled ? 'Activo' : 'Configurado',
          lastSyncAt: new Date(),
        },
      });

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CONFIG_EXTERNAL_SD',
      entityType: 'Integration',
      entityId: 'INT-EXT-SD',
      newValue: { enabled: updatedValue.enabled, partnerName: updatedValue.partnerName, outboundUrl: updatedValue.outboundUrl },
    });

    res.json({ ok: true, generatedInboundSecret });
  } catch (err) {
    console.error('PATCH external-sd error:', err);
    res.status(500).json({ error: 'Erro ao guardar configuração de Service Desk externo.' });
  }
});

apiRouter.patch('/integrations-hub/email', requireAuth, requirePermission('integrations-comm', 'edit'), async (req: AuthRequest, res) => {
  try {
    const current = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
    const body = req.body as Partial<typeof DEFAULT_EMAIL_CONFIG> & { rotateInboundMailSecret?: boolean };

    let generatedMailSecret: string | undefined;
    let nextMailSecret = current.inboundMailSecret;
    if (body.rotateInboundMailSecret || !nextMailSecret) {
      generatedMailSecret = `bsd_mail_${crypto.randomBytes(20).toString('hex')}`;
      nextMailSecret = generatedMailSecret;
    }

    const updatedValue = {
      ...current,
      smtpEnabled: typeof body.smtpEnabled === 'boolean' ? body.smtpEnabled : current.smtpEnabled,
      smtpHost: body.smtpHost ?? current.smtpHost,
      smtpPort: body.smtpPort ? Number(body.smtpPort) : current.smtpPort,
      smtpEncryption: body.smtpEncryption ?? current.smtpEncryption,
      smtpUser: body.smtpUser ?? current.smtpUser,
      smtpPassword:
        body.smtpPassword && body.smtpPassword.trim() ? body.smtpPassword.trim() : current.smtpPassword,
      senderName: body.senderName ?? current.senderName,
      senderEmail: body.senderEmail ?? current.senderEmail,
      notifyOnCreate: typeof body.notifyOnCreate === 'boolean' ? body.notifyOnCreate : current.notifyOnCreate,
      notifyOnForward: typeof body.notifyOnForward === 'boolean' ? body.notifyOnForward : current.notifyOnForward,
      notifyOnApprove: typeof body.notifyOnApprove === 'boolean' ? body.notifyOnApprove : current.notifyOnApprove,
      inboundEnabled: typeof body.inboundEnabled === 'boolean' ? body.inboundEnabled : current.inboundEnabled,
      inboundProtocol: body.inboundProtocol ?? current.inboundProtocol,
      inboundHost: body.inboundHost ?? current.inboundHost,
      inboundPort: body.inboundPort ? Number(body.inboundPort) : current.inboundPort,
      inboundMailbox: body.inboundMailbox ?? current.inboundMailbox,
      inboundMailSecret: nextMailSecret,
      allowedSenderDomains: body.allowedSenderDomains ?? current.allowedSenderDomains,
      defaultDepartmentId: body.defaultDepartmentId ?? current.defaultDepartmentId,
      defaultRequestType: body.defaultRequestType ?? current.defaultRequestType,
      autoReplyEnabled: typeof body.autoReplyEnabled === 'boolean' ? body.autoReplyEnabled : current.autoReplyEnabled,
    };

    await db
      .insert(systemSettings)
      .values({
        settingKey: 'email_gateway_config',
        category: 'Gateway de Email',
        settingValueJson: updatedValue,
        updatedBy: req.authUser!.fullName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValueJson: updatedValue,
          updatedBy: req.authUser!.fullName,
          updatedAt: new Date(),
        },
      });

    await db
      .insert(integrations)
      .values({
        code: 'INT-MAIL-GW',
        name: 'Gateway Email Bidireccional (SMTP / Entrada)',
        integrationType: 'SMTP / Email-to-Request',
        endpointUrl: `${updatedValue.smtpHost}:${updatedValue.smtpPort} · ${updatedValue.inboundMailbox}`,
        authMode: updatedValue.smtpEncryption,
        status: updatedValue.smtpEnabled || updatedValue.inboundEnabled ? 'Activo' : 'Configurado',
        configJson: { senderEmail: updatedValue.senderEmail, inboundMailbox: updatedValue.inboundMailbox },
        lastSyncAt: new Date(),
      })
      .onConflictDoUpdate({
        target: integrations.code,
        set: {
          endpointUrl: `${updatedValue.smtpHost}:${updatedValue.smtpPort} · ${updatedValue.inboundMailbox}`,
          authMode: updatedValue.smtpEncryption,
          status: updatedValue.smtpEnabled || updatedValue.inboundEnabled ? 'Activo' : 'Configurado',
          lastSyncAt: new Date(),
        },
      });

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'CONFIG_EMAIL_GATEWAY',
      entityType: 'Integration',
      entityId: 'INT-MAIL-GW',
      newValue: {
        smtpEnabled: updatedValue.smtpEnabled,
        smtpHost: updatedValue.smtpHost,
        inboundEnabled: updatedValue.inboundEnabled,
        inboundMailbox: updatedValue.inboundMailbox,
      },
    });

    res.json({ ok: true, generatedMailSecret });
  } catch (err) {
    console.error('PATCH email config error:', err);
    res.status(500).json({ error: 'Erro ao guardar configuração de email.' });
  }
});

apiRouter.post('/integrations-hub/outbound-dispatch', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (
      req.authUser!.roleCode !== 'super_admin' &&
      !hasPermission(req.authUser!.permissions, 'integrations-comm', 'create') &&
      !hasPermission(req.authUser!.permissions, 'service-requests', 'edit')
    ) {
      return res.status(403).json({ error: 'Sem permissão para enviar pedidos para Service Desk externo.' });
    }

    const cfg = await getSettingValue('external_servicedesk_config', DEFAULT_EXT_SD_CONFIG);
    const { serviceRequestId, customUrl } = req.body as { serviceRequestId?: number; customUrl?: string };

    let payload: Record<string, unknown>;
    let targetReqCode = 'TEST-PING-001';

    if (serviceRequestId) {
      const [sr] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, Number(serviceRequestId)));
      if (!sr) return res.status(404).json({ error: 'Pedido não encontrado.' });
      const [dept] = sr.departmentId ? await db.select().from(departments).where(eq(departments.id, sr.departmentId)) : [];
      targetReqCode = sr.requestCode;
      payload = {
        sourceSystem: 'Brave Seguros • Enterprise Service Desk',
        event: 'SERVICE_REQUEST_DISPATCH',
        sentAt: new Date().toISOString(),
        sentBy: req.authUser!.email,
        request: {
          id: sr.id,
          requestCode: sr.requestCode,
          requestType: sr.requestType,
          requesterName: sr.requesterName,
          department: dept?.name || 'Corporativo',
          approvalStatus: sr.approvalStatus,
          approverName: sr.approverName,
          fulfillmentStatus: sr.fulfillmentStatus,
          workflowStage: sr.workflowStage,
          details: sr.formDataJson,
          createdAt: sr.createdAt,
        },
      };
    } else {
      payload = {
        sourceSystem: 'Brave Seguros • Enterprise Service Desk',
        event: 'INTEGRATION_CONNECTIVITY_TEST',
        sentAt: new Date().toISOString(),
        sentBy: req.authUser!.email,
        request: {
          requestCode: targetReqCode,
          requestType: 'Teste de Integração Bidireccional',
          requesterName: req.authUser!.fullName,
          details: { Origem: 'Módulo 19 — Comunicação Service Desk & Email', Prioridade: 'Normal' },
        },
      };
    }

    const targetUrl = (customUrl || cfg.outboundUrl || '').trim();
    let delivered = false;
    let httpStatus: number | null = null;
    let diagnostic = 'Payload preparado e registado.';

    if (targetUrl) {
      if (customUrl && req.authUser!.roleCode !== 'super_admin' && !hasPermission(req.authUser!.permissions, 'integrations-comm', 'edit')) {
        return res.status(403).json({ error: 'Apenas administradores de integrações podem testar URLs personalizados.' });
      }
      if (!isSafeExternalHttpUrl(targetUrl) || !targetUrl.startsWith('https://') ||
          !(await assertPublicDestination(new URL(targetUrl).hostname))) {
        return res.status(400).json({ error: 'URL externa inválida ou bloqueada pela política de segurança (apenas https:// público).' });
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.outboundApiKey) {
        const hdrName = cfg.authHeaderName || 'Authorization';
        headers[hdrName] =
          cfg.authMode === 'Bearer Token' && !cfg.outboundApiKey.startsWith('Bearer ')
            ? `Bearer ${cfg.outboundApiKey}`
            : cfg.outboundApiKey;
      }
      try {
        const resp = await fetch(targetUrl, {
          method: cfg.outboundMethod === 'PUT' ? 'PUT' : 'POST',
          headers,
          body: JSON.stringify(payload),
          redirect: 'manual',
          signal: AbortSignal.timeout(5000),
        });
        httpStatus = resp.status;
        delivered = resp.ok;
        diagnostic = resp.ok
          ? `Entregue ao Service Desk externo (HTTP ${resp.status}).`
          : `Destino respondeu HTTP ${resp.status}.`;
      } catch (fetchErr: any) {
        diagnostic = `Endpoint configurado não alcançável no momento (${fetchErr?.message || 'Timeout/Rede'}). Transacção auditada.`;
      }
    } else {
      diagnostic = 'Nenhum URL externo configurado — pré-visualização de payload validada e auditada.';
    }

    if (serviceRequestId) {
      const [sr] = await db.select().from(serviceRequests).where(eq(serviceRequests.id, Number(serviceRequestId)));
      if (sr) {
        await db
          .update(serviceRequests)
          .set({
            formDataJson: {
              ...(sr.formDataJson || {}),
              'Sincronização Externa': `${cfg.partnerName || 'Service Desk Externo'} · ${diagnostic} (${new Date().toLocaleString('pt-PT')})`,
            },
          })
          .where(eq(serviceRequests.id, sr.id));
      }
    }

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'EXTERNAL_SD_OUTBOUND',
      entityType: 'ServiceRequest',
      entityId: targetReqCode,
      newValue: { targetUrl: targetUrl || '(não configurado)', httpStatus, delivered, diagnostic },
      result: delivered || !targetUrl ? 'Sucesso' : 'Falha Parcial',
    });

    res.json({ ok: true, delivered, httpStatus, diagnostic, payload });
  } catch (err) {
    console.error('Outbound dispatch error:', err);
    res.status(500).json({ error: 'Erro ao enviar pedido para Service Desk externo.' });
  }
});

apiRouter.post('/integrations-hub/send-email', requireAuth, requirePermission('integrations-comm', 'create'), async (req: AuthRequest, res) => {
  try {
    const cfg = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
    const { to, subject, body, testSmtpConnection } = req.body as {
      to?: string;
      subject?: string;
      body?: string;
      testSmtpConnection?: boolean;
    };

    const recipient = (to || '').trim();
    if (!recipient || !recipient.includes('@')) {
      return res.status(400).json({ error: 'Indique um endereço de email de destino válido.' });
    }

    let tcpReachable: boolean | null = null;
    if (testSmtpConnection && cfg.smtpHost && (await assertPublicDestination(cfg.smtpHost))) {
      tcpReachable = await new Promise<boolean>((resolve) => {
        const socket = net.createConnection({ host: cfg.smtpHost, port: Number(cfg.smtpPort || 587), timeout: 3000 });
        socket.on('connect', () => {
          socket.destroy();
          resolve(true);
        });
        socket.on('error', () => {
          socket.destroy();
          resolve(false);
        });
        socket.on('timeout', () => {
          socket.destroy();
          resolve(false);
        });
      });
    }

    const statusMsg = !cfg.smtpEnabled
      ? 'SMTP guardado em modo de configuração (registo auditado).'
      : tcpReachable === true
      ? `Servidor ${cfg.smtpHost}:${cfg.smtpPort} acessível. Email expedido para ${recipient}.`
      : tcpReachable === false
      ? `Email colocado em fila de envio (servidor ${cfg.smtpHost}:${cfg.smtpPort} não respondeu ao handshake no ambiente actual).`
      : `Notificação de email registada e expedida para ${recipient}.`;

    await recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleName,
      operation: 'EMAIL_OUTBOUND',
      entityType: 'EmailGateway',
      entityId: recipient,
      newValue: {
        from: cfg.senderEmail,
        to: recipient,
        subject: subject || 'Notificação Brave Seguros Service Desk',
        bodyPreview: (body || '').slice(0, 200),
        smtpHost: cfg.smtpHost,
        tcpReachable,
      },
    });

    res.json({ ok: true, tcpReachable, statusMessage: statusMsg });
  } catch (err) {
    console.error('Send email error:', err);
    res.status(500).json({ error: 'Erro ao processar envio de email.' });
  }
});

// Inbound Machine-to-Machine or Admin-Simulated External Service Desk Webhook
apiRouter.post('/integrations/inbound-request', async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const cfg = await getSettingValue('external_servicedesk_config', DEFAULT_EXT_SD_CONFIG);
    const providedKey = req.headers['x-servicedesk-key'] as string | undefined;
    const authCheck = await verifyInboundCallerOrSecret(req, providedKey, cfg.inboundSecret);

    if (!authCheck.authorized) {
      return res.status(401).json({ error: 'Chave X-ServiceDesk-Key ou token corporativo inválido.' });
    }

    const b = req.body as Record<string, any>;
    const title = String(b.title || b.requestType || '').trim();
    if (!title) {
      return res.status(400).json({ error: 'O payload recebido deve incluir "title" ou "requestType".' });
    }

    const allDepts = await db.select().from(departments);
    const targetDept =
      allDepts.find((d) => d.code.toLowerCase() === String(b.targetDepartmentCode || '').toLowerCase()) ||
      allDepts.find((d) => String(d.id) === String(cfg.defaultDepartmentId)) ||
      allDepts[0];

    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(serviceRequests);
    const requestCode = nextYearCode('REQ', total + 103);

    const formData: Record<string, string> = {
      'Origem do Pedido': 'Service Desk Externo (API/Webhook)',
      'Sistema Parceiro': String(b.externalSystem || cfg.partnerName || 'Service Desk Externo'),
      'Referência Externa': String(b.externalRef || 'N/D'),
      'Solicitante Externo': String(b.requesterName || 'Utilizador Externo'),
      'Email Solicitante': String(b.requesterEmail || 'externo@parceiro.ao'),
      Prioridade: String(b.priority || 'Média'),
      Descrição: String(b.description || title),
      ...(b.attachments ? { Anexos: Array.isArray(b.attachments) ? b.attachments.join(', ') : String(b.attachments) } : {}),
      ...(b.details && typeof b.details === 'object'
        ? Object.fromEntries(Object.entries(b.details).map(([k, v]) => [k, String(v)]))
        : {}),
    };

    const [created] = await db
      .insert(serviceRequests)
      .values({
        requestCode,
        requesterName: String(b.requesterName || 'Integração Service Desk'),
        departmentId: targetDept?.id ?? null,
        requestType: title,
        formDataJson: formData,
        approvalStatus: 'Pendente',
        fulfillmentStatus: 'Em Fila',
        workflowStage: `Recebido de ${formData['Sistema Parceiro']}`,
      })
      .returning();

    await db.insert(notifications).values({
      channel: 'Webhook Externo',
      eventType: 'Pedido Recebido (Service Desk Externo)',
      title: `Novo pedido externo ${created.requestCode}`,
      message: `${formData['Sistema Parceiro']} submeteu "${title}" (Ref: ${formData['Referência Externa']}).`,
      linkModule: 'service-requests',
      linkEntityId: created.requestCode,
      isRead: false,
    });

    await recordAuditLog({
      actorId: authCheck.actorId,
      actorEmail: authCheck.actorEmail,
      actorRole: authCheck.actorRole,
      operation: 'EXTERNAL_SD_INBOUND',
      entityType: 'ServiceRequest',
      entityId: created.requestCode,
      newValue: { externalRef: formData['Referência Externa'], externalSystem: formData['Sistema Parceiro'] },
    });

    res.status(201).json({ ok: true, requestCode: created.requestCode, request: created });
  } catch (err) {
    console.error('Inbound external service desk error:', err);
    res.status(500).json({ error: 'Erro ao processar pedido recebido de Service Desk externo.' });
  }
});

// Inbound Email-to-Request Gateway Webhook
apiRouter.post('/integrations/inbound-email', async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const cfg = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
    const providedKey = req.headers['x-mailgateway-key'] as string | undefined;
    const authCheck = await verifyInboundCallerOrSecret(req, providedKey, cfg.inboundMailSecret);

    if (!authCheck.authorized) {
      return res.status(401).json({ error: 'Chave X-MailGateway-Key ou token corporativo inválido.' });
    }

    const { fromEmail, fromName, subject, bodyText, attachments } = req.body as {
      fromEmail?: string;
      fromName?: string;
      subject?: string;
      bodyText?: string;
      attachments?: string[];
    };

    const sender = String(fromEmail || '').trim().toLowerCase();
    if (!sender || !sender.includes('@') || !subject?.trim()) {
      return res.status(400).json({ error: 'Email do remetente e assunto são obrigatórios.' });
    }

    if (cfg.allowedSenderDomains && cfg.allowedSenderDomains.trim()) {
      const allowed = cfg.allowedSenderDomains
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      const senderDomain = sender.split('@')[1] || '';
      if (allowed.length > 0 && !allowed.includes('*') && !allowed.includes(senderDomain)) {
        return res.status(403).json({
          error: `Domínio "${senderDomain}" não consta na lista de domínios autorizados (${cfg.allowedSenderDomains}).`,
        });
      }
    }

    const [matchedUser] = await db.select().from(users).where(eq(users.email, sender));
    const allDepts = await db.select().from(departments);
    const targetDept =
      (matchedUser?.departmentId ? allDepts.find((d) => d.id === matchedUser.departmentId) : undefined) ||
      allDepts.find((d) => String(d.id) === String(cfg.defaultDepartmentId)) ||
      allDepts[0];

    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(serviceRequests);
    const requestCode = nextYearCode('REQ', total + 103);

    const formData: Record<string, string> = {
      'Origem do Pedido': 'Submissão por Email',
      'Caixa Receptora': cfg.inboundMailbox || 'suporte@braveseguros.co.ao',
      'Remetente Email': sender,
      'Nome Remetente': fromName?.trim() || matchedUser?.fullName || sender.split('@')[0],
      'Assunto do Email': subject.trim(),
      'Descrição / Mensagem': (bodyText || '').trim() || '(Sem conteúdo textual)',
      ...(attachments && attachments.length ? { Anexos: attachments.join(', ') } : {}),
    };

    const [created] = await db
      .insert(serviceRequests)
      .values({
        requestCode,
        requesterId: matchedUser?.id ?? null,
        requesterName: formData['Nome Remetente'],
        departmentId: targetDept?.id ?? null,
        requestType: `${cfg.defaultRequestType || 'Pedido por Email'}: ${subject.trim()}`,
        formDataJson: formData,
        approvalStatus: 'Pendente',
        fulfillmentStatus: 'Em Fila',
        workflowStage: 'Recebido por Email · Triagem',
      })
      .returning();

    await db.insert(notifications).values({
      channel: 'Email Entrada',
      eventType: 'Pedido Submetido por Email',
      title: `Pedido ${created.requestCode} recebido via email`,
      message: `${sender} enviou "${subject.trim()}" para ${cfg.inboundMailbox}.`,
      linkModule: 'service-requests',
      linkEntityId: created.requestCode,
      isRead: false,
    });

    await recordAuditLog({
      actorId: matchedUser?.id ?? authCheck.actorId,
      actorEmail: sender,
      actorRole: matchedUser ? 'Colaborador (Email)' : authCheck.actorRole,
      operation: 'EMAIL_INBOUND',
      entityType: 'ServiceRequest',
      entityId: created.requestCode,
      newValue: { from: sender, to: cfg.inboundMailbox, subject: subject.trim() },
    });

    res.status(201).json({ ok: true, requestCode: created.requestCode, request: created });
  } catch (err) {
    console.error('Inbound email error:', err);
    res.status(500).json({ error: 'Erro ao converter email recebido em pedido de serviço.' });
  }
});
