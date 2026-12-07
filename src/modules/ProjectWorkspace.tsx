/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Diamond, Link2, Lock, Printer } from 'lucide-react';
import { can } from '../lib/permissions';
import type { AuthUser } from '../types/itsm';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, Meter, MiniTable, NotifyFn, Panel, Pill, Sections, kz, send, useApi } from '../components/SuiteKit';

const DAY = 86_400_000;
const t0 = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const healthTone = (h: string) => (h === 'Vermelho' ? 'red' : h === 'Amarelo' ? 'amber' : 'emerald');
const STATUS = ['Por Fazer', 'Em Progresso', 'Revisão', 'Concluído'];

/** Project control room: plan with dependencies (Gantt), costs, risks and a printable status report. */
export const ProjectWorkspaceSection: React.FC<{ user: AuthUser; onNotify: NotifyFn; sections: Sections }> = ({ user, onNotify, sections }) => {
  const { data: list } = useApi<{ projects: any[] }>('/api/projects', onNotify, { projects: [] });
  const [pid, setPid] = useState<number | null>(null);
  useEffect(() => {
    if (!pid && list.projects.length) setPid(list.projects[list.projects.length - 1].id);
  }, [list]);
  const { data: ws, reload } = useApi<any>(pid ? `/api/projects/${pid}/workspace` : null, onNotify, null);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [taskForm, setTaskForm] = useState<any | null>(null);
  const canEdit = can(user, 'projects-tasks', 'edit');
  const m = ws?.metrics;

  return (
    <ModuleFrame
      sections={sections}
      title="Projectos & Tarefas"
      description="Plano com marcos e dependências, custos previstos e reais, riscos do projecto e estado de saúde."
      alerts={
        m
          ? [
              ...(m.tasks.blocked ? [{ label: `${m.tasks.blocked} tarefa(s) bloqueada(s) por dependências`, severity: 'warning' as const }] : []),
              ...(m.milestones.overdue ? [{ label: `${m.milestones.overdue} marco(s) em atraso`, severity: 'critical' as const }] : []),
            ]
          : []
      }
      kpis={
        m
          ? [
              { label: 'Saúde', value: m.health, tone: m.health === 'Vermelho' ? 'red' : m.health === 'Amarelo' ? 'amber' : 'emerald' },
              { label: 'Progresso / previsto', value: `${m.progressPct}% / ${m.expectedPct}%`, tone: m.scheduleVariance < -10 ? 'amber' : 'default' },
              { label: 'Custo real / orçamento', value: `${kz(m.actualCost)} / ${kz(m.budget)}`, tone: m.costVariancePct > 0 ? 'red' : 'default' },
              { label: 'Riscos abertos', value: m.openRisks, tone: m.topRiskScore >= 12 ? 'amber' : 'default' },
            ]
          : [{ label: 'Projectos', value: list.projects.length }]
      }
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'history', 'reports']}
      tabLabelOverrides={{ overview: 'Plano (Gantt)', records: 'Custos', history: 'Riscos', reports: 'Relatório' }}
      canCreate={canEdit && Boolean(ws)}
      createLabel="Nova tarefa"
      onCreateClick={() => setTaskForm({ title: '', startDate: ws.project.startDate, dueDate: ws.project.startDate, assigneeName: '', dependsOnTaskId: '', isMilestone: false, description: '' })}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="text-xs text-slate-600" htmlFor="pw-project">Projecto</label>
        <select id="pw-project" value={pid || ''} onChange={(e) => setPid(Number(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white min-w-[280px]">
          {list.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.projectCode} · {p.name}
            </option>
          ))}
        </select>
        {m && <Pill tone={healthTone(m.health)}>Saúde {m.health}</Pill>}
      </div>
      {!ws ? (
        <p className="text-xs text-slate-500">Seleccione um projecto.</p>
      ) : tab === 'overview' ? (
        <PlanView ws={ws} canEdit={canEdit} onNotify={onNotify} reload={reload} />
      ) : tab === 'records' ? (
        <CostsView ws={ws} canEdit={canEdit} onNotify={onNotify} reload={reload} />
      ) : tab === 'history' ? (
        <RisksView ws={ws} canEdit={canEdit} onNotify={onNotify} reload={reload} />
      ) : (
        <ReportView ws={ws} user={user} />
      )}
      {taskForm && ws && (
        <SideDrawer open onClose={() => setTaskForm(null)} eyebrow={ws.project.projectCode} title="Nova tarefa ou marco">
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Título *</span><input value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={taskForm.isMilestone} onChange={(e) => setTaskForm({ ...taskForm, isMilestone: e.target.checked })} /> É um marco (entregável ou decisão, sem duração)</label>
            <label><span className={labelCls}>Início</span><input type="date" value={taskForm.startDate} onChange={(e) => setTaskForm({ ...taskForm, startDate: e.target.value })} className={inputCls} /></label>
            {!taskForm.isMilestone && <label><span className={labelCls}>Prazo</span><input type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} className={inputCls} /></label>}
            <label><span className={labelCls}>Responsável</span><input value={taskForm.assigneeName} onChange={(e) => setTaskForm({ ...taskForm, assigneeName: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Depende de</span><select value={taskForm.dependsOnTaskId} onChange={(e) => setTaskForm({ ...taskForm, dependsOnTaskId: e.target.value })} className={inputCls}><option value="">—</option>{ws.tasks.map((t: any) => <option key={t.id} value={t.id}>{t.title} (até {t.dueDate})</option>)}</select></label>
            <label className="col-span-2"><span className={labelCls}>Descrição</span><textarea rows={2} value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} className={inputCls} /></label>
            <p className="col-span-2 text-[11px] text-slate-500">Com dependência, a tarefa só pode começar depois de a anterior terminar e só avança quando esta estiver concluída.</p>
            <div className="col-span-2">
              <Btn
                disabled={taskForm.title.trim().length < 2}
                onClick={async () => {
                  const body = { ...taskForm, dueDate: taskForm.isMilestone ? taskForm.startDate : taskForm.dueDate, dependsOnTaskId: taskForm.dependsOnTaskId || null };
                  if (await send(onNotify, `/api/projects/${ws.project.id}/plan-tasks`, 'POST', body, 'Tarefa criada')) {
                    setTaskForm(null);
                    reload();
                  }
                }}
              >
                Criar
              </Btn>
            </div>
          </div>
        </SideDrawer>
      )}
    </ModuleFrame>
  );
};

