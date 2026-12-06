/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, ClipboardList, GitPullRequestArrow, History, Scale, ShieldAlert, Target } from 'lucide-react';
import { can } from '../lib/permissions';
import type { AuthUser, LookupsData } from '../types/itsm';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, TrendChartBlock, countBy } from '../components/Charts';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, Meter, MiniTable, NotifyFn, Panel, Pill, Sections, kz, send, useApi } from '../components/SuiteKit';

type Tone = 'slate' | 'amber' | 'red' | 'emerald' | 'indigo';
const today = () => new Date().toISOString().slice(0, 10);
const thisYear = new Date().getFullYear();
export const complianceTone = (s: string): Tone => (s === 'Conforme' ? 'emerald' : s === 'Em avaliação' ? 'amber' : s === 'Não conforme' ? 'red' : s === 'Informação insuficiente' ? 'indigo' : 'slate');
const classTone = (c: string): Tone => (c === 'Não conformidade' ? 'red' : c === 'Conformidade parcial' ? 'amber' : c === 'Conformidade' ? 'emerald' : c === 'Oportunidade de melhoria' ? 'indigo' : 'slate');
const findingTone = (s: string): Tone => (s === 'Encerrada' ? 'emerald' : s === 'Em validação' ? 'indigo' : s === 'Em tratamento' ? 'amber' : 'red');
const actionTone = (s: string): Tone => (s === 'Concluído' ? 'emerald' : s === 'Em validação' ? 'indigo' : s === 'Em execução' ? 'amber' : s === 'Cancelado' ? 'slate' : 'red');
const levelTone = (l: string): Tone => (l === 'Crítico' ? 'red' : l === 'Alto' || l === 'Alerta' ? 'amber' : l === 'Médio' ? 'indigo' : l === 'Normal' || l === 'Baixo' ? 'emerald' : 'slate');
const rclTone = (s: string): Tone => (s === 'Aprovada' ? 'emerald' : s === 'Rejeitada' ? 'slate' : s === 'Validada tecnicamente' ? 'indigo' : s === 'Proposta' ? 'amber' : 'red');
const CLASSIFICATIONS = ['Não conformidade', 'Conformidade parcial', 'Conformidade', 'Oportunidade de melhoria', 'Informação insuficiente', 'Não avaliado'];
const SOURCES = ['Teste de controlo', 'Auditoria interna', 'Auditoria externa', 'Regulador', 'Auto-avaliação', 'Teste de DR', 'Incidente'];
const TRIGGERS = ['Nova constatação', 'Reincidência', 'Alteração da eficácia dos controlos', 'Alteração de processo', 'Alteração regulatória', 'Alteração da exposição', 'Revisão periódica'];

const Frame: React.FC<{ sections: Sections; description: string; kpis: any[]; alerts?: any[]; tab: ModuleSubTab; setTab: (t: ModuleSubTab) => void; tabs: ModuleSubTab[]; labels?: Partial<Record<ModuleSubTab, string>>; canCreate?: boolean; createLabel?: string; onCreate?: () => void; children: React.ReactNode }> = (p) => (
  <ModuleFrame sections={p.sections} title="IT Risk & Compliance" description={p.description} alerts={p.alerts || []} kpis={p.kpis} activeTab={p.tab} onTabChange={p.setTab} availableTabs={p.tabs} tabLabelOverrides={p.labels} canCreate={p.canCreate} createLabel={p.createLabel} onCreateClick={p.onCreate}>
    {p.children}
  </ModuleFrame>
);

const Stat: React.FC<{ label: string; value: React.ReactNode; hint?: string; tone?: Tone }> = ({ label, value, hint, tone = 'slate' }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4">
    <p className="text-[11px] font-semibold text-slate-500">{label}</p>
    <p className={`mt-1 text-2xl font-bold ${tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : tone === 'emerald' ? 'text-emerald-700' : tone === 'indigo' ? 'text-indigo-700' : 'text-slate-900'}`}>{value}</p>
    {hint && <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p>}
  </div>
);

