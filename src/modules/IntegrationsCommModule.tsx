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
  const [section, setSection] = useState<'servicedesk' | 'email' | 'logs'>('servicedesk');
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
    smtpUser: 'servicedesk@braveseguros.co.ao',
    smtpPassword: '',
    hasSmtpPassword: false,
    senderName: 'BRAVE Enterprise Service Desk (ITSM)',
    senderEmail: 'servicedesk@braveseguros.co.ao',
    notifyOnCreate: true,
    notifyOnForward: true,
    notifyOnApprove: true,
    inboundEnabled: false,
    inboundProtocol: 'IMAP + Webhook',
    inboundHost: 'outlook.office365.com',
    inboundPort: 993,
    inboundMailbox: 'suporte@braveseguros.co.ao',
    hasInboundMailSecret: false,
    inboundMailWebhookPath: '/api/integrations/inbound-email',
    allowedSenderDomains: '',
    defaultDepartmentId: '',
    defaultRequestType: 'Submissão por Email / Suporte Geral',
    autoReplyEnabled: true,
  });
  const [revealedMailSecret, setRevealedMailSecret] = useState('');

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
      setEmailCfg((prev) => ({ ...prev, ...res.emailConfig, smtpPassword: '' }));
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
      onNotify('success', `Pedido externo recebido: ${res.requestCode}`, 'Disponível no Módulo 05 (Pedidos de Serviço).');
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
      const res = await apiFetch<{ requestCode: string }>('/api/integrations/inbound-email', {
        method: 'POST',
        body: JSON.stringify(simInboundMail),
      });
      onNotify('success', `Email convertido em Pedido ${res.requestCode}`, 'Registado no Módulo 05.');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao processar email recebido', e.message);
    }
  };

  return (
    <ModuleFrame
      moduleNumber="19"
      title="Comunicação Service Desk & Email"
      description="Configuração bidireccional para enviar/receber pedidos com outros Service Desks externos e enviar ou receber pedidos por Email."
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
      }}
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
      {/* Section Switcher */}
      <div className="flex flex-wrap gap-1.5 bg-white p-2 rounded-xl border border-slate-200 w-fit no-print">
        {[
          { id: 'servicedesk', label: 'Service Desk Externo (Receber & Enviar)' },
          { id: 'email', label: 'Email SMTP & Submissão por Email' },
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
                Endpoint para outras aplicações enviarem pedidos completos para a Brave Seguros:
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
              Valide a recepção completa de pedidos externos (cria um pedido real no Módulo 05 com todos os campos).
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
                <span>Receber & Converter Emails em Pedidos (Email-to-Request)</span>
                <input
                  type="checkbox"
                  checked={emailCfg.inboundEnabled}
                  onChange={(e) => setEmailCfg({ ...emailCfg, inboundEnabled: e.target.checked })}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Caixa Monitorizada (ex: suporte@...)"
                  value={emailCfg.inboundMailbox}
                  onChange={(e) => setEmailCfg({ ...emailCfg, inboundMailbox: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
                <input
                  placeholder="Domínios Permitidos (vazio = todos; ex: braveseguros.co.ao)"
                  value={emailCfg.allowedSenderDomains}
                  onChange={(e) => setEmailCfg({ ...emailCfg, allowedSenderDomains: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={emailCfg.defaultDepartmentId}
                  onChange={(e) => setEmailCfg({ ...emailCfg, defaultDepartmentId: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="">Área Padrão (1.ª Direcção)</option>
                  {lookups.departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
                <input
                  placeholder="Prefixo Tipo Pedido"
                  value={emailCfg.defaultRequestType}
                  onChange={(e) => setEmailCfg({ ...emailCfg, defaultRequestType: e.target.value })}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                />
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
                <h3 className="text-sm font-bold text-slate-900">Submeter / Simular Pedido por Email</h3>
              </div>
              <p className="text-xs text-slate-600">
                Converte o email recebido em pedido oficial no Módulo 05 e notifica a área responsável.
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
                Converter Email em Pedido
              </button>
            </form>
          </div>
        </div>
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
    </ModuleFrame>
  );
};
