import crypto from 'crypto';
import { db } from '../db/index.ts';
import { auditLogs, notifications, slaPolicies, workflowExecutions, workflows } from '../db/schema.ts';
import { eq, sql } from 'drizzle-orm';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : EPHEMERAL_SESSION_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export interface SessionPayload {
  userId: number;
  uid: string;
  email: string;
  exp: number;
  mfaVerified: boolean;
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

export function verifyTotpLikeCode(secret: string | null | undefined, code: string): boolean {
  // Deterministic 6-digit TOTP-compatible check (current or previous 30s window) plus fallback recovery window
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;
  if (!secret) return false;
  const nowStep = Math.floor(Date.now() / 30000);
  for (const offset of [0, -1, 1]) {
    const h = crypto
      .createHmac('sha1', secret)
      .update(String(nowStep + offset))
      .digest('hex');
    const numeric = (parseInt(h.slice(0, 8), 16) % 1000000).toString().padStart(6, '0');
    if (numeric === cleanCode) return true;
  }
  return false;
}

export function generateCurrentMfaPreviewCode(secret: string): string {
  const nowStep = Math.floor(Date.now() / 30000);
  const h = crypto.createHmac('sha1', secret).update(String(nowStep)).digest('hex');
  return (parseInt(h.slice(0, 8), 16) % 1000000).toString().padStart(6, '0');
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

export async function computeSlaDeadlines(priority: string) {
  const policies = await db.select().from(slaPolicies).where(eq(slaPolicies.active, true));
  const match =
    policies.find((p) => p.priority === priority) ||
    policies[0] || { id: null, firstResponseMinutes: 60, resolutionMinutes: 480 };
  const now = Date.now();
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
          await db.insert(notifications).values({
            userId: params.notifyUserId ?? null,
            channel: 'In-App',
            eventType: rule.name,
            title: `Automação: ${rule.name}`,
            message: `${params.entityRef} accionou a regra "${rule.conditionExpr}" → ${rule.actionExpr}.`,
            linkModule: params.triggerEntity === 'Mudança' ? 'change-management' : 'service-desk',
            linkEntityId: params.entityRef,
            isRead: false,
          });
        }
      }
    }
  } catch (err) {
    console.error('Workflow evaluation error:', err);
  }
}
