/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { Router } from 'express';
import { parseRawEmail, processInboundEmail } from '../emailIntake.ts';
import type { InboundEmail } from '../emailIntake.ts';
import { pollMailbox } from '../emailPoller.ts';
import { readCookie } from '../authMiddleware.ts';
import { emailMessages } from '../../db/schema.ts';
import { APP_NAME } from '../../lib/brand.ts';
import { validate } from '../validation.ts';
import {
  DEFAULT_EMAIL_CONFIG,
  DEFAULT_EXT_SD_CONFIG,
  assertPublicDestination,
  auditLogs,
  crypto,
  db,
  departments,
  desc,
  ensureSeeded,
  eq,
  getSettingValue,
  hasPermission,
  integrations,
  isSafeExternalHttpUrl,
  net,
  nextYearCode,
  notifications,
  or,
  recordAuditLog,
  requireAuth,
  requirePermission,
  serviceRequests,
  sql,
  systemSettings,
  users,
  verifyInboundCallerOrSecret,
  sealSecretFields,
  sendMailViaGateway,
  nextSeq,
  timingSafeSecretEqual,
  resolveBearerToken,
  notifyModuleTeam,
} from './shared.ts';
import type { AuthRequest } from './shared.ts';
import { createLinkedTicket } from '../ticketLinks.ts';
import { autoCloseResolvedTickets } from '../incidentFlow.ts';

export const router = Router();

// ============================================================================
// 23. MODULE 19 — EXTERNAL SERVICE DESK & EMAIL COMMUNICATION CONFIGURATION
// ============================================================================

router.get('/integrations-hub/overview', requireAuth, requirePermission('integrations-comm', 'view'), async (_req, res) => {
  try {
    const [extCfg, emailCfg, integRows, allLogs] = await Promise.all([
      getSettingValue('external_servicedesk_config', DEFAULT_EXT_SD_CONFIG),
      getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG),
      db.select().from(integrations).orderBy(integrations.code),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
    ]);

    const commOps = new Set(['EMAIL_TICKET_CREATED', 'EMAIL_TICKET_REPLY', 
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
        emailTicketType: emailCfg.emailTicketType,
        emailDefaultImpact: emailCfg.emailDefaultImpact,
        emailDefaultUrgency: emailCfg.emailDefaultUrgency,
        imapEnabled: emailCfg.imapEnabled,
        inboundUser: emailCfg.inboundUser,
        hasInboundPassword: Boolean(emailCfg.inboundPassword),
        inboundTls: emailCfg.inboundTls,
        autoReplySubject: emailCfg.autoReplySubject,
        autoReplyTemplate: emailCfg.autoReplyTemplate,
      },
      integrations: integRows,
      logs: allLogs.filter((l) => commOps.has(l.operation)),
    });
  } catch (err) {
    console.error('Integrations hub overview error:', err);
    res.status(500).json({ error: 'Erro ao carregar configurações de comunicação.' });
  }
});