const PlanView: React.FC<{ ws: any; canEdit: boolean; onNotify: NotifyFn; reload: () => void }> = ({ ws, canEdit, onNotify, reload }) => {
  const p = ws.project;
  const start = Math.min(t0(p.startDate), ...ws.tasks.map((t: any) => t0(t.startDate)));
  const end = Math.max(t0(p.endDate), ...ws.tasks.map((t: any) => t0(t.dueDate)));
  const span = Math.max(DAY, end - start + DAY);
  const pos = (d: string) => ((t0(d) - start) / span) * 100;
  const todayPct = ((Date.now() - start) / span) * 100;
  const months = useMemo(() => {
    const out: Array<{ label: string; left: number }> = [];
    const d = new Date(start);
    d.setUTCDate(1);
    while (d.getTime() <= end) {
      if (d.getTime() >= start) out.push({ label: d.toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' }), left: ((d.getTime() - start) / span) * 100 });
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    return out;
  }, [start, end]);
  const setStatus = async (t: any, status: string) => (await send(onNotify, `/api/project-tasks/${t.id}`, 'PATCH', { status }, `Tarefa: ${status}`)) && reload();
  const byId = new Map(ws.tasks.map((t: any) => [t.id, t]));

  return (
    <div className="space-y-4">
      <Panel title="Cronograma">
        {ws.tasks.length === 0 ? (
          <p className="text-xs text-slate-500">Sem tarefas. Crie as tarefas e marcos do plano.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[260px_1fr] text-[11px] text-slate-500 border-b border-slate-200 pb-1">
                <span>Tarefa</span>
                <div className="relative h-4">{months.map((mo) => <span key={mo.label + mo.left} className="absolute" style={{ left: `${mo.left}%` }}>{mo.label}</span>)}</div>
              </div>
              {ws.tasks.map((t: any) => (
                <div key={t.id} className="grid grid-cols-[260px_1fr] items-center py-1.5 border-b border-slate-100">
                  <div className="pr-3 min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1">
                      {t.isMilestone && <Diamond className="w-3 h-3 text-amber-600 shrink-0" />}
                      {t.blockedBy && <Lock className="w-3 h-3 text-slate-500 shrink-0" aria-label="Bloqueada" />}
                      {t.title}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {t.assigneeName} · {t.status}
                      {t.dependsOnTaskId && byId.get(t.dependsOnTaskId) ? <> · <Link2 className="inline w-3 h-3" /> {(byId.get(t.dependsOnTaskId) as any).title}</> : null}
                    </p>
                  </div>
                  <div className="relative h-6">
                    <div className="absolute top-0 bottom-0 w-px bg-red-500/70" style={{ left: `${todayPct}%` }} aria-hidden />
                    {t.isMilestone ? (
                      <div className={`absolute top-1 w-4 h-4 rotate-45 ${t.status === 'Concluído' ? 'bg-emerald-600' : t.overdue ? 'bg-red-600' : 'bg-amber-500'}`} style={{ left: `calc(${pos(t.startDate)}% - 8px)` }} title={`${t.title} · ${t.startDate}`} />
                    ) : (
                      <div className={`absolute top-1 h-4 rounded ${t.overdue ? 'bg-red-200' : 'bg-slate-200'}`} style={{ left: `${pos(t.startDate)}%`, width: `${Math.max(0.8, pos(t.dueDate) - pos(t.startDate) + (DAY / span) * 100)}%` }} title={`${t.startDate} → ${t.dueDate}`}>
                        <div className={`h-full rounded ${t.status === 'Concluído' ? 'bg-emerald-600' : 'bg-slate-800'}`} style={{ width: `${t.progressPct}%` }} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <p className="mt-2 text-[11px] text-slate-500">A linha vermelha marca hoje. Barras a vermelho estão em atraso; o preenchimento é o progresso.</p>
            </div>
          </div>
        )}
      </Panel>
      <Panel title="Tarefas">
        <MiniTable
          rows={ws.tasks}
          empty="Sem tarefas."
          cols={[
            { label: 'Tarefa', render: (t: any) => <span className="font-semibold">{t.isMilestone ? '◆ ' : ''}{t.title}</span> },
            { label: 'Período', render: (t: any) => `${t.startDate}${t.isMilestone ? '' : ` → ${t.dueDate}`}` },
            { label: 'Dependência', render: (t: any) => (t.blockedBy ? <span className="text-amber-800">Aguarda "{t.blockedBy.title}"</span> : t.dependsOnTaskId ? 'Satisfeita' : '—') },
            { label: 'Progresso', render: (t: any) => <div className="w-24"><Meter pct={t.progressPct} tone="slate" /></div> },
            {
              label: 'Estado',
              render: (t: any) =>
                canEdit ? (
                  <select value={t.status} onChange={(e) => setStatus(t, e.target.value)} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white" aria-label={`Estado de ${t.title}`}>
                    {STATUS.map((s) => <option key={s} disabled={Boolean(t.blockedBy) && s !== 'Por Fazer'}>{s}</option>)}
                  </select>
                ) : (
                  t.status
                ),
            },
          ]}
        />
      </Panel>
    </div>
  );
};

const CostsView: React.FC<{ ws: any; canEdit: boolean; onNotify: NotifyFn; reload: () => void }> = ({ ws, canEdit, onNotify, reload }) => {
  const m = ws.metrics;
  const [f, setF] = useState({ description: '', category: 'Serviços', plannedAmount: '', actualAmount: '', costDate: new Date().toISOString().slice(0, 10) });
  const add = async () => {
    if (await send(onNotify, `/api/projects/${ws.project.id}/costs`, 'POST', { ...f, plannedAmount: Number(f.plannedAmount || 0), actualAmount: Number(f.actualAmount || 0) }, 'Custo registado')) {
      setF({ ...f, description: '', plannedAmount: '', actualAmount: '' });
      reload();
    }
  };
  const used = m.budget ? ((m.actualCost + m.committed) / m.budget) * 100 : 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Field label="Orçamento">{kz(m.budget)}</Field>
        <Field label="Custo previsto (linhas)">{kz(m.plannedCost)}</Field>
        <Field label="Custo real">{kz(m.actualCost)}</Field>
        <Field label="Comprometido (compras)">{kz(m.committed)}</Field>
      </div>
      <div>
        <Meter pct={used} />
        <p className="text-[11px] mt-1 text-slate-600">{Math.round(used)}% do orçamento usado ou comprometido · desvio {m.costVariancePct}% · disponível {kz(m.remainingBudget)}</p>
      </div>
      <Panel title="Linhas de custo">
        <MiniTable
          rows={ws.costs}
          empty="Sem custos registados."
          cols={[
            { label: 'Data', render: (c: any) => c.costDate },
            { label: 'Descrição', render: (c: any) => `${c.description} · ${c.category}` },
            { label: 'Previsto', right: true, render: (c: any) => kz(c.plannedAmount) },
            { label: 'Real', right: true, render: (c: any) => kz(c.actualAmount) },
          ]}
        />
        {canEdit && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-[1fr_140px_120px_120px_130px_auto] gap-2 items-end">
            <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Descrição" className={inputCls} aria-label="Descrição" />
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={inputCls} aria-label="Categoria">{['Recursos humanos', 'Serviços', 'Equipamento', 'Licenças', 'Outros'].map((c) => <option key={c}>{c}</option>)}</select>
            <input type="number" min={0} value={f.plannedAmount} onChange={(e) => setF({ ...f, plannedAmount: e.target.value })} placeholder="Previsto" className={inputCls} aria-label="Previsto" />
            <input type="number" min={0} value={f.actualAmount} onChange={(e) => setF({ ...f, actualAmount: e.target.value })} placeholder="Real" className={inputCls} aria-label="Real" />
            <input type="date" value={f.costDate} onChange={(e) => setF({ ...f, costDate: e.target.value })} className={inputCls} aria-label="Data" />
            <Btn onClick={add} disabled={f.description.trim().length < 2}>Adicionar</Btn>
          </div>
        )}
      </Panel>
      {ws.purchaseOrders.length > 0 && (
        <Panel title="Compras do projecto">
          <MiniTable rows={ws.purchaseOrders} empty="" cols={[{ label: 'Ordem', render: (x: any) => <span className="font-mono">{x.code}</span> }, { label: 'Descrição', render: (x: any) => x.title }, { label: 'Estado', render: (x: any) => x.status }, { label: 'Total', right: true, render: (x: any) => kz(x.totalAmount) }]} />
        </Panel>
      )}
    </div>
  );
};

const RisksView: React.FC<{ ws: any; canEdit: boolean; onNotify: NotifyFn; reload: () => void }> = ({ ws, canEdit, onNotify, reload }) => {
  const [f, setF] = useState({ title: '', probability: '3', impact: '3', mitigation: '', ownerName: '' });
  const add = async () => {
    if (await send(onNotify, `/api/projects/${ws.project.id}/risks`, 'POST', { ...f, probability: Number(f.probability), impact: Number(f.impact) }, 'Risco registado')) {
      setF({ title: '', probability: '3', impact: '3', mitigation: '', ownerName: '' });
      reload();
    }
  };
  const setStatus = async (r: any, status: string) => (await send(onNotify, `/api/project-risks/${r.id}`, 'PATCH', { status }, 'Risco actualizado')) && reload();
  const escalate = async (r: any) => (await send<any>(onNotify, `/api/project-risks/${r.id}/escalate`, 'POST', {}, 'Risco escalado para o registo de riscos (IT Risk & Compliance)')) && reload();
  return (
    <Panel title="Registo de riscos do projecto" icon={<AlertTriangle className="w-4 h-4 text-amber-600" />}>
      <p className="text-[11px] text-slate-500 mb-2">Riscos com P×I ≥ 12 passam automaticamente para o registo de riscos da organização (IT Risk &amp; Compliance); os restantes podem ser escalados manualmente.</p>
      <MiniTable
        rows={ws.risks}
        empty="Sem riscos registados."
        cols={[
          { label: 'Risco', render: (r: any) => <span className="font-semibold">{r.title}</span> },
          { label: 'P×I', render: (r: any) => <Pill tone={r.score >= 20 ? 'red' : r.score >= 12 ? 'amber' : 'slate'}>{r.probability}×{r.impact} = {r.score}</Pill> },
          { label: 'Mitigação', render: (r: any) => r.mitigation || '—' },
          { label: 'Responsável', render: (r: any) => r.ownerName },
          {
            label: 'Registo GRC',
            render: (r: any) =>
              r.registerCode ? (
                <Pill tone="indigo">{r.registerCode}</Pill>
              ) : canEdit && ['Aberto', 'Em mitigação'].includes(r.status) ? (
                <button type="button" onClick={() => escalate(r)} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold bg-white hover:bg-slate-50">Escalar</button>
              ) : (
                '—'
              ),
          },
          {
            label: 'Estado',
            render: (r: any) =>
              canEdit ? (
                <select value={r.status} onChange={(e) => setStatus(r, e.target.value)} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white" aria-label="Estado">
                  {['Aberto', 'Em mitigação', 'Fechado', 'Materializado'].map((s) => <option key={s}>{s}</option>)}
                </select>
              ) : (
                r.status
              ),
          },
        ]}
      />
      {canEdit && (
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-[1fr_80px_80px_1fr_150px_auto] gap-2 items-end">
          <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Risco" className={inputCls} aria-label="Risco" />
          <select value={f.probability} onChange={(e) => setF({ ...f, probability: e.target.value })} className={inputCls} aria-label="Probabilidade">{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select>
          <select value={f.impact} onChange={(e) => setF({ ...f, impact: e.target.value })} className={inputCls} aria-label="Impacto">{[1, 2, 3, 4, 5].map((x) => <option key={x}>{x}</option>)}</select>
          <input value={f.mitigation} onChange={(e) => setF({ ...f, mitigation: e.target.value })} placeholder="Mitigação" className={inputCls} aria-label="Mitigação" />
          <input value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} placeholder="Responsável" className={inputCls} aria-label="Responsável" />
          <Btn onClick={add} disabled={f.title.trim().length < 3}>Adicionar</Btn>
        </div>
      )}
    </Panel>
  );
};

const ReportView: React.FC<{ ws: any; user: AuthUser }> = ({ ws, user }) => {
  const p = ws.project;
  const m = ws.metrics;
  const next = ws.tasks.filter((t: any) => t.status !== 'Concluído').slice(0, 6);
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 print:border-0 print:p-0" id="project-report">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-[11px] font-mono text-slate-500">{p.projectCode} · Relatório de estado · {new Date().toLocaleDateString('pt-PT')}</p>
          <h3 className="text-lg font-bold text-slate-900">{p.name}</h3>
          <p className="text-xs text-slate-600">Gestor: {p.managerName}{p.sponsorName ? ` · Patrocinador: ${p.sponsorName}` : ''} · Emitido por {user.fullName}</p>
        </div>
        <Btn variant="ghost" onClick={() => window.print()} className="print:hidden"><Printer className="w-3.5 h-3.5" /> Imprimir</Btn>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        <Field label="Saúde">{m.health}</Field>
        <Field label="Progresso / previsto">{m.progressPct}% / {m.expectedPct}%</Field>
        <Field label="Custo real / orçamento">{kz(m.actualCost)} / {kz(m.budget)}</Field>
        <Field label="Marcos concluídos">{m.milestones.done} de {m.milestones.total}</Field>
      </div>
      <p className="text-xs text-slate-700 mb-4"><strong>Objectivo:</strong> {p.objective}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <p className="text-xs font-bold text-slate-900 mb-1">Próximas entregas</p>
          <ul className="text-xs text-slate-700 space-y-1">{next.length ? next.map((t: any) => <li key={t.id}>{t.isMilestone ? '◆' : '•'} {t.title} — {t.dueDate}{t.overdue ? ' (em atraso)' : ''}{t.blockedBy ? ' (bloqueada)' : ''}</li>) : <li>Todas as tarefas concluídas.</li>}</ul>
        </div>
        <div>
          <p className="text-xs font-bold text-slate-900 mb-1">Principais riscos</p>
          <ul className="text-xs text-slate-700 space-y-1">{ws.risks.filter((r: any) => ['Aberto', 'Em mitigação'].includes(r.status)).slice(0, 5).map((r: any) => <li key={r.id}>• {r.title} ({r.score}) — {r.mitigation || 'sem mitigação definida'}</li>)}{!ws.risks.length && <li>Sem riscos registados.</li>}</ul>
        </div>
      </div>
      <p className="mt-4 text-[11px] text-slate-500">Desvio de prazo {m.scheduleVariance} p.p. · desvio de custo {m.costVariancePct}% · {m.tasks.overdue} tarefa(s) em atraso · {m.tasks.blocked} bloqueada(s).</p>
    </div>
  );
};