// ===========================================================================
// Monitoring: dashboard, annual plan, methodology & authority matrix
// ===========================================================================
export const MonitoringSection: React.FC<{ user: AuthUser; lookups?: LookupsData; onNotify: NotifyFn; sections: Sections }> = ({ user, lookups, onNotify, sections }) => {
  const [year, setYear] = useState(thisYear);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const { data: d, reload: reloadDash } = useApi<any>(`/api/grc/monitoring-dashboard?year=${year}`, onNotify, null);
  const { data: plan, loading, reload } = useApi<any[]>(`/api/grc/plan?year=${year}`, onNotify, []);
  const [item, setItem] = useState<any | null>(null);
  const canCreate = can(user, 'risk-compliance', 'create');
  const generate = async () => {
    const r = await send<any>(onNotify, '/api/grc/plan/generate', 'POST', { year });
    if (r) {
      onNotify('success', r.created ? `${r.created} avaliação(ões) planeadas` : 'O plano já cobre todos os controlos activos');
      reload();
      reloadDash();
    }
  };
  const savePlan = async () => {
    if (await send(onNotify, `/api/grc/plan/${item.id}`, 'PATCH', { plannedDate: item.plannedDate, ownerName: item.ownerName, status: item.status, notes: item.notes }, 'Plano actualizado')) {
      setItem(null);
      reload();
    }
  };
  const yearPicker = (
    <label className="inline-flex items-center gap-2 text-xs">
      <span className="text-slate-500">Ano</span>
      <select value={year} onChange={(e) => setYear(Number(e.target.value))} className={`${inputCls} w-24`}>
        {[thisYear - 1, thisYear, thisYear + 1].map((y) => <option key={y}>{y}</option>)}
      </select>
    </label>
  );
  return (
    <Frame
      sections={sections}
      description="Painel de monitorização e melhoria contínua: conformidade dos controlos, constatações, planos de acção, execução do plano anual e indicadores de risco."
      alerts={[
        ...(d?.actions?.overdue ? [{ label: `${d.actions.overdue} plano(s) de acção em atraso`, severity: 'critical' }] : []),
        ...(d?.plan?.overdue ? [{ label: `${d.plan.overdue} avaliação(ões) do plano em atraso`, severity: 'warning' }] : []),
        ...(d?.findings?.recurrentOpen ? [{ label: `${d.findings.recurrentOpen} reincidência(s) em aberto`, severity: 'warning' }] : []),
      ]}
      kpis={[
        { label: 'Controlos conformes', value: d?.controls?.compliantPct != null ? `${d.controls.compliantPct}%` : '—', tone: 'emerald' },
        { label: 'Efectividade média', value: d?.controls?.avgEffectiveness != null ? `${d.controls.avgEffectiveness}%` : '—', tone: 'indigo' },
        { label: 'Constatações abertas', value: d?.findings?.open ?? 0, tone: d?.findings?.open ? 'amber' : 'default' },
        { label: 'Execução do plano', value: d?.plan?.executionPct != null ? `${d.plan.executionPct}%` : '—' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records', 'settings']}
      labels={{ overview: 'Painel', records: 'Plano anual', settings: 'Metodologia & alçadas' }}
    >
      {tab === 'overview' && (
        !d ? (
          <p className="text-xs text-slate-500">A carregar…</p>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-end">{yearPicker}</div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat label="Maturidade média" value={d.controls.avgMaturity ?? '—'} hint="escala 1 (inicial) a 5 (optimizado)" />
              <Stat label="Taxa de reincidência" value={`${d.findings.recurrenceRate}%`} tone={d.findings.recurrenceRate ? 'amber' : 'emerald'} hint={`${d.findings.recurrentOpen} em aberto`} />
              <Stat label="Planos cumpridos no prazo" value={d.actions.onTimePct != null ? `${d.actions.onTimePct}%` : '—'} hint={`${d.actions.overdue} em atraso`} tone={d.actions.overdue ? 'red' : 'slate'} />
              <Stat label="Reclassificações pendentes" value={d.reclassifications.pending} hint={`${d.reclassifications.approved} aprovadas`} tone={d.reclassifications.pending ? 'amber' : 'slate'} />
            </div>
            <OverviewGrid>
              <ChartCard title="Estado dos controlos" subtitle={`Conforme ≥ ${d.thresholds.compliant}% · Em avaliação ${d.thresholds.review}–${d.thresholds.compliant - 1}%`} empty={!d.controls.active}>
                <DonutChartBlock data={d.controls.byStatus} />
              </ChartCard>
              <ChartCard title="Constatações por classificação" empty={!d.findings.total}>
                <DonutChartBlock data={d.findings.byClassification} />
              </ChartCard>
              <ChartCard title="Planos de acção" empty={!d.actions.total}>
                <DonutChartBlock data={d.actions.byStatus} />
              </ChartCard>
              <ChartCard title="Maturidade dos controlos" className="lg:col-span-2" empty={!d.controls.byMaturity.some((x: any) => x.value)}>
                <BarChartBlock data={d.controls.byMaturity} />
              </ChartCard>
              <ChartCard title="Indicadores de risco (KRI)" empty={!d.kris.total}>
                <DonutChartBlock data={d.kris.byLevel} />
              </ChartCard>
            </OverviewGrid>
            <Panel title="Conformidade por processo" icon={<Target className="w-4 h-4 text-amber-600" />}>
              <MiniTable
                rows={d.byProcess}
                empty="Atribua um processo aos controlos para ver esta análise."
                cols={[
                  { label: 'Processo', render: (r: any) => <span className="font-semibold">{r.process}</span> },
                  { label: 'Controlos', render: (r: any) => r.controls, right: true },
                  { label: 'Conformes', render: (r: any) => r.compliant, right: true },
                  { label: 'Não conformes', render: (r: any) => <span className={r.nonCompliant ? 'text-red-700 font-semibold' : ''}>{r.nonCompliant}</span>, right: true },
                  { label: 'Efectividade', render: (r: any) => (r.avgEffectiveness != null ? <div className="w-28"><Meter pct={r.avgEffectiveness} /><span className="text-[11px]">{r.avgEffectiveness}%</span></div> : '—') },
                  { label: 'Constatações abertas', render: (r: any) => r.openFindings, right: true },
                ]}
              />
            </Panel>
          </div>
        )
      )}
      {tab === 'records' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {yearPicker}
            {canCreate && <Btn onClick={generate}><CalendarCheck className="w-4 h-4 inline mr-1" />Gerar plano pelo risco</Btn>}
          </div>
          <p className="text-[11px] text-slate-500">Prioridade alta (controlo crítico, risco ≥ 12 ou não conforme): 4 avaliações por ano · média: 2 · baixa: 1. O registo do teste conclui a avaliação planeada.</p>
          <DataTable
            rows={plan}
            loading={loading}
            searchPlaceholder="Pesquisar controlo, processo ou responsável"
            searchFilter={(r: any, q) => `${r.code} ${r.title} ${r.process} ${r.ownerName}`.toLowerCase().includes(q)}
            filterOptions={{ label: 'Estado', values: ['Planeada', 'Em curso', 'Concluída', 'Adiada', 'Cancelada'], getValue: (r: any) => r.status }}
            onRowClick={can(user, 'risk-compliance', 'edit') ? (r: any) => r.status !== 'Concluída' && setItem({ ...r }) : undefined}
            emptyTitle="Sem plano para este ano"
            emptyDescription="Gere o plano a partir dos controlos activos e da exposição dos riscos."
            columns={[
              { key: 'date', label: 'Data planeada', render: (r: any) => <span className={`text-xs ${r.overdue ? 'text-red-700 font-semibold' : ''}`}>{r.plannedDate}</span>, sortable: true, sortValue: (r: any) => r.plannedDate },
              { key: 'title', label: 'Avaliação', render: (r: any) => <div><p className="text-xs font-semibold">{r.title}</p><p className="text-[11px] text-slate-500">{r.code} · {r.testType}{r.process ? ` · ${r.process}` : ''}</p></div> },
              { key: 'prio', label: 'Prioridade', render: (r: any) => <Pill tone={r.priority === 'Alta' ? 'red' : r.priority === 'Média' ? 'amber' : 'slate'}>{r.priority}</Pill> },
              { key: 'owner', label: 'Responsável', render: (r: any) => <span className="text-xs">{r.ownerName || '—'}</span> },
              { key: 'ctl', label: 'Estado do controlo', render: (r: any) => (r.controlStatus ? <Pill tone={complianceTone(r.controlStatus)}>{r.controlStatus}</Pill> : '—') },
              { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={r.status === 'Concluída' ? 'emerald' : r.overdue ? 'red' : r.status === 'Adiada' ? 'amber' : 'slate'}>{r.overdue ? 'Em atraso' : r.status}</Pill> },
            ]}
          />
        </div>
      )}
      {tab === 'settings' && <MethodologySettings user={user} lookups={lookups} onNotify={onNotify} />}
      {item && (
        <SideDrawer open onClose={() => setItem(null)} eyebrow={item.code} title={item.title}>
          <div className="grid grid-cols-2 gap-3">
            <label><span className={labelCls}>Data planeada</span><input type="date" value={item.plannedDate} onChange={(e) => setItem({ ...item, plannedDate: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Responsável</span><input value={item.ownerName} onChange={(e) => setItem({ ...item, ownerName: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Estado</span><select value={item.status} onChange={(e) => setItem({ ...item, status: e.target.value })} className={inputCls}>{['Planeada', 'Em curso', 'Adiada', 'Cancelada'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>Notas {['Adiada', 'Cancelada'].includes(item.status) ? '(justificação obrigatória)' : ''}</span><textarea rows={3} value={item.notes} onChange={(e) => setItem({ ...item, notes: e.target.value })} className={inputCls} /></label>
          </div>
          <Btn onClick={savePlan}>Guardar</Btn>
        </SideDrawer>
      )}
    </Frame>
  );
};

const MethodologySettings: React.FC<{ user: AuthUser; lookups?: LookupsData; onNotify: NotifyFn }> = ({ user, lookups, onNotify }) => {
  const { data: m, reload } = useApi<any>('/api/grc/methodology', onNotify, null);
  const { data: matrix, reload: reloadMatrix } = useApi<any[]>('/api/grc/authority-matrix', onNotify, []);
  const [edit, setEdit] = useState<any | null>(null);
  const [rows, setRows] = useState<any[] | null>(null);
  const admin = can(user, 'risk-compliance', 'admin');
  const roleName = (c: string) => lookups?.roles.find((r) => r.code === c)?.name || c;
  const save = async () => {
    const body = { sampling: { Alta: Number(edit.sampling.Alta), Média: Number(edit.sampling['Média']), Baixa: Number(edit.sampling.Baixa), minimum: Number(edit.sampling.minimum) }, thresholds: { compliant: Number(edit.thresholds.compliant), review: Number(edit.thresholds.review) }, likelihoodCriteria: edit.likelihoodCriteria, impactCriteria: edit.impactCriteria, maturityLevels: edit.maturityLevels };
    if (await send(onNotify, '/api/grc/methodology', 'PATCH', body, 'Metodologia actualizada')) {
      setEdit(null);
      reload();
    }
  };
  const saveMatrix = async () => {
    if (await send(onNotify, '/api/grc/authority-matrix', 'PUT', { rows: rows!.map((r) => ({ decisionType: r.decisionType, minScore: Number(r.minScore), maxScore: Number(r.maxScore), authority: r.authority, roleCodes: r.roleCodesJson })) }, 'Alçadas actualizadas')) {
      setRows(null);
      reloadMatrix();
    }
  };
  if (!m) return <p className="text-xs text-slate-500">A carregar…</p>;
  const v = edit || m;
  const list = (key: 'likelihoodCriteria' | 'impactCriteria' | 'maturityLevels', prefix: string) => (
    <ol className="space-y-1.5">
      {v[key].map((txt: string, i: number) => (
        <li key={i} className="flex gap-2 text-xs">
          <span className="font-bold text-slate-500 w-6 shrink-0">{prefix}{i + 1}</span>
          {edit ? <input value={txt} onChange={(e) => setEdit({ ...edit, [key]: edit[key].map((x: string, j: number) => (j === i ? e.target.value : x)) })} className={inputCls} /> : <span>{txt}</span>}
        </li>
      ))}
    </ol>
  );
  return (
    <div className="space-y-4">
      <Panel title="Amostragem e limiares de conformidade" icon={<Scale className="w-4 h-4 text-amber-600" />} actions={admin && !edit && <Btn variant="ghost" onClick={() => setEdit(JSON.parse(JSON.stringify(m)))}>Editar</Btn>}>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(['Alta', 'Média', 'Baixa'] as const).map((k) => (
            <Field key={k} label={`Amostra · criticidade ${k.toLowerCase()}`}>{edit ? <input type="number" min={1} max={100} value={edit.sampling[k]} onChange={(e) => setEdit({ ...edit, sampling: { ...edit.sampling, [k]: e.target.value } })} className={inputCls} /> : `${m.sampling[k]}% da população`}</Field>
          ))}
          <Field label="Amostra mínima">{edit ? <input type="number" min={1} value={edit.sampling.minimum} onChange={(e) => setEdit({ ...edit, sampling: { ...edit.sampling, minimum: e.target.value } })} className={inputCls} /> : `${m.sampling.minimum} item(ns)`}</Field>
          <Field label="Conforme a partir de">{edit ? <input type="number" min={1} max={100} value={edit.thresholds.compliant} onChange={(e) => setEdit({ ...edit, thresholds: { ...edit.thresholds, compliant: e.target.value } })} className={inputCls} /> : `${m.thresholds.compliant}%`}</Field>
          <Field label="Em avaliação a partir de">{edit ? <input type="number" min={1} max={100} value={edit.thresholds.review} onChange={(e) => setEdit({ ...edit, thresholds: { ...edit.thresholds, review: e.target.value } })} className={inputCls} /> : `${m.thresholds.review}% (abaixo: Não conforme)`}</Field>
        </div>
      </Panel>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Critérios de probabilidade">{list('likelihoodCriteria', 'P')}</Panel>
        <Panel title="Critérios de impacto">{list('impactCriteria', 'I')}</Panel>
      </div>
      <Panel title="Níveis de maturidade dos controlos">{list('maturityLevels', 'N')}</Panel>
      {edit && (
        <div className="flex gap-2"><Btn onClick={save}>Guardar metodologia</Btn><Btn variant="ghost" onClick={() => setEdit(null)}>Cancelar</Btn></div>
      )}
      <Panel title="Matriz de alçadas" icon={<ShieldAlert className="w-4 h-4 text-amber-600" />} actions={admin && !rows && <Btn variant="ghost" onClick={() => setRows(matrix.map((r) => ({ ...r })))}>Editar</Btn>}>
        <p className="text-[11px] text-slate-500 mb-2">Quem decide, pela pontuação do risco (o maior entre o actual e o proposto). Sem perfis indicados, decide quem tem poder de aprovação no módulo. O super administrador decide sempre; quem propôs nunca aprova.</p>
        {!rows ? (
          <MiniTable
            rows={matrix}
            empty="Sem alçadas definidas: decide quem tem poder de aprovação."
            cols={[
              { label: 'Decisão', render: (r: any) => r.decisionType },
              { label: 'Pontuação', render: (r: any) => `${r.minScore} a ${r.maxScore}` },
              { label: 'Alçada', render: (r: any) => <span className="font-semibold">{r.authority}</span> },
              { label: 'Perfis', render: (r: any) => (r.roleCodesJson.length ? r.roleCodesJson.map(roleName).join(', ') : 'Com poder de aprovação') },
            ]}
          />
        ) : (
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end border-b border-slate-100 pb-2">
                <label className="col-span-2"><span className={labelCls}>Decisão</span><select value={r.decisionType} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, decisionType: e.target.value } : x)))} className={inputCls}>{['Reclassificação de risco', 'Aceitação de risco', 'Encerramento de constatação'].map((x) => <option key={x}>{x}</option>)}</select></label>
                <label><span className={labelCls}>De</span><input type="number" min={1} max={25} value={r.minScore} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, minScore: e.target.value } : x)))} className={inputCls} /></label>
                <label><span className={labelCls}>Até</span><input type="number" min={1} max={25} value={r.maxScore} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, maxScore: e.target.value } : x)))} className={inputCls} /></label>
                <label className="col-span-2"><span className={labelCls}>Alçada</span><input value={r.authority} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, authority: e.target.value } : x)))} className={inputCls} /></label>
                <div className="col-span-2 sm:col-span-5 flex flex-wrap gap-2">
                  {(lookups?.roles || []).map((ro) => (
                    <label key={ro.code} className="inline-flex items-center gap-1 text-[11px]">
                      <input type="checkbox" checked={r.roleCodesJson.includes(ro.code)} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, roleCodesJson: e.target.checked ? [...x.roleCodesJson, ro.code] : x.roleCodesJson.filter((c: string) => c !== ro.code) } : x)))} />
                      {ro.name}
                    </label>
                  ))}
                </div>
                <Btn variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remover</Btn>
              </div>
            ))}
            <div className="flex gap-2">
              <Btn variant="ghost" onClick={() => setRows([...rows, { decisionType: 'Reclassificação de risco', minScore: 1, maxScore: 25, authority: '', roleCodesJson: [] }])}>Adicionar linha</Btn>
              <Btn onClick={saveMatrix}>Guardar alçadas</Btn>
              <Btn variant="ghost" onClick={() => setRows(null)}>Cancelar</Btn>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};

