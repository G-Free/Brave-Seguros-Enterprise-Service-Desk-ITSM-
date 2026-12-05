/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import crypto from 'crypto';
import { simpleParser } from 'mailparser';
import type { ParsedMail } from 'mailparser';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { departments, emailMessages, notifications, ticketComments, ticketHistory, tickets, users } from '../db/schema.ts';
import { calculatePriorityMatrix, computeSlaDeadlines, evaluateWorkflows, notifyModuleTeam, recordAuditLog } from './security.ts';
import { storeAttachment } from './documents.ts';
import { DEFAULT_EMAIL_CONFIG, getSettingValue, nextSeq, nextYearCode, sendMailViaGateway } from './routes/shared.ts';

/**
 * Email-to-ticket intake (webhook providers and IMAP polling share this processor).
 * - new email            → new ticket (Incidente by default), original email + attachments stored
 * - reply with [TKT-…]   → public comment on that ticket (re-opens it if it was waiting/resolved)
 * - duplicates (same Message-ID) are ignored
 * - automatic reply with the ticket number, protected against mail loops
 */

export interface InboundEmail {
  from: string;
  fromName?: string;
  to?: string;
  subject: string;
  text?: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  headers?: Record<string, string>;
  attachments?: Array<{ fileName: string; contentType?: string; content: Buffer }>;
  raw?: Buffer; // original MIME, kept as "Email de origem" (.eml)
  channel: 'webhook' | 'imap';
}

export interface IntakeResult {
  action: 'created' | 'commented' | 'duplicate' | 'rejected';
  ticketNumber?: string;
  ticketId?: number;
  autoReplied: boolean;
  detail: string;
  attachmentsStored: number;
  attachmentsSkipped: string[];
}

const TICKET_REF_RE = /\[?(TKT-\d{4}-\d{4,})\]?/i;
const MAX_EMAIL_ATTACHMENTS = 10;
const AUTO_REPLY_LIMIT_PER_HOUR = 5;

export async function parseRawEmail(raw: Buffer, channel: InboundEmail['channel']): Promise<InboundEmail> {
  const mail: ParsedMail = await simpleParser(raw);
  const from = mail.from?.value?.[0];
  const headers: Record<string, string> = {};
  for (const [k, v] of mail.headers) {
    if (typeof v === 'string') headers[k.toLowerCase()] = v;
    else if (v && typeof v === 'object' && 'value' in (v as object)) headers[k.toLowerCase()] = String((v as { value: unknown }).value);
  }
  const refs = mail.references ? (Array.isArray(mail.references) ? mail.references : [mail.references]) : [];
  return {
    from: (from?.address || '').toLowerCase(),
    fromName: from?.name || '',
    to: mail.to ? (Array.isArray(mail.to) ? mail.to.map((t) => t.text).join(', ') : mail.to.text) : '',
    subject: mail.subject || '(sem assunto)',
    text: mail.text || '',
    html: typeof mail.html === 'string' ? mail.html : '',
    messageId: mail.messageId || '',
    inReplyTo: mail.inReplyTo || '',
    references: refs,
    headers,
    attachments: (mail.attachments || [])
      .filter((a) => a.contentDisposition !== 'inline' || !a.cid)
      .map((a) => ({ fileName: a.filename || 'anexo', contentType: a.contentType, content: a.content })),
    raw,
    channel,
  };
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Strips quoted history from replies so comments contain only the new text. */
function stripQuotedReply(text: string): string {
  const markers = [/^On .+ wrote:$/m, /^Em .+ escreveu:$/m, /^-{2,}\s*Original Message\s*-{2,}/im, /^De:\s.+$/m, /^From:\s.+$/m, /^_{10,}/m];
  let cut = text.length;
  for (const m of markers) {
    const idx = text.search(m);
    if (idx > 0 && idx < cut) cut = idx;
  }
  return text
    .slice(0, cut)
    .split('\n')
    .filter((l) => !l.startsWith('>'))
    .join('\n')
    .trim();
}

/** RFC 3834: never auto-reply to automated mail, lists, bounces or ourselves. */
function isAutomated(email: InboundEmail, ownAddresses: string[]): string | null {
  const h = email.headers || {};
  const auto = (h['auto-submitted'] || '').toLowerCase();
  if (auto && auto !== 'no') return 'Auto-Submitted';
  if (/^(bulk|junk|list|auto_reply)$/i.test(h['precedence'] || '')) return 'Precedence';
  if (h['x-autoreply'] || h['x-autorespond'] || h['list-id'] || h['list-unsubscribe']) return 'lista/auto-resposta';
  if (/^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounce)/i.test(email.from.split('@')[0])) return 'remetente automático';
  if (ownAddresses.includes(email.from)) return 'endereço da própria plataforma';
  return null;
}

