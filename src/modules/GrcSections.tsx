/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useState } from 'react';
import { ClipboardCheck, ShieldCheck } from 'lucide-react';
import { can } from '../lib/permissions';
import type { AuthUser } from '../types/itsm';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { ChartCard, DonutChartBlock, OverviewGrid, countBy } from '../components/Charts';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, MiniTable, NotifyFn, Panel, Pill, Sections, send, useApi } from '../components/SuiteKit';
import { complianceTone } from './GrcMonitoringSections';

const effTone = (e: string) => (e === 'Eficaz' ? 'emerald' : e === 'Parcialmente eficaz' ? 'amber' : e === 'Ineficaz' ? 'red' : 'slate');
const levelTone = (l: string) => (l === 'Crítico' ? 'red' : l === 'Alto' ? 'amber' : l === 'Médio' ? 'indigo' : 'emerald');
const FREQ = ['Contínuo', 'Diário', 'Semanal', 'Mensal', 'Trimestral', 'Semestral', 'Anual'];
const today = () => new Date().toISOString().slice(0, 10);

const Frame: React.FC<{ sections: Sections; description: string; kpis: any[]; alerts?: any[]; tab: ModuleSubTab; setTab: (t: ModuleSubTab) => void; tabs: ModuleSubTab[]; labels?: Partial<Record<ModuleSubTab, string>>; canCreate?: boolean; createLabel?: string; onCreate?: () => void; children: React.ReactNode }> = (p) => (
  <ModuleFrame sections={p.sections} title="IT Risk & Compliance" description={p.description} alerts={p.alerts || []} kpis={p.kpis} activeTab={p.tab} onTabChange={p.setTab} availableTabs={p.tabs} tabLabelOverrides={p.labels} canCreate={p.canCreate} createLabel={p.createLabel} onCreateClick={p.onCreate}>
    {p.children}
  </ModuleFrame>
);

