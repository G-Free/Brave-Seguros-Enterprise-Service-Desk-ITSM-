/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, MessageSquare, RotateCcw, Send } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import { can } from '../lib/permissions';
import type { AuthUser } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { LifecycleStepper } from '../components/IncidentFlowPanel';
import { SideDrawer, inputCls, labelCls } from '../components/SideDrawer';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

/** Step 1 of the incident lifecycle: the employee's support portal. */
export const SupportPortalModule: React.FC<{ user: AuthUser; highlightRef?: string; onNotify: NotifyFn }> = ({ user, highlightRef, onNotify }) => {
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState<{ impacts: string[]; urgencies: string[]; services: any[] }>({ impacts: [], urgencies: [], services: [] });
  const [articles, setArticles] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filter, setFilter] = useState<'open' | 'confirm' | 'closed'>('open');
  const empty = { type: 'Incidente', serviceId: '', title: '', description: '', impact: 'Só eu', urgency: 'O trabalho está dificultado' };
  const [form, setForm] = useState(empty);
  const [sending, setSending] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const list = await apiFetch<any[]>('/api/portal/tickets');
      setRows(list);
      if (highlightRef) {
        const hit = list.find((t) => t.ticketNumber === highlightRef);
        if (hit) setSelectedId(hit.id);
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar os seus pedidos', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    apiFetch<any>('/api/portal/options').then(setOptions).catch(() => undefined);
    if (can(user, 'knowledge-base', 'view')) {
      apiFetch<any[]>('/api/knowledge?limit=200')
        .then((a) => setArticles(a.filter((x) => x.editorialStatus === 'Publicado')))
        .catch(() => undefined);
    }
  }, []);

  // Self-service: published articles that match what the person is typing.
  const suggestions = useMemo(() => {
    const words = `${form.title} ${form.description}`
      .toLowerCase()
      .split(/[^a-zà-ú0-9]+/i)
      .filter((w) => w.length > 3);
    if (!words.length) return [];
    return articles
      .map((a) => ({ a, score: words.filter((w) => `${a.title} ${a.summary} ${a.tags}`.toLowerCase().includes(w)).length }))
      .filter((x) => x.score > 0)
      .sort((x, y) => y.score - x.score)
      .slice(0, 3)
      .map((x) => x.a);
  }, [form.title, form.description, articles]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const t = await apiFetch<any>('/api/portal/tickets', { method: 'POST', body: JSON.stringify({ ...form, serviceId: form.serviceId || null }) });
      onNotify('success', `Pedido ${t.ticketNumber} registado`, 'O Service Desk vai classificá-lo e encaminhá-lo para a equipa responsável.');
      setForm(empty);
      setTab('records');
      setFilter('open');
      await load();
      setSelectedId(t.id);
    } catch (err: any) {
      onNotify('error', 'Não foi possível registar o pedido', err.message);
    } finally {
      setSending(false);
    }
  };

  const open = rows.filter((t) => !['Resolvido', 'Encerrado', 'Cancelado'].includes(t.status));
  const toConfirm = rows.filter((t) => t.status === 'Resolvido');
  const closed = rows.filter((t) => ['Encerrado', 'Cancelado'].includes(t.status));
  const visible = filter === 'open' ? open : filter === 'confirm' ? toConfirm : closed;

  return (
    <ModuleFrame
      title="Portal de Suporte"
      description="Peça ajuda à equipa de TI e acompanhe cada pedido: classificação, atribuição, investigação, resolução e encerramento."
      alerts={toConfirm.length ? [{ label: `${toConfirm.length} pedido(s) resolvido(s) a aguardar a sua confirmação`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Em tratamento', value: open.length, tone: 'indigo' },
        { label: 'A confirmar por si', value: toConfirm.length, tone: toConfirm.length ? 'amber' : 'default' },
        { label: 'Encerrados', value: closed.length, tone: 'emerald' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['records', 'create']}
      tabLabelOverrides={{ records: 'Os meus pedidos', create: 'Novo pedido' }}
      createLabel="Novo pedido"
      onCreateClick={() => setTab('create')}
    >
      {tab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5">
          <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <fieldset>
              <legend className={labelCls}>O que precisa?</legend>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { v: 'Incidente', t: 'Algo não funciona', d: 'Erro, falha, lentidão ou indisponibilidade' },
                  { v: 'Pedido', t: 'Preciso de algo', d: 'Acesso, equipamento, instalação, informação' },
                ].map((o) => (
                  <label key={o.v} className={`cursor-pointer rounded-xl border p-3 ${form.type === o.v ? 'border-slate-900 bg-slate-50 ring-2 ring-amber-400/40' : 'border-slate-200'}`}>
                    <input type="radio" name="type" className="sr-only" checked={form.type === o.v} onChange={() => setForm({ ...form, type: o.v })} />
                    <span className="block text-sm font-semibold text-slate-900">{o.t}</span>
                    <span className="block text-[11px] text-slate-500">{o.d}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block">
              <span className={labelCls}>Aplicação ou serviço afectado</span>
              <select value={form.serviceId} onChange={(e) => setForm({ ...form, serviceId: e.target.value })} className={inputCls}>
                <option value="">Não sei / outro</option>
                {options.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className={labelCls}>Resumo *</span>
              <input required minLength={5} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} placeholder="Ex.: Não consigo emitir apólices no sistema principal" />
            </label>
            <label className="block">
              <span className={labelCls}>Descreva o que aconteceu *</span>
              <textarea required minLength={10} rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} placeholder="O que estava a fazer, a mensagem de erro que apareceu e desde quando acontece." />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <fieldset>
                <legend className={labelCls}>Quem é afectado?</legend>
                <div className="space-y-1.5">
                  {options.impacts.map((o) => (
                    <label key={o} className="flex items-center gap-2 text-xs text-slate-700">
                      <input type="radio" name="impact" checked={form.impact === o} onChange={() => setForm({ ...form, impact: o })} /> {o}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className={labelCls}>Consegue trabalhar?</legend>
                <div className="space-y-1.5">
                  {options.urgencies.map((o) => (
                    <label key={o} className="flex items-center gap-2 text-xs text-slate-700">
                      <input type="radio" name="urgency" checked={form.urgency === o} onChange={() => setForm({ ...form, urgency: o })} /> {o}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <button type="submit" disabled={sending} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-50">
              <Send className="w-4 h-4" /> {sending ? 'A enviar…' : 'Enviar pedido'}
            </button>
          </form>
          <aside className="space-y-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BookOpen className="w-4 h-4 text-amber-600" /> Pode resolver já
              </h3>
              {suggestions.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">À medida que escreve, mostramos artigos da base de conhecimento que podem resolver o problema sem esperar.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {suggestions.map((a) => (
                    <li key={a.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="text-xs font-semibold text-slate-900">{a.title}</p>
                      <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-3">{a.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="bg-slate-900 text-white rounded-2xl p-4 text-xs space-y-1.5">
              <p className="font-semibold text-amber-400">O que acontece a seguir</p>
              <p>1. O Service Desk classifica o pedido e define a prioridade.</p>
              <p>2. O sistema encaminha-o para a equipa responsável.</p>
              <p>3. A equipa investiga e resolve.</p>
              <p>4. Confirma a resolução aqui. Sem resposta, fecha ao fim de 3 dias.</p>
            </div>
          </aside>
        </div>
      )}

      {tab === 'records' && (
        <div className="space-y-3">
          <div className="flex gap-1 p-1 rounded-xl bg-slate-100 w-fit text-xs font-semibold">
            {(
              [
                ['open', `Em tratamento (${open.length})`],
                ['confirm', `A confirmar (${toConfirm.length})`],
                ['closed', `Encerrados (${closed.length})`],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-lg ${filter === k ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>
                {l}
              </button>
            ))}
          </div>
          {loading ? (
            <p className="text-xs text-slate-500">A carregar…</p>
          ) : visible.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
              <p className="text-sm text-slate-700">Não tem pedidos nesta lista.</p>
              <button type="button" onClick={() => setTab('create')} className="mt-3 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Abrir um pedido</button>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {visible.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setSelectedId(t.id)} className="w-full text-left bg-white rounded-2xl border border-slate-200 p-4 hover:border-slate-400 transition">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-mono text-slate-500">{t.ticketNumber} · {formatDateTimePt(t.createdAt)}</p>
                        <p className="text-sm font-semibold text-slate-900 truncate">{t.title}</p>
                      </div>
                      <StatusTag value={t.status} />
                    </div>
                    <div className="mt-3">
                      <LifecycleStepper steps={t.lifecycle} compact />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {selectedId && <PortalTicket id={selectedId} onNotify={onNotify} onClose={() => setSelectedId(null)} onChanged={load} />}
    </ModuleFrame>
  );
};

const PortalTicket: React.FC<{ id: number; onNotify: NotifyFn; onClose: () => void; onChanged: () => void }> = ({ id, onNotify, onClose, onChanged }) => {
  const [data, setData] = useState<{ ticket: any; comments: any[] } | null>(null);
  const [msg, setMsg] = useState('');
  const [score, setScore] = useState(5);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');

  const load = () =>
    apiFetch<any>(`/api/portal/tickets/${id}`)
      .then(setData)
      .catch((e) => {
        onNotify('error', 'Pedido indisponível', e.message);
        onClose();
      });
  useEffect(() => {
    load();
  }, [id]);

  const post = async (path: string, body: unknown, ok: string) => {
    try {
      await apiFetch(`/api/portal/tickets/${id}/${path}`, { method: 'POST', body: JSON.stringify(body) });
      onNotify('success', ok);
      await load();
      onChanged();
      return true;
    } catch (e: any) {
      onNotify('error', 'Não foi possível concluir', e.message);
      return false;
    }
  };

  const t = data?.ticket;
  return (
    <SideDrawer
      open
      onClose={onClose}
      eyebrow={t ? `${t.ticketNumber} · ${t.type}` : 'A carregar…'}
      title={t?.title || 'Pedido'}
      subtitle={t && <StatusTag value={t.status} />}
    >
      {!t ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="rounded-xl border border-slate-200 p-4">
            <LifecycleStepper steps={t.lifecycle} />
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Equipa responsável</p>
              <p className="font-semibold text-slate-900">{t.supportGroup || '—'}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Técnico</p>
              <p className="font-semibold text-slate-900">{t.assigneeName || 'Por atribuir'}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Prioridade</p>
              <p className="font-semibold text-slate-900">{t.priority}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] text-slate-500">Resolução prevista até</p>
              <p className="font-semibold text-slate-900">{t.resolutionDueAt ? formatDateTimePt(t.resolutionDueAt) : '—'}</p>
            </div>
          </div>
          <p className="text-xs text-slate-700 whitespace-pre-wrap p-3 rounded-xl bg-slate-50 border border-slate-200">{t.description}</p>

          {t.status === 'Resolvido' && (
            <section className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-4 space-y-3">
              <h4 className="flex items-center gap-2 text-sm font-bold text-emerald-900">
                <CheckCircle2 className="w-4 h-4" /> A equipa resolveu o seu pedido
              </h4>
              {t.resolutionSummary && <p className="text-xs text-slate-800 whitespace-pre-wrap">{t.resolutionSummary}</p>}
              {!reopening ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-slate-700">
                    Satisfação
                    <select value={score} onChange={(e) => setScore(Number(e.target.value))} className="ml-2 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs">
                      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} de 5</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={() => post('confirm', { satisfactionScore: score }, 'Obrigado. Pedido encerrado.')} className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold">
                    Confirmar que ficou resolvido
                  </button>
                  <button type="button" onClick={() => setReopening(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold">
                    <RotateCcw className="w-3.5 h-3.5" /> Não ficou resolvido
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="O que continua a acontecer?" className={inputCls} />
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setReopening(false)} className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold">Cancelar</button>
                    <button
                      type="button"
                      disabled={reason.trim().length < 5}
                      onClick={async () => (await post('reopen', { reason }, 'Pedido reaberto. A equipa foi notificada.')) && setReopening(false)}
                      className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-40"
                    >
                      Reabrir pedido
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
          {t.status === 'Encerrado' && t.resolutionSummary && (
            <section className="rounded-xl border border-slate-200 p-4 text-xs space-y-1">
              <p className="font-bold text-slate-900">Solução</p>
              <p className="text-slate-700 whitespace-pre-wrap">{t.resolutionSummary}</p>
              {t.satisfactionScore && <p className="text-slate-500">A sua avaliação: {t.satisfactionScore} de 5</p>}
            </section>
          )}

          <section className="space-y-2">
            <h4 className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <MessageSquare className="w-4 h-4 text-amber-600" /> Conversa com a equipa ({data!.comments.length})
            </h4>
            <ul className="space-y-2">
              {data!.comments.map((c) => (
                <li key={c.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <p className="font-semibold text-slate-900">
                    {c.authorName} <span className="font-normal text-slate-500">· {formatDateTimePt(c.createdAt)}</span>
                  </p>
                  <p className="mt-1 text-slate-700 whitespace-pre-wrap">{c.body}</p>
                </li>
              ))}
              {data!.comments.length === 0 && <li className="text-xs text-slate-500">Ainda sem mensagens.</li>}
            </ul>
            {t.status !== 'Encerrado' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await post('comments', { body: msg }, 'Mensagem enviada')) setMsg('');
                }}
                className="flex gap-2"
              >
                <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Escreva uma mensagem para a equipa" className={inputCls} />
                <button type="submit" disabled={!msg.trim()} className="px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-40">Enviar</button>
              </form>
            )}
          </section>
        </>
      )}
    </SideDrawer>
  );
};
