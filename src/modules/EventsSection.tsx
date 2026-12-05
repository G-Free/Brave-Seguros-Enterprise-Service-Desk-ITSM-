/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useState } from 'react';
import { Copy, KeyRound, Radio, Trash2 } from 'lucide-react';
import { formatDateTimePt } from '../lib/api';
import { can } from '../lib/permissions';
import type { AuthUser } from '../types/itsm';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { ChartCard, DonutChartBlock, OverviewGrid, TrendChartBlock, countBy, perMonth } from '../components/Charts';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, MiniTable, NotifyFn, Panel, Pill, Sections, send, useApi } from '../components/SuiteKit';

const SEVERITIES = ['Crítico', 'Maior', 'Menor', 'Aviso', 'Informação'];
const sevTone = (s: string) => (s === 'Crítico' ? 'red' : s === 'Maior' ? 'amber' : s === 'Menor' ? 'indigo' : 'slate');
const stTone = (s: string) => (s === 'Aberto' ? 'red' : s === 'Reconhecido' ? 'amber' : s === 'Resolvido' ? 'emerald' : 'slate');

/** Event management: monitoring alerts → deduplication → correlation → automatic incident. */
export const EventsSection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections }> = ({ user, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/events', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [selected, setSelected] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ source: 'Manual', node: '', severity: 'Maior', message: '' });
  const canEdit = can(user, 'it-operations', 'edit');
  const open = rows.filter((r) => ['Aberto', 'Reconhecido'].includes(r.status));
  const critical = open.filter((r) => r.severity === 'Crítico');
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await send<any>(onNotify, '/api/events', 'POST', f);
    if (r) {
      onNotify('success', r.outcome === 'deduplicated' ? 'Alerta repetido: ocorrência somada' : r.event?.ticketId ? `Evento registado e ${r.correlated ? 'correlacionado com ticket aberto' : 'incidente aberto'}` : 'Evento registado', r.rule ? `Regra: ${r.rule}` : undefined);
      setCreating(false);
      setF({ ...f, node: '', message: '' });
      reload();
    }
  };
  const act = async (ev: any, action: string, ok: string) => {
    const r = await send<any>(onNotify, `/api/events/${ev.id}/${action}`, 'POST', {}, ok);
    if (r) {
      setSelected(null);
      reload();
    }
  };
  return (
    <ModuleFrame
      sections={sections}
      title="IT Operations & Monitorização"
      description="Gestão de eventos: alertas da monitorização são deduplicados, correlacionados por nó e convertidos em incidentes segundo regras."
      alerts={critical.length ? [{ label: `${critical.length} alerta(s) crítico(s) em aberto`, severity: 'critical' }] : []}
      kpis={[
        { label: 'Eventos em aberto', value: open.length, tone: open.length ? 'amber' : 'emerald' },
        { label: 'Críticos', value: critical.length, tone: critical.length ? 'red' : 'default' },
        { label: 'Com incidente', value: open.filter((r) => r.ticketId).length, tone: 'indigo' },
        { label: 'Total registado', value: rows.length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'settings']}
      tabLabelOverrides={{ records: 'Eventos', settings: 'Regras & integração' }}
      canCreate={can(user, 'it-operations', 'create')}
      createLabel="Registar alerta"
      onCreateClick={() => setCreating(true)}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Eventos por severidade" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'severity')} />
          </ChartCard>
          <ChartCard title="Por origem" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'source')} semantic={false} />
          </ChartCard>
          <ChartCard title="Nós com mais alertas" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'nodeName', 6)} semantic={false} />
          </ChartCard>
          <ChartCard title="Eventos por mês" empty={!rows.length}>
            <TrendChartBlock data={perMonth(rows, (r: any) => r.firstSeenAt)} label="Eventos" />
          </ChartCard>
        </OverviewGrid>
      ) : tab === 'records' ? (
        <DataTable
          rows={rows}
          loading={loading}
          searchPlaceholder="Pesquisar nó, mensagem ou código"
          searchFilter={(r: any, q) => `${r.code} ${r.nodeName} ${r.message} ${r.ticketNumber || ''}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: ['Aberto', 'Reconhecido', 'Resolvido', 'Ignorado'], getValue: (r: any) => r.status }}
          onRowClick={(r: any) => setSelected(r)}
          emptyTitle="Sem eventos"
          emptyDescription="Ligue a monitorização (Zabbix, PRTG, Azure Monitor) em Regras & integração."
          columns={[
            { key: 'sev', label: 'Severidade', render: (r: any) => <Pill tone={sevTone(r.severity)}>{r.severity}</Pill> },
            { key: 'node', label: 'Nó / mensagem', render: (r: any) => <div><p className="text-xs font-semibold">{r.nodeName}{r.ciCode ? <span className="font-mono text-slate-500"> · {r.ciCode}</span> : null}</p><p className="text-[11px] text-slate-600 line-clamp-1">{r.message}</p></div> },
            { key: 'src', label: 'Origem', render: (r: any) => <span className="text-xs">{r.source}</span> },
            { key: 'occ', label: 'Ocorrências', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{r.occurrences}</span> },
            { key: 'last', label: 'Último', render: (r: any) => <span className="text-[11px]">{formatDateTimePt(r.lastSeenAt)}</span>, sortable: true, sortValue: (r: any) => r.lastSeenAt },
            { key: 'tkt', label: 'Ticket', render: (r: any) => (r.ticketNumber ? <span className="text-[11px] font-mono">{r.ticketNumber}{r.incidentCode ? ` · ${r.incidentCode}` : ''}</span> : <span className="text-[11px] text-slate-400">—</span>) },
            { key: 'st', label: 'Estado', render: (r: any) => <Pill tone={stTone(r.status)}>{r.status}</Pill> },
          ]}
        />
      ) : (
        <RulesAndIntegration user={user} onNotify={onNotify} />
      )}
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Gestão de eventos" title="Registar alerta manualmente">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label><span className={labelCls}>Origem</span><input value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Severidade</span><select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })} className={inputCls}>{SEVERITIES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>Nó / CI *</span><input required value={f.node} onChange={(e) => setF({ ...f, node: e.target.value })} className={inputCls} placeholder="Nome do servidor, aplicação ou CI" /></label>
            <label className="col-span-2"><span className={labelCls}>Mensagem *</span><textarea required minLength={3} rows={2} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className={inputCls} /></label>
            <p className="col-span-2 text-[11px] text-slate-500">As regras decidem se abre incidente, ticket ou só regista. Alertas repetidos somam ocorrências; alertas do mesmo nó juntam-se ao ticket aberto.</p>
            <div className="col-span-2"><Btn type="submit">Registar</Btn></div>
          </form>
        </SideDrawer>
      )}
      {selected && (
        <SideDrawer open onClose={() => setSelected(null)} eyebrow={`${selected.code} · ${selected.source}`} title={selected.nodeName} subtitle={<span><Pill tone={sevTone(selected.severity)}>{selected.severity}</Pill> <Pill tone={stTone(selected.status)}>{selected.status}</Pill></span>}>
          <Field label="Mensagem">{selected.message}</Field>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Ocorrências">{selected.occurrences}</Field>
            <Field label="CI">{selected.ciCode}</Field>
            <Field label="Primeiro alerta">{formatDateTimePt(selected.firstSeenAt)}</Field>
            <Field label="Último alerta">{formatDateTimePt(selected.lastSeenAt)}</Field>
            <Field label="Ticket">{selected.ticketNumber ? `${selected.ticketNumber} (${selected.ticketStatus})` : ''}</Field>
            <Field label="Incidente">{selected.incidentCode}</Field>
          </div>
          {canEdit && ['Aberto', 'Reconhecido'].includes(selected.status) && (
            <div className="flex flex-wrap gap-2">
              {selected.status === 'Aberto' && <Btn variant="ghost" onClick={() => act(selected, 'acknowledge', 'Evento reconhecido')}>Reconhecer</Btn>}
              {!selected.ticketId && <Btn onClick={() => act(selected, 'raise', 'Incidente aberto')}>Abrir incidente</Btn>}
              <Btn variant="success" onClick={() => act(selected, 'resolve', 'Evento resolvido')}>Resolver</Btn>
              <Btn variant="ghost" onClick={() => act(selected, 'ignore', 'Evento ignorado')}>Ignorar</Btn>
            </div>
          )}
        </SideDrawer>
      )}
    </ModuleFrame>
  );
};

const RulesAndIntegration: React.FC<{ user: AuthUser; onNotify: NotifyFn }> = ({ user, onNotify }) => {
  const { data: rules, reload } = useApi<any[]>('/api/event-rules', onNotify, []);
  const [key, setKey] = useState<any | null>(null);
  const [f, setF] = useState({ name: '', sortOrder: '50', matchSource: '', matchSeverity: '', matchText: '', action: 'Criar incidente', category: 'Infra-estrutura' });
  const canEdit = can(user, 'it-operations', 'edit');
  const isAdmin = user.roleCode === 'super_admin' || can(user, 'it-operations', 'admin');
  const add = async () => {
    if (await send(onNotify, '/api/event-rules', 'POST', { ...f, sortOrder: Number(f.sortOrder) }, 'Regra criada')) {
      setF({ ...f, name: '', matchText: '' });
      reload();
    }
  };
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    <div className="space-y-4">
      <Panel title="Regras de tratamento" icon={<Radio className="w-4 h-4 text-amber-600" />}>
        <p className="text-xs text-slate-600 mb-3">A primeira regra (por ordem) que corresponder decide. Sem regra: Crítico e Maior abrem incidente; o resto só regista.</p>
        <MiniTable
          rows={rules}
          empty="Sem regras."
          cols={[
            { label: 'Ordem', render: (r: any) => r.sortOrder },
            { label: 'Regra', render: (r: any) => <span className="font-semibold">{r.name}</span> },
            { label: 'Condição', render: (r: any) => [r.matchSource && `origem ${r.matchSource}`, r.matchSeverity && `severidade ${r.matchSeverity}`, r.matchText && `contém "${r.matchText}"`].filter(Boolean).join(' · ') || 'Qualquer' },
            { label: 'Acção', render: (r: any) => <Pill tone={r.action === 'Criar incidente' ? 'red' : r.action === 'Ignorar' ? 'slate' : 'indigo'}>{r.action}</Pill> },
            {
              label: 'Activa',
              render: (r: any) =>
                canEdit ? <input type="checkbox" checked={r.active} aria-label="Activa" onChange={async (e) => (await send(onNotify, `/api/event-rules/${r.id}`, 'PATCH', { active: e.target.checked })) && reload()} /> : r.active ? 'Sim' : 'Não',
            },
            {
              label: '',
              right: true,
              render: (r: any) =>
                canEdit && (
                  <button type="button" aria-label="Apagar regra" className="p-1 text-slate-500 hover:text-red-600" onClick={async () => (await send(onNotify, `/api/event-rules/${r.id}`, 'DELETE', undefined, 'Regra apagada')) && reload()}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                ),
            },
          ]}
        />
        {canEdit && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-[1fr_70px_110px_150px_1fr_150px_auto] gap-2 items-end">
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome da regra" className={inputCls} aria-label="Nome" />
            <input type="number" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value })} className={inputCls} aria-label="Ordem" />
            <input value={f.matchSource} onChange={(e) => setF({ ...f, matchSource: e.target.value })} placeholder="Origem" className={inputCls} aria-label="Origem" />
            <input value={f.matchSeverity} onChange={(e) => setF({ ...f, matchSeverity: e.target.value })} placeholder="Crítico,Maior" className={inputCls} aria-label="Severidades" />
            <input value={f.matchText} onChange={(e) => setF({ ...f, matchText: e.target.value })} placeholder="Texto contém" className={inputCls} aria-label="Texto" />
            <select value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} className={inputCls} aria-label="Acção">{['Criar incidente', 'Criar ticket', 'Apenas registar', 'Ignorar'].map((a) => <option key={a}>{a}</option>)}</select>
            <Btn onClick={add} disabled={f.name.trim().length < 2}>Adicionar</Btn>
          </div>
        )}
      </Panel>
      <Panel title="Ligação à monitorização" icon={<KeyRound className="w-4 h-4 text-amber-600" />}>
        <p className="text-xs text-slate-600">
          Configure a ferramenta de monitorização para enviar um POST JSON para <code className="font-mono">{origin}/api/events/ingest</code> com o cabeçalho <code className="font-mono">X-Event-Key</code>. Campos: <code className="font-mono">source, node, severity, message, ciCode, dedupeKey, state</code> ("ok" quando recupera). Aceita também <code className="font-mono">{'{ events: [...] }'}</code> até 100 por pedido.
        </p>
        {isAdmin && (
          <div className="mt-3">
            <Btn variant="ghost" onClick={async () => setKey(await send(onNotify, '/api/events/ingest-key', 'POST', {}, 'Nova chave gerada'))}>Gerar nova chave</Btn>
            <span className="ml-2 text-[11px] text-slate-500">Gerar uma chave nova invalida a anterior.</span>
          </div>
        )}
        {key && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
            <p className="text-xs font-semibold text-slate-900">Copie agora: a chave não volta a ser mostrada.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="font-mono text-xs break-all">{key.key}</code>
              <button type="button" aria-label="Copiar chave" className="p-1.5 rounded-lg border border-slate-300 bg-white" onClick={() => navigator.clipboard?.writeText(key.key).then(() => onNotify('success', 'Chave copiada'))}>
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};
