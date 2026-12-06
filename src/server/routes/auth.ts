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
  QRCode,
  buildOtpAuthUri,
  clientIp,
  crypto,
  db,
  departments,
  ensureSeeded,
  eq,
  generateTotpSecret,
  hashPassword,
  isDemoAllowed,
  issueSession,
  rateLimitHit,
  recordAuditLog,
  requireAuth,
  roles,
  sql,
  teams,
  timingSafeSecretEqual,
  users,
  validatePasswordPolicy,
  verifyPassword,
  verifyTotpLikeCode,
  isPublishedPassword,
  deliverSession,
  clearSessionCookie,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';

export const router = Router();

// ============================================================================
// 1. PUBLIC AUTH & BOOTSTRAP STATUS
// ============================================================================

router.get('/auth/status', async (_req, res) => {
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

router.post('/auth/bootstrap-admin', validate('POST /auth/bootstrap-admin'), async (req, res) => {
  try {
    await ensureSeeded();
    const { email, password, setupToken } = req.body as { email?: string; password?: string; setupToken?: string };
    const expectedSetup = process.env.BOOTSTRAP_TOKEN || '';
    if (process.env.NODE_ENV === 'production' && (!expectedSetup || !timingSafeSecretEqual(String(setupToken || ''), expectedSetup))) {
      return res.status(403).json({ error: 'Código de instalação (BOOTSTRAP_TOKEN) inválido ou não configurado no servidor.' });
    }
    if (await rateLimitHit(`bootstrap:${clientIp(req)}`, 5, 15 * 60000)) {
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

    deliverSession(req, res, token, 8);
  } catch (err) {
    console.error('Bootstrap admin error:', err);
    res.status(500).json({ error: 'Erro ao configurar acesso inicial.' });
  }
});

router.post('/auth/login', validate('POST /auth/login'), async (req, res) => {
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
      // Per-IP limit is generous because a whole office shares one NAT address;
      // the per-account limit is what stops password guessing.
      (await rateLimitHit(`login-ip:${clientIp(req)}`, Number(process.env.LOGIN_IP_LIMIT) || 300, 15 * 60000)) ||
      (await rateLimitHit(`login-acct:${normalizedEmail}`, 10, 15 * 60000))
    ) {
      return res.status(429).json({ error: 'Demasiadas tentativas de autenticação. Aguarde 15 minutos.' });
    }
    const GENERIC_FAIL = 'Credenciais inválidas.';
    const [user] = await db.select().from(users).where(eq(users.email, normalizedEmail));

    if (!user) {
      verifyPassword(String(password), 'aa:' + '00'.repeat(64)); // equalise timing
      return res.status(401).json({ error: GENERIC_FAIL });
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

    // Account state is revealed only to whoever proves the password (no account enumeration).
    if (user.status !== 'Activo') {
      return res.status(403).json({
        error: `Conta no estado "${user.status}". Contacte a Segurança de TI.`,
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
      // One-time: the same code cannot be replayed within its validity window.
      if (await rateLimitHit(`totp-used:${user.id}:${String(mfaCode).trim()}`, 1, 120_000)) {
        return res.status(401).json({ error: 'Código MFA já utilizado. Aguarde o próximo código.' });
      }
    }

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(users.id, user.id));

    // A password that was ever published is compromised: force a new one now.
    if (isPublishedPassword(String(password)) && !user.mustChangePassword) {
      await db.update(users).set({ mustChangePassword: true }).where(eq(users.id, user.id));
      user.mustChangePassword = true;
      await recordAuditLog({ actorId: user.id, actorEmail: user.email, actorRole: 'Sistema', operation: 'PUBLISHED_PASSWORD_DETECTED', entityType: 'User', entityId: String(user.id), result: 'Troca obrigatória' });
    }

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

    deliverSession(req, res, token, ttlHours, { mustChangePassword: user.mustChangePassword });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Erro interno na autenticação.' });
  }
});

router.post('/auth/demo-login', validate('POST /auth/demo-login'), async (req, res) => {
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

    deliverSession(req, res, token, 8);
  } catch (err) {
    console.error('Demo login error:', err);
    res.status(500).json({ error: 'Erro ao iniciar sessão de demonstração.' });
  }
});

router.post('/auth/recover-password', validate('POST /auth/recover-password'), async (req, res) => {
  try {
    await ensureSeeded();
    const { email } = req.body as { email?: string };
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Indique um endereço de email institucional válido.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (await rateLimitHit(`recover:${clientIp(req)}`, 5, 15 * 60000)) {
      return res.status(429).json({ error: 'Demasiados pedidos. Aguarde alguns minutos.' });
    }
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
        'Se o email existir no directório BRAVE, foram enviadas instruções de recuperação para a equipa de IAM / caixa institucional.',
    });
  } catch (err) {
    console.error('Password recovery error:', err);
    res.status(500).json({ error: 'Erro ao processar pedido de recuperação.' });
  }
});

router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

router.post('/auth/logout', validate('POST /auth/logout'), requireAuth, async (req: AuthRequest, res) => {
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
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.patch('/auth/preferences', validate('PATCH /auth/preferences'), requireAuth, async (req: AuthRequest, res) => {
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
      if (row.passwordHash && verifyPassword(newPassword.trim(), row.passwordHash)) {
        return res.status(400).json({ error: 'A nova palavra-passe deve ser diferente da actual.' });
      }
      updates.passwordHash = hashPassword(newPassword.trim());
      updates.mustChangePassword = false;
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

    if (newToken) {
      deliverSession(req, res, newToken, 8); // rotate the cookie: other sessions are revoked
    } else {
      res.json({ ok: true });
    }
  } catch (err) {
    console.error('Preferences error:', err);
    res.status(500).json({ error: 'Erro ao actualizar preferências pessoais.' });
  }
});

// MFA enrolment (RFC 6238 TOTP): setup → confirm with a valid code → enabled.
router.post('/auth/mfa/setup', validate('POST /auth/mfa/setup'), requireAuth, async (req: AuthRequest, res) => {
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

router.post('/auth/mfa/confirm', validate('POST /auth/mfa/confirm'), requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!row?.mfaSecret || !verifyTotpLikeCode(row.mfaSecret, String(req.body?.code || ''))) {
    return res.status(400).json({ error: 'Código inválido. Verifique a hora do dispositivo e tente novamente.' });
  }
  await db.update(users).set({ mfaEnabled: true }).where(eq(users.id, user.id));
  await recordAuditLog({ actorId: user.id, actorEmail: user.email, actorRole: user.roleName, operation: 'MFA_ENABLED', entityType: 'User', entityId: String(user.id) });
  res.json({ ok: true });
});

router.post('/auth/mfa/disable', validate('POST /auth/mfa/disable'), requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  if (user.privileged) return res.status(409).json({ error: 'Perfis de administração não podem desactivar o MFA.' });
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
