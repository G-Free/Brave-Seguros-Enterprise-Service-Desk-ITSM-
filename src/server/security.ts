/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import crypto from 'crypto';
import { db } from '../db/index.ts';
import { auditLogs, notifications, roles, slaPolicies, users, workflowExecutions, workflows } from '../db/schema.ts';
import { eq, sql } from 'drizzle-orm';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (configured && configured.length >= 32) return configured;
  if (process.env.NODE_ENV === 'production') {
    // Serverless/multi-instance: an ephemeral secret would silently invalidate sessions
    // between instances and makes tokens unverifiable after cold starts. Fail closed.
    throw new Error('SESSION_SECRET (>= 32 caracteres) é obrigatório em produção.');
  }
  return EPHEMERAL_SESSION_SECRET;
}

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

/**
 * SHA-256 of passwords that were ever published (test fixtures, documentation). A credential that
 * appears in a repository must be treated as compromised: it is refused as a new password and,
 * if still in use, the account is forced to change it at the next login. Only hashes are kept here.
 */
const PUBLISHED_PASSWORD_SHA256 = new Set(['a648a24e6efae879ea148ccc9368d4325e437fe6793067849d21fb30fd4feeec']);
export function isPublishedPassword(password: string): boolean {
  return PUBLISHED_PASSWORD_SHA256.has(crypto.createHash('sha256').update(String(password)).digest('hex'));
}

/** Password policy aligned with the seeded `passwordMinLength: 10` security setting. */
export function validatePasswordPolicy(password: string | undefined | null): string | null {
  const pwd = String(password || '');
  if (isPublishedPassword(pwd)) return 'Esta palavra-passe foi publicada e é considerada comprometida. Escolha outra.';
  if (pwd.length < 10) return 'A palavra-passe deve ter pelo menos 10 caracteres.';
  if (pwd.length > 128) return 'A palavra-passe excede 128 caracteres.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pwd)).length;
  if (classes < 3) {
    return 'A palavra-passe deve combinar pelo menos 3 de: minúsculas, maiúsculas, números e símbolos.';
  }
  return null;
}

export interface SessionPayload {
  userId: number;
  uid: string;
  email: string;
  exp: number;
  mfaVerified: boolean;
  /** Must match users.token_version; incremented on logout, password change, block. */
  ver?: number;
}

export function signSessionToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `bs_${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('bs_')) return null;
  const raw = token.slice(3);
  const dotIdx = raw.indexOf('.');
  if (dotIdx === -1) return null;
  const body = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// RFC 6238 TOTP (compatible with Microsoft/Google Authenticator, Authy, 1Password)
// ---------------------------------------------------------------------------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(input: string): Buffer | null {
  const clean = input.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(key: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = h[h.length - 1] & 0x0f;
  const bin =
    ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return (bin % 1_000_000).toString().padStart(6, '0');
}

export function generateTotpCode(secret: string, atMs = Date.now()): string {
  const key = base32Decode(secret);
  if (!key) throw new Error('Segredo TOTP inválido.');
  return hotp(key, Math.floor(atMs / 30000));
}

export function verifyTotpLikeCode(secret: string | null | undefined, code: string): boolean {
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode) || !secret) return false;
  const key = base32Decode(secret);
  if (!key) return false;
  const step = Math.floor(Date.now() / 30000);
  let ok = false;
  for (const offset of [-1, 0, 1]) {
    const candidate = Buffer.from(hotp(key, step + offset));
    if (crypto.timingSafeEqual(candidate, Buffer.from(cleanCode))) ok = true;
  }
  return ok;
}

export function buildOtpAuthUri(secret: string, accountEmail: string, issuer = 'BRAVE ESD (ITSM)'): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** @deprecated kept for test compatibility — equals generateTotpCode. */
export function generateCurrentMfaPreviewCode(secret: string): string {
  return generateTotpCode(secret);
}

// ---------------------------------------------------------------------------
// Secret redaction for settings/config payloads returned to the browser
// ---------------------------------------------------------------------------
const SECRET_KEY_RE = /(password|secret|apikey|api_key|token|privatekey)/i;

export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactSecrets(v)) as unknown as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k) && typeof v === 'string') {
        out[k] = v ? '••••••••' : '';
      } else {
        out[k] = redactSecrets(v);
      }
    }
    return out as T;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Encryption at rest for integration secrets (AES-256-GCM)
// SECRETS_ENCRYPTION_KEY = 32 bytes in hex (64 chars) or base64.
// ---------------------------------------------------------------------------
const ENC_PREFIX = 'enc:v1:';

function encryptionKey(): Buffer | null {
  const raw = process.env.SECRETS_ENCRYPTION_KEY || '';
  if (!raw) return null;
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('SECRETS_ENCRYPTION_KEY deve ter 32 bytes (64 hex).');
  return key;
}

export function encryptSecret(plain: string): string {
  if (!plain || plain.startsWith(ENC_PREFIX)) return plain;
  const key = encryptionKey();
  if (!key) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SECRETS_ENCRYPTION_KEY é obrigatório em produção para guardar segredos de integração.');
    }
    return plain;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${ENC_PREFIX}${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ct.toString('base64url')}`;
}

