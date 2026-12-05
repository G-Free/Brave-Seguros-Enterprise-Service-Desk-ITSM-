/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { Archive, Check, CheckCircle2, Lock, Route, ShieldAlert, Wand2 } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { AuthUser, LookupsData } from '../types/itsm';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
export type LifecycleStep = { key: string; label: string; at: string | null };
type Check = { key: string; label: string; status: string; notes: string; checkedBy?: string; checkedAt?: string };

const CHECK_STATUSES = ['Por verificar', 'Sem anomalia', 'Anomalia detectada', 'Não aplicável'];
const checkTone: Record<string, string> = {
  'Por verificar': 'bg-slate-100 text-slate-700 border-slate-200',
  'Sem anomalia': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Anomalia detectada': 'bg-red-50 text-red-800 border-red-200',
  'Não aplicável': 'bg-slate-50 text-slate-500 border-slate-200',
};
const CLOSED = ['Resolvido', 'Encerrado', 'Cancelado'];

/** The six steps of the incident lifecycle, with when each one happened. */
export const LifecycleStepper: React.FC<{ steps: LifecycleStep[]; compact?: boolean }> = ({ steps, compact }) => {
  const current = steps.findIndex((s) => !s.at);
  return (
    <ol className={`grid grid-cols-6 ${compact ? 'gap-1' : 'gap-2'}`} aria-label="Etapas do pedido">
      {steps.map((s, i) => {
        const done = Boolean(s.at);
        const active = i === current;
        return (
          <li key={s.key} className="min-w-0">
            <div className={`h-1.5 rounded-full ${done ? 'bg-emerald-500' : active ? 'bg-amber-400' : 'bg-slate-200'}`} />
            <div className="mt-1.5 flex items-center gap-1">
              {done && <Check className="w-3 h-3 text-emerald-600 shrink-0" aria-hidden="true" />}
              <span className={`truncate text-[11px] font-semibold ${done ? 'text-slate-900' : active ? 'text-amber-800' : 'text-slate-400'}`}>
                {s.label}
              </span>
            </div>
            {!compact && <p className="text-[10px] text-slate-500 truncate">{s.at ? formatDateTimePt(s.at) : active ? 'Em curso' : ''}</p>}
          </li>
        );
      })}
    </ol>
  );
};

