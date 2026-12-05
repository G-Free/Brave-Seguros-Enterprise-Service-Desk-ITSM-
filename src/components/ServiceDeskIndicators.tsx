/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { can } from '../lib/permissions';
import type { AuthUser, LookupsData } from '../types/itsm';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid } from './Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

const fmtH = (h: number | null) => (h === null || h === undefined ? '—' : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} dias`);

/** Step 6: management indicators — SLA, MTTR/MTTA, backlog and productivity. */
export const ServiceDeskIndicators: React.FC<{ onNotify: NotifyFn }> = ({ onNotify }) => {
  const [days, setDays] = useState(30);
  const [k, setK] = useState<any | null>(null);

  useEffect(() => {
    apiFetch<any>(`/api/service-desk/kpis?days=${days}`)
      .then(setK)
      .catch((e) => onNotify('error', 'Erro ao calcular indicadores', e.message));
  }, [days]);

  const tile = (label: string, value: React.ReactNode, hint?: string, tone = 'text-slate-900') => (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">Indicadores de gestão</h3>
        <div className="flex gap-1 p-1 rounded-xl bg-slate-100 text-xs font-semibold">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" onClick={() => setDays(d)} className={`px-3 py-1.5 rounded-lg ${days === d ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>
              {d} dias
            </button>
          ))}
        </div>
      </div>
      {!k ? (
        <p className="text-xs text-slate-500">A calcular…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
            {tile('Cumprimento de SLA', k.slaCompliancePct === null ? '—' : `${k.slaCompliancePct}%`, 'resolvidos dentro do prazo', k.slaCompliancePct !== null && k.slaCompliancePct < 90 ? 'text-red-700' : 'text-emerald-700')}
            {tile('MTTR', fmtH(k.mttrHours), 'tempo médio de resolução')}
            {tile('MTTA', fmtH(k.mttaHours), 'tempo médio até atribuição')}
            {tile('Pendentes', k.totals.open, `${k.totals.unassigned} por atribuir`)}
            {tile('Críticos abertos', k.totals.criticalOpen, undefined, k.totals.criticalOpen ? 'text-red-700' : 'text-slate-900')}
            {tile('Fora do prazo', k.totals.breachedOpen, 'abertos com SLA vencido', k.totals.breachedOpen ? 'text-red-700' : 'text-slate-900')}
            {tile('Por classificar', k.totals.unclassified, 'aguardam o Service Desk', k.totals.unclassified ? 'text-amber-700' : 'text-slate-900')}
            {tile('Reabertos', k.totals.reopened, k.satisfactionAvg ? `satisfação ${k.satisfactionAvg}/5` : undefined)}
          </div>
          <OverviewGrid>
            <ChartCard title="Abertos vs resolvidos por dia" subtitle={`Últimos ${Math.min(days, 30)} dias`} className="lg:col-span-2 xl:col-span-2">
              <BarChartBlock
                data={k.trend.map((t: any) => ({ name: t.day, Abertos: t.abertos, Resolvidos: t.resolvidos }))}
                bars={[
                  { key: 'Abertos', label: 'Abertos', color: '#f59e0b' },
                  { key: 'Resolvidos', label: 'Resolvidos', color: '#0f172a' },
                ]}
              />
            </ChartCard>
            <ChartCard title="Pendentes por antiguidade" empty={!k.totals.open}>
              <BarChartBlock data={k.ageBuckets} bars={[{ key: 'value', label: 'Tickets', color: '#6366f1' }]} />
            </ChartCard>
            <ChartCard title="Tempo médio de resolução por prioridade" subtitle="Horas">
              <BarChartBlock
                horizontal
                height={200}
                data={k.byPriority.map((p: any) => ({ name: p.name, value: p.mttrHours ?? 0 }))}
                bars={[{ key: 'value', label: 'Horas', color: '#0f172a' }]}
                valueFormatter={(v) => `${v} h`}
              />
            </ChartCard>
            <ChartCard title="Carga por equipa" empty={!k.byTeam.length}>
              <BarChartBlock
                horizontal
                height={220}
                data={k.byTeam.map((t: any) => ({ name: t.name, Pendentes: t.open, Resolvidos: t.resolved }))}
                bars={[
                  { key: 'Pendentes', label: 'Pendentes', color: '#f59e0b' },
                  { key: 'Resolvidos', label: 'Resolvidos', color: '#10b981' },
                ]}
              />
            </ChartCard>
            <ChartCard title="Canal de abertura" empty={!k.byChannel.length}>
              <DonutChartBlock data={k.byChannel} semantic={false} />
            </ChartCard>
          </OverviewGrid>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 overflow-x-auto">
            <h4 className="text-sm font-bold text-slate-900 mb-3">Produtividade por técnico</h4>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3">Técnico</th>
                  <th className="py-2 pr-3 text-right">Resolvidos</th>
                  <th className="py-2 pr-3 text-right">Dentro do SLA</th>
                  <th className="py-2 pr-3 text-right">MTTR</th>
                  <th className="py-2 pr-3 text-right">Em mãos</th>
                  <th className="py-2 w-1/3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {k.productivity.map((p: any) => {
                  const max = Math.max(1, ...k.productivity.map((x: any) => x.resolved));
                  return (
                    <tr key={p.name}>
                      <td className="py-2 pr-3 font-semibold text-slate-900">{p.name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{p.resolved}</td>
                      <td className={`py-2 pr-3 text-right tabular-nums ${p.slaPct !== null && p.slaPct < 90 ? 'text-red-700' : ''}`}>{p.slaPct === null ? '—' : `${p.slaPct}%`}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtH(p.mttrHours)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{p.open}</td>
                      <td className="py-2">
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-slate-900" style={{ width: `${(p.resolved / max) * 100}%` }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {k.productivity.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-3 text-slate-500">Sem tickets atribuídos no período.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

/** Configuration of the automatic routing (first matching rule by order). */
export const RoutingRulesEditor: React.FC<{ user: AuthUser; lookups: LookupsData; categories: string[]; onNotify: NotifyFn }> = ({ user, lookups, categories, onNotify }) => {
  const [rules, setRules] = useState<any[]>([]);
  const [form, setForm] = useState({ name: '', matchCategory: '', matchPriority: '', matchType: '', teamId: '', sortOrder: '100', autoAssign: true });
  const admin = can(user, 'service-desk', 'admin');
  const load = () => apiFetch<any[]>('/api/routing-rules').then(setRules).catch(() => undefined);
  useEffect(() => {
    load();
  }, []);
  const teamName = (id: number) => lookups.teams.find((t) => t.id === id)?.name || `#${id}`;
  const save = async (id: number | null, body: Record<string, unknown>) => {
    try {
      await apiFetch(id ? `/api/routing-rules/${id}` : '/api/routing-rules', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      onNotify('success', id ? 'Regra actualizada' : 'Regra criada');
      load();
      return true;
    } catch (e: any) {
      onNotify('error', 'Erro na regra de encaminhamento', e.message);
      return false;
    }
  };
  const remove = async (r: any) => {
    if (!window.confirm(`Apagar a regra "${r.name}"?`)) return;
    try {
      await apiFetch(`/api/routing-rules/${r.id}`, { method: 'DELETE' });
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao apagar regra', e.message);
    }
  };
  const sel = 'px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs';
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Encaminhamento automático</h3>
        <p className="text-xs text-slate-600 mt-0.5">
          Depois da classificação, o ticket vai para a equipa da primeira regra que corresponder (por ordem). Com atribuição automática, fica com o técnico da equipa com menos tickets em mãos. Sem regra, os críticos vão para N3 e os restantes para N1.
        </p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-xs">
          <thead className="bg-slate-50">
            <tr className="text-left text-[11px] text-slate-500">
              <th className="p-2.5">Ordem</th>
              <th className="p-2.5">Regra</th>
              <th className="p-2.5">Condições</th>
              <th className="p-2.5">Equipa</th>
              <th className="p-2.5">Técnico</th>
              <th className="p-2.5">Activa</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rules.map((r) => (
              <tr key={r.id} className={r.active ? '' : 'opacity-50'}>
                <td className="p-2.5 tabular-nums">{r.sortOrder}</td>
                <td className="p-2.5 font-semibold text-slate-900">{r.name}</td>
                <td className="p-2.5 text-slate-600">
                  {[r.matchCategory && `categoria ${r.matchCategory}`, r.matchPriority && `prioridade ${r.matchPriority}`, r.matchType && `tipo ${r.matchType}`].filter(Boolean).join(', ') || 'qualquer ticket'}
                </td>
                <td className="p-2.5">{teamName(r.teamId)}</td>
                <td className="p-2.5">{r.autoAssign ? 'Automático' : 'Fila da equipa'}</td>
                <td className="p-2.5">
                  <input type="checkbox" disabled={!admin} checked={r.active} onChange={(e) => save(r.id, { active: e.target.checked })} aria-label={`Activar ${r.name}`} />
                </td>
                <td className="p-2.5 text-right">
                  {admin && (
                    <button type="button" onClick={() => remove(r)} className="p-1 rounded text-red-500 hover:bg-red-50" aria-label={`Apagar ${r.name}`}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rules.length === 0 && (
              <tr>
                <td colSpan={7} className="p-3 text-slate-500">Sem regras: aplica-se a regra por omissão.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {admin && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save(null, { ...form, sortOrder: Number(form.sortOrder) })) setForm({ ...form, name: '', matchCategory: '', matchPriority: '', matchType: '' });
          }}
          className="flex flex-wrap items-end gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200"
        >
          <label className="text-[11px] text-slate-600 flex flex-col">Nome<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={sel} /></label>
          <label className="text-[11px] text-slate-600 flex flex-col">
            Categoria
            <select value={form.matchCategory} onChange={(e) => setForm({ ...form, matchCategory: e.target.value })} className={sel}>
              <option value="">Qualquer</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-slate-600 flex flex-col">
            Prioridade
            <select value={form.matchPriority} onChange={(e) => setForm({ ...form, matchPriority: e.target.value })} className={sel}>
              <option value="">Qualquer</option>
              {['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-slate-600 flex flex-col">
            Tipo
            <select value={form.matchType} onChange={(e) => setForm({ ...form, matchType: e.target.value })} className={sel}>
              <option value="">Qualquer</option>
              <option>Incidente</option>
              <option>Pedido</option>
            </select>
          </label>
          <label className="text-[11px] text-slate-600 flex flex-col">
            Equipa
            <select required value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} className={sel}>
              <option value="">—</option>
              {lookups.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-slate-600 flex flex-col w-20">Ordem<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} className={sel} /></label>
          <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-2"><input type="checkbox" checked={form.autoAssign} onChange={(e) => setForm({ ...form, autoAssign: e.target.checked })} /> Atribuir técnico</label>
          <button type="submit" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"><Plus className="w-3.5 h-3.5" /> Adicionar regra</button>
        </form>
      )}
    </div>
  );
};
