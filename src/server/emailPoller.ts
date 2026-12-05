/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { ImapFlow } from 'imapflow';
import { parseRawEmail, processInboundEmail } from './emailIntake.ts';
import type { IntakeResult } from './emailIntake.ts';
import { DEFAULT_EMAIL_CONFIG, assertPublicDestination, getSettingValue } from './routes/shared.ts';

const MAX_PER_RUN = 15;

/**
 * Reads unread messages from the configured mailbox (IMAP over TLS), turns each into a
 * ticket/comment and marks it as read. Safe to run concurrently thanks to Message-ID
 * de-duplication in the intake processor.
 */
export async function pollMailbox(): Promise<{ ok: boolean; detail: string; processed: Array<Pick<IntakeResult, 'action' | 'ticketNumber'>> }> {
  const cfg = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
  if (!cfg.inboundEnabled || !cfg.imapEnabled) return { ok: true, detail: 'Leitura de caixa (IMAP) desactivada.', processed: [] };
  const host = String(cfg.inboundHost || '');
  const user = String(cfg.inboundUser || cfg.inboundMailbox || '');
  if (!host || !user || !cfg.inboundPassword) return { ok: false, detail: 'Configuração IMAP incompleta (servidor, utilizador ou palavra-passe).', processed: [] };
  const allowPrivate = process.env.SMTP_ALLOW_PRIVATE === 'true';
  if (!allowPrivate && !(await assertPublicDestination(host))) return { ok: false, detail: 'Servidor IMAP bloqueado pela política anti-SSRF.', processed: [] };

  const client = new ImapFlow({
    host,
    port: Number(cfg.inboundPort || 993),
    secure: cfg.inboundTls !== false,
    auth: { user, pass: String(cfg.inboundPassword) },
    logger: false,
    socketTimeout: 20_000,
    tls: allowPrivate ? { rejectUnauthorized: false } : { minVersion: 'TLSv1.2' },
  });
  const processed: Array<Pick<IntakeResult, 'action' | 'ticketNumber'>> = [];
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const unseen = (await client.search({ seen: false }, { uid: true })) || [];
      for (const uid of unseen.slice(0, MAX_PER_RUN)) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!msg || !msg.source) continue;
        try {
          const parsed = await parseRawEmail(msg.source, 'imap');
          const r = await processInboundEmail(parsed);
          processed.push({ action: r.action, ticketNumber: r.ticketNumber });
        } catch (err) {
          console.error('IMAP message processing error:', (err as Error).message);
        }
        // Mark as read even if rejected/duplicate so it is not reprocessed every run
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      }
      return { ok: true, detail: `${processed.length} email(s) processado(s); ${Math.max(0, unseen.length - MAX_PER_RUN)} pendente(s).`, processed };
    } finally {
      lock.release();
    }
  } catch (err) {
    return { ok: false, detail: `Falha IMAP: ${(err as Error).message.slice(0, 160)}`, processed };
  } finally {
    await client.logout().catch(() => undefined);
  }
}