export const IncidentFlowPanel: React.FC<{
  ticket: any;
  lifecycle: LifecycleStep[];
  lookups: LookupsData;
  categories: string[];
  user: AuthUser;
  canEdit: boolean;
  onNotify: NotifyFn;
  onChanged: () => void;
  onArchive?: () => void;
}> = ({ ticket, lifecycle, lookups, categories, canEdit, onNotify, onChanged, onArchive }) => {
  const [meta, setMeta] = useState<{ resolutionCodes: string[]; autoCloseHours: number }>({ resolutionCodes: [], autoCloseHours: 72 });
  const [busy, setBusy] = useState(false);
  const closed = CLOSED.includes(ticket.status);
  const [cls, setCls] = useState({
    type: ticket.type?.startsWith('Pedido') ? 'Pedido' : ticket.type || 'Incidente',
    category: categories.includes(ticket.category) ? ticket.category : categories[0],
    subcategory: ticket.subcategory === 'Por classificar' ? '' : ticket.subcategory || '',
    impact: ticket.impact || 'Médio',
    urgency: ticket.urgency || 'Média',
    serviceId: ticket.serviceId ? String(ticket.serviceId) : '',
    critical: false,
  });
  const [editingCls, setEditingCls] = useState(!ticket.classifiedAt);
  const [route, setRoute] = useState({ teamId: ticket.teamId ? String(ticket.teamId) : '', assigneeId: ticket.assigneeId ? String(ticket.assigneeId) : '' });
  const [checks, setChecks] = useState<Check[]>(ticket.investigationJson || []);
  const [res, setRes] = useState({ resolutionCode: '', rootCause: ticket.rootCause || '', resolutionSummary: ticket.resolutionSummary || '', createKb: false });

  useEffect(() => {
    apiFetch<any>('/api/ticket-flow/meta').then(setMeta).catch(() => undefined);
  }, []);
  useEffect(() => {
    setChecks(ticket.investigationJson || []);
    setEditingCls(!ticket.classifiedAt);
    setRoute({ teamId: ticket.teamId ? String(ticket.teamId) : '', assigneeId: ticket.assigneeId ? String(ticket.assigneeId) : '' });
  }, [ticket.id, ticket.updatedAt]);

  const call = async (path: string, method: string, body: unknown, ok: (r: any) => string) => {
    setBusy(true);
    try {
      const r = await apiFetch<any>(`/api/tickets/${ticket.id}/${path}`, { method, body: JSON.stringify(body) });
      onNotify('success', ok(r));
      onChanged();
      return r;
    } catch (e: any) {
      onNotify('error', 'Não foi possível concluir', e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const previewPriority = cls.critical
    ? 'Crítica'
    : cls.impact === 'Alto' && cls.urgency === 'Alta'
    ? 'Crítica'
    : (cls.impact === 'Alto' && cls.urgency === 'Média') || (cls.impact === 'Médio' && cls.urgency === 'Alta')
    ? 'Alta'
    : cls.impact === 'Baixo' && cls.urgency === 'Baixa'
    ? 'Baixa'
    : 'Média';

  const teamMembers = route.teamId ? lookups.users.filter((u) => String(u.teamId) === route.teamId && u.status === 'Activo') : lookups.users.filter((u) => u.status === 'Activo');
  const pendingChecks = checks.filter((c) => c.status === 'Por verificar');
  const sel = 'w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs';
  const step = (n: number, title: string, done: boolean, children: React.ReactNode, aside?: React.ReactNode) => (
    <section className={`rounded-xl border p-4 space-y-3 ${done ? 'border-slate-200' : 'border-amber-300 bg-amber-50/30'}`}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] ${done ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-amber-400'}`}>
            {done ? <Check className="w-3 h-3" /> : n}
          </span>
          {title}
        </h4>
        {aside}
      </div>
      {children}
    </section>
  );

  return (
    <div className="space-y-3">
      <div className="p-4 rounded-xl border border-slate-200 bg-white">
        <LifecycleStepper steps={lifecycle} />
        <p className="mt-2 text-[11px] text-slate-500">
          Canal de abertura: <strong className="text-slate-700">{ticket.channel || 'Service Desk'}</strong>
          {ticket.reopenCount > 0 && <span className="ml-2 text-amber-700">Reaberto {ticket.reopenCount}×</span>}
        </p>
      </div>

      {/* 2. Classification and priority */}
      {step(
        2,
        'Classificação e prioridade',
        Boolean(ticket.classifiedAt) && !editingCls,
        editingCls && canEdit && !closed ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <label className="text-[11px] text-slate-600">
                Tipo
                <select value={cls.type} onChange={(e) => setCls({ ...cls, type: e.target.value })} className={sel}>
                  <option>Incidente</option>
                  <option>Pedido</option>
                  <option>Dúvida</option>
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Categoria
                <select value={cls.category} onChange={(e) => setCls({ ...cls, category: e.target.value })} className={sel}>
                  {categories.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Subcategoria
                <input value={cls.subcategory} onChange={(e) => setCls({ ...cls, subcategory: e.target.value })} className={sel} placeholder="Ex.: Portal de clientes" />
              </label>
              <label className="text-[11px] text-slate-600">
                Impacto
                <select value={cls.impact} onChange={(e) => setCls({ ...cls, impact: e.target.value })} className={sel}>
                  <option>Alto</option>
                  <option>Médio</option>
                  <option>Baixo</option>
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Urgência
                <select value={cls.urgency} onChange={(e) => setCls({ ...cls, urgency: e.target.value })} className={sel}>
                  <option>Alta</option>
                  <option>Média</option>
                  <option>Baixa</option>
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Serviço afectado
                <select value={cls.serviceId} onChange={(e) => setCls({ ...cls, serviceId: e.target.value })} className={sel}>
                  <option value="">—</option>
                  {lookups.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-red-800">
              <input type="checkbox" checked={cls.critical} onChange={(e) => setCls({ ...cls, critical: e.target.checked })} />
              <ShieldAlert className="w-4 h-4" /> Marcar como incidente crítico (prioridade máxima)
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Prioridade resultante: <strong className={previewPriority === 'Crítica' ? 'text-red-700' : 'text-slate-900'}>{previewPriority}</strong>. O prazo de SLA conta desde a abertura.
              </p>
              <div className="flex gap-2">
                {ticket.classifiedAt && (
                  <button type="button" onClick={() => setEditingCls(false)} className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold">Cancelar</button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const r = await call('classify', 'POST', { ...cls, serviceId: cls.serviceId || null }, (x) =>
                      `Classificado (${x.ticket.priority})${x.team ? ` e encaminhado para ${x.team}${x.assignee ? ` / ${x.assignee}` : ''}` : ''}`
                    );
                    if (r) setEditingCls(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Route className="w-3.5 h-3.5" /> Classificar e encaminhar
                </button>
              </div>
            </div>
          </div>
        ) : ticket.classifiedAt ? (
          <p className="text-xs text-slate-700">
            {ticket.type} · {ticket.category}
            {ticket.subcategory && ticket.subcategory !== 'Geral' ? ` > ${ticket.subcategory}` : ''} · impacto {ticket.impact}, urgência {ticket.urgency} →{' '}
            <strong>{ticket.priority}</strong>
          </p>
        ) : (
          <p className="text-xs text-amber-800">A aguardar classificação pelo Service Desk.</p>
        ),
        ticket.classifiedAt && !editingCls && canEdit && !closed ? (
          <button type="button" onClick={() => setEditingCls(true)} className="text-[11px] font-semibold text-slate-600 underline">Reclassificar</button>
        ) : undefined
      )}

      {/* 3. Assignment */}
      {step(
        3,
        'Atribuição',
        Boolean(ticket.assigneeId),
        <div className="space-y-2.5">
          <p className="text-xs text-slate-700">
            Equipa: <strong>{ticket.supportGroup || '—'}</strong> · Técnico: <strong>{ticket.assigneeName || 'por atribuir'}</strong>
            {ticket.assignedAt && <span className="text-slate-500"> · desde {formatDateTimePt(ticket.assignedAt)}</span>}
          </p>
          {canEdit && !closed && ticket.classifiedAt && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-end">
              <label className="text-[11px] text-slate-600">
                Equipa
                <select value={route.teamId} onChange={(e) => setRoute({ teamId: e.target.value, assigneeId: '' })} className={sel}>
                  <option value="">—</option>
                  {lookups.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Técnico
                <select value={route.assigneeId} onChange={(e) => setRoute({ ...route, assigneeId: e.target.value })} className={sel}>
                  <option value="">Menos ocupado da equipa</option>
                  {teamMembers.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                </select>
              </label>
              <button
                type="button"
                disabled={busy || (!route.teamId && !route.assigneeId)}
                onClick={() => call('route', 'POST', { teamId: route.teamId || null, assigneeId: route.assigneeId || null }, (x) => `Encaminhado para ${x.team || ''}${x.assignee ? ` / ${x.assignee}` : ''}`)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold disabled:opacity-40"
              >
                Reencaminhar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => call('route', 'POST', {}, (x) => `Atribuição automática: ${x.team || ''}${x.assignee ? ` / ${x.assignee}` : ''}`)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Wand2 className="w-3.5 h-3.5" /> Automática
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4. Technical investigation */}
      {step(
        4,
        'Investigação técnica',
        checks.length > 0 && pendingChecks.length === 0,
        <div className="space-y-2">
          {checks.length === 0 && <p className="text-xs text-slate-500">A lista de verificação fica disponível depois da classificação.</p>}
          {checks.map((c, i) => (
            <div key={c.key} className="rounded-lg border border-slate-200 bg-white p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">{c.label}</span>
                {canEdit && !closed ? (
                  <select
                    value={c.status}
                    onChange={(e) => setChecks(checks.map((x, j) => (j === i ? { ...x, status: e.target.value } : x)))}
                    className={`px-2 py-1 rounded-md border text-[11px] font-semibold ${checkTone[c.status] || ''}`}
                  >
                    {CHECK_STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                ) : (
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${checkTone[c.status] || ''}`}>{c.status}</span>
                )}
              </div>
              {canEdit && !closed ? (
                <textarea
                  rows={1}
                  value={c.notes}
                  onChange={(e) => setChecks(checks.map((x, j) => (j === i ? { ...x, notes: e.target.value } : x)))}
                  placeholder="O que foi verificado e o que se encontrou"
                  className="mt-2 w-full px-2.5 py-1.5 rounded-md border border-slate-200 text-xs"
                />
              ) : (
                c.notes && <p className="mt-1 text-[11px] text-slate-600 whitespace-pre-wrap">{c.notes}</p>
              )}
              {c.checkedBy && <p className="mt-1 text-[10px] text-slate-400">{c.checkedBy} · {c.checkedAt ? formatDateTimePt(c.checkedAt) : ''}</p>}
            </div>
          ))}
          {canEdit && !closed && checks.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => call('investigation', 'PATCH', { checks: checks.map((c) => ({ key: c.key, status: c.status, notes: c.notes })) }, () => 'Investigação actualizada')}
                className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
              >
                Guardar investigação
              </button>
            </div>
          )}
        </div>
      )}

      {/* 5. Resolution and closure */}
      {step(
        5,
        'Resolução e encerramento',
        ticket.status === 'Encerrado',
        closed ? (
          <div className="space-y-2 text-xs">
            <p className="text-slate-700">
              <strong>{ticket.resolutionCode || 'Resolvido'}</strong>
              {ticket.resolvedAt && <span className="text-slate-500"> · {formatDateTimePt(ticket.resolvedAt)}</span>}
            </p>
            {ticket.rootCause && <p><span className="text-slate-500">Causa:</span> {ticket.rootCause}</p>}
            {ticket.resolutionSummary && <p className="whitespace-pre-wrap"><span className="text-slate-500">Solução:</span> {ticket.resolutionSummary}</p>}
            {ticket.status === 'Resolvido' && (
              <p className="p-2.5 rounded-lg bg-amber-50 text-amber-900">
                A aguardar confirmação do colaborador. Sem resposta, encerra automaticamente {meta.autoCloseHours}h após a resolução.
              </p>
            )}
            {ticket.status === 'Encerrado' && (
              <p className="text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Encerrado{ticket.closedAt ? ` em ${formatDateTimePt(ticket.closedAt)}` : ''}
                {ticket.requesterConfirmedAt ? ' com confirmação do colaborador' : ''}
                {ticket.satisfactionScore ? ` · satisfação ${ticket.satisfactionScore}/5` : ''}
              </p>
            )}
            {canEdit && ticket.status === 'Resolvido' && (
              <button type="button" disabled={busy} onClick={() => call('close', 'POST', {}, () => 'Ticket encerrado')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold">
                <Lock className="w-3.5 h-3.5" /> Encerrar já
              </button>
            )}
          </div>
        ) : canEdit ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="text-[11px] text-slate-600">
                Código de resolução *
                <select value={res.resolutionCode} onChange={(e) => setRes({ ...res, resolutionCode: e.target.value })} className={sel}>
                  <option value="">— Seleccione —</option>
                  {meta.resolutionCodes.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Causa identificada
                <input value={res.rootCause} onChange={(e) => setRes({ ...res, rootCause: e.target.value })} className={sel} />
              </label>
            </div>
            <label className="block text-[11px] text-slate-600">
              Solução aplicada * (fica visível para o colaborador)
              <textarea rows={3} value={res.resolutionSummary} onChange={(e) => setRes({ ...res, resolutionSummary: e.target.value })} className={sel} />
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={res.createKb} onChange={(e) => setRes({ ...res, createKb: e.target.checked })} />
              Documentar na base de conhecimento (artigo para revisão)
            </label>
            {pendingChecks.length > 0 && (ticket.priority === 'Crítica' || ticket.priority === 'Alta') && ticket.type === 'Incidente' && (
              <p className="text-[11px] text-amber-800">Conclua a investigação antes de resolver: {pendingChecks.map((c) => c.label).join(', ')}.</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {onArchive ? (
                <button type="button" onClick={onArchive} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold">
                  <Archive className="w-3.5 h-3.5" /> Arquivar
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                disabled={busy || !res.resolutionCode || res.resolutionSummary.trim().length < 10}
                onClick={() => call('resolve', 'POST', res, () => 'Ticket resolvido. O colaborador foi notificado para confirmar.')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-40"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Resolver
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Em tratamento pela equipa responsável.</p>
        )
      )}
    </div>
  );
};
