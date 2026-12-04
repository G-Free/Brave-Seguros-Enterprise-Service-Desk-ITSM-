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

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

// ============================================================================
// MODULE 14 — IT FINANCIAL MANAGEMENT (AOA, USD, EUR)
// ============================================================================
export const ItFinancialModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, lookups, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [displayCurrency, setDisplayCurrency] = useState<'ORIGINAL' | 'AOA' | 'USD' | 'EUR'>('ORIGINAL');
  const [form, setForm] = useState({
    recordType: 'OPEX',
    category: 'Licenciamento',
    description: '',
    departmentId: '',
    budgetAmount: '5000000',
    actualAmount: '4800000',
    currency: 'AOA',
    roiPercent: '15',
  });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/financial'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar registos financeiros', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toAoa = (val: number, cur: string) =>
    cur === 'USD' ? val * 920 : cur === 'EUR' ? val * 985 : val;

  const formatConverted = (val: string | number, origCur: string) => {
    const n = Number(val);
    if (displayCurrency === 'ORIGINAL') return formatCurrency(n, origCur);
    const aoa = toAoa(n, origCur);
    if (displayCurrency === 'AOA') return formatCurrency(aoa, 'AOA');
    if (displayCurrency === 'USD') return formatCurrency(aoa / 920, 'USD');
    return formatCurrency(aoa / 985, 'EUR');
  };

  const totalBudgetAoa = rows.reduce((s, r) => s + toAoa(Number(r.budgetAmount), r.currency), 0);
  const totalActualAoa = rows.reduce((s, r) => s + toAoa(Number(r.actualAmount), r.currency), 0);
  const variancePct = totalBudgetAoa ? (((totalActualAoa - totalBudgetAoa) / totalBudgetAoa) * 100).toFixed(1) : '0.0';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/financial', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Registo financeiro guardado');
      setForm({ ...form, description: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao guardar lançamento financeiro', e.message);
    }
  };

  const buildFinExport = (): DocumentExportPayload => ({
    title: 'Relatório Financeiro de TI (CAPEX / OPEX & Desvios)',
    reference: `REL-FIN-${new Date().toISOString().slice(0, 10)}`,
    issuedBy: user.fullName,
    summaryPairs: [
      { label: 'Orçamento Global (AOA)', value: formatCurrency(totalBudgetAoa, 'AOA') },
      { label: 'Executado Global (AOA)', value: formatCurrency(totalActualAoa, 'AOA') },
      { label: 'Desvio Orçamental', value: `${variancePct}%` },
    ],
    columns: ['Referência', 'Tipo', 'Categoria', 'Descrição', 'Orçamento', 'Executado', 'ROI %'],
    rows: rows.map((r) => [
      r.refCode,
      r.recordType,
      r.category,
      r.description,
      formatCurrency(r.budgetAmount, r.currency),
      formatCurrency(r.actualAmount, r.currency),
      `${r.roiPercent}%`,
    ]),
  });

  return (
    <ModuleFrame
      moduleNumber="14"
      title="IT Financial Management"
      description="Orçamento de TI, CAPEX, OPEX, custos por serviço/departamento, desvios orçamentais e ROI em AOA e moedas configuráveis."
      kpis={[
        { label: 'Lançamentos', value: rows.length },
        { label: 'Orçamento (AOA)', value: `${(totalBudgetAoa / 1e6).toFixed(1)}M` },
        { label: 'Executado (AOA)', value: `${(totalActualAoa / 1e6).toFixed(1)}M`, tone: 'indigo' },
        { label: 'Desvio Global', value: `${variancePct}%`, tone: Number(variancePct) > 0 ? 'red' : 'emerald' },
        { label: 'Registos OPEX', value: rows.filter((r) => r.recordType === 'OPEX').length },
        { label: 'Registos CAPEX', value: rows.filter((r) => r.recordType === 'CAPEX').length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Lançamento"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildFinExport())}
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório Financeiro Consolidado de TI</h3>
          <p className="text-slate-600">Exporte o mapa de execução orçamental CAPEX/OPEX, desvios e ROI em PDF, Excel ou CSV.</p>
          <button
            type="button"
            onClick={() => onOpenExport(buildFinExport())}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
          >
            Abrir Pré-Visualização de Relatório
          </button>
        </div>
      ) : tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Novo Registo Orçamental / Custo de TI</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={form.recordType} onChange={(e) => setForm({ ...form, recordType: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="OPEX">OPEX (Operacional)</option>
              <option value="CAPEX">CAPEX (Capital / Activo)</option>
            </select>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {['Licenciamento', 'Infra-estrutura', 'Telecomunicações & Rede', 'Segurança Informática', 'Manutenção', 'Fornecedores'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="">Departamento (Opcional)</option>
              {lookups.departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <input required placeholder="Descrição do Custo / Iniciativa *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <input type="number" placeholder="Orçamento" value={form.budgetAmount} onChange={(e) => setForm({ ...form, budgetAmount: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input type="number" placeholder="Executado" value={form.actualAmount} onChange={(e) => setForm({ ...form, actualAmount: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="AOA">AOA</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
            <input type="number" placeholder="ROI %" value={form.roiPercent} onChange={(e) => setForm({ ...form, roiPercent: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar Lançamento</button>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-end gap-2">
            <span className="text-xs text-slate-600">Moeda de apresentação:</span>
            {(['ORIGINAL', 'AOA', 'USD', 'EUR'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setDisplayCurrency(c)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                  displayCurrency === c ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'
                }`}
              >
                {c === 'ORIGINAL' ? 'Original' : c}
              </button>
            ))}
          </div>
          <DataTable
            rows={rows}
            loading={loading}
            columns={[
              { key: 'ref', label: 'Ref.', render: (r) => <span className="font-mono font-bold">{r.refCode}</span> },
              {
                key: 'desc',
                label: 'Descrição & Categoria',
                render: (r) => (
                  <div>
                    <p className="font-semibold text-slate-900">{r.description}</p>
                    <p className="text-[11px] text-slate-500">{r.recordType} · {r.category} · {r.fiscalPeriod}</p>
                  </div>
                ),
              },
              { key: 'bud', label: 'Orçamento', align: 'right', render: (r) => formatConverted(r.budgetAmount, r.currency) },
              { key: 'act', label: 'Executado', align: 'right', render: (r) => formatConverted(r.actualAmount, r.currency) },
              { key: 'roi', label: 'ROI', align: 'right', render: (r) => `${r.roiPercent}%` },
            ]}
            searchFilter={(r, q) => r.refCode.toLowerCase().includes(q) || r.description.toLowerCase().includes(q)}
          />
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 15 — IT RISK & COMPLIANCE (5x5 Risk Matrix)
// ============================================================================
export const RiskComplianceModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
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
      setRows(await apiFetch('/api/risks'));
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
      moduleNumber="15"
      title="IT Risk & Compliance"
      description="Matriz de risco 5×5, controlos internos, evidências, não conformidades e auditorias alinhadas a COBIT, ISO 27001 e ISO/IEC 20000."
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
        </div>
      )}

      {/* Risk Detail & Mitigation Edit Modal */}
      {selectedRisk && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleSaveRisk} className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono font-bold text-amber-700">{selectedRisk.riskCode}</p>
                <h3 className="text-base font-extrabold text-slate-900">{selectedRisk.title}</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">{selectedRisk.framework} · Responsável: {selectedRisk.ownerName}</p>
              </div>
              <button type="button" onClick={() => setSelectedRisk(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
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
}> = ({ user, onNotify, onOpenExport }) => {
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
      moduleNumber="16"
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
            {viewMode === 'executive-dashboard' ? 'Governação & Direcção' : 'Módulo 17 · Analytics'}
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