export function decryptSecret(value: string): string {
  if (!value || !value.startsWith(ENC_PREFIX)) return value; // legacy plaintext
  const key = encryptionKey();
  if (!key) throw new Error('SECRETS_ENCRYPTION_KEY em falta: impossível decifrar segredos.');
  const [ivB, tagB, ctB] = value.slice(ENC_PREFIX.length).split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ctB, 'base64url')), decipher.final()]).toString('utf8');
}

export const SECRET_SETTING_FIELDS = ['outboundApiKey', 'inboundSecret', 'smtpPassword', 'inboundMailSecret', 'inboundPassword'];

export function sealSecretFields<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = { ...obj };
  for (const f of SECRET_SETTING_FIELDS) if (typeof out[f] === 'string' && out[f]) out[f] = encryptSecret(out[f] as string);
  return out as T;
}

export function openSecretFields<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = { ...obj };
  for (const f of SECRET_SETTING_FIELDS) {
    if (typeof out[f] === 'string' && out[f]) {
      try {
        out[f] = decryptSecret(out[f] as string);
      } catch (err) {
        console.error(`Falha ao decifrar ${f}:`, (err as Error).message);
        out[f] = '';
      }
    }
  }
  return out as T;
}

// ---------------------------------------------------------------------------
// Rate limiter shared across serverless instances (Postgres fixed window),
// with an in-memory fallback if the database is unavailable.
// ---------------------------------------------------------------------------
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function memoryRateLimitHit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateBuckets.size > 5000) {
      for (const [k, b] of rateBuckets) if (b.resetAt < now) rateBuckets.delete(k);
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/** Clears a limiter bucket (e.g. when an administrator unlocks an account). */
export async function clearRateLimit(key: string): Promise<void> {
  const hashedKey = crypto.createHash('sha256').update(key).digest('hex');
  rateBuckets.delete(hashedKey);
  await db.execute(sql`DELETE FROM rate_limits WHERE key = ${hashedKey}`).catch(() => undefined);
}

export async function rateLimitHit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const hashedKey = crypto.createHash('sha256').update(key).digest('hex'); // no raw emails/IPs at rest
  try {
    const result = await db.execute(sql`
      INSERT INTO rate_limits (key, count, reset_at)
      VALUES (${hashedKey}, 1, now() + (${windowMs} * interval '1 millisecond'))
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.reset_at < now() THEN 1 ELSE rate_limits.count + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at < now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
      RETURNING count`);
    const count = Number((result as unknown as { rows: Array<{ count: number }> }).rows?.[0]?.count ?? 0);
    if (Math.random() < 0.01) {
      db.execute(sql`DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'`).catch(() => undefined);
    }
    return count > limit;
  } catch (err) {
    console.error('Rate limiter DB fallback:', (err as Error).message);
    return memoryRateLimitHit(hashedKey, limit, windowMs);
  }
}

// ITIL 4 Impact x Urgency Priority Matrix
export function calculatePriorityMatrix(impact: string, urgency: string): string {
  const imp = impact.toLowerCase();
  const urg = urgency.toLowerCase();
  if (imp.includes('alto') && urg.includes('alta')) return 'Crítica';
  if ((imp.includes('alto') && urg.includes('média')) || (imp.includes('médio') && urg.includes('alta'))) {
    return 'Alta';
  }
  if (imp.includes('baixo') && urg.includes('baixa')) return 'Baixa';
  return 'Média';
}

export async function computeSlaDeadlines(priority: string, from: Date | number = Date.now()) {
  const policies = await db.select().from(slaPolicies).where(eq(slaPolicies.active, true));
  const match =
    policies.find((p) => p.priority === priority) ||
    policies[0] || { id: null, firstResponseMinutes: 60, resolutionMinutes: 480 };
  const now = typeof from === 'number' ? from : from.getTime();
  return {
    slaPolicyId: 'id' in match ? match.id : null,
    responseDueAt: new Date(now + match.firstResponseMinutes * 60000),
    resolutionDueAt: new Date(now + match.resolutionMinutes * 60000),
  };
}

export function hasPermission(
  permissionsJson: Record<string, string[]> | undefined | null,
  moduleKey: string,
  operation: string
): boolean {
  if (!permissionsJson) return false;
  const globalPerms = permissionsJson['*'];
  if (globalPerms && (globalPerms.includes('*') || globalPerms.includes(operation))) {
    return true;
  }
  const modPerms = permissionsJson[moduleKey];
  if (!modPerms) return false;
  return modPerms.includes('*') || modPerms.includes(operation);
}