function fill(template: string, vars: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

async function logMessage(values: typeof emailMessages.$inferInsert) {
  await db.insert(emailMessages).values(values).onConflictDoNothing();
}

export async function processInboundEmail(email: InboundEmail): Promise<IntakeResult> {
  const cfg = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
  const sender = String(email.from || '').trim().toLowerCase();
  const subject = String(email.subject || '(sem assunto)').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
  const messageId =
    (email.messageId || '').trim().slice(0, 300) ||
    `<sem-id-${crypto.createHash('sha256').update(`${sender}|${subject}|${email.text || ''}`).digest('hex').slice(0, 32)}@intake>`;
  const base: IntakeResult = { action: 'rejected', autoReplied: false, detail: '', attachmentsStored: 0, attachmentsSkipped: [] };

  if (!sender.includes('@')) return { ...base, detail: 'Remetente inválido.' };

  // 1. Idempotency: IMAP re-fetches and webhook retries must not create duplicates
  const [seen] = await db
    .select({ id: emailMessages.id, ticketId: emailMessages.ticketId })
    .from(emailMessages)
    .where(and(eq(emailMessages.direction, 'inbound'), eq(emailMessages.messageId, messageId)));
  if (seen) return { ...base, action: 'duplicate', ticketId: seen.ticketId ?? undefined, detail: 'Email já processado (Message-ID repetido).' };

  const ownAddresses = [cfg.senderEmail, cfg.inboundMailbox, cfg.smtpUser].map((a) => String(a || '').toLowerCase()).filter(Boolean);
  const automated = isAutomated({ ...email, from: sender }, ownAddresses);
  if (ownAddresses.includes(sender)) {
    await logMessage({ direction: 'inbound', messageId, fromEmail: sender, subject, channel: email.channel, action: 'rejected', detail: 'Email da própria plataforma (anti-loop).' });
    return { ...base, detail: 'Ignorado: enviado pela própria plataforma.' };
  }

  // 2. Allowed sender domains
  const allowed = String(cfg.allowedSenderDomains || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const domain = sender.split('@')[1] || '';
  if (allowed.length && !allowed.includes('*') && !allowed.includes(domain)) {
    await logMessage({ direction: 'inbound', messageId, fromEmail: sender, subject, channel: email.channel, action: 'rejected', detail: `Domínio ${domain} não autorizado.` });
    return { ...base, detail: `Domínio "${domain}" não autorizado.` };
  }

  const [requester] = await db.select().from(users).where(eq(users.email, sender));
  const requesterName = (email.fromName || '').trim() || requester?.fullName || sender.split('@')[0];
  const bodyText = (email.text || '').trim() || htmlToText(email.html || '') || '(Email sem conteúdo textual)';

  // 3. Threading: replies carrying [TKT-YYYY-NNNN] become comments on that ticket
  const refMatch = subject.match(TICKET_REF_RE);
  let ticket: typeof tickets.$inferSelect | undefined;
  let action: IntakeResult['action'] = 'created';
  if (refMatch) {
    [ticket] = await db.select().from(tickets).where(eq(tickets.ticketNumber, refMatch[1].toUpperCase()));
    // Only the ticket's requester/assignee, or the address that originally opened it by email,
    // may add to an existing ticket by email (display names are spoofable, addresses are checked)
    if (ticket) {
      const isLinkedUser = Boolean(requester && (ticket.requesterId === requester.id || ticket.assigneeId === requester.id));
      const [openedBySender] = isLinkedUser
        ? [{ id: 0 }]
        : await db
            .select({ id: emailMessages.id })
            .from(emailMessages)
            .where(and(eq(emailMessages.direction, 'inbound'), eq(emailMessages.ticketId, ticket.id), eq(emailMessages.fromEmail, sender), eq(emailMessages.action, 'created')));
      if (!isLinkedUser && !openedBySender) ticket = undefined;
    }
  }

  if (ticket) {
    action = 'commented';
    const newText = stripQuotedReply(bodyText) || bodyText;
    await db.insert(ticketComments).values({
      ticketId: ticket.id,
      authorId: requester?.id ?? null,
      authorName: `${requesterName} (email)`,
      body: newText.slice(0, 10_000),
      isInternal: false,
    });
    if (['Pendente do utilizador', 'Resolvido'].includes(ticket.status)) {
      await db.update(tickets).set({ status: 'Em progresso', updatedAt: new Date() }).where(eq(tickets.id, ticket.id));
      await db.insert(ticketHistory).values({
        ticketId: ticket.id,
        actorId: requester?.id ?? null,
        actorName: `${requesterName} (email)`,
        field: 'Estado',
        oldValue: ticket.status,
        newValue: 'Em progresso',
      });
    }
  } else {
    // 4. New ticket
    const impact = String(cfg.emailDefaultImpact || 'Médio');
    const urgency = String(cfg.emailDefaultUrgency || 'Média');
    const priority = calculatePriorityMatrix(impact, urgency);
    const sla = await computeSlaDeadlines(priority);
    const seq = (await nextSeq('tickets')) - 1;
    const ticketNumber = nextYearCode('TKT', seq + 1);
    const allDepts = await db.select({ id: departments.id }).from(departments);
    const departmentId =
      requester?.departmentId ?? (allDepts.find((d) => String(d.id) === String(cfg.defaultDepartmentId))?.id || null);
    [ticket] = await db
      .insert(tickets)
      .values({
        ticketNumber,
        type: String(cfg.emailTicketType || 'Incidente'),
        title: subject.slice(0, 300),
        description: `${bodyText.slice(0, 48_000)}\n\n— Recebido por email de ${requesterName} <${sender}> via ${email.channel === 'imap' ? 'caixa de correio' : 'gateway de email'}.`,
        requesterId: requester?.id ?? null,
        requesterName,
        departmentId,
        category: 'Submissão por Email',
        subcategory: 'Email',
        impact,
        urgency,
        priority,
        status: 'Novo',
        supportGroup: priority === 'Crítica' ? 'Engenharia & Sistemas N3' : 'Service Desk N1',
        slaPolicyId: sla.slaPolicyId,
        responseDueAt: sla.responseDueAt,
        resolutionDueAt: sla.resolutionDueAt,
      })
      .returning();
    await db.insert(ticketHistory).values({
      ticketId: ticket.id,
      actorId: requester?.id ?? null,
      actorName: `${requesterName} (email)`,
      field: 'Criação',
      oldValue: '',
      newValue: `${ticketNumber} criado por email com prioridade ${priority}`,
    });
    await notifyModuleTeam('service-desk', {
      channel: 'Email Entrada',
      eventType: 'Ticket Aberto por Email',
      title: `${ticketNumber} aberto por email`,
      message: `${requesterName} <${sender}>: "${subject}"`,
      linkModule: 'service-desk',
      linkEntityId: ticketNumber,
    });
    await evaluateWorkflows({
      triggerEntity: 'Ticket',
      entityRef: ticketNumber,
      context: { priority, status: 'Novo' },
      notifyUserId: requester?.id,
    }).catch(() => undefined);
  }

  // 5. Original email + attachments become documents of the ticket
  const result: IntakeResult = { ...base, action, ticketId: ticket.id, ticketNumber: ticket.ticketNumber };
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const rawEml =
    email.raw ||
    Buffer.from(
      `From: ${requesterName} <${sender}>\r\nTo: ${email.to || cfg.inboundMailbox}\r\nSubject: ${subject}\r\nMessage-ID: ${messageId}\r\nDate: ${new Date().toUTCString()}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${bodyText}`,
      'utf8'
    );
  const original = await storeAttachment({
    entityType: 'ticket',
    entityId: ticket.id,
    category: 'Email de origem',
    fileName: `email-${ticket.ticketNumber}-${stamp}.eml`,
    content: rawEml.length > 4 * 1024 * 1024 ? Buffer.from(rawEml.subarray(0, 4 * 1024 * 1024 - 1)) : rawEml,
    description: `De: ${requesterName} <${sender}> · Assunto: ${subject}`,
    source: 'Email',
    uploadedById: requester?.id ?? null,
    uploadedByName: `${requesterName} (email)`,
  });
  if (original.ok) result.attachmentsStored++;
  for (const att of (email.attachments || []).slice(0, MAX_EMAIL_ATTACHMENTS)) {
    const stored = await storeAttachment({
      entityType: 'ticket',
      entityId: ticket.id,
      category: /\.(eml|msg)$/i.test(att.fileName) ? 'Comprovativo de email' : 'Evidência',
      fileName: att.fileName,
      content: att.content,
      description: `Anexo do email "${subject}"`,
      source: 'Email',
      uploadedById: requester?.id ?? null,
      uploadedByName: `${requesterName} (email)`,
    });
    if (stored.ok) result.attachmentsStored++;
    else result.attachmentsSkipped.push(`${att.fileName}: ${stored.error}`);
  }
  if ((email.attachments || []).length > MAX_EMAIL_ATTACHMENTS) result.attachmentsSkipped.push(`+${email.attachments!.length - MAX_EMAIL_ATTACHMENTS} anexos acima do limite`);

  // 6. Automatic reply (new tickets only), with loop and flood protection
  let replyDetail = 'Resposta automática desactivada.';
  if (action === 'created' && cfg.autoReplyEnabled) {
    const [{ recent }] = await db
      .select({ recent: sql<number>`count(*)::int` })
      .from(emailMessages)
      .where(and(eq(emailMessages.direction, 'outbound'), eq(emailMessages.toEmail, sender), gte(emailMessages.createdAt, new Date(Date.now() - 3600_000))));
    if (automated) replyDetail = `Sem resposta automática (${automated}).`;
    else if (recent >= AUTO_REPLY_LIMIT_PER_HOUR) replyDetail = 'Sem resposta automática (limite por remetente atingido).';
    else {
      const vars = {
        nome: requesterName,
        ticket: ticket.ticketNumber,
        assunto: subject,
        prioridade: ticket.priority,
        prazo: ticket.resolutionDueAt ? new Date(ticket.resolutionDueAt).toLocaleString('pt-PT', { timeZone: 'Africa/Luanda' }) : 'conforme SLA',
      };
      const replySubject = fill(String(cfg.autoReplySubject || DEFAULT_EMAIL_CONFIG.autoReplySubject), vars);
      const sent = await sendMailViaGateway({
        to: sender,
        subject: replySubject,
        text: fill(String(cfg.autoReplyTemplate || DEFAULT_EMAIL_CONFIG.autoReplyTemplate), vars),
        inReplyTo: email.messageId || undefined,
        references: [...(email.references || []), ...(email.messageId ? [email.messageId] : [])],
        headers: { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All', Precedence: 'auto_reply' },
      });
      result.autoReplied = sent.delivered;
      replyDetail = sent.delivered ? `Resposta automática enviada para ${sender}.` : `Resposta automática não enviada: ${sent.detail}`;
      await logMessage({
        direction: 'outbound',
        messageId: sent.messageId || `<auto-${ticket.ticketNumber}-${Date.now()}@brave-esd>`,
        fromEmail: String(cfg.senderEmail || ''),
        toEmail: sender,
        subject: replySubject,
        channel: 'smtp',
        action: 'auto_reply',
        ticketId: ticket.id,
        autoReplied: sent.delivered,
        detail: sent.detail.slice(0, 300),
      });
    }
  }

  result.detail = `${action === 'created' ? `Ticket ${ticket.ticketNumber} criado` : `Comentário acrescentado a ${ticket.ticketNumber}`}. ${replyDetail}`;
  await logMessage({
    direction: 'inbound',
    messageId,
    fromEmail: sender,
    toEmail: String(email.to || cfg.inboundMailbox || '').slice(0, 300),
    subject,
    channel: email.channel,
    action,
    ticketId: ticket.id,
    autoReplied: result.autoReplied,
    detail: result.detail.slice(0, 500),
  });
  await recordAuditLog({
    actorId: requester?.id ?? null,
    actorEmail: sender,
    actorRole: requester ? 'Colaborador (Email)' : 'Remetente Externo (Email)',
    operation: action === 'created' ? 'EMAIL_TICKET_CREATED' : 'EMAIL_TICKET_REPLY',
    entityType: 'Ticket',
    entityId: ticket.ticketNumber,
    newValue: { subject, channel: email.channel, attachments: result.attachmentsStored, autoReplied: result.autoReplied },
    origin: email.channel === 'imap' ? 'Caixa de Correio (IMAP)' : 'Gateway de Email',
  });
  return result;
}
