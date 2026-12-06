/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { APP_NAME } from '../../lib/brand.ts';
import { Router, Response } from 'express';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import crypto from 'crypto';
import net from 'net';
import dns from 'dns/promises';
import QRCode from 'qrcode';
import nodemailer from 'nodemailer';
import { db } from '../../db/index.ts';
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
} from '../../db/schema.ts';
import { AuthRequest, AuthenticatedUser, requireAuth, requirePermission, resolveBearerToken } from '../authMiddleware.ts';
import { ensureSeeded } from '../seed.ts';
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
  isPublishedPassword,
  validatePasswordPolicy,
  generateTotpSecret,
  buildOtpAuthUri,
  redactSecrets,
  rateLimitHit,
  clearRateLimit,
  sealSecretFields,
  openSecretFields,
  notifyUsers,
  notifyModuleTeam,
} from '../security.ts';


export function isDemoAllowed(): boolean {
  return process.env.NODE_ENV !== 'production';
}

export function parseId(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function isSafeExternalHost(hostname: string): boolean {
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

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return isSafeExternalHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function timingSafeSecretEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function isPrivateIp(ip: string): boolean {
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
export async function assertPublicDestination(hostname: string): Promise<boolean> {
  if (!isSafeExternalHost(hostname)) return false;
  if (net.isIP(hostname)) return !isPrivateIp(hostname);
  try {
    const records = await dns.lookup(hostname, { all: true });
    return records.length > 0 && records.every((r) => !isPrivateIp(r.address));
  } catch {
    return false;
  }
}

export function nextYearCode(prefix: string, seq: number): string {
  return `${prefix}-${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
}

export function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string {
  return String(req.headers['x-real-ip'] || req.ip || 'unknown');
}

export function canAccessTicket(user: AuthenticatedUser, t: { requesterId: number | null; assigneeId: number | null; departmentId: number | null }): boolean {
  if (user.dataScope === 'all') return true;
  if (user.dataScope === 'department') return t.departmentId === user.departmentId || t.requesterId === user.id || t.assigneeId === user.id;
  return t.requesterId === user.id || t.assigneeId === user.id;
}

export function isPrivilegedRole(role: { code: string; permissionsJson: Record<string, string[]> | null } | undefined): boolean {
  if (!role) return false;
  if (role.code === 'super_admin') return true;
  const p = role.permissionsJson || {};
  return Boolean(p['*']) || hasPermission(p, 'system-admin', 'admin') || hasPermission(p, 'user-access', 'admin');
}

export async function issueSession(user: { id: number; uid: string; email: string; tokenVersion: number }, ttlHours: number) {
  return signSessionToken({
    userId: user.id,
    uid: user.uid,
    email: user.email,
    exp: Date.now() + ttlHours * 3600 * 1000,
    mfaVerified: true,
    ver: user.tokenVersion ?? 0,
  });
}

// Personal notifications + broadcast (userId NULL) notifications visible to operators only.
/** Only the master profile (super_admin) sees everyone's notifications. */
export function isMasterUser(user: AuthenticatedUser) {
  return user.roleCode === 'super_admin';
}

/** Notifications a user may read: their own, or all of them for the master profile. */
export function notificationScope(user: AuthenticatedUser) {
  return isMasterUser(user) ? sql`true` : eq(notifications.userId, user.id);
}

/** Notifications a user may change (mark as read): always only their own. */
export function ownNotificationScope(user: AuthenticatedUser) {
  return eq(notifications.userId, user.id);
}

export const DEFAULT_EXT_SD_CONFIG = {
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

export const DEFAULT_EMAIL_CONFIG = {
  smtpEnabled: false,
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpEncryption: 'STARTTLS',
  smtpUser: 'servicedesk@brave.co.ao',
  smtpPassword: '',
  senderName: APP_NAME,
  senderEmail: 'servicedesk@brave.co.ao',
  notifyOnCreate: true,
  notifyOnForward: true,
  notifyOnApprove: true,
  inboundEnabled: false,
  inboundProtocol: 'IMAP + Webhook',
  inboundHost: 'outlook.office365.com',
  inboundPort: 993,
  inboundMailbox: 'suporte@brave.co.ao',
  inboundMailSecret: '',
  allowedSenderDomains: '',
  defaultDepartmentId: '',
  defaultRequestType: 'Submissão por Email / Suporte Geral',
  autoReplyEnabled: true,
  // Email-to-ticket
  emailTicketType: 'Incidente',
  emailDefaultImpact: 'Médio',
  emailDefaultUrgency: 'Média',
  imapEnabled: false,
  inboundUser: '',
  inboundPassword: '',
  inboundTls: true,
  autoReplySubject: '[{ticket}] Recebemos o seu pedido: {assunto}',
  autoReplyTemplate:
    'Olá {nome},\n\nO seu email foi registado no BRAVE Enterprise Service Desk com o número {ticket} (prioridade {prioridade}).\n' +
    'Prazo de resolução previsto: {prazo}.\n\nPara acrescentar informação, responda a este email mantendo {ticket} no assunto.\n\n' +
    'Esta é uma resposta automática — não é necessário responder.\n\nBRAVE Enterprise Service Desk (ITSM)',
};

export async function getSettingValue<T extends Record<string, unknown>>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.settingKey, key));
  if (!row?.settingValueJson) return { ...fallback };
  return openSecretFields({ ...fallback, ...(row.settingValueJson as Partial<T>) }) as T;
}

export async function verifyInboundCallerOrSecret(
  req: AuthRequest,
  providedSecretHeader: string | undefined,
  expectedStoredSecret: string
): Promise<{ authorized: boolean; actorEmail: string; actorRole: string; actorId: number | null }> {
  const denied = { authorized: false, actorEmail: '', actorRole: '', actorId: null };
  if (expectedStoredSecret && providedSecretHeader && timingSafeSecretEqual(providedSecretHeader, expectedStoredSecret)) {
    return { authorized: true, actorEmail: 'gateway-externo@brave.co.ao', actorRole: 'Integração Externa', actorId: null };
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


/**
 * Sends an e-mail through the configured SMTP gateway (Module 19).
 * Returns a delivery report; never throws. Destination host is SSRF-checked.
 */
export async function sendMailViaGateway(msg: {
  to: string;
  subject: string;
  text: string;
  inReplyTo?: string;
  references?: string[];
  headers?: Record<string, string>;
}): Promise<{ delivered: boolean; detail: string; messageId?: string }> {
  const cfg = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
  if (!cfg.smtpEnabled) return { delivered: false, detail: 'SMTP desactivado (apenas registado).' };
  // SMTP_ALLOW_PRIVATE is for automated tests/on-prem relays only (never set it on Vercel)
  const allowPrivate = process.env.SMTP_ALLOW_PRIVATE === 'true';
  if (!cfg.smtpHost || (!allowPrivate && !(await assertPublicDestination(String(cfg.smtpHost))))) {
    return { delivered: false, detail: 'Servidor SMTP inválido ou bloqueado pela política anti-SSRF.' };
  }
  try {
    const port = Number(cfg.smtpPort || 587);
    const transport = nodemailer.createTransport({
      host: String(cfg.smtpHost),
      port,
      secure: port === 465 || String(cfg.smtpEncryption).toUpperCase() === 'SSL/TLS',
      requireTLS: String(cfg.smtpEncryption).toUpperCase() === 'STARTTLS',
      ignoreTLS: String(cfg.smtpEncryption).toUpperCase() === 'NENHUMA' && allowPrivate,
      auth: cfg.smtpUser ? { user: String(cfg.smtpUser), pass: String(cfg.smtpPassword || '') } : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
      tls: { minVersion: 'TLSv1.2' },
    });
    const info = await transport.sendMail({
      from: { name: String(cfg.senderName || APP_NAME), address: String(cfg.senderEmail) },
      to: msg.to,
      subject: msg.subject.replace(/[\r\n]+/g, ' ').slice(0, 300),
      text: msg.text.slice(0, 100_000),
      inReplyTo: msg.inReplyTo,
      references: msg.references,
      headers: msg.headers,
    });
    return { delivered: true, detail: `Entregue ao servidor SMTP (${info.response?.slice(0, 80) || 'OK'}).`, messageId: info.messageId };
  } catch (err) {
    return { delivered: false, detail: `Falha SMTP: ${(err as Error).message.slice(0, 160)}` };
  }
}

// ---------------------------------------------------------------------------
// Pagination: ?limit=&offset= (default 500, max 1000). Total in X-Total-Count.
// ---------------------------------------------------------------------------
export function pageParams(req: { query: Record<string, unknown> }) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 1000);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  return { limit, offset };
}

export async function sendPage(req: any, res: any, table: any, order: any, where?: any) {
  const { limit, offset } = pageParams(req);
  const base = db.select().from(table);
  const countQ = db.select({ total: sql<number>`count(*)::int` }).from(table);
  const [rows, [{ total }]] = await Promise.all([
    (where ? base.where(where) : base).orderBy(order).limit(limit).offset(offset),
    where ? countQ.where(where) : countQ,
  ]);
  res.setHeader('X-Total-Count', String(total));
  res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count');
  res.json(rows);
}

/** SQL predicate equivalent to canAccessTicket(), for list queries. */
export function ticketScopeWhere(user: AuthenticatedUser) {
  if (user.dataScope === 'all') return undefined;
  const mine = or(eq(tickets.requesterId, user.id), eq(tickets.assigneeId, user.id));
  if (user.dataScope === 'department' && user.departmentId) return or(mine, eq(tickets.departmentId, user.departmentId));
  return mine;
}

/** Allocates the next record number from a Postgres sequence (code_seq_<table>) — no count()+1 races. */
export const CODE_SEQUENCE_TABLES = ['workflows', 'assets', 'configuration_items', 'incidents', 'problems', 'changes', 'it_operations', 'vendors', 'contracts', 'financial_records', 'risks', 'projects', 'service_requests', 'tickets', 'knowledge_articles', 'service_catalog', 'trainings', 'policy_documents', 'software_licenses', 'budgets', 'purchase_orders', 'investment_cases', 'controls', 'compliance_obligations', 'monitoring_events', 'grc_findings', 'grc_action_plans', 'risk_reclassifications', 'grc_monitoring_plan', 'kris', 'dr_plans'] as const;
export async function nextSeq(table: (typeof CODE_SEQUENCE_TABLES)[number]): Promise<number> {
  const result = await db.execute(sql.raw(`SELECT nextval('code_seq_${table}')::int AS v`));
  return Number((result as unknown as { rows: Array<{ v: number }> }).rows[0].v);
}

// ---------------------------------------------------------------------------
// Browser sessions: HttpOnly + Secure + SameSite=Strict cookie (not readable by JS).
// API/automation clients may opt into a bearer token with X-Session-Transport: bearer.
// ---------------------------------------------------------------------------
export const SESSION_COOKIE = 'bs_session';

export function deliverSession(req: any, res: any, token: string, ttlHours: number, extra: Record<string, unknown> = {}) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ttlHours * 3600)}${secure}`
  );
  const wantsBearer = String(req.headers['x-session-transport'] || '').toLowerCase() === 'bearer';
  res.json({ ok: true, ...extra, ...(wantsBearer ? { token } : {}) });
}

export function clearSessionCookie(res: any) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

export {
  and,
  desc,
  eq,
  ilike,
  or,
  sql,
  crypto,
  net,
  dns,
  QRCode,
  db,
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
  requireAuth,
  requirePermission,
  resolveBearerToken,
  ensureSeeded,
  calculatePriorityMatrix,
  computeSlaDeadlines,
  evaluateWorkflows,
  hashPassword,
  hasPermission,
  recordAuditLog,
  signSessionToken,
  verifyPassword,
  verifyTotpLikeCode,
  isPublishedPassword,
  validatePasswordPolicy,
  generateTotpSecret,
  buildOtpAuthUri,
  redactSecrets,
  rateLimitHit,
  clearRateLimit,
  sealSecretFields,
  openSecretFields,
  notifyUsers,
  notifyModuleTeam,
};
export type { Response, AuthRequest, AuthenticatedUser };