// ===========================================================================
// Findings & 5W2H action plans
// ===========================================================================
export const FindingsSection: React.FC<{ user: AuthUser; risks: any[]; lookups?: LookupsData; onNotify: NotifyFn; sections: Sections }> = ({ user, risks, lookups, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/grc/findings', onNotify, []);
  const { data: acts, reload: reloadActs } = useApi<any[]>('/api/grc/actions', onNotify, []);
  const { data: ctls } = useApi<any[]>('/api/controls', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [f, setF] = useState({ title: '', description: '', classification: 'Não conformidade', severity: '', process: '', controlId: '', riskId: '', source: 'Auditoria interna', rootCause: '', recommendation: '', ownerName: '', identifiedAt: today() });
  const open = rows.filter((r) => r.status !== 'Encerrada');
  const overdueActs = acts.filter((a) => a.overdue);
  const refresh = () => {
    reload();
    reloadActs();
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await send<any>(onNotify, '/api/grc/findings', 'POST', { ...f, severity: f.severity || undefined, controlId: f.controlId || null, riskId: f.riskId || null }, 'Constatação registada');
    if (r) {
      setCreating(false);
      refresh();
      setSelected(r.id);
    }
  };
  return (
    <Frame
      sections={sections}
      description="Constatações das avaliações e auditorias, com classificação, recomendação, plano de acção 5W2H, validação independente e teste de follow-up."
      alerts={[
        ...(overdueActs.length ? [{ label: `${overdueActs.length} plano(s) de acção em atraso`, severity: 'critical' }] : []),
        ...(open.some((r) => r.recurrenceOfId) ? [{ label: `${open.filter((r) => r.recurrenceOfId).length} reincidência(s) em aberto`, severity: 'warning' }] : []),
      ]}
      kpis={[
        { label: 'Em aberto', value: open.length, tone: open.length ? 'amber' : 'default' },
        { label: 'Não conformidades abertas', value: open.filter((r) => r.classification === 'Não conformidade').length, tone: 'red' },
        { label: 'Em validação', value: rows.filter((r) => r.status === 'Em validação').length, tone: 'indigo' },
        { label: 'Encerradas', value: rows.filter((r) => r.status === 'Encerrada').length, tone: 'emerald' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records', 'history']}
      labels={{ records: 'Constatações', history: 'Planos de acção' }}
      canCreate={can(user, 'risk-compliance', 'create')}
      createLabel="Nova constatação"
      onCreate={() => setCreating(true)}
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Por classificação" empty={!rows.length}><DonutChartBlock data={countBy(rows, 'classification')} /></ChartCard>
          <ChartCard title="Por estado" empty={!rows.length}><DonutChartBlock data={countBy(rows, 'status')} /></ChartCard>
          <ChartCard title="Por origem" empty={!rows.length}><DonutChartBlock data={countBy(rows, 'source')} semantic={false} /></ChartCard>
          <ChartCard title="Abertas por processo" className="lg:col-span-2" empty={!open.length}><BarChartBlock data={countBy(open, (r: any) => r.process || 'Sem processo')} horizontal /></ChartCard>
          <ChartCard title="Planos de acção" empty={!acts.length}><DonutChartBlock data={countBy(acts, 'status')} /></ChartCard>
        </OverviewGrid>
      )}
      {tab === 'records' && (
        <DataTable
          rows={rows}
          loading={loading}
          searchPlaceholder="Pesquisar constatação, controlo ou processo"
          searchFilter={(r: any, q) => `${r.code} ${r.title} ${r.process} ${r.control?.code || ''} ${r.ownerName}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: ['Aberta', 'Em tratamento', 'Em validação', 'Encerrada'], getValue: (r: any) => r.status }}
          onRowClick={(r: any) => setSelected(r.id)}
          emptyTitle="Sem constatações"
          emptyDescription="As constatações abrem automaticamente quando um teste de controlo fica abaixo do limiar."
          columns={[
            { key: 'title', label: 'Constatação', render: (r: any) => <div><p className="text-xs font-semibold">{r.title}</p><p className="text-[11px] text-slate-500">{r.code} · {r.source}{r.control ? ` · ${r.control.code}` : ''}</p></div> },
            { key: 'cls', label: 'Classificação', render: (r: any) => <div className="space-y-1"><Pill tone={classTone(r.classification)}>{r.classification}</Pill>{r.recurrenceOfId && <p className="text-[11px] text-red-700 font-semibold">Reincidência ×{r.recurrenceCount}</p>}</div> },
            { key: 'proc', label: 'Processo', render: (r: any) => <span className="text-xs">{r.process || '—'}</span> },
            { key: 'act', label: 'Planos', render: (r: any) => <span className={`text-xs ${r.actions.overdue ? 'text-red-700 font-semibold' : ''}`}>{r.actions.done}/{r.actions.total}{r.actions.overdue ? ` · ${r.actions.overdue} em atraso` : ''}</span> },
            { key: 'age', label: 'Identificada', render: (r: any) => <span className="text-xs">{r.identifiedAt}{r.status !== 'Encerrada' && <span className="block text-[11px] text-slate-500">{r.ageDays} dias</span>}</span>, sortable: true, sortValue: (r: any) => r.identifiedAt },
            { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={findingTone(r.status)}>{r.status}</Pill> },
          ]}
        />
      )}
      {tab === 'history' && (
        <DataTable
          rows={acts}
          loading={loading}
          searchPlaceholder="Pesquisar acção, responsável ou constatação"
          searchFilter={(r: any, q) => `${r.code} ${r.what} ${r.ownerName} ${r.findingCode}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: ['Pendente', 'Em execução', 'Em validação', 'Concluído', 'Cancelado'], getValue: (r: any) => r.status }}
          onRowClick={(r: any) => setSelected(r.findingId)}
          emptyTitle="Sem planos de acção"
          columns={[
            { key: 'what', label: 'O quê', render: (r: any) => <div><p className="text-xs font-semibold">{r.what}</p><p className="text-[11px] text-slate-500">{r.code} · {r.findingCode}</p></div> },
            { key: 'who', label: 'Quem', render: (r: any) => <span className="text-xs">{r.ownerName}</span> },
            { key: 'when', label: 'Quando', render: (r: any) => <span className={`text-xs ${r.overdue ? 'text-red-700 font-semibold' : ''}`}>{r.dueDate}</span>, sortable: true, sortValue: (r: any) => r.dueDate },
            { key: 'prog', label: 'Progresso', render: (r: any) => <div className="w-24"><Meter pct={r.progress} tone="slate" /><span className="text-[11px]">{r.progress}%</span></div> },
            { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={r.overdue ? 'red' : actionTone(r.status)}>{r.overdue ? 'Em atraso' : r.status}</Pill> },
          ]}
        />
      )}
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Monitorização" title="Nova constatação" width="xl">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Constatação *</span><input required minLength={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Descrição / evidência observada</span><textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Classificação</span><select value={f.classification} onChange={(e) => setF({ ...f, classification: e.target.value })} className={inputCls}>{CLASSIFICATIONS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Origem</span><select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} className={inputCls}>{SOURCES.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Severidade</span><select value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })} className={inputCls}><option value="">Automática</option>{['Alta', 'Média', 'Baixa'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Identificada em</span><input type="date" value={f.identifiedAt} onChange={(e) => setF({ ...f, identifiedAt: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Controlo</span><select value={f.controlId} onChange={(e) => { const c = ctls.find((x) => String(x.id) === e.target.value); setF({ ...f, controlId: e.target.value, process: f.process || c?.process || '' }); }} className={inputCls}><option value="">—</option>{ctls.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select></label>
            <label><span className={labelCls}>Risco</span><select value={f.riskId} onChange={(e) => setF({ ...f, riskId: e.target.value })} className={inputCls}><option value="">—</option>{risks.map((r) => <option key={r.id} value={r.id}>{r.riskCode} · {r.title}</option>)}</select></label>
            <label><span className={labelCls}>Processo</span><input value={f.process} onChange={(e) => setF({ ...f, process: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Responsável</span><input list="grc-users" value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Causa raiz</span><textarea rows={2} value={f.rootCause} onChange={(e) => setF({ ...f, rootCause: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Recomendação</span><textarea rows={2} value={f.recommendation} onChange={(e) => setF({ ...f, recommendation: e.target.value })} className={inputCls} /></label>
            <datalist id="grc-users">{(lookups?.users || []).map((u) => <option key={u.id} value={u.fullName} />)}</datalist>
            <div className="col-span-2"><Btn type="submit">Registar constatação</Btn></div>
          </form>
        </SideDrawer>
      )}
      {selected && <FindingDetail id={selected} user={user} lookups={lookups} onNotify={onNotify} onClose={() => setSelected(null)} onChanged={refresh} />}
    </Frame>
  );
};

const FindingDetail: React.FC<{ id: number; user: AuthUser; lookups?: LookupsData; onNotify: NotifyFn; onClose: () => void; onChanged: () => void }> = ({ id, user, lookups, onNotify, onClose, onChanged }) => {
  const { data, reload } = useApi<any>(`/api/grc/findings/${id}`, onNotify, null);
  const [a, setA] = useState({ what: '', why: '', where: '', ownerId: '', ownerName: '', dueDate: '', how: '', cost: '' });
  const [adding, setAdding] = useState(false);
  const [closeNotes, setCloseNotes] = useState('');
  const [busy, setBusy] = useState<Record<number, { evidenceRef?: string; notes?: string; progress?: number }>>({});
  const canEdit = can(user, 'risk-compliance', 'edit');
  const f = data?.finding;
  const refresh = () => {
    reload();
    onChanged();
  };
  const addAction = async () => {
    const owner = lookups?.users.find((u) => String(u.id) === a.ownerId);
    const r = await send(onNotify, `/api/grc/findings/${id}/actions`, 'POST', { ...a, ownerId: a.ownerId || null, ownerName: owner?.fullName || a.ownerName, cost: a.cost || null }, 'Plano de acção registado');
    if (r) {
      setAdding(false);
      setA({ what: '', why: '', where: '', ownerId: '', ownerName: '', dueDate: '', how: '', cost: '' });
      refresh();
    }
  };
  const act = async (path: string, body: unknown, ok: string) => {
    if (await send(onNotify, path, path.endsWith('/submit') || path.endsWith('/validate') ? 'POST' : 'PATCH', body, ok)) refresh();
  };
  const close = async () => {
    if (await send(onNotify, `/api/grc/findings/${id}/close`, 'POST', { notes: closeNotes }, 'Constatação encerrada')) refresh();
  };
  const st = (aid: number) => busy[aid] || {};
  const setSt = (aid: number, v: object) => setBusy({ ...busy, [aid]: { ...st(aid), ...v } });
  return (
    <SideDrawer open onClose={onClose} eyebrow={f ? `${f.code} · ${f.source}` : 'A carregar…'} title={f?.title || 'Constatação'} subtitle={f && <span className="inline-flex gap-1.5 flex-wrap"><Pill tone={classTone(f.classification)}>{f.classification}</Pill><Pill tone={findingTone(f.status)}>{f.status}</Pill>{f.recurrenceOfId && <Pill tone="red">Reincidência ×{f.recurrenceCount}</Pill>}</span>} width="xl">
      {!f ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Field label="Severidade">{f.severity}</Field>
            <Field label="Processo">{f.process}</Field>
            <Field label="Responsável">{f.ownerName}</Field>
            <Field label="Controlo">{data.control ? `${data.control.code} · ${data.control.name}` : ''}</Field>
            <Field label="Risco">{data.risk ? `${data.risk.riskCode} · ${data.risk.title}` : ''}</Field>
            <Field label="Identificada">{f.identifiedAt}{f.closedAt ? ` · encerrada ${f.closedAt}` : ''}</Field>
          </div>
          {f.description && <Field label="Descrição"><span className="whitespace-pre-line">{f.description}</span></Field>}
          {f.rootCause && <Field label="Causa raiz">{f.rootCause}</Field>}
          {f.recommendation && <Field label="Recomendação">{f.recommendation}</Field>}

          <Panel title={`Plano de acção 5W2H (${data.actions.length})`} icon={<ClipboardList className="w-4 h-4 text-amber-600" />} actions={canEdit && f.status !== 'Encerrada' && !adding && <Btn variant="ghost" onClick={() => setAdding(true)}>Nova acção</Btn>}>
            {data.actions.length === 0 && !adding && <p className="text-xs text-slate-500">Ainda não há plano de acção.</p>}
            <div className="space-y-3">
              {data.actions.map((x: any) => {
                const owner = x.ownerId ? x.ownerId === user.id : x.ownerName === user.fullName;
                const mayRun = (canEdit || owner) && ['Pendente', 'Em execução'].includes(x.status);
                return (
                  <div key={x.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div><p className="text-xs font-semibold">{x.what}</p><p className="text-[11px] text-slate-500">{x.code}</p></div>
                      <Pill tone={x.overdue ? 'red' : actionTone(x.status)}>{x.overdue ? 'Em atraso' : x.status}</Pill>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <Field label="Porquê">{x.why}</Field>
                      <Field label="Onde">{x.where}</Field>
                      <Field label="Quem">{x.ownerName}</Field>
                      <Field label="Quando">{x.dueDate}</Field>
                      <Field label="Como" className="col-span-2 sm:col-span-3">{x.how}</Field>
                      <Field label="Quanto">{x.cost ? kz(x.cost) : ''}</Field>
                    </div>
                    <div className="w-full"><Meter pct={x.progress} tone="slate" /></div>
                    {x.evidenceRef && <p className="text-[11px]"><span className="font-semibold">Evidência:</span> {x.evidenceRef}</p>}
                    {x.validationNotes && <p className="text-[11px]"><span className="font-semibold">Validação ({x.validatedAt}):</span> {x.validationNotes}</p>}
                    {mayRun && (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end pt-2 border-t border-slate-100">
                        <label><span className={labelCls}>Progresso</span><input type="number" min={0} max={100} value={st(x.id).progress ?? x.progress} onChange={(e) => setSt(x.id, { progress: Number(e.target.value) })} className={inputCls} /></label>
                        <Btn variant="ghost" onClick={() => act(`/api/grc/actions/${x.id}`, { progress: st(x.id).progress ?? x.progress }, 'Progresso registado')}>Guardar progresso</Btn>
                        <label><span className={labelCls}>Evidência de conclusão</span><input value={st(x.id).evidenceRef || ''} onChange={(e) => setSt(x.id, { evidenceRef: e.target.value })} className={inputCls} placeholder="Documento, relatório, ticket" /></label>
                        <Btn onClick={() => act(`/api/grc/actions/${x.id}/submit`, { evidenceRef: st(x.id).evidenceRef || '' }, 'Enviado para validação')} disabled={(st(x.id).evidenceRef || '').trim().length < 3}>Concluir e enviar</Btn>
                      </div>
                    )}
                    {x.status === 'Em validação' && canEdit && (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end pt-2 border-t border-slate-100">
                        <label className="sm:col-span-2"><span className={labelCls}>Validação da eficácia</span><input value={st(x.id).notes || ''} onChange={(e) => setSt(x.id, { notes: e.target.value })} className={inputCls} placeholder="O que foi verificado" /></label>
                        <Btn variant="success" disabled={(st(x.id).notes || '').trim().length < 5} onClick={() => act(`/api/grc/actions/${x.id}/validate`, { effective: true, notes: st(x.id).notes }, 'Plano validado')}>Eficaz</Btn>
                        <Btn variant="danger" disabled={(st(x.id).notes || '').trim().length < 5} onClick={() => act(`/api/grc/actions/${x.id}/validate`, { effective: false, notes: st(x.id).notes }, 'Plano devolvido')}>Ineficaz</Btn>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {adding && (
              <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
                <label className="col-span-2"><span className={labelCls}>O quê (acção) *</span><input value={a.what} onChange={(e) => setA({ ...a, what: e.target.value })} className={inputCls} /></label>
                <label className="col-span-2"><span className={labelCls}>Porquê</span><input value={a.why} onChange={(e) => setA({ ...a, why: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Onde</span><input value={a.where} onChange={(e) => setA({ ...a, where: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Quem *</span><select value={a.ownerId} onChange={(e) => setA({ ...a, ownerId: e.target.value })} className={inputCls}><option value="">Seleccione</option>{(lookups?.users || []).filter((u) => u.status === 'Activo').map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}</select></label>
                <label><span className={labelCls}>Quando *</span><input type="date" value={a.dueDate} onChange={(e) => setA({ ...a, dueDate: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Quanto (AOA)</span><input inputMode="decimal" value={a.cost} onChange={(e) => setA({ ...a, cost: e.target.value })} className={inputCls} /></label>
                <label className="col-span-2"><span className={labelCls}>Como</span><textarea rows={2} value={a.how} onChange={(e) => setA({ ...a, how: e.target.value })} className={inputCls} /></label>
                <div className="col-span-2 flex gap-2"><Btn onClick={addAction} disabled={!a.what.trim() || !a.ownerId || !a.dueDate}>Registar acção</Btn><Btn variant="ghost" onClick={() => setAdding(false)}>Cancelar</Btn></div>
              </div>
            )}
          </Panel>

          {data.control && (
            <Panel title="Testes de follow-up" icon={<CheckCircle2 className="w-4 h-4 text-amber-600" />}>
              <MiniTable
                rows={data.followUps}
                empty="Ainda não foi retestado. Registe um teste no controlo indicando esta constatação."
                cols={[
                  { label: 'Data', render: (t: any) => t.testDate },
                  { label: 'Tipo', render: (t: any) => t.testType },
                  { label: 'Efectividade', render: (t: any) => (t.effectivenessPct != null ? `${t.effectivenessPct}%` : '—') },
                  { label: 'Estado', render: (t: any) => <Pill tone={complianceTone(t.complianceStatus)}>{t.complianceStatus || t.result}</Pill> },
                  { label: 'Testado por', render: (t: any) => t.testerName },
                ]}
              />
            </Panel>
          )}
          {data.history.length > 0 && (
            <Panel title="Histórico do controlo" icon={<History className="w-4 h-4 text-amber-600" />}>
              <MiniTable rows={data.history} empty="" cols={[{ label: 'Constatação', render: (h: any) => <span>{h.code} · {h.title}</span> }, { label: 'Classificação', render: (h: any) => <Pill tone={classTone(h.classification)}>{h.classification}</Pill> }, { label: 'Data', render: (h: any) => h.identifiedAt }, { label: 'Estado', render: (h: any) => h.status }]} />
            </Panel>
          )}
          {data.reclassifications.length > 0 && (
            <Panel title="Reclassificação do risco" icon={<GitPullRequestArrow className="w-4 h-4 text-amber-600" />}>
              <ul className="text-xs space-y-1">{data.reclassifications.map((r: any) => <li key={r.id}>{r.code} · {r.trigger} · <Pill tone={rclTone(r.status)}>{r.status}</Pill></li>)}</ul>
            </Panel>
          )}
          {canEdit && f.status !== 'Encerrada' && (
            <Panel title="Encerrar constatação">
              <p className="text-[11px] text-slate-500 mb-2">Exige os planos de acção concluídos e validados e, quando há controlo, um teste de follow-up Conforme posterior à constatação.</p>
              <textarea rows={2} value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} className={inputCls} placeholder="Conclusão da validação" />
              <Btn className="mt-2" onClick={close} disabled={closeNotes.trim().length < 5}>Encerrar</Btn>
            </Panel>
          )}
          {f.closureNotes && <Field label="Conclusão">{f.closureNotes}</Field>}
        </>
      )}
    </SideDrawer>
  );
};

// ===========================================================================
// Risk reclassification
// ===========================================================================
const Steps: React.FC<{ status: string }> = ({ status }) => {
  const order = ['Por analisar', 'Proposta', 'Validada tecnicamente', 'Aprovada'];
  const idx = status === 'Rejeitada' ? 3 : order.indexOf(status);
  const labels = ['Gatilho', 'Proposta', 'Validação técnica', status === 'Rejeitada' ? 'Rejeitada' : 'Aprovação'];
  return (
    <ol className="flex gap-1 text-[11px]">
      {labels.map((l, i) => (
        <li key={l} className={`flex-1 rounded-lg px-2 py-1.5 text-center font-semibold ${i < idx || (i === idx && ['Aprovada', 'Rejeitada'].includes(status)) ? (status === 'Rejeitada' && i === 3 ? 'bg-slate-300 text-slate-700' : 'bg-emerald-100 text-emerald-800') : i === idx ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>{l}</li>
      ))}
    </ol>
  );
};

export const ReclassificationSection: React.FC<{ user: AuthUser; risks: any[]; onNotify: NotifyFn; sections: Sections }> = ({ user, risks, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/grc/reclassifications', onNotify, []);
  const { data: m } = useApi<any>('/api/grc/methodology', onNotify, null);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [sel, setSel] = useState<any | null>(null);
  const [n, setN] = useState({ riskId: '', trigger: 'Revisão periódica', triggerDetail: '', proposedLikelihood: '', proposedImpact: '', justification: '' });
  const [p, setP] = useState({ l: '3', i: '3', justification: '', notes: '' });
  const pending = rows.filter((r) => ['Por analisar', 'Proposta', 'Validada tecnicamente'].includes(r.status));
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: any = { riskId: n.riskId, trigger: n.trigger, triggerDetail: n.triggerDetail };
    if (n.proposedLikelihood && n.proposedImpact) Object.assign(body, { proposedLikelihood: Number(n.proposedLikelihood), proposedImpact: Number(n.proposedImpact), justification: n.justification });
    if (await send(onNotify, '/api/grc/reclassifications', 'POST', body, 'Reclassificação aberta')) {
      setCreating(false);
      reload();
    }
  };
  const open = (r: any) => {
    setSel(r);
    setP({ l: String(r.proposedLikelihood || r.currentLikelihood), i: String(r.proposedImpact || r.currentImpact), justification: r.justification || '', notes: '' });
  };
  const step = async (path: string, body: unknown, ok: string) => {
    const r = await send<any>(onNotify, `/api/grc/reclassifications/${sel.id}/${path}`, 'POST', body, ok);
    if (r) {
      setSel(r);
      setP({ ...p, notes: '' });
      reload();
    }
  };
  const score = Number(p.l) * Number(p.i);
  const crit = (arr: string[] | undefined, v: string) => arr?.[Number(v) - 1] || '';
  return (
    <Frame
      sections={sections}
      description="Reavaliação do risco quando há novas constatações, reincidência, mudança na eficácia dos controlos, nos processos, na regulação ou na exposição. Proposta fundamentada, validação técnica e decisão pela alçada, com histórico."
      alerts={pending.length ? [{ label: `${pending.length} reclassificação(ões) por decidir`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Por analisar', value: rows.filter((r) => r.status === 'Por analisar').length, tone: 'red' },
        { label: 'Em validação ou decisão', value: rows.filter((r) => ['Proposta', 'Validada tecnicamente'].includes(r.status)).length, tone: 'amber' },
        { label: 'Aprovadas', value: rows.filter((r) => r.status === 'Aprovada').length, tone: 'emerald' },
        { label: 'Elevações aprovadas', value: rows.filter((r) => r.status === 'Aprovada' && r.direction === 'Elevar').length },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records']}
      labels={{ records: 'Reclassificações' }}
      canCreate={can(user, 'risk-compliance', 'create')}
      createLabel="Nova reclassificação"
      onCreate={() => setCreating(true)}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Por gatilho" empty={!rows.length}><DonutChartBlock data={countBy(rows, 'trigger')} semantic={false} /></ChartCard>
          <ChartCard title="Por estado" empty={!rows.length}><DonutChartBlock data={countBy(rows, 'status')} semantic={false} /></ChartCard>
          <ChartCard title="Decisões" empty={!rows.some((r) => r.direction)}><DonutChartBlock data={countBy(rows.filter((r) => r.direction), 'direction')} semantic={false} /></ChartCard>
        </OverviewGrid>
      ) : (
        <DataTable
          rows={rows}
          loading={loading}
          searchPlaceholder="Pesquisar risco, gatilho ou código"
          searchFilter={(r: any, q) => `${r.code} ${r.risk?.code} ${r.risk?.title} ${r.trigger}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: ['Por analisar', 'Proposta', 'Validada tecnicamente', 'Aprovada', 'Rejeitada'], getValue: (r: any) => r.status }}
          onRowClick={open}
          emptyTitle="Sem reclassificações"
          columns={[
            { key: 'risk', label: 'Risco', render: (r: any) => <div><p className="text-xs font-semibold">{r.risk?.title}</p><p className="text-[11px] text-slate-500">{r.code} · {r.risk?.code}{r.risk?.process ? ` · ${r.risk.process}` : ''}</p></div> },
            { key: 'trig', label: 'Gatilho', render: (r: any) => <div><p className="text-xs">{r.trigger}</p>{r.automatic && <p className="text-[11px] text-slate-500">automático</p>}</div> },
            { key: 'cur', label: 'Actual', render: (r: any) => <Pill tone={levelTone(r.currentLevel)}>{r.currentScore} · {r.currentLevel}</Pill> },
            { key: 'prop', label: 'Proposto', render: (r: any) => (r.proposedScore ? <span className="inline-flex items-center gap-1"><Pill tone={levelTone(r.proposedLevel)}>{r.proposedScore} · {r.proposedLevel}</Pill><span className="text-[11px] text-slate-500">{r.direction}</span></span> : '—') },
            { key: 'auth', label: 'Alçada', render: (r: any) => <span className="text-xs">{r.requiredAuthority || '—'}</span> },
            { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={rclTone(r.status)}>{r.status}</Pill> },
          ]}
        />
      )}
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Reclassificação" title="Nova reclassificação">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Risco *</span><select required value={n.riskId} onChange={(e) => setN({ ...n, riskId: e.target.value })} className={inputCls}><option value="">Seleccione</option>{risks.map((r) => <option key={r.id} value={r.id}>{r.riskCode} · {r.title}</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>Gatilho</span><select value={n.trigger} onChange={(e) => setN({ ...n, trigger: e.target.value })} className={inputCls}>{TRIGGERS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>O que mudou *</span><textarea required minLength={3} rows={2} value={n.triggerDetail} onChange={(e) => setN({ ...n, triggerDetail: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Probabilidade proposta</span><select value={n.proposedLikelihood} onChange={(e) => setN({ ...n, proposedLikelihood: e.target.value })} className={inputCls}><option value="">Propor depois</option>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Impacto proposto</span><select value={n.proposedImpact} onChange={(e) => setN({ ...n, proposedImpact: e.target.value })} className={inputCls}><option value="">Propor depois</option>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select></label>
            {n.proposedLikelihood && n.proposedImpact && <label className="col-span-2"><span className={labelCls}>Justificação *</span><textarea rows={2} value={n.justification} onChange={(e) => setN({ ...n, justification: e.target.value })} className={inputCls} /></label>}
            <div className="col-span-2"><Btn type="submit">Abrir reclassificação</Btn></div>
          </form>
        </SideDrawer>
      )}
      {sel && (
        <SideDrawer open onClose={() => setSel(null)} eyebrow={`${sel.code} · ${sel.risk?.code}`} title={sel.risk?.title || 'Reclassificação'} subtitle={<Pill tone={rclTone(sel.status)}>{sel.status}</Pill>} width="xl">
          <Steps status={sel.status} />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Field label="Gatilho">{sel.trigger}{sel.automatic ? ' (automático)' : ''}</Field>
            <Field label="Classificação actual">{sel.currentLikelihood} × {sel.currentImpact} = {sel.currentScore} ({sel.currentLevel})</Field>
            <Field label="Proposta">{sel.proposedScore ? `${sel.proposedLikelihood} × ${sel.proposedImpact} = ${sel.proposedScore} (${sel.proposedLevel}) · ${sel.direction}` : ''}</Field>
            <Field label="Alçada">{sel.requiredAuthority}</Field>
            <Field label="Proposto por">{sel.proposedByName}</Field>
            <Field label="Responsável do risco">{sel.risk?.ownerName}</Field>
          </div>
          <Field label="O que mudou">{sel.triggerDetail}</Field>
          {sel.justification && <Field label="Justificação">{sel.justification}</Field>}
          {sel.reviewerName && <Field label={`Validação técnica · ${sel.reviewerName}`}>{sel.reviewNotes}</Field>}
          {sel.approverName && <Field label={`Decisão · ${sel.approverName}`}>{sel.decisionNotes}</Field>}

          {['Por analisar', 'Proposta'].includes(sel.status) && can(user, 'risk-compliance', 'edit') && (
            <Panel title={sel.status === 'Proposta' ? 'Rever a proposta' : 'Propor nova classificação'}>
              <div className="grid grid-cols-2 gap-3">
                <label><span className={labelCls}>Probabilidade</span><select value={p.l} onChange={(e) => setP({ ...p, l: e.target.value })} className={inputCls}>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select><span className="block text-[11px] text-slate-500 mt-1">{crit(m?.likelihoodCriteria, p.l)}</span></label>
                <label><span className={labelCls}>Impacto</span><select value={p.i} onChange={(e) => setP({ ...p, i: e.target.value })} className={inputCls}>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select><span className="block text-[11px] text-slate-500 mt-1">{crit(m?.impactCriteria, p.i)}</span></label>
              </div>
              <p className="text-sm font-bold mt-2">{score} · {score >= 20 ? 'Crítico' : score >= 12 ? 'Alto' : score >= 6 ? 'Médio' : 'Baixo'} <span className="text-xs font-normal text-slate-500">({score > sel.currentScore ? 'Elevar' : score < sel.currentScore ? 'Reduzir' : 'Manter'})</span></p>
              <textarea rows={2} value={p.justification} onChange={(e) => setP({ ...p, justification: e.target.value })} className={`${inputCls} mt-2`} placeholder="Fundamentação (constatações, eficácia dos controlos, exposição)" />
              <Btn className="mt-2" disabled={p.justification.trim().length < 10} onClick={() => step('propose', { proposedLikelihood: Number(p.l), proposedImpact: Number(p.i), justification: p.justification }, 'Proposta registada')}>Submeter proposta</Btn>
            </Panel>
          )}
          {sel.status === 'Proposta' && can(user, 'risk-compliance', 'edit') && sel.proposedById !== user.id && (
            <Panel title="Validação técnica">
              <textarea rows={2} value={p.notes} onChange={(e) => setP({ ...p, notes: e.target.value })} className={inputCls} placeholder="Parecer técnico" />
              <div className="mt-2 flex gap-2"><Btn variant="success" disabled={p.notes.trim().length < 5} onClick={() => step('review', { approve: true, notes: p.notes }, 'Validada tecnicamente')}>Validar</Btn><Btn variant="danger" disabled={p.notes.trim().length < 5} onClick={() => step('review', { approve: false, notes: p.notes }, 'Devolvida ao proponente')}>Devolver</Btn></div>
            </Panel>
          )}
          {sel.status === 'Validada tecnicamente' && sel.proposedById !== user.id && (
            <Panel title={`Decisão da alçada · ${sel.requiredAuthority}`}>
              <textarea rows={2} value={p.notes} onChange={(e) => setP({ ...p, notes: e.target.value })} className={inputCls} placeholder="Fundamentação da decisão" />
              <div className="mt-2 flex gap-2"><Btn variant="success" disabled={p.notes.trim().length < 5} onClick={() => step('decide', { approve: true, notes: p.notes }, 'Reclassificação aprovada')}>Aprovar</Btn><Btn variant="danger" disabled={p.notes.trim().length < 5} onClick={() => step('decide', { approve: false, notes: p.notes }, 'Reclassificação rejeitada')}>Rejeitar</Btn></div>
              <p className="text-[11px] text-slate-500 mt-2">Ao aprovar, o risco residual passa à classificação proposta.</p>
            </Panel>
          )}
        </SideDrawer>
      )}
    </Frame>
  );
};

// ===========================================================================
// KRIs
// ===========================================================================
export const KriSection: React.FC<{ user: AuthUser; risks: any[]; onNotify: NotifyFn; sections: Sections }> = ({ user, risks, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/grc/kris', onNotify, []);
  const { data: sources } = useApi<any[]>('/api/grc/kri-sources', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [sel, setSel] = useState<any | null>(null);
  const [val, setVal] = useState({ value: '', note: '' });
  const [f, setF] = useState({ name: '', description: '', riskId: '', unit: '%', direction: 'Maior é pior', warningThreshold: '', criticalThreshold: '', frequency: 'Mensal', source: 'manual', ownerName: '' });
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await send(onNotify, '/api/grc/kris', 'POST', { ...f, riskId: f.riskId || null }, 'KRI criado')) {
      setCreating(false);
      reload();
    }
  };
  const measure = async () => {
    if (await send(onNotify, `/api/grc/kris/${sel.id}/measurements`, 'POST', { value: val.value, note: val.note }, 'Medição registada')) {
      setVal({ value: '', note: '' });
      setSel(null);
      reload();
    }
  };
  const refresh = async () => {
    const r = await send<any>(onNotify, '/api/grc/kris/refresh', 'POST', {});
    if (r) {
      onNotify('success', `${r.updated} indicador(es) recalculado(s)`);
      reload();
    }
  };
  const crit = rows.filter((r) => r.level === 'Crítico');
  return (
    <Frame
      sections={sections}
      description="Indicadores-chave de risco com limiares de alerta e crítico. Os automáticos são calculados a partir dos dados da plataforma; os manuais recebem medições."
      alerts={crit.length ? [{ label: `${crit.length} KRI(s) em nível crítico`, severity: 'critical' }] : []}
      kpis={[
        { label: 'KRIs activos', value: rows.filter((r) => r.active).length, tone: 'indigo' },
        { label: 'Críticos', value: crit.length, tone: crit.length ? 'red' : 'default' },
        { label: 'Em alerta', value: rows.filter((r) => r.level === 'Alerta').length, tone: 'amber' },
        { label: 'Normais', value: rows.filter((r) => r.level === 'Normal').length, tone: 'emerald' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['records']}
      labels={{ records: 'Indicadores' }}
      canCreate={can(user, 'risk-compliance', 'create')}
      createLabel="Novo KRI"
      onCreate={() => setCreating(true)}
    >
      {can(user, 'risk-compliance', 'edit') && <div className="flex justify-end mb-2"><Btn variant="ghost" onClick={refresh}>Recalcular automáticos</Btn></div>}
      <DataTable
        rows={rows}
        loading={loading}
        searchPlaceholder="Pesquisar indicador"
        searchFilter={(r: any, q) => `${r.code} ${r.name} ${r.sourceLabel}`.toLowerCase().includes(q)}
        filterOptions={{ label: 'Nível', values: ['Normal', 'Alerta', 'Crítico', 'Sem medição'], getValue: (r: any) => r.level }}
        onRowClick={(r: any) => setSel(r)}
        emptyTitle="Sem indicadores"
        columns={[
          { key: 'name', label: 'Indicador', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500">{r.code} · {r.sourceLabel}{r.risk ? ` · ${r.risk.code}` : ''}</p></div> },
          { key: 'val', label: 'Valor', render: (r: any) => <span className="text-sm font-bold">{r.currentValue != null ? `${Number(r.currentValue)}${r.unit === '%' ? '%' : ''}` : '—'}</span> },
          { key: 'thr', label: 'Alerta / crítico', render: (r: any) => <span className="text-[11px]">{r.direction === 'Menor é pior' ? '≤' : '≥'} {Number(r.warningThreshold)} / {Number(r.criticalThreshold)}</span> },
          { key: 'trend', label: 'Tendência', render: (r: any) => <span className="text-[11px] tracking-wider">{r.history.slice(-8).map((h: any) => (h.level === 'Crítico' ? '▮' : h.level === 'Alerta' ? '▬' : '▪')).join(' ') || '—'}</span> },
          { key: 'level', label: 'Nível', render: (r: any) => <Pill tone={levelTone(r.level)}>{r.level}</Pill> },
        ]}
      />
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="KRI" title="Novo indicador de risco">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Nome *</span><input required minLength={3} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Fonte</span><select value={f.source} onChange={(e) => { const s = sources.find((x) => x.key === e.target.value); setF({ ...f, source: e.target.value, unit: s?.unit || f.unit, name: f.name || s?.label || '' }); }} className={inputCls}><option value="manual">Manual (medições registadas)</option>{sources.map((s) => <option key={s.key} value={s.key}>Automático · {s.label}</option>)}</select></label>
            <label><span className={labelCls}>Unidade</span><input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Sentido</span><select value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value })} className={inputCls}>{['Maior é pior', 'Menor é pior'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Limiar de alerta *</span><input required inputMode="decimal" value={f.warningThreshold} onChange={(e) => setF({ ...f, warningThreshold: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Limiar crítico *</span><input required inputMode="decimal" value={f.criticalThreshold} onChange={(e) => setF({ ...f, criticalThreshold: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Frequência</span><select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })} className={inputCls}>{['Diário', 'Semanal', 'Mensal', 'Trimestral'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Risco associado</span><select value={f.riskId} onChange={(e) => setF({ ...f, riskId: e.target.value })} className={inputCls}><option value="">—</option>{risks.map((r) => <option key={r.id} value={r.id}>{r.riskCode} · {r.title}</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>Responsável</span><input value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} className={inputCls} /></label>
            <div className="col-span-2"><Btn type="submit">Criar KRI</Btn></div>
          </form>
        </SideDrawer>
      )}
      {sel && (
        <SideDrawer open onClose={() => setSel(null)} eyebrow={`${sel.code} · ${sel.sourceLabel}`} title={sel.name} subtitle={<Pill tone={levelTone(sel.level)}>{sel.level}</Pill>}>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Valor actual">{sel.currentValue != null ? `${Number(sel.currentValue)} ${sel.unit}` : ''}</Field>
            <Field label="Limiares">{sel.direction}: alerta {Number(sel.warningThreshold)} · crítico {Number(sel.criticalThreshold)}</Field>
            <Field label="Frequência">{sel.frequency}</Field>
            <Field label="Responsável">{sel.ownerName}</Field>
          </div>
          {sel.description && <Field label="Descrição">{sel.description}</Field>}
          <ChartCard title="Histórico" empty={!sel.history.length}>
            <TrendChartBlock data={sel.history.map((h: any) => ({ name: new Date(h.at).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }), value: h.value }))} label={sel.unit} height={180} />
          </ChartCard>
          {sel.source === 'manual' && can(user, 'risk-compliance', 'edit') && (
            <Panel title="Registar medição">
              <div className="grid grid-cols-2 gap-3">
                <label><span className={labelCls}>Valor ({sel.unit})</span><input inputMode="decimal" value={val.value} onChange={(e) => setVal({ ...val, value: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Nota</span><input value={val.note} onChange={(e) => setVal({ ...val, note: e.target.value })} className={inputCls} /></label>
              </div>
              <Btn className="mt-2" onClick={measure} disabled={!val.value.trim()}>Registar</Btn>
            </Panel>
          )}
        </SideDrawer>
      )}
    </Frame>
  );
};

// ===========================================================================
// Third-party risk
// ===========================================================================
export const ThirdPartySection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections }> = ({ user, onNotify, sections }) => {
  const { data, loading, reload } = useApi<any>('/api/grc/vendor-risk', onNotify, { criteria: [], vendors: [] });
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [sel, setSel] = useState<any | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [extra, setExtra] = useState({ dataAccess: 'Nenhum', notes: '' });
  const vs = data.vendors as any[];
  const assessed = vs.filter((v) => v.assessment);
  const preview = useMemo(() => {
    const vals = (data.criteria as string[]).map((c) => scores[c] || 0);
    if (vals.some((v) => !v)) return null;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    let lv = avg >= 4.2 ? 'Crítico' : avg >= 3.4 ? 'Alto' : avg >= 2.6 ? 'Médio' : 'Baixo';
    if ((vals[0] === 5 || vals[1] === 5) && (lv === 'Baixo' || lv === 'Médio')) lv = 'Alto';
    return { score: Math.round(avg * 20), level: lv };
  }, [scores, data.criteria]);
  const save = async () => {
    if (await send(onNotify, `/api/grc/vendors/${sel.id}/assessments`, 'POST', { scores, ...extra }, 'Avaliação registada')) {
      setSel(null);
      reload();
    }
  };
  return (
    <Frame
      sections={sections}
      description="Avaliação de risco de terceiros por seis critérios (criticidade, acesso a dados, segurança, continuidade, solidez financeira e conformidade), com revisão periódica."
      alerts={vs.filter((v) => v.reviewOverdue).length ? [{ label: `${vs.filter((v) => v.reviewOverdue).length} fornecedor(es) sem avaliação ou com revisão em atraso`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Fornecedores', value: vs.length, tone: 'indigo' },
        { label: 'Avaliados', value: assessed.length },
        { label: 'Risco alto ou crítico', value: assessed.filter((v) => ['Alto', 'Crítico'].includes(v.assessment.level)).length, tone: 'red' },
        { label: 'Revisão em atraso', value: vs.filter((v) => v.reviewOverdue).length, tone: 'amber' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records']}
      labels={{ records: 'Fornecedores' }}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Nível de risco" empty={!assessed.length}><DonutChartBlock data={countBy(assessed, (v: any) => v.assessment.level)} /></ChartCard>
          <ChartCard title="Acesso a dados" empty={!assessed.length}><DonutChartBlock data={countBy(assessed, (v: any) => v.assessment.dataAccess)} semantic={false} /></ChartCard>
          <ChartCard title="Por categoria" empty={!vs.length}><DonutChartBlock data={countBy(vs, 'category')} semantic={false} /></ChartCard>
        </OverviewGrid>
      ) : (
        <DataTable
          rows={vs}
          loading={loading}
          searchPlaceholder="Pesquisar fornecedor"
          searchFilter={(r: any, q) => `${r.code} ${r.name} ${r.category}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Nível', values: ['Crítico', 'Alto', 'Médio', 'Baixo'], getValue: (r: any) => r.assessment?.level || '' }}
          onRowClick={can(user, 'risk-compliance', 'edit') ? (r: any) => { setSel(r); setScores(r.assessment?.scoresJson || {}); setExtra({ dataAccess: r.assessment?.dataAccess || 'Nenhum', notes: '' }); } : undefined}
          emptyTitle="Sem fornecedores"
          columns={[
            { key: 'name', label: 'Fornecedor', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500">{r.code} · {r.category}</p></div> },
            { key: 'data', label: 'Acesso a dados', render: (r: any) => <span className="text-xs">{r.assessment?.dataAccess || '—'}</span> },
            { key: 'score', label: 'Pontuação', render: (r: any) => (r.assessment ? <div className="w-24"><Meter pct={r.assessment.score} tone="slate" /><span className="text-[11px]">{r.assessment.score}/100</span></div> : '—') },
            { key: 'level', label: 'Risco', render: (r: any) => (r.assessment ? <Pill tone={levelTone(r.assessment.level)}>{r.assessment.level}</Pill> : <Pill>Por avaliar</Pill>) },
            { key: 'rev', label: 'Próxima revisão', render: (r: any) => <span className={`text-xs ${r.reviewOverdue ? 'text-red-700 font-semibold' : ''}`}>{r.assessment?.nextReviewAt || 'Avaliar'}</span> },
          ]}
        />
      )}
      {sel && (
        <SideDrawer open onClose={() => setSel(null)} eyebrow={sel.code} title={`Avaliar ${sel.name}`}>
          {sel.assessment && <p className="text-[11px] text-slate-500">Última avaliação: {sel.assessment.assessedAt} por {sel.assessment.assessorName} ({sel.assessment.score}/100 · {sel.assessment.level}).</p>}
          <div className="space-y-2">
            {(data.criteria as string[]).map((c) => (
              <div key={c} className="flex items-center justify-between gap-2">
                <span className="text-xs">{c}</span>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((v) => (
                    <button key={v} type="button" onClick={() => setScores({ ...scores, [c]: v })} className={`w-8 h-8 rounded-lg text-xs font-bold border ${scores[c] === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700'}`} aria-pressed={scores[c] === v}>{v}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">1 = risco muito baixo · 5 = risco muito alto.</p>
          <label><span className={labelCls}>Acesso a dados</span><select value={extra.dataAccess} onChange={(e) => setExtra({ ...extra, dataAccess: e.target.value })} className={inputCls}>{['Nenhum', 'Interno', 'Confidencial', 'Dados pessoais'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label><span className={labelCls}>Notas</span><textarea rows={2} value={extra.notes} onChange={(e) => setExtra({ ...extra, notes: e.target.value })} className={inputCls} /></label>
          {preview && <p className="text-sm font-bold">{preview.score}/100 · <Pill tone={levelTone(preview.level)}>{preview.level}</Pill></p>}
          <Btn onClick={save} disabled={!preview}>Registar avaliação</Btn>
        </SideDrawer>
      )}
    </Frame>
  );
};

// ===========================================================================
// Disaster recovery plans
// ===========================================================================
export const DrSection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections }> = ({ user, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/grc/dr-plans', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [sel, setSel] = useState<any | null>(null);
  const [f, setF] = useState({ name: '', serviceName: '', criticality: 'Alta', rtoHours: '4', rpoHours: '1', strategy: '', ownerName: '', documentRef: '', testFrequency: 'Anual' });
  const [t, setT] = useState({ testDate: today(), result: 'Sucesso', achievedRtoHours: '', achievedRpoHours: '', notes: '' });
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await send(onNotify, '/api/grc/dr-plans', 'POST', { ...f, rtoHours: Number(f.rtoHours), rpoHours: Number(f.rpoHours) }, 'Plano registado')) {
      setCreating(false);
      reload();
    }
  };
  const test = async () => {
    const r = await send<any>(onNotify, `/api/grc/dr-plans/${sel.id}/tests`, 'POST', { ...t, achievedRtoHours: t.achievedRtoHours === '' ? undefined : Number(t.achievedRtoHours), achievedRpoHours: t.achievedRpoHours === '' ? undefined : Number(t.achievedRpoHours) }, 'Teste registado');
    if (r) {
      if (r.finding) onNotify('info', `Constatação ${r.finding.code} aberta`, 'Objectivos de recuperação não cumpridos.');
      setSel(null);
      reload();
    }
  };
  const active = rows.filter((r) => r.status === 'Activo');
  return (
    <Frame
      sections={sections}
      description="Planos de recuperação de desastres por serviço, com objectivos RTO e RPO, estratégia e testes periódicos. Um teste falhado ou fora dos objectivos abre uma constatação."
      alerts={active.filter((r) => r.testOverdue).length ? [{ label: `${active.filter((r) => r.testOverdue).length} plano(s) com teste em atraso`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Planos activos', value: active.length, tone: 'indigo' },
        { label: 'Último teste com sucesso', value: active.filter((r) => r.lastTestResult === 'Sucesso').length, tone: 'emerald' },
        { label: 'Fora dos objectivos', value: active.filter((r) => r.meetsTargets === false).length, tone: 'red' },
        { label: 'Teste em atraso', value: active.filter((r) => r.testOverdue).length, tone: 'amber' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['records']}
      labels={{ records: 'Planos de DR' }}
      canCreate={can(user, 'risk-compliance', 'create')}
      createLabel="Novo plano"
      onCreate={() => setCreating(true)}
    >
      <DataTable
        rows={rows}
        loading={loading}
        searchPlaceholder="Pesquisar plano ou serviço"
        searchFilter={(r: any, q) => `${r.code} ${r.name} ${r.serviceName}`.toLowerCase().includes(q)}
        onRowClick={(r: any) => setSel(r)}
        emptyTitle="Sem planos de recuperação"
        columns={[
          { key: 'name', label: 'Plano', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500">{r.code} · {r.serviceName}</p></div> },
          { key: 'crit', label: 'Criticidade', render: (r: any) => <span className="text-xs">{r.criticality}</span> },
          { key: 'obj', label: 'RTO / RPO', render: (r: any) => <span className="text-xs">{r.rtoHours} h / {r.rpoHours} h</span> },
          { key: 'last', label: 'Último teste', render: (r: any) => (r.lastTestAt ? <div className="text-xs">{r.lastTestAt} <Pill tone={r.lastTestResult === 'Sucesso' && r.meetsTargets !== false ? 'emerald' : r.lastTestResult === 'Falhou' ? 'red' : 'amber'}>{r.lastTestResult}</Pill></div> : <span className="text-xs text-slate-500">Nunca testado</span>) },
          { key: 'next', label: 'Próximo teste', render: (r: any) => <span className={`text-xs ${r.testOverdue ? 'text-red-700 font-semibold' : ''}`}>{r.nextTestDue || '—'}</span> },
        ]}
      />
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Continuidade" title="Novo plano de recuperação">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Nome *</span><input required minLength={3} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Serviço *</span><input required value={f.serviceName} onChange={(e) => setF({ ...f, serviceName: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Criticidade</span><select value={f.criticality} onChange={(e) => setF({ ...f, criticality: e.target.value })} className={inputCls}>{['Crítica', 'Alta', 'Média', 'Baixa'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>RTO (horas) *</span><input type="number" min={0} value={f.rtoHours} onChange={(e) => setF({ ...f, rtoHours: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>RPO (horas) *</span><input type="number" min={0} value={f.rpoHours} onChange={(e) => setF({ ...f, rpoHours: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Estratégia de recuperação</span><textarea rows={2} value={f.strategy} onChange={(e) => setF({ ...f, strategy: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Responsável</span><input value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Frequência de teste</span><select value={f.testFrequency} onChange={(e) => setF({ ...f, testFrequency: e.target.value })} className={inputCls}>{['Trimestral', 'Semestral', 'Anual'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>Documento do plano</span><input value={f.documentRef} onChange={(e) => setF({ ...f, documentRef: e.target.value })} className={inputCls} placeholder="Referência ou ligação" /></label>
            <div className="col-span-2"><Btn type="submit">Registar plano</Btn></div>
          </form>
        </SideDrawer>
      )}
      {sel && (
        <SideDrawer open onClose={() => setSel(null)} eyebrow={`${sel.code} · ${sel.serviceName}`} title={sel.name}>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="RTO / RPO alvo">{sel.rtoHours} h / {sel.rpoHours} h</Field>
            <Field label="Obtido no último teste">{sel.achievedRtoHours != null ? `${sel.achievedRtoHours} h / ${sel.achievedRpoHours ?? '—'} h` : ''}</Field>
            <Field label="Responsável">{sel.ownerName}</Field>
            <Field label="Frequência">{sel.testFrequency} · próximo {sel.nextTestDue}</Field>
          </div>
          {sel.strategy && <Field label="Estratégia">{sel.strategy}</Field>}
          {sel.lastTestNotes && <Field label="Notas do último teste">{sel.lastTestNotes}</Field>}
          {can(user, 'risk-compliance', 'edit') && (
            <Panel title="Registar teste de recuperação">
              <div className="grid grid-cols-2 gap-3">
                <label><span className={labelCls}>Data</span><input type="date" value={t.testDate} onChange={(e) => setT({ ...t, testDate: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Resultado</span><select value={t.result} onChange={(e) => setT({ ...t, result: e.target.value })} className={inputCls}>{['Sucesso', 'Sucesso parcial', 'Falhou'].map((x) => <option key={x}>{x}</option>)}</select></label>
                <label><span className={labelCls}>RTO obtido (h)</span><input type="number" min={0} value={t.achievedRtoHours} onChange={(e) => setT({ ...t, achievedRtoHours: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>RPO obtido (h)</span><input type="number" min={0} value={t.achievedRpoHours} onChange={(e) => setT({ ...t, achievedRpoHours: e.target.value })} className={inputCls} /></label>
                <label className="col-span-2"><span className={labelCls}>Notas / lições aprendidas *</span><textarea rows={2} value={t.notes} onChange={(e) => setT({ ...t, notes: e.target.value })} className={inputCls} /></label>
              </div>
              <Btn className="mt-2" onClick={test} disabled={t.notes.trim().length < 5}>Registar teste</Btn>
            </Panel>
          )}
        </SideDrawer>
      )}
    </Frame>
  );
};