router.patch('/integrations-hub/external-sd', validate('PATCH /integrations-hub/external-sd'), requireAuth, requirePermission('integrations-comm', 'edit'), async (req: AuthRequest, res) => {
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
        settingValueJson: sealSecretFields(updatedValue),
        updatedBy: req.authUser!.fullName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValueJson: sealSecretFields(updatedValue),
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

router.patch('/integrations-hub/email', validate('PATCH /integrations-hub/email'), requireAuth, requirePermission('integrations-comm', 'edit'), async (req: AuthRequest, res) => {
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
      emailTicketType: ['Incidente', 'Pedido de Serviço'].includes(String(body.emailTicketType)) ? String(body.emailTicketType) : current.emailTicketType,
      emailDefaultImpact: ['Baixo', 'Médio', 'Alto'].includes(String(body.emailDefaultImpact)) ? String(body.emailDefaultImpact) : current.emailDefaultImpact,
      emailDefaultUrgency: ['Baixa', 'Média', 'Alta'].includes(String(body.emailDefaultUrgency)) ? String(body.emailDefaultUrgency) : current.emailDefaultUrgency,
      imapEnabled: typeof body.imapEnabled === 'boolean' ? body.imapEnabled : current.imapEnabled,
      inboundUser: body.inboundUser ?? current.inboundUser,
      inboundPassword: body.inboundPassword && String(body.inboundPassword).trim() ? String(body.inboundPassword).trim() : current.inboundPassword,
      inboundTls: typeof body.inboundTls === 'boolean' ? body.inboundTls : current.inboundTls,
      autoReplySubject: body.autoReplySubject ? String(body.autoReplySubject).slice(0, 300) : current.autoReplySubject,
      autoReplyTemplate: body.autoReplyTemplate ? String(body.autoReplyTemplate).slice(0, 5000) : current.autoReplyTemplate,
    };

    await db
      .insert(systemSettings)
      .values({
        settingKey: 'email_gateway_config',
        category: 'Gateway de Email',
        settingValueJson: sealSecretFields(updatedValue),
        updatedBy: req.authUser!.fullName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: systemSettings.settingKey,
        set: {
          settingValueJson: sealSecretFields(updatedValue),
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

router.post('/integrations-hub/outbound-dispatch', validate('POST /integrations-hub/outbound-dispatch'), requireAuth, async (req: AuthRequest, res) => {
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
        sourceSystem: APP_NAME,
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
        sourceSystem: APP_NAME,
        event: 'INTEGRATION_CONNECTIVITY_TEST',
        sentAt: new Date().toISOString(),
        sentBy: req.authUser!.email,
        request: {
          requestCode: targetReqCode,
          requestType: 'Teste de Integração Bidireccional',
          requesterName: req.authUser!.fullName,
          details: { Origem: 'Integrações — Comunicação Service Desk & Email', Prioridade: 'Normal' },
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

router.post('/integrations-hub/send-email', validate('POST /integrations-hub/send-email'), requireAuth, requirePermission('integrations-comm', 'create'), async (req: AuthRequest, res) => {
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

    const delivery = await sendMailViaGateway({
      to: recipient,
      subject: subject || `Notificação ${APP_NAME}`,
      text: body || `Mensagem de teste do gateway de email ${APP_NAME}.`,
    });
    const statusMsg = delivery.delivered ? `Email expedido para ${recipient}. ${delivery.detail}` : delivery.detail;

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
        subject: subject || `Notificação ${APP_NAME}`,
        bodyPreview: (body || '').slice(0, 200),
        smtpHost: cfg.smtpHost,
        tcpReachable,
        delivered: delivery.delivered,
        messageId: delivery.messageId || null,
      },
      result: delivery.delivered || !cfg.smtpEnabled ? 'Sucesso' : 'Falha Parcial',
    });

    res.json({ ok: true, tcpReachable, delivered: delivery.delivered, statusMessage: statusMsg });
  } catch (err) {
    console.error('Send email error:', err);
    res.status(500).json({ error: 'Erro ao processar envio de email.' });
  }
});

// Inbound Machine-to-Machine or Admin-Simulated External Service Desk Webhook
router.post('/integrations/inbound-request', validate('POST /integrations/inbound-request'), async (req: AuthRequest, res) => {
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

    const total = (await nextSeq('service_requests')) - 1; // concurrency-safe numbering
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

    const extTicket = await createLinkedTicket(
      {
        type: 'Pedido',
        title,
        description: String(b.description || title),
        category: 'Pedido de Serviço',
        requesterId: null,
        requesterName: String(b.requesterName || 'Integração Service Desk'),
        departmentId: targetDept?.id ?? null,
        origin: 'Service Desk Externo',
      },
      { id: null, fullName: String(formData['Sistema Parceiro']) }
    );

    const [created] = await db
      .insert(serviceRequests)
      .values({
        requestCode,
        ticketId: extTicket.id,
        requesterName: String(b.requesterName || 'Integração Service Desk'),
        departmentId: targetDept?.id ?? null,
        requestType: title,
        formDataJson: formData,
        approvalStatus: 'Pendente',
        fulfillmentStatus: 'Em Fila',
        workflowStage: `Recebido de ${formData['Sistema Parceiro']}`,
      })
      .returning();

    await notifyModuleTeam('service-requests', {
      channel: 'Webhook Externo',
      eventType: 'Pedido Recebido (Service Desk Externo)',
      title: `Novo pedido externo ${created.requestCode}`,
      message: `${formData['Sistema Parceiro']} submeteu "${title}" (Ref: ${formData['Referência Externa']}).`,
      linkModule: 'service-requests',
      linkEntityId: created.requestCode,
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
// ---------------------------------------------------------------------------
// Email-to-ticket: provider webhook (Postmark/Mailgun/SendGrid/Cloudflare/M365 flow…)
// Accepts either { rawMime: base64 } (preferred: full fidelity) or structured fields.
// Auth: X-MailGateway-Key (inbound mail secret) or an admin session.
// ---------------------------------------------------------------------------
router.post('/integrations/inbound-email', validate('POST /integrations/inbound-email'), async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const cfg = await getSettingValue('email_gateway_config', DEFAULT_EMAIL_CONFIG);
    const providedKey = req.headers['x-mailgateway-key'] as string | undefined;
    const authCheck = await verifyInboundCallerOrSecret(req, providedKey, cfg.inboundMailSecret);
    if (!authCheck.authorized) {
      return res.status(401).json({ error: 'Chave X-MailGateway-Key ou token corporativo inválido.' });
    }
    if (!cfg.inboundEnabled && !authCheck.actorId) {
      return res.status(503).json({ error: 'Recepção de email desactivada em Integrações & Comunicação.' });
    }
    const b = req.body as {
      rawMime?: string;
      fromEmail?: string;
      fromName?: string;
      to?: string;
      subject?: string;
      bodyText?: string;
      bodyHtml?: string;
      messageId?: string;
      inReplyTo?: string;
      headers?: Record<string, string>;
      attachments?: Array<string | { fileName: string; contentType?: string; contentBase64: string }>;
    };
    let email: InboundEmail;
    if (b.rawMime) {
      const raw = Buffer.from(b.rawMime, 'base64');
      if (!raw.length) return res.status(400).json({ error: 'rawMime inválido.' });
      email = await parseRawEmail(raw, 'webhook');
    } else {
      if (!b.fromEmail || !b.subject) return res.status(400).json({ error: 'Email do remetente e assunto são obrigatórios.' });
      email = {
        from: String(b.fromEmail).trim().toLowerCase(),
        fromName: b.fromName,
        to: b.to,
        subject: b.subject,
        text: b.bodyText,
        html: b.bodyHtml,
        messageId: b.messageId,
        inReplyTo: b.inReplyTo,
        headers: Object.fromEntries(Object.entries(b.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)])),
        attachments: (b.attachments || [])
          .filter((a): a is { fileName: string; contentType?: string; contentBase64: string } => typeof a === 'object' && Boolean(a?.contentBase64))
          .map((a) => ({ fileName: a.fileName, contentType: a.contentType, content: Buffer.from(a.contentBase64, 'base64') })),
        channel: 'webhook',
      };
    }
    const result = await processInboundEmail(email);
    const status = result.action === 'created' ? 201 : result.action === 'rejected' ? 422 : 200;
    res.status(status).json({ ok: result.action !== 'rejected', ...result });
  } catch (err) {
    console.error('Inbound email error:', err);
    res.status(500).json({ error: 'Erro ao processar email recebido.' });
  }
});

// IMAP polling: called every few minutes by the database scheduler (pg_cron → X-Poll-Key)
// or on demand by an administrator ("Verificar caixa agora").
router.post('/integrations/email/poll', async (req: AuthRequest, res) => {
  const key = String(req.headers['x-poll-key'] || '');
  let authorized = false;
  if (key) {
    const stored = await getSettingValue('email_poll_key', { sha256: '' });
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    authorized = Boolean(stored.sha256) && timingSafeSecretEqual(hash, String(stored.sha256));
  } else {
    const authHeader = req.headers.authorization;
    const cookieToken = readCookie(req.headers.cookie, 'bs_session');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : cookieToken;
    const u = token ? await resolveBearerToken(token).catch(() => null) : null;
    authorized = Boolean(u && u.status === 'Activo' && (u.roleCode === 'super_admin' || hasPermission(u.permissions, 'integrations-comm', 'edit')));
    if (authorized && !authHeader && req.headers['x-requested-with'] !== 'XMLHttpRequest') authorized = false; // CSRF
  }
  if (!authorized) return res.status(401).json({ error: 'Não autorizado.' });
  const result = await pollMailbox();
  // The same scheduled call closes resolved tickets the requester never confirmed.
  const autoClosed = await autoCloseResolvedTickets().catch((e) => {
    console.error('auto-close error:', e);
    return 0;
  });
  res.status(result.ok ? 200 : 502).json({ ...result, autoClosed });
});

router.get('/integrations/email/log', requireAuth, requirePermission('integrations-comm', 'view'), async (_req, res) => {
  const rows = await db.select().from(emailMessages).orderBy(desc(emailMessages.createdAt)).limit(50);
  res.json(rows);
});
