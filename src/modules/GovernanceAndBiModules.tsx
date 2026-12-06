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
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info, Plus, X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, countBy } from '../components/Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

// ============================================================================
// MODULE 15 — IT RISK & COMPLIANCE (5x5 Risk Matrix)
// ============================================================================
export const RiskRegisterModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: React.ComponentProps<typeof ModuleFrame>['sections'];
  onRisksLoaded?: (rows: any[]) => void;
}> = ({ user, onNotify, onOpenExport, sections, onRisksLoaded }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selectedRisk, setSelectedRisk] = useState<any | null>(null);
  const [riskEdit, setRiskEdit] = useState({
    likelihood: 3,
    impact: 4,
    status: 'Em Mitigação',
    evidenceRef: '',
    mitigationPlan: '',
  });
  const [form, setForm] = useState({
    title: '',
    category: 'Segurança & Acessos',
    framework: 'ISO 27001 / COBIT 2019 / ISO 20000',
    likelihood: 3,
    impact: 4,
    controlDescription: '',
    mitigationPlan: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const list = await apiFetch<any[]>('/api/risks');
      setRows(list);
      onRisksLoaded?.(list);
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar matriz de riscos', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openRiskModal = (r: any) => {
    setSelectedRisk(r);
    setRiskEdit({
      likelihood: r.likelihood ?? 3,
      impact: r.impact ?? 3,
      status: r.status || 'Em Mitigação',
      evidenceRef: r.evidenceRef || '',
      mitigationPlan: r.mitigationPlan || '',
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/risks', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Risco tecnológico registado na matriz');
      setForm({ ...form, title: '', controlDescription: '', mitigationPlan: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar risco', e.message);
    }
  };

  const handleSaveRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRisk) return;
    try {
      const updated = await apiFetch<any>(`/api/risks/${selectedRisk.id}`, {
        method: 'PATCH',
        body: JSON.stringify(riskEdit),
      });
      onNotify('success', 'Risco e mitigação actualizados', `${updated.riskCode} · Exposição ${updated.exposureScore} (${updated.exposureLevel})`);
      setSelectedRisk(null);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar risco', e.message);
    }
  };

  const buildRiskExport = (): DocumentExportPayload => ({
    title: 'Matriz de Riscos Tecnológicos & Conformidade',
    reference: `REL-GRC-${new Date().toISOString().slice(0, 10)}`,
    issuedBy: user.fullName,
    columns: ['Código', 'Risco', 'Enquadramento', 'Prob.', 'Impacto', 'Exposição', 'Estado'],
    rows: rows.map((r) => [r.riskCode, r.title, r.framework, r.likelihood, r.impact, `${r.exposureScore} (${r.exposureLevel})`, r.status]),
  });

  return (
    <ModuleFrame
      title="IT Risk & Compliance"
      description="Matriz de risco 5×5, controlos internos, evidências, não conformidades e auditorias alinhadas a COBIT, ISO 27001 e ISO/IEC 20000."
      sections={sections}
      kpis={[
        { label: 'Total Riscos', value: rows.length },
        { label: 'Críticos (≥15)', value: rows.filter((r) => r.exposureLevel === 'Crítico').length, tone: 'red' },
        { label: 'Altos (10–14)', value: rows.filter((r) => r.exposureLevel === 'Alto').length, tone: 'amber' },
        { label: 'Em Mitigação', value: rows.filter((r) => r.status === 'Em Mitigação').length, tone: 'indigo' },
        { label: 'Controlados', value: rows.filter((r) => r.status === 'Controlado').length, tone: 'emerald' },
        { label: 'Exposição Média', value: rows.length ? (rows.reduce((s, r) => s + r.exposureScore, 0) / rows.length).toFixed(1) : '0' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Registar Risco"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildRiskExport())}
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório de Riscos & Conformidade GRC</h3>
          <p className="text-slate-600">Exporte a matriz 5×5 completa, níveis de exposição e planos de mitigação em PDF, Excel ou CSV.</p>
          <button
            type="button"
            onClick={() => onOpenExport(buildRiskExport())}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
          >
            Abrir Pré-Visualização de Relatório
          </button>
        </div>
      ) : tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Registar Risco & Controlo</h3>
          <input required placeholder="Descrição do Risco Tecnológico *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input placeholder="Enquadramento (COBIT / ISO)" value={form.framework} onChange={(e) => setForm({ ...form, framework: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <div>
              <label className="block text-[11px] mb-1">Probabilidade (1-5)</label>
              <input type="number" min={1} max={5} value={form.likelihood} onChange={(e) => setForm({ ...form, likelihood: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            </div>
            <div>
              <label className="block text-[11px] mb-1">Impacto (1-5)</label>
              <input type="number" min={1} max={5} value={form.impact} onChange={(e) => setForm({ ...form, impact: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            </div>
          </div>
          <input placeholder="Controlo Interno Associado" value={form.controlDescription} onChange={(e) => setForm({ ...form, controlDescription: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <input placeholder="Plano de Mitigação" value={form.mitigationPlan} onChange={(e) => setForm({ ...form, mitigationPlan: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar Risco</button>
        </form>
      ) : (
        <div className="space-y-5">
          {/* Disclaimer + 5x5 Matrix */}
          <div className="p-3.5 rounded-xl bg-slate-900 text-slate-200 text-xs flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Enquadramento metodológico COBIT 2019, ISO/IEC 27001 e ISO/IEC 20000: a disponibilização de controlos e evidências apoia a governação interna e não implica certificação formal automática.
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Matriz de Calor de Risco (5×5 · Probabilidade × Impacto)</h3>
            <div className="grid grid-cols-6 gap-1.5 max-w-xl text-center text-xs">
              <div className="p-2 font-bold text-slate-500">P \ I</div>
              {[1, 2, 3, 4, 5].map((imp) => (
                <div key={imp} className="p-2 font-mono font-bold text-slate-700">I={imp}</div>
              ))}
              {[5, 4, 3, 2, 1].map((prob) => (
                <React.Fragment key={prob}>
                  <div className="p-2 font-mono font-bold text-slate-700">P={prob}</div>
                  {[1, 2, 3, 4, 5].map((imp) => {
                    const score = prob * imp;
                    const countInCell = rows.filter((r) => r.likelihood === prob && r.impact === imp).length;
                    const bg =
                      score >= 15
                        ? 'bg-red-100 text-red-900 border-red-300'
                        : score >= 10
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : score >= 5
                        ? 'bg-indigo-50 text-indigo-900 border-indigo-200'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-200';
                    return (
                      <div key={`${prob}-${imp}`} className={`p-2 rounded-lg border font-mono ${bg}`}>
                        <div className="text-[10px] opacity-70">{score}</div>
                        <div className="font-bold">{countInCell > 0 ? `${countInCell} risco(s)` : '—'}</div>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>

          {tab === 'overview' ? (
            <OverviewGrid>
              <ChartCard title="Riscos por nível de exposição" empty={!rows.length}>
                <DonutChartBlock data={countBy(rows, 'exposureLevel')} />
              </ChartCard>
              <ChartCard title="Estado de tratamento" empty={!rows.length}>
                <BarChartBlock data={countBy(rows, 'status')} semantic bars={[{ key: 'value', label: 'Riscos' }]} />
              </ChartCard>
              <ChartCard title="Riscos por categoria" empty={!rows.length}>
                <BarChartBlock data={countBy(rows, 'category', 6)} horizontal bars={[{ key: 'value', label: 'Riscos', color: '#6366f1' }]} />
              </ChartCard>
              <ChartCard title="Maior exposição" subtitle="Probabilidade x impacto" className="lg:col-span-2">
                <BarChartBlock
                  horizontal
                  data={[...rows].sort((a, b) => b.exposureScore - a.exposureScore).slice(0, 6).map((r) => ({ name: r.riskCode, value: r.exposureScore }))}
                  bars={[{ key: 'value', label: 'Exposição', color: '#ef4444' }]}
                />
              </ChartCard>
              <ChartCard title="Enquadramento normativo">
                <RankList data={countBy(rows, 'framework', 6)} />
              </ChartCard>
            </OverviewGrid>
          ) : (
            <DataTable
              rows={rows}
              loading={loading}
              onRowClick={openRiskModal}
              columns={[
                { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.riskCode}</span> },
                {
                  key: 'title',
                  label: 'Risco & Controlo',
                  render: (r) => (
                    <div>
                      <p className="font-semibold text-slate-900">{r.title}</p>
                      <p className="text-[11px] text-slate-500">{r.framework} · Evidência: {r.evidenceRef || 'Pendente'}</p>
                    </div>
                  ),
                },
                { key: 'score', label: 'Exposição', align: 'right', render: (r) => `${r.exposureScore} (${r.likelihood}×${r.impact})` },
                { key: 'lvl', label: 'Nível', render: (r) => <StatusTag value={r.exposureLevel} /> },
                { key: 'st', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
              ]}
              searchFilter={(r, q) => r.riskCode.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)}
            />
          )}
        </div>
      )}

      {/* Risk Detail & Mitigation Edit Modal */}
      {selectedRisk && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelectedRisk(null)}>
          <form onSubmit={handleSaveRisk} role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 -mx-6 -mt-6 px-6 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono font-bold text-amber-400">{selectedRisk.riskCode}</p>
                <h3 className="text-base font-bold">{selectedRisk.title}</h3>
                <p className="text-[11px] text-slate-300 mt-0.5">{selectedRisk.framework} · Responsável: {selectedRisk.ownerName}</p>
              </div>
              <button type="button" onClick={() => setSelectedRisk(null)} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Fechar">
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedRisk.controlDescription && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <span className="font-bold text-slate-700">Controlo Interno:</span> {selectedRisk.controlDescription}
              </div>
            )}

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Probabilidade (1-5)</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={riskEdit.likelihood}
                  onChange={(e) => setRiskEdit({ ...riskEdit, likelihood: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Impacto (1-5)</label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={riskEdit.impact}
                  onChange={(e) => setRiskEdit({ ...riskEdit, impact: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Estado</label>
                <select
                  value={riskEdit.status}
                  onChange={(e) => setRiskEdit({ ...riskEdit, status: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                >
                  {['Em Mitigação', 'Controlado', 'Aceite', 'Crítico Aberto'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="text-xs space-y-2">
              <div>
                <label className="block font-semibold mb-1">Referência de Evidência / Auditoria</label>
                <input
                  value={riskEdit.evidenceRef}
                  onChange={(e) => setRiskEdit({ ...riskEdit, evidenceRef: e.target.value })}
                  placeholder="Ex: EVD-AUD-2026-041"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Plano de Mitigação</label>
                <textarea
                  rows={2}
                  value={riskEdit.mitigationPlan}
                  onChange={(e) => setRiskEdit({ ...riskEdit, mitigationPlan: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-xs font-mono text-slate-600">
                Nova Exposição: <strong className="text-slate-900">{riskEdit.likelihood * riskEdit.impact}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setSelectedRisk(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">
                  Cancelar
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
                  Guardar Alterações
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 16 — PROJECT & TASK MANAGEMENT (Kanban & Gantt)
// ============================================================================
export const ProjectsTasksModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };
}> = ({ user, onNotify, onOpenExport, sections}) => {
  const [data, setData] = useState<{ projects: any[]; tasks: any[] }>({ projects: [], tasks: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [viewMode, setViewMode] = useState<'kanban' | 'gantt'>('kanban');
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [projForm, setProjForm] = useState({ name: '', objective: '', startDate: '2026-12-01', endDate: '2027-03-31', budget: '10000000' });
  const [taskForm, setTaskForm] = useState({
    projectId: '',
    title: '',
    assigneeName: user.fullName,
    priority: 'Média',
    startDate: '2026-12-04',
    dueDate: '2026-12-20',
    isMilestone: false,
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ projects: any[]; tasks: any[] }>('/api/projects');
      setData(res);
      if (res.projects.length && !taskForm.projectId) {
        setTaskForm((prev) => ({ ...prev, projectId: String(res.projects[0].id) }));
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar projectos e tarefas', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const moveTask = async (taskId: number, status: string) => {
    try {
      await apiFetch(`/api/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      onNotify('success', `Tarefa movida para "${status}"`);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao mover tarefa', e.message);
    }
  };

  const handleCreateProj = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/projects', { method: 'POST', body: JSON.stringify(projForm) });
      onNotify('success', 'Projecto criado');
      setProjForm({ ...projForm, name: '', objective: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar projecto', e.message);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProjectId = taskForm.projectId || String(data.projects[0]?.id || '');
    if (!targetProjectId) {
      onNotify('error', 'Crie primeiro um projecto para associar tarefas');
      return;
    }
    try {
      await apiFetch(`/api/projects/${targetProjectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify(taskForm),
      });
      onNotify('success', taskForm.isMilestone ? 'Marco adicionado ao projecto' : 'Tarefa criada com sucesso');
      setTaskForm({ ...taskForm, title: '', isMilestone: false });
      setShowTaskForm(false);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao adicionar tarefa', e.message);
    }
  };

  const kanbanCols = ['Por Fazer', 'Em Progresso', 'Revisão', 'Concluído'];

  const buildProjExport = (): DocumentExportPayload => ({
    title: 'Relatório de Progresso — Projectos & Tarefas de TI',
    reference: `REL-PRJ-${new Date().toISOString().slice(0, 10)}`,
    issuedBy: user.fullName,
    columns: ['Código', 'Projecto', 'Gestor', 'Início', 'Fim', 'Execução %', 'Estado'],
    rows: data.projects.map((p) => [p.projectCode, p.name, p.managerName, p.startDate, p.endDate, `${p.progressPct}%`, p.status]),
  });

  return (
    <ModuleFrame
      sections={sections}
      title="Project & Task Management"
      description="Gestão de projectos tecnológicos, marcos, dependências, quadro Kanban interactivo, cronograma Gantt e ligação a mudanças/incidentes."
      kpis={[
        { label: 'Projectos', value: data.projects.length },
        { label: 'Em Curso', value: data.projects.filter((p) => p.status === 'Em Curso').length, tone: 'indigo' },
        { label: 'Tarefas Totais', value: data.tasks.length },
        { label: 'Concluídas', value: data.tasks.filter((t) => t.status === 'Concluído').length, tone: 'emerald' },
        { label: 'Marcos', value: data.tasks.filter((t) => t.isMilestone).length, tone: 'amber' },
        { label: 'Execução Média', value: data.projects.length ? `${Math.round(data.projects.reduce((s, p) => s + p.progressPct, 0) / data.projects.length)}%` : '0%', tone: 'emerald' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Projecto"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildProjExport())}
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório de Execução de Projectos & Marcos</h3>
          <p className="text-slate-600">Exporte o portfólio de projectos de TI, percentagens de conclusão e prazos em PDF, Excel ou CSV.</p>
          <button
            type="button"
            onClick={() => onOpenExport(buildProjExport())}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
          >
            Abrir Pré-Visualização de Relatório
          </button>
        </div>
      ) : tab === 'create' ? (
        <form onSubmit={handleCreateProj} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Criar Novo Projecto de TI</h3>
          <input required placeholder="Nome do Projecto *" value={projForm.name} onChange={(e) => setProjForm({ ...projForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <textarea rows={2} required placeholder="Objectivo estratégico *" value={projForm.objective} onChange={(e) => setProjForm({ ...projForm, objective: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-3 gap-3">
            <input type="date" value={projForm.startDate} onChange={(e) => setProjForm({ ...projForm, startDate: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input type="date" value={projForm.endDate} onChange={(e) => setProjForm({ ...projForm, endDate: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input type="number" placeholder="Orçamento (AOA)" value={projForm.budget} onChange={(e) => setProjForm({ ...projForm, budget: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Criar Projecto</button>
        </form>
      ) : tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Projectos por estado" empty={!data.projects.length}>
            <DonutChartBlock data={countBy(data.projects, 'status')} />
          </ChartCard>
          <ChartCard title="Progresso por projecto" subtitle="% concluído" className="lg:col-span-2" empty={!data.projects.length}>
            <BarChartBlock horizontal data={data.projects.slice(0, 8).map((p) => ({ name: p.name, value: p.progressPct }))} bars={[{ key: 'value', label: 'Progresso %', color: '#10b981' }]} />
          </ChartCard>
          <ChartCard title="Tarefas por estado" empty={!data.tasks.length}>
            <BarChartBlock data={countBy(data.tasks, 'status')} semantic bars={[{ key: 'value', label: 'Tarefas' }]} />
          </ChartCard>
          <ChartCard title="Tarefas por prioridade" empty={!data.tasks.length}>
            <DonutChartBlock data={countBy(data.tasks, 'priority')} />
          </ChartCard>
          <ChartCard title="Carga por responsável" subtitle="Tarefas por concluir">
            <RankList data={countBy(data.tasks.filter((t) => t.status !== 'Concluída' && t.status !== 'Concluído'), 'assigneeName', 6)} />
          </ChartCard>
          <ChartCard title="Orçamento por projecto" subtitle="Valor orçamentado" className="lg:col-span-2 xl:col-span-3" empty={!data.projects.length}>
            <BarChartBlock data={data.projects.slice(0, 10).map((p) => ({ name: p.projectCode, value: Number(p.budget) || 0 }))} bars={[{ key: 'value', label: 'Orçamento', color: '#0f172a' }]} />
          </ChartCard>
        </OverviewGrid>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${viewMode === 'kanban' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Quadro Kanban
              </button>
              <button
                type="button"
                onClick={() => setViewMode('gantt')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${viewMode === 'gantt' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                Cronograma Gantt
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowTaskForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>{showTaskForm ? 'Fechar Formulário de Tarefa' : 'Nova Tarefa / Marco'}</span>
            </button>
          </div>

          {showTaskForm && (
            <form onSubmit={handleCreateTask} className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end text-xs">
              <div className="md:col-span-1">
                <label className="block text-[11px] font-semibold mb-1">Projecto</label>
                <select
                  value={taskForm.projectId}
                  onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                >
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.projectCode} · {p.name}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-semibold mb-1">Título da Tarefa / Marco *</label>
                <input
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="Ex: Migração Firewall DC Luanda"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Prioridade</label>
                <select
                  value={taskForm.priority}
                  onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                >
                  {['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Prazo Final</label>
                <input
                  type="date"
                  value={taskForm.dueDate}
                  onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taskForm.isMilestone}
                    onChange={(e) => setTaskForm({ ...taskForm, isMilestone: e.target.checked })}
                  />
                  <span>Marco</span>
                </label>
                <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold">
                  Adicionar
                </button>
              </div>
            </form>
          )}

          {viewMode === 'kanban' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {kanbanCols.map((col) => {
                const colTasks = data.tasks.filter((t) => t.status === col);
                return (
                  <div key={col} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900">{col}</span>
                      <span className="text-xs font-mono text-slate-500">{colTasks.length}</span>
                    </div>
                    <div className="space-y-2.5">
                      {colTasks.map((tk) => (
                        <div key={tk.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-amber-700 font-bold">
                              {tk.isMilestone ? '◆ MARCO' : tk.priority}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">{tk.dueDate}</span>
                          </div>
                          <p className="font-semibold text-slate-900">{tk.title}</p>
                          <p className="text-[11px] text-slate-500">{tk.assigneeName}</p>
                          <select
                            value={tk.status}
                            onChange={(e) => moveTask(tk.id, e.target.value)}
                            className="w-full px-2 py-1 rounded border border-slate-200 bg-white text-[11px]"
                          >
                            {kanbanCols.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Cronograma Gantt — Tarefas & Marcos</h3>
              <div className="space-y-2.5">
                {data.tasks.map((tk) => (
                  <div key={tk.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                    <div className="col-span-5 truncate font-medium text-slate-800">
                      {tk.isMilestone ? '◆ ' : ''}{tk.title}
                    </div>
                    <div className="col-span-5 bg-slate-100 rounded-lg h-6 overflow-hidden relative">
                      <div
                        className={`h-full rounded-lg ${tk.status === 'Concluído' ? 'bg-emerald-600' : 'bg-slate-900'}`}
                        style={{ width: `${Math.max(12, tk.progressPct)}%` }}
                      />
                      <span className="absolute inset-0 flex items-center px-2 text-[10px] font-mono text-white mix-blend-difference">
                        {tk.startDate} → {tk.dueDate} ({tk.progressPct}%)
                      </span>
                    </div>
                    <div className="col-span-2 text-right">
                      <StatusTag value={tk.status} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <DataTable
            rows={data.projects}
            loading={loading}
            columns={[
              { key: 'code', label: 'Código', render: (p) => <span className="font-mono font-bold">{p.projectCode}</span> },
              {
                key: 'name',
                label: 'Projecto & Referências',
                render: (p) => (
                  <div>
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    <p className="text-[11px] text-slate-500">Ligações: {p.linkedRefs || '—'}</p>
                  </div>
                ),
              },
              { key: 'mgr', label: 'Gestor', render: (p) => p.managerName },
              { key: 'prog', label: 'Execução', align: 'right', render: (p) => `${p.progressPct}%` },
              { key: 'st', label: 'Estado', render: (p) => <StatusTag value={p.status} /> },
            ]}
            searchFilter={(p, q) => p.projectCode.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)}
          />
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 17 (REPORTS & BI) + INDEPENDENT EXECUTIVE DASHBOARD
// ============================================================================
const PIE_COLORS = ['#DC2626', '#D97706', '#2563EB', '#059669', '#475569'];

export const ReportsAndExecutiveModule: React.FC<{
  mode: 'reports-bi' | 'executive-dashboard';
  user: AuthUser;
  lookups: LookupsData;
  onNotify?: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ mode, user, lookups, onNotify, onOpenExport }) => {
  const [viewMode, setViewMode] = useState<'reports-bi' | 'executive-dashboard'>(mode);
  const [data, setData] = useState<any>(null);
  const [deptFilter, setDeptFilter] = useState('');
  const [prioFilter, setPrioFilter] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setViewMode(mode);
  }, [mode]);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (deptFilter) qs.set('departmentId', deptFilter);
      if (prioFilter) qs.set('priority', prioFilter);
      setData(await apiFetch(`/api/reports/overview?${qs.toString()}`));
    } catch (e: any) {
      onNotify?.('error', 'Erro ao carregar indicadores executivos', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [deptFilter, prioFilter]);

  const k = data?.kpis || {};
  const charts = data?.charts || { byPriority: [], byDepartment: [], assetsByCategory: [], monthlyTrend: [] };

  const exportBi = () => {
    onOpenExport({
      title: viewMode === 'executive-dashboard' ? 'Relatório Executivo Consolidado de TI' : 'Centro de Relatórios & Business Intelligence',
      reference: `REL-EXEC-${new Date().toISOString().slice(0, 10)}`,
      issuedBy: user.fullName,
      summaryPairs: [
        { label: 'Volume de Tickets', value: String(k.totalTickets ?? 0) },
        { label: 'Cumprimento SLA', value: `${k.slaCompliancePct ?? 100}%` },
        { label: 'Disponibilidade Média', value: `${k.serviceAvailabilityPct ?? 99.9}%` },
        { label: 'Satisfação CSAT', value: `${k.csatScore ?? 4.8}/5` },
        { label: 'Custos Executados (AOA)', value: formatCurrency(k.totalAoaSpend ?? 0, 'AOA') },
      ],
      columns: ['Departamento', 'Tickets Abertos', 'Tickets Concluídos'],
      rows: charts.byDepartment.map((d: any) => [d.fullName, d.abertos, d.concluidos]),
    });
  };

  return (
    <div className="space-y-5">
      {/* Header & Executive Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-amber-700 font-semibold">
            {viewMode === 'executive-dashboard' ? 'Governação & Direcção' : 'Relatórios & Analytics'}
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
            {viewMode === 'executive-dashboard'
              ? 'Dashboard Executivo de Gestão de TI'
              : 'Reports & Business Intelligence'}
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Indicadores consolidados em tempo real a partir da base PostgreSQL para decisão estratégica.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setViewMode('reports-bi')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                viewMode === 'reports-bi' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Relatórios BI
            </button>
            <button
              type="button"
              onClick={() => setViewMode('executive-dashboard')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                viewMode === 'executive-dashboard' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Visão Executiva
            </button>
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium"
          >
            <option value="">Todos Departamentos</option>
            {lookups.departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>

          <select
            value={prioFilter}
            onChange={(e) => setPrioFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium"
          >
            <option value="">Todas Prioridades</option>
            {['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={exportBi}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
          >
            Exportar Relatório Executivo
          </button>
        </div>
      </div>

      {/* 12 Executive KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Volume Tickets', val: k.totalTickets ?? '—' },
          { label: 'Em Aberto', val: k.openTickets ?? '—' },
          { label: 'Críticos Activos', val: k.criticalTickets ?? '—' },
          { label: 'Cumprimento SLA', val: `${k.slaCompliancePct ?? 100}%` },
          { label: 'TM Resposta', val: `${k.avgResponseMinutes ?? 24} min` },
          { label: 'TM Resolução', val: `${k.avgResolutionHours ?? 4.2} h` },
          { label: 'Resolução 1.º Cont.', val: `${k.firstContactResolutionPct ?? 68}%` },
          { label: 'Disponibilidade', val: `${k.serviceAvailabilityPct ?? 99.9}%` },
          { label: 'CSAT Utilizadores', val: `${k.csatScore ?? 4.8} / 5` },
          { label: 'Mudanças Sucesso', val: k.successfulChanges ?? '—' },
          { label: 'Problemas Recorr.', val: k.recurringProblems ?? '—' },
          { label: 'Custos TI (AOA)', val: `${((k.totalAoaSpend ?? 0) / 1e6).toFixed(1)}M` },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl border border-slate-200 p-3.5">
            <p className="text-[11px] text-slate-500 truncate">{item.label}</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
              {loading ? '...' : item.val}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Tickets por Departamento (Abertos vs Concluídos)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.byDepartment}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="abertos" name="Em Aberto" fill="#0F172A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="concluidos" name="Concluídos" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Evolução Mensal de Atendimento & Cumprimento SLA (%)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="abertos" name="Abertos" stroke="#0F172A" strokeWidth={2} />
                <Line type="monotone" dataKey="resolvidos" name="Resolvidos" stroke="#059669" strokeWidth={2} />
                <Line type="monotone" dataKey="sla" name="SLA %" stroke="#D97706" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Distribuição por Prioridade</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts.byPriority} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={85} label>
                  {charts.byPriority.map((_: any, index: number) => (
                    <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-4">Activos por Categoria & Tendência</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.assetsByCategory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="value" name="Activos" stroke="#0F172A" fill="#F59E0B" fillOpacity={0.25} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