export async function recordAuditLog(params: {
  actorId?: number | null;
  actorEmail: string;
  actorRole: string;
  operation: string;
  entityType: string;
  entityId: string;
  oldValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  origin?: string;
  result?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      actorId: params.actorId ?? null,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      operation: params.operation,
      entityType: params.entityType,
      entityId: params.entityId,
      oldValueJson: params.oldValue ?? null,
      newValueJson: params.newValue ?? null,
      origin: params.origin ?? 'Web Console',
      result: params.result ?? 'Sucesso',
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

export async function evaluateWorkflows(params: {
  triggerEntity: string;
  entityRef: string;
  context: Record<string, unknown>;
  notifyUserId?: number | null;
}) {
  try {
    const activeRules = await db
      .select()
      .from(workflows)
      .where(eq(workflows.triggerEntity, params.triggerEntity));

    for (const rule of activeRules) {
      if (!rule.active) continue;
      let matched = false;
      const cond = rule.conditionExpr.toLowerCase();
      const prio = String(params.context.priority || '').toLowerCase();
      const status = String(params.context.status || '').toLowerCase();
      const risk = String(params.context.riskLevel || '').toLowerCase();

      if (cond.includes('crítica') && prio === 'crítica') matched = true;
      else if (cond.includes('escalado') && status === 'escalado') matched = true;
      else if (cond.includes('aprovação') && String(params.context.approvalRequired) === 'true') matched = true;
      else if (cond.includes('risco alto') && (risk === 'alto' || risk === 'crítico')) matched = true;
      else if (cond.includes('sempre') || cond.includes('abertura')) matched = true;

      if (matched) {
        await db.insert(workflowExecutions).values({
          workflowId: rule.id,
          entityType: params.triggerEntity,
          entityRef: params.entityRef,
          conditionMatched: true,
          actionTaken: rule.actionExpr,
          resultStatus: 'Executado',
          details: `Regra ${rule.code} disparada para ${params.entityRef}`,
        });

        await db
          .update(workflows)
          .set({
            executionCount: sql`${workflows.executionCount} + 1`,
            lastExecutedAt: new Date(),
          })
          .where(eq(workflows.id, rule.id));

        if (rule.actionExpr.toLowerCase().includes('notificar')) {
          const linkModule = params.triggerEntity === 'Mudança' ? 'change-management' : 'service-desk';
          await notifyModuleTeam(
            linkModule,
            {
              eventType: rule.name,
              title: `Automação: ${rule.name}`,
              message: `${params.entityRef} accionou a regra "${rule.conditionExpr}" -> ${rule.actionExpr}.`,
              linkModule,
              linkEntityId: params.entityRef,
            },
            params.notifyUserId ?? null
          );
        }
      }
    }
  } catch (err) {
    console.error('Workflow evaluation error:', err);
  }
}


// ---------------------------------------------------------------------------
// Notifications are always addressed to specific people. A notification for
// "the team" is fanned out to every active user whose role can act on the
// module, so each person has their own read state and only sees their own.
// ---------------------------------------------------------------------------
export type NotificationPayload = {
  channel?: string;
  eventType: string;
  title: string;
  message: string;
  linkModule?: string;
  linkEntityId?: string;
};

const MAX_FANOUT = 200;

export async function resolveModuleRecipients(moduleKey: string, operation = 'edit'): Promise<number[]> {
  const rows = await db
    .select({ id: users.id, status: users.status, code: roles.code, perms: roles.permissionsJson })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id));
  return rows
    .filter((r) => r.status === 'Activo' && r.code !== 'super_admin' && hasPermission(r.perms, moduleKey, operation))
    .map((r) => r.id)
    .slice(0, MAX_FANOUT);
}

export async function notifyUsers(userIds: Array<number | null | undefined>, payload: NotificationPayload) {
  const ids = [...new Set(userIds.filter((v): v is number => typeof v === 'number' && v > 0))];
  if (ids.length === 0) return 0;
  await db.insert(notifications).values(
    ids.map((userId) => ({
      userId,
      channel: payload.channel || 'In-App',
      eventType: payload.eventType,
      title: payload.title,
      message: payload.message,
      linkModule: payload.linkModule || 'service-desk',
      linkEntityId: payload.linkEntityId || '',
      isRead: false,
    }))
  );
  return ids.length;
}

/** Notify one person if known, otherwise everyone who works the module. */
export async function notifyModuleTeam(moduleKey: string, payload: NotificationPayload, directUserId?: number | null) {
  if (directUserId) return notifyUsers([directUserId], payload);
  return notifyUsers(await resolveModuleRecipients(moduleKey), payload);
}