// ===========================================================================
// Control library + control testing
// ===========================================================================
export const ControlsSection: React.FC<{ user: AuthUser; risks: any[]; onNotify: NotifyFn; sections: Sections }> = ({ user, risks, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/controls', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [f, setF] = useState({ name: '', description: '', framework: 'ISO 27001', domain: 'Controlo de acessos', process: '', criticality: 'Média', controlType: 'Preventivo', nature: 'Manual', frequency: 'Trimestral', ownerName: '', designEffectiveness: 'Não avaliado', riskIds: [] as number[] });
  const active = rows.filter((r) => r.status === 'Activo');
  const overdue = active.filter((r) => r.testOverdue);
  const ineffective = active.filter((r) => r.complianceStatus === 'Não conforme' || r.operatingEffectiveness === 'Ineficaz');
  const tested = active.filter((r) => r.effectivenessPct !== null && r.effectivenessPct !== undefined);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await send<any>(onNotify, '/api/controls', 'POST', f, 'Controlo criado');
    if (r) {
      setCreating(false);
      reload();
      setSelectedId(r.id);
    }
  };
  return (
    <Frame
      sections={sections}
      description="Matriz de controlos por processo e referencial, ligada aos riscos: criticidade, maturidade, testes de desenho, implementação e efectividade com amostragem pela criticidade."
      alerts={[
        ...(ineffective.length ? [{ label: `${ineffective.length} controlo(s) não conforme(s)`, severity: 'critical' }] : []),
        ...(overdue.length ? [{ label: `${overdue.length} teste(s) de controlo em atraso`, severity: 'warning' }] : []),
      ]}
      kpis={[
        { label: 'Controlos activos', value: active.length, tone: 'indigo' },
        { label: 'Conformes', value: active.filter((r) => r.complianceStatus === 'Conforme').length, tone: 'emerald' },
        { label: 'Efectividade média', value: tested.length ? `${Math.round(tested.reduce((a, r) => a + r.effectivenessPct, 0) / tested.length)}%` : '—', tone: 'amber' },
        { label: 'Testes em atraso', value: overdue.length, tone: overdue.length ? 'red' : 'default' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records']}
      labels={{ records: 'Matriz' }}
      canCreate={can(user, 'risk-compliance', 'create')}
      createLabel="Novo controlo"
      onCreate={() => setCreating(true)}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Estado de conformidade" empty={!active.length}>
            <DonutChartBlock data={countBy(active, 'complianceStatus')} />
          </ChartCard>
          <ChartCard title="Por processo" empty={!active.length}>
            <DonutChartBlock data={countBy(active, (r: any) => r.process || 'Sem processo')} semantic={false} />
          </ChartCard>
          <ChartCard title="Por criticidade" empty={!active.length}>
            <DonutChartBlock data={countBy(active, 'criticality')} semantic={false} />
          </ChartCard>
          <ChartCard title="Por tipo" empty={!active.length}>
            <DonutChartBlock data={countBy(active, 'controlType')} semantic={false} />
          </ChartCard>
          <ChartCard title="Por referencial" empty={!active.length}>
            <DonutChartBlock data={countBy(active, (r: any) => String(r.framework).split(' ')[0])} semantic={false} />
          </ChartCard>
        </OverviewGrid>
      ) : (
        <DataTable
          rows={rows}
          loading={loading}
          searchPlaceholder="Pesquisar controlo, processo ou domínio"
          searchFilter={(r: any, q) => `${r.code} ${r.name} ${r.domain} ${r.framework} ${r.process}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: ['Conforme', 'Em avaliação', 'Não conforme', 'Informação insuficiente', 'Não avaliado'], getValue: (r: any) => r.complianceStatus }}
          onRowClick={(r: any) => setSelectedId(r.id)}
          emptyTitle="Sem controlos"
          columns={[
            { key: 'code', label: 'Controlo', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500 font-mono">{r.code} · {r.framework}</p></div> },
            { key: 'proc', label: 'Processo', render: (r: any) => <span className="text-xs">{r.process || '—'}</span> },
            { key: 'type', label: 'Tipo', render: (r: any) => <span className="text-xs">{r.controlType} · {r.nature}</span> },
            { key: 'crit', label: 'Criticidade', render: (r: any) => <Pill tone={r.criticality === 'Alta' ? 'red' : r.criticality === 'Média' ? 'amber' : 'slate'}>{r.criticality}</Pill> },
            { key: 'mat', label: 'Maturidade', render: (r: any) => <span className="text-xs">{r.maturity ? `${r.maturity}/5` : '—'}</span> },
            { key: 'eff', label: 'Efectividade', render: (r: any) => <div className="space-y-1"><Pill tone={complianceTone(r.complianceStatus)}>{r.complianceStatus}</Pill>{r.effectivenessPct != null && <p className="text-[11px] text-slate-500">{r.effectivenessPct}%</p>}</div>, sortable: true, sortValue: (r: any) => r.effectivenessPct ?? -1 },
            { key: 'next', label: 'Próximo teste', render: (r: any) => <span className={`text-xs ${r.testOverdue ? 'text-red-700 font-semibold' : ''}`}>{r.nextTestDue || '—'}</span>, sortable: true, sortValue: (r: any) => r.nextTestDue || '9999' },
          ]}
        />
      )}
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Biblioteca de controlos" title="Novo controlo">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Nome *</span><input required minLength={3} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Descrição / como opera</span><textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Referencial</span><input value={f.framework} onChange={(e) => setF({ ...f, framework: e.target.value })} className={inputCls} placeholder="ISO 27001 A.8.5, COBIT, ARSEG…" /></label>
            <label><span className={labelCls}>Domínio</span><input value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Processo</span><input value={f.process} onChange={(e) => setF({ ...f, process: e.target.value })} className={inputCls} placeholder="Gestão de acessos, Compras, Sinistros…" /></label>
            <label><span className={labelCls}>Criticidade</span><select value={f.criticality} onChange={(e) => setF({ ...f, criticality: e.target.value })} className={inputCls}>{['Alta', 'Média', 'Baixa'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Tipo</span><select value={f.controlType} onChange={(e) => setF({ ...f, controlType: e.target.value })} className={inputCls}>{['Preventivo', 'Detectivo', 'Correctivo'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Natureza</span><select value={f.nature} onChange={(e) => setF({ ...f, nature: e.target.value })} className={inputCls}>{['Manual', 'Automático', 'Semi-automático'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Frequência de teste</span><select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })} className={inputCls}>{FREQ.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Responsável</span><input value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Desenho do controlo</span><select value={f.designEffectiveness} onChange={(e) => setF({ ...f, designEffectiveness: e.target.value })} className={inputCls}>{['Não avaliado', 'Eficaz', 'Parcialmente eficaz', 'Ineficaz'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <fieldset className="col-span-2">
              <legend className={labelCls}>Riscos que mitiga</legend>
              <div className="max-h-40 overflow-y-auto space-y-1 rounded-xl border border-slate-200 p-2">
                {risks.map((r) => (
                  <label key={r.id} className="flex items-start gap-2 text-xs">
                    <input type="checkbox" checked={f.riskIds.includes(r.id)} onChange={(e) => setF({ ...f, riskIds: e.target.checked ? [...f.riskIds, r.id] : f.riskIds.filter((x) => x !== r.id) })} />
                    <span><span className="font-mono">{r.riskCode}</span> {r.title}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="col-span-2"><Btn type="submit">Criar controlo</Btn></div>
          </form>
        </SideDrawer>
      )}
      {selectedId && <ControlDetail id={selectedId} user={user} risks={risks} onNotify={onNotify} onClose={() => setSelectedId(null)} onChanged={reload} />}
    </Frame>
  );
};

const ControlDetail: React.FC<{ id: number; user: AuthUser; risks: any[]; onNotify: NotifyFn; onClose: () => void; onChanged: () => void }> = ({ id, user, risks, onNotify, onClose, onChanged }) => {
  const { data, reload } = useApi<any>(`/api/controls/${id}`, onNotify, null);
  const { data: m } = useApi<any>('/api/grc/methodology', onNotify, null);
  const { data: findings } = useApi<any[]>('/api/grc/findings', onNotify, []);
  const [t, setT] = useState({ testDate: today(), testType: 'Efectividade', method: 'Inspecção', population: '', sampleSize: '', exceptions: '0', result: 'Eficaz', maturity: '', findings: '', evidenceRef: '', actionPlan: '', followUpOfFindingId: '' });
  const [linking, setLinking] = useState<number[] | null>(null);
  const canEdit = can(user, 'risk-compliance', 'edit');
  const c = data?.control;
  const refresh = () => {
    reload();
    onChanged();
  };
  const openFindings = findings.filter((x) => x.controlId === id && x.status !== 'Encerrada');
  const samplePct = (c?.criticality === 'Alta' ? m?.sampling?.Alta : c?.criticality === 'Baixa' ? m?.sampling?.Baixa : m?.sampling?.['Média']) || 0;
  const suggested = t.population && m ? Math.min(Number(t.population), Math.max(m.sampling.minimum || 1, Math.ceil((Number(t.population) * samplePct) / 100))) : 0;
  const n = Number(t.sampleSize || suggested || 0);
  const livePct = n > 0 ? Math.max(0, Math.round(((n - Math.min(Number(t.exceptions || 0), n)) / n) * 100)) : null;
  const liveStatus = livePct === null ? null : m && livePct >= m.thresholds.compliant ? 'Conforme' : m && livePct >= m.thresholds.review ? 'Em avaliação' : 'Não conforme';
  const needsPlan = !t.followUpOfFindingId && (liveStatus ? liveStatus !== 'Conforme' : t.result !== 'Eficaz');
  const test = async () => {
    const body: any = { testDate: t.testDate, testType: t.testType, method: t.method, exceptions: Number(t.exceptions || 0), findings: t.findings, evidenceRef: t.evidenceRef, actionPlan: t.actionPlan };
    if (t.population) body.population = Number(t.population);
    if (t.sampleSize) body.sampleSize = Number(t.sampleSize);
    if (!t.population && !t.sampleSize) body.result = t.result;
    if (t.maturity) body.maturity = Number(t.maturity);
    if (t.followUpOfFindingId) body.followUpOfFindingId = Number(t.followUpOfFindingId);
    const r = await send<any>(onNotify, `/api/controls/${id}/tests`, 'POST', body, 'Teste registado');
    if (r) {
      if (r.finding) onNotify('info', `Constatação ${r.finding.code} aberta`, `${r.finding.classification}${r.finding.recurrence ? ' · reincidência' : ''}. Defina o plano de acção em Constatações & planos.`);
      setT({ ...t, population: '', sampleSize: '', exceptions: '0', findings: '', evidenceRef: '', actionPlan: '', followUpOfFindingId: '' });
      refresh();
    }
  };
  const saveLinks = async () => {
    if (await send(onNotify, `/api/controls/${id}`, 'PATCH', { riskIds: linking }, 'Riscos ligados')) {
      setLinking(null);
      refresh();
    }
  };
  return (
    <SideDrawer open onClose={onClose} eyebrow={c ? `${c.code} · ${c.framework}` : 'A carregar…'} title={c?.name || 'Controlo'} subtitle={c && <Pill tone={effTone(c.operatingEffectiveness)}>{c.operatingEffectiveness}</Pill>} width="xl">
      {!c ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Field label="Processo">{c.process}</Field>
            <Field label="Criticidade">{c.criticality}</Field>
            <Field label="Maturidade">{c.maturity ? `${c.maturity}/5 · ${m?.maturityLevels?.[c.maturity - 1]?.split(' —')[0] || ''}` : ''}</Field>
            <Field label="Efectividade">{c.effectivenessPct != null ? `${c.effectivenessPct}% · ${c.complianceStatus}` : c.complianceStatus}</Field>
            <Field label="Tipo / natureza">{c.controlType} · {c.nature}</Field>
            <Field label="Frequência">{c.frequency}</Field>
            <Field label="Responsável">{c.ownerName}</Field>
            <Field label="Desenho">{c.designEffectiveness}</Field>
            <Field label="Último teste">{c.lastTestedAt}</Field>
            <Field label="Próximo teste">{c.nextTestDue}</Field>
          </div>
          {c.description && <Field label="Como opera">{c.description}</Field>}
          <Panel title={`Riscos mitigados (${data.risks.length})`} icon={<ShieldCheck className="w-4 h-4 text-amber-600" />} actions={canEdit && !linking && <Btn variant="ghost" onClick={() => setLinking(data.risks.map((r: any) => r.riskId))}>Alterar</Btn>}>
            {!linking ? (
              <ul className="text-xs space-y-1">{data.risks.length ? data.risks.map((r: any) => <li key={r.riskId}><span className="font-mono">{r.code}</span> {r.title}</li>) : <li className="text-slate-500">Nenhum risco ligado.</li>}</ul>
            ) : (
              <>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {risks.map((r) => (
                    <label key={r.id} className="flex items-start gap-2 text-xs">
                      <input type="checkbox" checked={linking.includes(r.id)} onChange={(e) => setLinking(e.target.checked ? [...linking, r.id] : linking.filter((x) => x !== r.id))} />
                      <span><span className="font-mono">{r.riskCode}</span> {r.title}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex gap-2"><Btn onClick={saveLinks}>Guardar</Btn><Btn variant="ghost" onClick={() => setLinking(null)}>Cancelar</Btn></div>
              </>
            )}
          </Panel>
          <Panel title={`Testes (${data.tests.length})`} icon={<ClipboardCheck className="w-4 h-4 text-amber-600" />}>
            <MiniTable
              rows={data.tests}
              empty="Ainda não foi testado."
              cols={[
                { label: 'Data', render: (x: any) => <span>{x.testDate}{x.followUpOfFindingId ? <span className="block text-[11px] text-slate-500">follow-up</span> : null}</span> },
                { label: 'Teste', render: (x: any) => `${x.testType} · ${x.method}` },
                { label: 'N / n / exc.', render: (x: any) => `${x.population || '—'} / ${x.sampleSize} / ${x.exceptions}` },
                { label: 'Resultado', render: (x: any) => <Pill tone={complianceTone(x.complianceStatus) !== 'slate' ? complianceTone(x.complianceStatus) : x.result === 'Eficaz' ? 'emerald' : x.result === 'Ineficaz' ? 'red' : 'amber'}>{x.effectivenessPct != null ? `${x.effectivenessPct}% · ` : ''}{x.complianceStatus || x.result}</Pill> },
                { label: 'Testado por', render: (x: any) => x.testerName },
                { label: 'Constatações / plano', render: (x: any) => [x.findings, x.actionPlan].filter(Boolean).join(' → ') || '—' },
              ]}
            />
            {canEdit && (
              <div className="mt-4 pt-3 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label><span className={labelCls}>Data</span><input type="date" value={t.testDate} onChange={(e) => setT({ ...t, testDate: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Tipo de teste</span><select value={t.testType} onChange={(e) => setT({ ...t, testType: e.target.value })} className={inputCls}>{['Desenho', 'Implementação', 'Efectividade'].map((x) => <option key={x}>{x}</option>)}</select></label>
                <label><span className={labelCls}>Método</span><select value={t.method} onChange={(e) => setT({ ...t, method: e.target.value })} className={inputCls}>{['Inspecção', 'Observação', 'Reexecução', 'Inquérito'].map((x) => <option key={x}>{x}</option>)}</select></label>
                <label><span className={labelCls}>Maturidade (1–5)</span><select value={t.maturity} onChange={(e) => setT({ ...t, maturity: e.target.value })} className={inputCls}><option value="">Manter</option>{(m?.maturityLevels || []).map((x: string, i: number) => <option key={i} value={i + 1}>{i + 1} · {x.split(' —')[0]}</option>)}</select></label>
                <label><span className={labelCls}>População (N)</span><input type="number" min={0} value={t.population} onChange={(e) => setT({ ...t, population: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Amostra (n)</span><input type="number" min={0} value={t.sampleSize} placeholder={suggested ? `${suggested} (sugerida)` : ''} onChange={(e) => setT({ ...t, sampleSize: e.target.value })} className={inputCls} /></label>
                <label><span className={labelCls}>Excepções</span><input type="number" min={0} value={t.exceptions} onChange={(e) => setT({ ...t, exceptions: e.target.value })} className={inputCls} /></label>
                <div className="flex flex-col justify-end">
                  {liveStatus ? <p className="text-xs font-bold">{livePct}% · <Pill tone={complianceTone(liveStatus)}>{liveStatus}</Pill></p> : (
                    <label><span className={labelCls}>Resultado (sem amostra)</span><select value={t.result} onChange={(e) => setT({ ...t, result: e.target.value })} className={inputCls}>{['Eficaz', 'Eficaz com reservas', 'Ineficaz'].map((x) => <option key={x}>{x}</option>)}</select></label>
                  )}
                </div>
                <p className="col-span-2 sm:col-span-4 text-[11px] text-slate-500">Amostra pela criticidade {c.criticality.toLowerCase()} ({samplePct}% da população, mínimo {m?.sampling?.minimum ?? 1}). Conforme ≥ {m?.thresholds?.compliant ?? 90}% · em avaliação ≥ {m?.thresholds?.review ?? 80}% · abaixo: não conforme (abre constatação).</p>
                {openFindings.length > 0 && (
                  <label className="col-span-2 sm:col-span-4"><span className={labelCls}>Teste de follow-up de</span><select value={t.followUpOfFindingId} onChange={(e) => setT({ ...t, followUpOfFindingId: e.target.value })} className={inputCls}><option value="">Não é follow-up</option>{openFindings.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.classification}</option>)}</select></label>
                )}
                <label className="col-span-2 sm:col-span-4"><span className={labelCls}>Evidência</span><input value={t.evidenceRef} onChange={(e) => setT({ ...t, evidenceRef: e.target.value })} className={inputCls} placeholder="Referência do documento ou amostra" /></label>
                <label className="col-span-2 sm:col-span-4"><span className={labelCls}>Constatações</span><textarea rows={2} value={t.findings} onChange={(e) => setT({ ...t, findings: e.target.value })} className={inputCls} /></label>
                {needsPlan && <label className="col-span-2 sm:col-span-4"><span className={labelCls}>Recomendação / plano de acção *</span><textarea rows={2} value={t.actionPlan} onChange={(e) => setT({ ...t, actionPlan: e.target.value })} className={inputCls} /></label>}
                <div className="col-span-2 sm:col-span-4"><Btn onClick={test} disabled={needsPlan && !t.actionPlan.trim()}>Registar teste</Btn> <span className="text-[11px] text-slate-500 ml-2">Quem é responsável pelo controlo não o pode testar.</span></div>
              </div>
            )}
          </Panel>
        </>
      )}
    </SideDrawer>
  );
};

// ===========================================================================
// Inherent vs residual risk
// ===========================================================================
const Heat: React.FC<{ rows: any[]; pick: (r: any) => { likelihood: number; impact: number } | null; title: string }> = ({ rows, pick, title }) => {
  const cell = (l: number, i: number) => rows.filter((r) => {
    const x = pick(r);
    return x && x.likelihood === l && x.impact === i;
  });
  const bg = (s: number) => (s >= 20 ? 'bg-red-600 text-white' : s >= 12 ? 'bg-amber-400 text-slate-900' : s >= 6 ? 'bg-indigo-200 text-slate-900' : 'bg-emerald-200 text-slate-900');
  return (
    <div>
      <p className="text-xs font-semibold text-slate-700 mb-2">{title}</p>
      <div className="grid grid-cols-[auto_repeat(5,1fr)] gap-1 text-[11px]">
        {[5, 4, 3, 2, 1].map((l) => (
          <React.Fragment key={l}>
            <span className="pr-1 text-slate-500 self-center">P{l}</span>
            {[1, 2, 3, 4, 5].map((i) => {
              const c = cell(l, i);
              return (
                <div key={i} title={c.map((r) => r.riskCode).join(', ')} className={`h-9 rounded-md flex items-center justify-center font-bold ${bg(l * i)} ${c.length ? '' : 'opacity-40'}`}>
                  {c.length || ''}
                </div>
              );
            })}
          </React.Fragment>
        ))}
        <span />
        {[1, 2, 3, 4, 5].map((i) => <span key={i} className="text-center text-slate-500">I{i}</span>)}
      </div>
    </div>
  );
};

export const ResidualRiskSection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections }> = ({ user, onNotify, sections }) => {
  const { data: rows, reload } = useApi<any[]>('/api/risks/residual', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [edit, setEdit] = useState<any | null>(null);
  const canEdit = can(user, 'risk-compliance', 'edit');
  const highInherent = rows.filter((r) => r.inherent.score >= 12).length;
  const highResidual = rows.filter((r) => r.residual && r.residual.score >= 12).length;
  const save = async () => {
    if (await send(onNotify, `/api/risks/${edit.id}/residual`, 'PATCH', { residualLikelihood: Number(edit.l), residualImpact: Number(edit.i), treatment: edit.treatment }, 'Risco residual registado')) {
      setEdit(null);
      reload();
    }
  };
  return (
    <Frame
      sections={sections}
      description="Risco inerente (sem controlos) comparado com o residual (depois dos controlos). A sugestão considera a eficácia dos controlos ligados."
      alerts={highResidual ? [{ label: `${highResidual} risco(s) com residual alto ou crítico`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Riscos', value: rows.length, tone: 'indigo' },
        { label: 'Inerente alto/crítico', value: highInherent, tone: 'amber' },
        { label: 'Residual alto/crítico', value: highResidual, tone: highResidual ? 'red' : 'emerald' },
        { label: 'Sem avaliação residual', value: rows.filter((r) => !r.residual).length },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records']}
      labels={{ records: 'Avaliação' }}
    >
      {tab === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel title="Mapa de calor">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <Heat rows={rows} title="Inerente" pick={(r) => r.inherent} />
              <Heat rows={rows} title="Residual" pick={(r) => r.residual} />
            </div>
          </Panel>
          <ChartCard title="Tratamento" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'treatment')} semantic={false} />
          </ChartCard>
        </div>
      ) : (
        <Panel title="Inerente vs residual">
          <MiniTable
            rows={rows}
            onRow={canEdit ? (r: any) => setEdit({ ...r, l: r.residual?.likelihood ?? r.suggested.likelihood, i: r.residual?.impact ?? r.suggested.impact, treatment: r.treatment }) : undefined}
            empty="Sem riscos."
            cols={[
              { label: 'Risco', render: (r: any) => <div><p className="font-semibold">{r.title}</p><p className="text-[11px] text-slate-500 font-mono">{r.riskCode} · {r.ownerName}</p></div> },
              { label: 'Inerente', render: (r: any) => <Pill tone={levelTone(r.inherent.level)}>{r.inherent.score} · {r.inherent.level}</Pill> },
              { label: 'Controlos', render: (r: any) => (r.controls.length ? r.controls.map((c: any) => <span key={c.id} className="block text-[11px]">{c.code} <span className="text-slate-500">({c.effectiveness})</span></span>) : <span className="text-[11px] text-slate-500">Sem controlos</span>) },
              { label: 'Sugerido', render: (r: any) => <span className="text-[11px]">{r.suggested.score} · {r.suggested.level}</span> },
              { label: 'Residual', render: (r: any) => (r.residual ? <Pill tone={levelTone(r.residual.level)}>{r.residual.score} · {r.residual.level}</Pill> : <span className="text-[11px] text-slate-500">por avaliar</span>) },
              { label: 'Tratamento', render: (r: any) => r.treatment },
            ]}
          />
        </Panel>
      )}
      {edit && (
        <SideDrawer open onClose={() => setEdit(null)} eyebrow={edit.riskCode} title="Avaliar risco residual">
          <p className="text-xs text-slate-700">{edit.title}</p>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Inerente">{edit.inherent.likelihood} × {edit.inherent.impact} = {edit.inherent.score} ({edit.inherent.level})</Field>
            <Field label="Sugestão pelos controlos">{edit.suggested.likelihood} × {edit.suggested.impact} = {edit.suggested.score} ({edit.suggested.level})</Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label><span className={labelCls}>Probabilidade residual</span><select value={edit.l} onChange={(e) => setEdit({ ...edit, l: e.target.value })} className={inputCls}>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Impacto residual</span><select value={edit.i} onChange={(e) => setEdit({ ...edit, i: e.target.value })} className={inputCls}>{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Tratamento</span><select value={edit.treatment} onChange={(e) => setEdit({ ...edit, treatment: e.target.value })} className={inputCls}>{['Mitigar', 'Aceitar', 'Transferir', 'Evitar'].map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <p className="text-sm font-bold">Residual: {Number(edit.l) * Number(edit.i)}</p>
          <p className="text-[11px] text-slate-500">O residual não pode ser superior ao inerente. Aceitar um residual alto (≥12) exige perfil com poder de aprovação.</p>
          <Btn onClick={save}>Guardar avaliação</Btn>
        </SideDrawer>
      )}
    </Frame>
  );
};

// ===========================================================================
// Compliance obligations
// ===========================================================================
const obTone = (s: string) => (s === 'Em atraso' ? 'red' : s === 'Cumprida' ? 'emerald' : s === 'Não aplicável' ? 'slate' : 'amber');

export const ObligationsSection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections }> = ({ user, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/obligations', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [completing, setCompleting] = useState<any | null>(null);
  const [ev, setEv] = useState({ completedAt: today(), evidenceRef: '' });
  const [f, setF] = useState({ title: '', source: 'Regulador', regulator: '', reference: '', description: '', ownerName: '', frequency: 'Anual', nextDueDate: '' });
  const overdue = rows.filter((r) => r.status === 'Em atraso');
  const soon = rows.filter((r) => r.daysToDue !== null && r.daysToDue >= 0 && r.daysToDue <= 30 && r.status !== 'Não aplicável');
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await send(onNotify, '/api/obligations', 'POST', f, 'Obrigação registada')) {
      setCreating(false);
      reload();
    }
  };
  const complete = async () => {
    if (await send(onNotify, `/api/obligations/${completing.id}/complete`, 'POST', ev, 'Cumprimento registado')) {
      setCompleting(null);
      setEv({ completedAt: today(), evidenceRef: '' });
      reload();
    }
  };
  return (
    <Frame
      sections={sections}
      description="Obrigações legais, regulamentares (BNA, ARSEG, APD) e contratuais, com prazos, responsáveis e evidência de cumprimento."
      alerts={[
        ...(overdue.length ? [{ label: `${overdue.length} obrigação(ões) em atraso`, severity: 'critical' }] : []),
        ...(soon.length ? [{ label: `${soon.length} a vencer nos próximos 30 dias`, severity: 'warning' }] : []),
      ]}
      kpis={[
        { label: 'Obrigações', value: rows.length, tone: 'indigo' },
        { label: 'Em atraso', value: overdue.length, tone: overdue.length ? 'red' : 'default' },
        { label: 'A vencer (30 dias)', value: soon.length, tone: soon.length ? 'amber' : 'default' },
        { label: 'Cumpridas', value: rows.filter((r) => r.status === 'Cumprida').length, tone: 'emerald' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['records']}
      labels={{ records: 'Obrigações' }}
      canCreate={can(user, 'risk-compliance', 'create')}
      createLabel="Nova obrigação"
      onCreate={() => setCreating(true)}
    >
      <DataTable
        rows={rows}
        loading={loading}
        searchPlaceholder="Pesquisar obrigação, regulador ou referência"
        searchFilter={(r: any, q) => `${r.code} ${r.title} ${r.regulator} ${r.reference}`.toLowerCase().includes(q)}
        filterOptions={{ label: 'Estado', values: ['Em curso', 'Em atraso', 'Cumprida', 'Não aplicável'], getValue: (r: any) => r.status }}
        onRowClick={can(user, 'risk-compliance', 'edit') ? (r: any) => setCompleting(r) : undefined}
        emptyTitle="Sem obrigações registadas"
        columns={[
          { key: 'title', label: 'Obrigação', render: (r: any) => <div><p className="text-xs font-semibold">{r.title}</p><p className="text-[11px] text-slate-500">{r.code} · {r.source}{r.regulator ? ` · ${r.regulator}` : ''}</p></div> },
          { key: 'ref', label: 'Referência', render: (r: any) => <span className="text-[11px]">{r.reference || '—'}</span> },
          { key: 'owner', label: 'Responsável', render: (r: any) => <span className="text-xs">{r.ownerName}</span> },
          { key: 'freq', label: 'Frequência', render: (r: any) => <span className="text-xs">{r.frequency}</span> },
          { key: 'due', label: 'Prazo', render: (r: any) => <div className="text-xs">{r.nextDueDate || '—'}{r.daysToDue !== null && <p className={`text-[11px] ${r.daysToDue < 0 ? 'text-red-700' : 'text-slate-500'}`}>{r.daysToDue < 0 ? `${-r.daysToDue} dias de atraso` : `${r.daysToDue} dias`}</p>}</div>, sortable: true, sortValue: (r: any) => r.nextDueDate || '9999' },
          { key: 'last', label: 'Último cumprimento', render: (r: any) => <span className="text-[11px]">{r.lastCompletedAt || '—'}</span> },
          { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={obTone(r.status)}>{r.status}</Pill> },
        ]}
      />
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Conformidade" title="Nova obrigação">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Obrigação *</span><input required minLength={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Origem</span><select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} className={inputCls}>{['Lei', 'Regulador', 'Contrato', 'Norma interna'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Entidade</span><input value={f.regulator} onChange={(e) => setF({ ...f, regulator: e.target.value })} className={inputCls} placeholder="BNA, ARSEG, APD…" /></label>
            <label className="col-span-2"><span className={labelCls}>Referência legal ou contratual</span><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>O que é preciso fazer</span><textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Responsável</span><input value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Frequência</span><select value={f.frequency} onChange={(e) => setF({ ...f, frequency: e.target.value })} className={inputCls}>{['Única', 'Mensal', 'Trimestral', 'Semestral', 'Anual'].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label><span className={labelCls}>Próximo prazo</span><input type="date" value={f.nextDueDate} onChange={(e) => setF({ ...f, nextDueDate: e.target.value })} className={inputCls} /></label>
            <div className="col-span-2"><Btn type="submit">Registar obrigação</Btn></div>
          </form>
        </SideDrawer>
      )}
      {completing && (
        <SideDrawer open onClose={() => setCompleting(null)} eyebrow={completing.code} title={completing.title} subtitle={<Pill tone={obTone(completing.status)}>{completing.status}</Pill>}>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Origem">{completing.source} {completing.regulator}</Field>
            <Field label="Referência">{completing.reference}</Field>
            <Field label="Prazo">{completing.nextDueDate}</Field>
            <Field label="Frequência">{completing.frequency}</Field>
            <Field label="Último cumprimento">{completing.lastCompletedAt}</Field>
            <Field label="Evidência anterior">{completing.evidenceRef}</Field>
          </div>
          {completing.description && <Field label="O que é preciso fazer">{completing.description}</Field>}
          <Panel title="Registar cumprimento">
            <div className="grid grid-cols-2 gap-3">
              <label><span className={labelCls}>Data</span><input type="date" value={ev.completedAt} onChange={(e) => setEv({ ...ev, completedAt: e.target.value })} className={inputCls} /></label>
              <label><span className={labelCls}>Evidência *</span><input value={ev.evidenceRef} onChange={(e) => setEv({ ...ev, evidenceRef: e.target.value })} className={inputCls} placeholder="Ofício, relatório, protocolo" /></label>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">Obrigações periódicas passam automaticamente para o próximo prazo.</p>
            <Btn className="mt-2" onClick={complete} disabled={ev.evidenceRef.trim().length < 3}>Registar cumprimento</Btn>
          </Panel>
        </SideDrawer>
      )}
    </Frame>
  );
};
