/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  KeyRound,
  Mail,
  Send,
  Webhook,
} from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, TrendChartBlock, countBy, perMonth } from '../components/Charts';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

export const IntegrationsCommModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  onRefreshMetrics: () => void;
}> = ({ user, lookups, onNotify, onOpenExport, onRefreshMetrics }) => {
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [section, setSection] = useState<'servicedesk' | 'email' | 'registry' | 'logs'>('servicedesk');
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<any[]>([]);
  const [integrationsList, setIntegrationsList] = useState<any[]>([]);

  // External Service Desk config
  const [extCfg, setExtCfg] = useState({
    enabled: false,
    partnerName: 'Service Desk Externo (Parceiro / Grupo)',
    outboundUrl: '',
    outboundMethod: 'POST',
    authMode: 'Bearer Token',
    authHeaderName: 'Authorization',
    outboundApiKey: '',
    hasOutboundApiKey: false,
    hasInboundSecret: false,
    inboundWebhookPath: '/api/integrations/inbound-request',
    autoForwardNewRequests: false,
    includeAllDetails: true,
    defaultDepartmentId: '',
  });
  const [revealedInboundSecret, setRevealedInboundSecret] = useState('');

  // Email config (Outbound SMTP + Inbound Email-to-Request)
  const [emailCfg, setEmailCfg] = useState({
    smtpEnabled: false,
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    smtpEncryption: 'STARTTLS',
    smtpUser: 'servicedesk@brave.co.ao',
    smtpPassword: '',
    hasSmtpPassword: false,
    senderName: 'BRAVE Enterprise Service Desk (ITSM)',
    senderEmail: 'servicedesk@brave.co.ao',
    notifyOnCreate: true,
    notifyOnForward: true,
    notifyOnApprove: true,
    inboundEnabled: false,
    inboundProtocol: 'IMAP + Webhook',
    inboundHost: 'outlook.office365.com',
    inboundPort: 993,
    inboundMailbox: 'suporte@brave.co.ao',
    hasInboundMailSecret: false,
    inboundMailWebhookPath: '/api/integrations/inbound-email',
    allowedSenderDomains: '',
    defaultDepartmentId: '',
    defaultRequestType: 'Submissão por Email / Suporte Geral',
    autoReplyEnabled: true,
    emailTicketType: 'Incidente',
    emailDefaultImpact: 'Médio',
    emailDefaultUrgency: 'Média',
    imapEnabled: false,
    inboundUser: '',
    inboundPassword: '',
    hasInboundPassword: false,
    inboundTls: true,
    autoReplySubject: '[{ticket}] Recebemos o seu pedido: {assunto}',
    autoReplyTemplate: '',
  });
  const [revealedMailSecret, setRevealedMailSecret] = useState('');
  const [emailLog, setEmailLog] = useState<Array<{ id: number; direction: string; fromEmail: string; toEmail: string; subject: string; channel: string; action: string; autoReplied: boolean; detail: string; createdAt: string }>>([]);
  const [polling, setPolling] = useState(false);

  const loadEmailLog = async () => {
    try {
      setEmailLog(await apiFetch('/api/integrations/email/log'));
    } catch {
      setEmailLog([]);
    }
  };

  const pollNow = async () => {
    setPolling(true);
    try {
      const res = await apiFetch<{ detail: string }>('/api/integrations/email/poll', { method: 'POST', body: '{}' });
      onNotify('info', 'Caixa de correio verificada', res.detail);
      loadEmailLog();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Falha ao verificar a caixa', e.message);
    } finally {
      setPolling(false);
    }
  };

  // Interactive Tests
  const [simExt, setSimExt] = useState({
    externalRef: 'EXT-SD-9042',
    externalSystem: 'Jira Service Management (Parceiro)',
    title: 'Acesso VPN & Aplicação Core Seguros',
    requesterName: 'Joana Domingos (Parceiro)',
    requesterEmail: 'joana.domingos@parceiro.co.ao',
    priority: 'Alta',
    description: 'Pedido recebido via integração API externa com detalhes completos de perfil e centro de custo.',
  });
  const [testEmailOut, setTestEmailOut] = useState({
    to: user.email,
    subject: 'Teste de Comunicação SMTP — BRAVE Enterprise Service Desk (ITSM)',
    body: 'Mensagem de verificação de envio de notificações e pedidos por email.',
  });
  const [simInboundMail, setSimInboundMail] = useState({
    fromEmail: user.email,
    fromName: user.fullName,
    subject: 'Pedido de Acesso ao Portal de Sinistros',
    bodyText: 'Bom dia equipa TI, solicito acesso ao módulo de Sinistros para o departamento Operações.',
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/integrations-hub/overview');
      setExtCfg((prev) => ({ ...prev, ...res.externalServiceDesk, outboundApiKey: '' }));
      setEmailCfg((prev) => ({ ...prev, ...res.emailConfig, smtpPassword: '', inboundPassword: '' }));
      setIntegrationsList(res.integrations || []);
      setLogs(res.logs || []);
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar módulo de comunicações', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    loadEmailLog();
  }, []);

  const saveExternalSd = async (e: React.FormEvent, rotateSecret = false) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ok: boolean; generatedInboundSecret?: string }>(
        '/api/integrations-hub/external-sd',
        {
          method: 'PATCH',
          body: JSON.stringify({ ...extCfg, rotateInboundSecret: rotateSecret }),
        }
      );
      if (res.generatedInboundSecret) setRevealedInboundSecret(res.generatedInboundSecret);
      onNotify('success', 'Configuração de Service Desk externo guardada');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao guardar configuração', e.message);
    }
  };

  const saveEmailConfig = async (e: React.FormEvent, rotateSecret = false) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ok: boolean; generatedMailSecret?: string }>(
        '/api/integrations-hub/email',
        {
          method: 'PATCH',
          body: JSON.stringify({ ...emailCfg, rotateInboundMailSecret: rotateSecret }),
        }
      );
      if (res.generatedMailSecret) setRevealedMailSecret(res.generatedMailSecret);
      onNotify('success', 'Configuração de Email SMTP & Entrada guardada');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao guardar configuração de email', e.message);
    }
  };

  const testOutboundDispatch = async () => {
    try {
      const res = await apiFetch<{ diagnostic: string }>('/api/integrations-hub/outbound-dispatch', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      onNotify('info', 'Teste de Envio Service Desk Externo', res.diagnostic);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro no teste de envio', e.message);
    }
  };

  const testInboundReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ requestCode: string }>('/api/integrations/inbound-request', {
        method: 'POST',
        body: JSON.stringify({
          ...simExt,
          details: { Canal: 'Webhook Externo', CentroCusto: 'CC-EXT-01', InclusaoDetalhes: 'Completa' },
        }),
      });
      onNotify('success', `Pedido externo recebido: ${res.requestCode}`, 'Disponível em Pedidos de Serviço.');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao processar pedido externo', e.message);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ statusMessage: string }>('/api/integrations-hub/send-email', {
        method: 'POST',
        body: JSON.stringify({ ...testEmailOut, testSmtpConnection: true }),
      });
      onNotify('info', 'Envio de Email', res.statusMessage);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao enviar email', e.message);
    }
  };

  const handleSimulateInboundEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ action: string; ticketNumber?: string; detail: string }>('/api/integrations/inbound-email', {
        method: 'POST',
        body: JSON.stringify({ ...simInboundMail, messageId: `<teste-${Date.now()}@brave-esd>` }),
      });
      onNotify(res.action === 'rejected' ? 'error' : 'success', res.ticketNumber ? `Email → ${res.ticketNumber}` : 'Email processado', res.detail);
      loadEmailLog();
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao processar email recebido', e.message);
    }
  };

  return (
    <ModuleFrame
      title="Integrações & Comunicação"
      description="Ponto único de integrações: Service Desks externos (receber/enviar pedidos), email de entrada e saída, e registo das integrações API / AD."
      kpis={[
        { label: 'Service Desk Externo', value: extCfg.enabled ? 'Activo' : 'Inactivo', tone: extCfg.enabled ? 'emerald' : 'amber' },
        { label: 'Envio SMTP', value: emailCfg.smtpEnabled ? 'Activo' : 'Config.', tone: emailCfg.smtpEnabled ? 'emerald' : 'amber' },
        { label: 'Entrada por Email', value: emailCfg.inboundEnabled ? 'Activo' : 'Config.', tone: emailCfg.inboundEnabled ? 'emerald' : 'amber' },
        { label: 'Canais Registados', value: integrationsList.length, tone: 'indigo' },
        { label: 'Transacções Auditadas', value: logs.length },
      ]}
      activeTab={tab}
      onTabChange={(t) => {
        setTab(t);
        if (t === 'records') setSection('logs');
        if (t === 'settings' && section === 'logs') setSection('servicedesk');
      }}
      availableTabs={['overview', 'settings', 'records', 'reports']}
      canCreate={false}
      onExportClick={() =>
        onOpenExport({
          title: 'Registo de Comunicações Service Desk & Email',
          reference: `REL-COMM-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Data/Hora', 'Operação', 'Origem / Destino', 'Entidade', 'Resultado'],
          rows: logs.map((l) => [formatDateTimePt(l.createdAt), l.operation, l.actorEmail, l.entityId, l.result]),
        })
      }
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Emails processados por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(emailLog, (m) => m.createdAt)} label="Emails" color="#0ea5e9" />
          </ChartCard>
          <ChartCard title="Resultado dos emails recebidos" empty={!emailLog.length}>
            <DonutChartBlock data={countBy(emailLog, (m) => ({ created: 'Ticket criado', commented: 'Resposta anexada', duplicate: 'Duplicado', rejected: 'Rejeitado', auto_reply: 'Resposta automática' } as Record<string, string>)[m.action] || m.action)} />
          </ChartCard>
          <ChartCard title="Transacções de integração por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(logs, (l: any) => l.createdAt)} label="Transacções" color="#6366f1" />
          </ChartCard>
          <ChartCard title="Estado das transacções" empty={!logs.length}>
            <DonutChartBlock data={countBy(logs, 'result')} />
          </ChartCard>
          <ChartCard title="Operações mais frequentes">
            <RankList data={countBy(logs, 'operation', 6)} />
          </ChartCard>
          <ChartCard title="Remetentes de email mais frequentes">
            <RankList data={countBy(emailLog.filter((m) => m.direction === 'Entrada' || m.direction === 'inbound'), 'fromEmail', 6)} />
          </ChartCard>
          <ChartCard title="Respostas automáticas" empty={!emailLog.length}>
            <DonutChartBlock
              semantic={false}
              data={[
                { name: 'Com resposta automática', value: emailLog.filter((m) => m.autoReplied).length },
                { name: 'Sem resposta automática', value: emailLog.filter((m) => !m.autoReplied).length },
              ].filter((d) => d.value)}
            />
          </ChartCard>
        </OverviewGrid>
      )}

      {tab === 'reports' && (
        <ReportsPanel
          title="Registo de comunicações Service Desk & Email"
          description="Transacções com Service Desks externos e emails recebidos/enviados, com resultado de cada operação."
          highlights={[
            { label: 'Transacções', value: logs.length },
            { label: 'Emails processados', value: emailLog.length },
            { label: 'Respostas automáticas', value: emailLog.filter((m) => m.autoReplied).length },
            { label: 'Canais registados', value: integrationsList.length },
          ]}
          onPreview={() =>
            onOpenExport({
              title: 'Registo de Comunicações Service Desk & Email',
              reference: `REL-COMM-${new Date().toISOString().slice(0, 10)}`,
              issuedBy: user.fullName,
              columns: ['Data/Hora', 'Operação', 'Origem / Destino', 'Entidade', 'Resultado'],
              rows: logs.map((l) => [formatDateTimePt(l.createdAt), l.operation, l.actorEmail, l.entityId, l.result]),
            })
          }
        />
      )}

      {(tab === 'settings' || tab === 'records') && (
      <>
      {/* Section Switcher */}
      <div className="flex flex-wrap gap-1.5 bg-white p-2 rounded-xl border border-slate-200 w-fit no-print">
        {[
          { id: 'servicedesk', label: 'Service Desk Externo (Receber & Enviar)' },
          { id: 'email', label: 'Email SMTP & Submissão por Email' },
          { id: 'registry', label: `Integrações API / AD (${integrationsList.length})` },
          { id: 'logs', label: `Histórico de Comunicações (${logs.length})` },
        ].map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id as typeof section)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              section === s.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {section === 'servicedesk' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Outbound & Inbound Configuration */}
          <form onSubmit={(e) => saveExternalSd(e, false)} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Webhook className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">Configuração Bidireccional (Service Desk Externo)</h3>
              </div>
              <StatusTag value={extCfg.enabled ? 'Activo' : 'Configurado'} />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={extCfg.enabled}
                onChange={(e) => setExtCfg({ ...extCfg, enabled: e.target.checked })}
              />
              <span>Activar troca bidireccional de pedidos com aplicação externa</span>
            </label>

            <div>
              <label className="block text-xs font-semibold mb-1">Nome da Aplicação / Parceiro Externo</label>
              <input
                value={extCfg.partnerName}
                onChange={(e) => setExtCfg({ ...extCfg, partnerName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
                <span>Envio de Pedidos (Saída — Outbound)</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={extCfg.outboundMethod}
                  onChange={(e) => setExtCfg({ ...extCfg, outboundMethod: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                >
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                </select>
                <input
                  value={extCfg.outboundUrl}
                  onChange={(e) => setExtCfg({ ...extCfg, outboundUrl: e.target.value })}
                  placeholder="https://servicedesk-parceiro.ao/api/requests"
                  className="sm:col-span-3 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={extCfg.authMode}
                  onChange={(e) => setExtCfg({ ...extCfg, authMode: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="Bearer Token">Bearer Token</option>
                  <option value="API Key Header">API Key Header</option>
                </select>
                <input
                  value={extCfg.authHeaderName}
                  onChange={(e) => setExtCfg({ ...extCfg, authHeaderName: e.target.value })}
                  placeholder="Header (Authorization)"
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
                <input
                  type="password"
                  value={extCfg.outboundApiKey}
                  onChange={(e) => setExtCfg({ ...extCfg, outboundApiKey: e.target.value })}
                  placeholder={extCfg.hasOutboundApiKey ? '•••••••• (configurado)' : 'Token / API Key saída'}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={extCfg.includeAllDetails}
                    onChange={(e) => setExtCfg({ ...extCfg, includeAllDetails: e.target.checked })}
                  />
                  <span>Incluir todos os detalhes e anexos no JSON</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={extCfg.autoForwardNewRequests}
                    onChange={(e) => setExtCfg({ ...extCfg, autoForwardNewRequests: e.target.checked })}
                  />
                  <span>Encaminhar automaticamente novos pedidos</span>
                </label>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
              <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
                <span>Recepção de Pedidos (Entrada — Webhook Inbound)</span>
              </p>
              <p className="text-[11px] text-slate-600">
                Endpoint para outras aplicações enviarem pedidos completos para a BRAVE:
              </p>
              <div className="p-2 rounded-lg bg-slate-900 text-amber-300 font-mono text-[11px] break-all">
                POST {window.location.origin}{extCfg.inboundWebhookPath}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">
                  Header exigido: <code className="font-mono font-semibold">X-ServiceDesk-Key</code> ·{' '}
                  {extCfg.hasInboundSecret ? 'Chave activa' : 'Sem chave gerada'}
                </span>
                <button
                  type="button"
                  onClick={(e) => saveExternalSd(e as any, true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Gerar / Rodar Chave Entrada</span>
                </button>
              </div>
              {revealedInboundSecret && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 font-mono break-all">
                  Guarde esta chave (exibida uma única vez): {revealedInboundSecret}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold">
                Guardar Configuração
              </button>
              <button
                type="button"
                onClick={testOutboundDispatch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5 text-amber-600" />
                <span>Testar Envio Externo</span>
              </button>
            </div>
          </form>

          {/* Inbound Simulation / Verification */}
          <form onSubmit={testInboundReceive} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 h-fit">
            <h3 className="text-sm font-bold text-slate-900">Receber / Testar Pedido de Service Desk Externo</h3>
            <p className="text-xs text-slate-600">
              Valide a recepção completa de pedidos externos (cria um pedido real em Pedidos de Serviço com todos os campos).
            </p>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="Referência Externa"
                value={simExt.externalRef}
                onChange={(e) => setSimExt({ ...simExt, externalRef: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
              <input
                required
                placeholder="Sistema Origem"
                value={simExt.externalSystem}
                onChange={(e) => setSimExt({ ...simExt, externalSystem: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <input
              required
              placeholder="Título / Tipo do Pedido *"
              value={simExt.title}
              onChange={(e) => setSimExt({ ...simExt, title: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="Solicitante Externo"
                value={simExt.requesterName}
                onChange={(e) => setSimExt({ ...simExt, requesterName: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                required
                type="email"
                placeholder="Email Solicitante"
                value={simExt.requesterEmail}
                onChange={(e) => setSimExt({ ...simExt, requesterEmail: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <textarea
              rows={3}
              required
              placeholder="Descrição e detalhes completos do pedido..."
              value={simExt.description}
              onChange={(e) => setSimExt({ ...simExt, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold">
              Processar Pedido Recebido
            </button>
          </form>
        </div>
      )}

      {section === 'email' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Email SMTP & Inbound Config */}
          <form onSubmit={(e) => saveEmailConfig(e, false)} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">Configuração de Email (Envio SMTP & Submissão por Email)</h3>
              </div>
              <StatusTag value={emailCfg.smtpEnabled || emailCfg.inboundEnabled ? 'Activo' : 'Configurado'} />
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="flex items-center justify-between text-xs font-bold text-slate-900 cursor-pointer">
                <span>Envio de Emails Corporativos (SMTP)</span>
                <input
                  type="checkbox"
                  checked={emailCfg.smtpEnabled}
                  onChange={(e) => setEmailCfg({ ...emailCfg, smtpEnabled: e.target.checked })}
                />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <input
                  placeholder="Servidor SMTP"
                  value={emailCfg.smtpHost}
                  onChange={(e) => setEmailCfg({ ...emailCfg, smtpHost: e.target.value })}
                  className="col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
                <input
                  type="number"
                  placeholder="Porta"
                  value={emailCfg.smtpPort}
                  onChange={(e) => setEmailCfg({ ...emailCfg, smtpPort: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={emailCfg.smtpEncryption}
                  onChange={(e) => setEmailCfg({ ...emailCfg, smtpEncryption: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="STARTTLS">STARTTLS</option>
                  <option value="SSL/TLS">SSL/TLS</option>
                </select>
                <input
                  placeholder="Utilizador SMTP"
                  value={emailCfg.smtpUser}
                  onChange={(e) => setEmailCfg({ ...emailCfg, smtpUser: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                />
                <input
                  type="password"
                  placeholder={emailCfg.hasSmtpPassword ? '•••••••• (guardada)' : 'Palavra-passe SMTP'}
                  value={emailCfg.smtpPassword}
                  onChange={(e) => setEmailCfg({ ...emailCfg, smtpPassword: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Nome Remetente"
                  value={emailCfg.senderName}
                  onChange={(e) => setEmailCfg({ ...emailCfg, senderName: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                />
                <input
                  type="email"
                  placeholder="Email Remetente"
                  value={emailCfg.senderEmail}
                  onChange={(e) => setEmailCfg({ ...emailCfg, senderEmail: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="flex items-center justify-between text-xs font-bold text-slate-900 cursor-pointer">
                <span>Abrir Incidentes por Email (Email-to-Ticket)</span>
                <input
                  type="checkbox"
                  checked={emailCfg.inboundEnabled}
                  onChange={(e) => setEmailCfg({ ...emailCfg, inboundEnabled: e.target.checked })}
                />
              </label>
              <p className="text-[11px] text-slate-600">
                Cada email recebido abre um ticket com o email original e os anexos guardados como documentos. Respostas com o número
                <code className="font-mono"> [TKT-…]</code> no assunto são acrescentadas ao ticket existente.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Caixa monitorizada (ex: suporte@...)"
                  value={emailCfg.inboundMailbox}
                  onChange={(e) => setEmailCfg({ ...emailCfg, inboundMailbox: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
                <input
                  placeholder="Domínios permitidos (vazio = todos; ex: brave.co.ao)"
                  value={emailCfg.allowedSenderDomains}
                  onChange={(e) => setEmailCfg({ ...emailCfg, allowedSenderDomains: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="text-[10px] text-slate-500">Tipo de ticket
                  <select value={emailCfg.emailTicketType} onChange={(e) => setEmailCfg({ ...emailCfg, emailTicketType: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <option>Incidente</option>
                    <option>Pedido de Serviço</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-500">Impacto
                  <select value={emailCfg.emailDefaultImpact} onChange={(e) => setEmailCfg({ ...emailCfg, emailDefaultImpact: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <option>Baixo</option><option>Médio</option><option>Alto</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-500">Urgência
                  <select value={emailCfg.emailDefaultUrgency} onChange={(e) => setEmailCfg({ ...emailCfg, emailDefaultUrgency: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <option>Baixa</option><option>Média</option><option>Alta</option>
                  </select>
                </label>
                <label className="text-[10px] text-slate-500">Área por omissão
                  <select value={emailCfg.defaultDepartmentId} onChange={(e) => setEmailCfg({ ...emailCfg, defaultDepartmentId: e.target.value })} className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                    <option value="">Do remetente / 1.ª área</option>
                    {lookups.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer">
                  <span>Resposta automática ao remetente</span>
                  <input type="checkbox" checked={emailCfg.autoReplyEnabled} onChange={(e) => setEmailCfg({ ...emailCfg, autoReplyEnabled: e.target.checked })} />
                </label>
                <input
                  placeholder="Assunto da resposta"
                  value={emailCfg.autoReplySubject}
                  onChange={(e) => setEmailCfg({ ...emailCfg, autoReplySubject: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
                <textarea
                  rows={5}
                  placeholder="Mensagem da resposta automática"
                  value={emailCfg.autoReplyTemplate}
                  onChange={(e) => setEmailCfg({ ...emailCfg, autoReplyTemplate: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono"
                />
                <p className="text-[10px] text-slate-500">
                  Variáveis: {'{nome}'} {'{ticket}'} {'{assunto}'} {'{prioridade}'} {'{prazo}'}. Requer o envio SMTP activo. Não responde a emails automáticos,
                  listas ou à própria plataforma, e no máximo 5 respostas por remetente por hora.
                </p>
              </div>

              <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
                <label className="flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer">
                  <span>Ler a caixa automaticamente (IMAP)</span>
                  <input type="checkbox" checked={emailCfg.imapEnabled} onChange={(e) => setEmailCfg({ ...emailCfg, imapEnabled: e.target.checked })} />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <input placeholder="Servidor IMAP" value={emailCfg.inboundHost} onChange={(e) => setEmailCfg({ ...emailCfg, inboundHost: e.target.value })} className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono" />
                  <input placeholder="Porta" value={emailCfg.inboundPort} onChange={(e) => setEmailCfg({ ...emailCfg, inboundPort: Number(e.target.value) || 993 })} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono" />
                  <input placeholder="Utilizador (vazio = caixa monitorizada)" value={emailCfg.inboundUser} onChange={(e) => setEmailCfg({ ...emailCfg, inboundUser: e.target.value })} className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono" />
                  <input type="password" autoComplete="new-password" placeholder={emailCfg.hasInboundPassword ? '•••••• (definida)' : 'Palavra-passe / app password'} value={emailCfg.inboundPassword} onChange={(e) => setEmailCfg({ ...emailCfg, inboundPassword: e.target.value })} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] text-slate-500">
                    Verificada a cada 2 minutos. Microsoft 365 não permite IMAP com palavra-passe: nesse caso use o gateway (webhook) abaixo.
                  </p>
                  <button type="button" disabled={polling} onClick={pollNow} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold disabled:opacity-50">
                    {polling ? 'A verificar…' : 'Verificar caixa agora'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>Gateway: <code className="font-mono">POST {emailCfg.inboundMailWebhookPath}</code></span>
                <button
                  type="button"
                  onClick={(e) => saveEmailConfig(e as any, true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Gerar Chave Gateway</span>
                </button>
              </div>
              {revealedMailSecret && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 font-mono break-all">
                  Header X-MailGateway-Key: {revealedMailSecret}
                </div>
              )}
            </div>

            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold">
              Guardar Configuração de Email
            </button>
          </form>

          {/* Outbound Test Email + Inbound Email-to-Request Simulator */}
          <div className="space-y-5">
            <form onSubmit={handleSendTestEmail} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Enviar Email de Teste (SMTP)</h3>
              <input
                type="email"
                required
                placeholder="Para (Email destino)"
                value={testEmailOut.to}
                onChange={(e) => setTestEmailOut({ ...testEmailOut, to: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <input
                required
                placeholder="Assunto"
                value={testEmailOut.subject}
                onChange={(e) => setTestEmailOut({ ...testEmailOut, subject: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <textarea
                rows={2}
                value={testEmailOut.body}
                onChange={(e) => setTestEmailOut({ ...testEmailOut, body: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
                <Send className="w-3.5 h-3.5 text-amber-400" />
                <span>Testar Ligação & Enviar Email</span>
              </button>
            </form>

            <form onSubmit={handleSimulateInboundEmail} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">Testar: abrir incidente por email</h3>
              </div>
              <p className="text-xs text-slate-600">
                Simula a chegada de um email: abre o ticket, guarda o email como documento e envia a resposta automática.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="email"
                  required
                  placeholder="Remetente Email *"
                  value={simInboundMail.fromEmail}
                  onChange={(e) => setSimInboundMail({ ...simInboundMail, fromEmail: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  placeholder="Nome Remetente"
                  value={simInboundMail.fromName}
                  onChange={(e) => setSimInboundMail({ ...simInboundMail, fromName: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <input
                required
                placeholder="Assunto do Email *"
                value={simInboundMail.subject}
                onChange={(e) => setSimInboundMail({ ...simInboundMail, subject: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <textarea
                rows={3}
                required
                placeholder="Corpo da mensagem..."
                value={simInboundMail.bodyText}
                onChange={(e) => setSimInboundMail({ ...simInboundMail, bodyText: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold">
                Simular email recebido
              </button>
            </form>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Últimos emails processados</h3>
                <button type="button" onClick={loadEmailLog} className="text-[11px] font-semibold text-slate-600 hover:text-slate-900">Actualizar</button>
              </div>
              {emailLog.length === 0 && <p className="text-xs text-slate-500">Ainda não há emails processados.</p>}
              <ul className="space-y-1.5 max-h-72 overflow-y-auto">
                {emailLog.map((m) => (
                  <li key={m.id} className="text-[11px] border-b border-slate-100 pb-1.5">
                    <span className={`inline-block px-1.5 rounded mr-1.5 font-semibold ${m.action === 'rejected' ? 'bg-red-50 text-red-700' : m.direction === 'outbound' ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}`}>
                      {m.direction === 'outbound' ? 'Resposta' : { created: 'Novo ticket', commented: 'Comentário', duplicate: 'Duplicado', rejected: 'Rejeitado' }[m.action] || m.action}
                    </span>
                    <span className="font-semibold text-slate-800">{m.subject}</span>
                    <span className="block text-slate-500">
                      {m.direction === 'outbound' ? `para ${m.toEmail}` : `de ${m.fromEmail}`} · {m.channel} · {formatDateTimePt(m.createdAt)}
                    </span>
                    {m.detail && <span className="block text-slate-400 truncate" title={m.detail}>{m.detail}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {section === 'registry' && (
        <DataTable
          rows={integrationsList}
          columns={[
            { key: 'code', label: 'Código', render: (i) => <span className="font-mono font-bold">{i.code}</span> },
            { key: 'name', label: 'Integração', render: (i) => <span className="font-semibold">{i.name}</span> },
            { key: 'type', label: 'Protocolo / Tipo', render: (i) => i.integrationType },
            { key: 'url', label: 'Endpoint', render: (i) => <span className="font-mono text-[11px]">{i.endpointUrl}</span> },
            { key: 'auth', label: 'Autenticação', render: (i) => i.authMode },
            { key: 'status', label: 'Estado', render: (i) => <StatusTag value={i.status} /> },
          ]}
          searchFilter={(i, q) => i.name.toLowerCase().includes(q) || i.integrationType.toLowerCase().includes(q)}
        />
      )}

      {section === 'logs' && (
        <DataTable
          rows={logs}
          loading={loading}
          columns={[
            { key: 'dt', label: 'Data / Hora', render: (l) => <span className="font-mono text-[11px]">{formatDateTimePt(l.createdAt)}</span> },
            { key: 'op', label: 'Canal / Operação', render: (l) => <span className="font-mono font-bold text-xs">{l.operation}</span> },
            { key: 'actor', label: 'Origem / Destino', render: (l) => <span className="font-mono text-xs">{l.actorEmail}</span> },
            { key: 'ent', label: 'Referência', render: (l) => <span className="font-mono font-semibold">{l.entityId}</span> },
            { key: 'res', label: 'Estado', render: (l) => <StatusTag value={l.result} /> },
          ]}
          searchFilter={(l, q) =>
            l.operation.toLowerCase().includes(q) ||
            l.actorEmail.toLowerCase().includes(q) ||
            l.entityId.toLowerCase().includes(q)
          }
        />
      )}
      </>
      )}
    </ModuleFrame>
  );
};
