/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileWarning, Paperclip } from 'lucide-react';
import { apiFetch, formatCurrency, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { can } from '../lib/permissions';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { RecordDocuments } from '../components/RecordDocuments';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, sumBy } from '../components/Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

const CATEGORIES = ['Licenciamento', 'Infra-estrutura', 'Telecomunicações & Rede', 'Segurança Informática', 'Manutenção', 'Fornecedores', 'Projectos', 'Formação'];
const STATUSES = ['Planeado', 'Aprovado', 'Em execução', 'Pago', 'Cancelado'];
const RATES: Record<string, number> = { AOA: 1, USD: 920, EUR: 985 };
const toAoa = (val: number | string, cur: string) => (Number(val) || 0) * (RATES[cur] || 1);
const millions = (n: number) => `${(n / 1e6).toFixed(1)}M`;

type DocCounts = Record<number, { total: number; contracts: number }>;

const emptyForm = {
  recordType: 'OPEX',
  category: 'Licenciamento',
  description: '',
  departmentId: '',
  vendorId: '',
  contractId: '',
  budgetAmount: '',
  actualAmount: '',
  currency: 'AOA',
  roiPercent: '',
  fiscalPeriod: `${new Date().getFullYear()}-Q${Math.floor(new Date().getMonth() / 3) + 1}`,
  status: 'Aprovado',
  invoiceRef: '',
  varianceNotes: '',
};

export const ItFinancialModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };
}> = ({ user, lookups, onNotify, onOpenExport, sections}) => {
  const [rows, setRows] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [docCounts, setDocCounts] = useState<DocCounts>({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [displayCurrency, setDisplayCurrency] = useState<'ORIGINAL' | 'AOA' | 'USD' | 'EUR'>('ORIGINAL');
  const [form, setForm] = useState({ ...emptyForm });
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [fin, counts] = await Promise.all([
        apiFetch<any[]>('/api/financial?limit=500'),
        apiFetch<DocCounts>('/api/attachments/counts?entityType=financial_record').catch(() => ({})),
      ]);
      setRows(fin);
      setDocCounts(counts);
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar registos financeiros', e.message);
    } finally {
      setLoading(false);
    }
    // Vendors/contracts are optional context (only if the role can see that module).
    apiFetch<any>('/api/contracts-vendors')
      .then((r) => {
        setVendors(r.vendors || []);
        setContracts(r.contracts || []);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  const fmt = (val: string | number, origCur: string) => {
    if (displayCurrency === 'ORIGINAL') return formatCurrency(Number(val), origCur);
    return formatCurrency(toAoa(val, origCur) / RATES[displayCurrency], displayCurrency);
  };

  const active = rows.filter((r) => r.status !== 'Cancelado');
  const totalBudgetAoa = active.reduce((s, r) => s + toAoa(r.budgetAmount, r.currency), 0);
  const totalActualAoa = active.reduce((s, r) => s + toAoa(r.actualAmount, r.currency), 0);
  const variancePct = totalBudgetAoa ? (((totalActualAoa - totalBudgetAoa) / totalBudgetAoa) * 100).toFixed(1) : '0.0';
  const withContract = rows.filter((r) => r.contractId || docCounts[r.id]?.contracts).length;
  const missingDocs = rows.filter((r) => !docCounts[r.id]?.total).length;

  const deptName = (id: number | null) => lookups.departments.find((d) => d.id === id)?.name || 'Sem departamento';
  const vendorName = (id: number | null) => vendors.find((v) => v.id === id)?.name;

  const charts = useMemo(() => {
    const byCategory = CATEGORIES.map((c) => {
      const inCat = active.filter((r) => r.category === c);
      return {
        name: c.length > 14 ? `${c.slice(0, 13)}…` : c,
        Orçamento: Math.round(inCat.reduce((s, r) => s + toAoa(r.budgetAmount, r.currency), 0)),
        Executado: Math.round(inCat.reduce((s, r) => s + toAoa(r.actualAmount, r.currency), 0)),
      };
    }).filter((d) => d.Orçamento || d.Executado);
    const capexOpex = sumBy(active, (r) => r.recordType, (r) => toAoa(r.actualAmount, r.currency));
    const byDept = sumBy(active, (r) => deptName(r.departmentId), (r) => toAoa(r.actualAmount, r.currency), 6);
    const periods = [...new Set(active.map((r) => r.fiscalPeriod))].sort();
    const byPeriod = periods.map((p) => {
      const inP = active.filter((r) => r.fiscalPeriod === p);
      return {
        name: p,
        Orçamento: Math.round(inP.reduce((s, r) => s + toAoa(r.budgetAmount, r.currency), 0)),
        Executado: Math.round(inP.reduce((s, r) => s + toAoa(r.actualAmount, r.currency), 0)),
      };
    });
    const overruns = active
      .map((r) => ({ name: `${r.refCode} · ${r.description}`, value: toAoa(r.actualAmount, r.currency) - toAoa(r.budgetAmount, r.currency) }))
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
    const status = sumBy(rows, (r) => r.status || 'Aprovado', () => 1);
    return { byCategory, capexOpex, byDept, byPeriod, overruns, status };
  }, [rows, lookups.departments]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<any>('/api/financial', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Lançamento registado', `${created.refCode}. Anexe agora o contrato ou a factura.`);
      setForm({ ...emptyForm });
      setTab('records');
      await load();
      setSelectedId(created.id);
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
      { label: 'Lançamentos sem documentos', value: String(missingDocs) },
    ],
    columns: ['Referência', 'Tipo', 'Categoria', 'Descrição', 'Estado', 'Orçamento', 'Executado', 'Docs'],
    rows: rows.map((r) => [
      r.refCode,
      r.recordType,
      r.category,
      r.description,
      r.status || 'Aprovado',
      formatCurrency(r.budgetAmount, r.currency),
      formatCurrency(r.actualAmount, r.currency),
      docCounts[r.id]?.total || 0,
    ]),
  });

  const contractsForVendor = form.vendorId ? contracts.filter((c) => String(c.vendorId) === form.vendorId) : contracts;

  return (
    <ModuleFrame
      sections={sections}
      title="IT Financial Management"
      description="Orçamento de TI, CAPEX, OPEX, custos por serviço/departamento, desvios orçamentais, contratos e documentos de suporte."
      alerts={
        missingDocs > 0 && !loading
          ? [{ label: `${missingDocs} lançamento(s) sem contrato, factura ou outro documento anexado`, severity: 'warning' }]
          : []
      }
      kpis={[
        { label: 'Lançamentos', value: rows.length },
        { label: 'Orçamento (AOA)', value: millions(totalBudgetAoa) },
        { label: 'Executado (AOA)', value: millions(totalActualAoa), tone: 'indigo' },
        { label: 'Desvio Global', value: `${variancePct}%`, tone: Number(variancePct) > 0 ? 'red' : 'emerald' },
        { label: 'Com contrato', value: withContract, tone: 'emerald' },
        { label: 'Sem documentos', value: missingDocs, tone: missingDocs ? 'amber' : 'default' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Lançamento"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildFinExport())}
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Orçamento vs executado por categoria" subtitle="Valores convertidos para AOA" className="lg:col-span-2" empty={!charts.byCategory.length}>
            <BarChartBlock
              data={charts.byCategory}
              bars={[
                { key: 'Orçamento', label: 'Orçamento', color: '#cbd5e1' },
                { key: 'Executado', label: 'Executado', color: '#0f172a' },
              ]}
              valueFormatter={(v) => formatCurrency(v, 'AOA')}
            />
          </ChartCard>
          <ChartCard title="CAPEX vs OPEX" subtitle="Executado (AOA)" empty={!charts.capexOpex.length}>
            <DonutChartBlock data={charts.capexOpex} semantic={false} />
          </ChartCard>
          <ChartCard title="Execução por período fiscal" empty={!charts.byPeriod.length}>
            <BarChartBlock
              data={charts.byPeriod}
              bars={[
                { key: 'Orçamento', label: 'Orçamento', color: '#cbd5e1' },
                { key: 'Executado', label: 'Executado', color: '#f59e0b' },
              ]}
              valueFormatter={(v) => formatCurrency(v, 'AOA')}
            />
          </ChartCard>
          <ChartCard title="Custo por departamento" subtitle="Top 6, executado (AOA)">
            <RankList data={charts.byDept} format={(v) => millions(v)} />
          </ChartCard>
          <ChartCard title="Maiores desvios acima do orçamento" subtitle="Executado menos orçamento (AOA)">
            <RankList data={charts.overruns} format={(v) => `+${millions(v)}`} />
          </ChartCard>
          <ChartCard title="Lançamentos por estado" empty={!charts.status.length}>
            <DonutChartBlock data={charts.status} />
          </ChartCard>
          <ChartCard title="Documentação de suporte" subtitle="Lançamentos com e sem documentos anexados" className="lg:col-span-2">
            <BarChartBlock
              horizontal
              height={140}
              data={[
                { name: 'Com contrato', value: withContract },
                { name: 'Com documentos', value: rows.length - missingDocs },
                { name: 'Sem documentos', value: missingDocs },
              ]}
              bars={[{ key: 'value', label: 'Lançamentos', color: '#0f172a' }]}
            />
          </ChartCard>
        </OverviewGrid>
      )}

      {tab === 'reports' && (
        <ReportsPanel
          title="Relatório Financeiro Consolidado de TI"
          description="Mapa de execução orçamental CAPEX/OPEX, desvios, estado de cada lançamento e número de documentos anexados."
          highlights={[
            { label: 'Orçamento (AOA)', value: millions(totalBudgetAoa) },
            { label: 'Executado (AOA)', value: millions(totalActualAoa) },
            { label: 'Desvio', value: `${variancePct}%` },
            { label: 'Sem documentos', value: missingDocs },
          ]}
          onPreview={() => onOpenExport(buildFinExport())}
        />
      )}

      {tab === 'create' && (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Novo lançamento orçamental / custo de TI</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">Depois de guardar, o detalhe abre para anexar o contrato, a factura ou outros documentos.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label>
              <span className={labelCls}>Tipo</span>
              <select value={form.recordType} onChange={(e) => setForm({ ...form, recordType: e.target.value })} className={inputCls}>
                <option value="OPEX">OPEX (Operacional)</option>
                <option value="CAPEX">CAPEX (Investimento)</option>
              </select>
            </label>
            <label>
              <span className={labelCls}>Categoria</span>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Departamento</span>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                <option value="">— Opcional —</option>
                {lookups.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Descrição do custo / iniciativa *</span>
            <input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label>
              <span className={labelCls}>Fornecedor</span>
              <select value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value, contractId: '' })} className={inputCls}>
                <option value="">— Nenhum —</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.code} — {v.name}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Contrato associado</span>
              <select value={form.contractId} onChange={(e) => setForm({ ...form, contractId: e.target.value })} className={inputCls}>
                <option value="">— Nenhum —</option>
                {contractsForVendor.map((c) => <option key={c.id} value={c.id}>{c.contractCode} — {c.title}</option>)}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label>
              <span className={labelCls}>Orçamento *</span>
              <input required type="number" min="0" step="0.01" value={form.budgetAmount} onChange={(e) => setForm({ ...form, budgetAmount: e.target.value })} className={`${inputCls} font-mono`} />
            </label>
            <label>
              <span className={labelCls}>Executado</span>
              <input type="number" min="0" step="0.01" value={form.actualAmount} onChange={(e) => setForm({ ...form, actualAmount: e.target.value })} className={`${inputCls} font-mono`} />
            </label>
            <label>
              <span className={labelCls}>Moeda</span>
              <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputCls}>
                <option>AOA</option>
                <option>USD</option>
                <option>EUR</option>
              </select>
            </label>
            <label>
              <span className={labelCls}>ROI %</span>
              <input type="number" step="0.1" value={form.roiPercent} onChange={(e) => setForm({ ...form, roiPercent: e.target.value })} className={`${inputCls} font-mono`} />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label>
              <span className={labelCls}>Período fiscal</span>
              <input value={form.fiscalPeriod} onChange={(e) => setForm({ ...form, fiscalPeriod: e.target.value })} className={`${inputCls} font-mono`} placeholder="2026-Q4" />
            </label>
            <label>
              <span className={labelCls}>Estado</span>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputCls}>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Ref. factura / encomenda</span>
              <input value={form.invoiceRef} onChange={(e) => setForm({ ...form, invoiceRef: e.target.value })} className={inputCls} />
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Notas / justificação de desvio</span>
            <textarea rows={2} value={form.varianceNotes} onChange={(e) => setForm({ ...form, varianceNotes: e.target.value })} className={inputCls} />
          </label>
          <div className="flex gap-2">
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar lançamento</button>
            <button type="button" onClick={() => setTab('records')} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Cancelar</button>
          </div>
        </form>
      )}

      {tab === 'records' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">Clique numa linha para ver o detalhe, o contrato e os documentos anexados.</p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600">Moeda:</span>
              {(['ORIGINAL', 'AOA', 'USD', 'EUR'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDisplayCurrency(c)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${displayCurrency === c ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'}`}
                >
                  {c === 'ORIGINAL' ? 'Original' : c}
                </button>
              ))}
            </div>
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
                    <p className="text-[11px] text-slate-500">
                      {r.recordType} · {r.category} · {r.fiscalPeriod}
                      {vendorName(r.vendorId) ? ` · ${vendorName(r.vendorId)}` : ''}
                    </p>
                  </div>
                ),
              },
              { key: 'bud', label: 'Orçamento', align: 'right', sortValue: (r) => toAoa(r.budgetAmount, r.currency), render: (r) => fmt(r.budgetAmount, r.currency) },
              { key: 'act', label: 'Executado', align: 'right', sortValue: (r) => toAoa(r.actualAmount, r.currency), render: (r) => fmt(r.actualAmount, r.currency) },
              { key: 'st', label: 'Estado', render: (r) => <StatusTag value={r.status || 'Aprovado'} /> },
              {
                key: 'docs',
                label: 'Documentos',
                render: (r) => {
                  const c = docCounts[r.id];
                  if (!c?.total)
                    return (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                        <FileWarning className="w-3.5 h-3.5" /> Sem anexos
                      </span>
                    );
                  return (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                      {c.contracts ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Paperclip className="w-3.5 h-3.5" />}
                      {c.total} {c.contracts ? '· contrato' : ''}
                    </span>
                  );
                },
              },
            ]}
            searchFilter={(r, q) => r.refCode.toLowerCase().includes(q) || r.description.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)}
            filterOptions={{ label: 'Estado', values: STATUSES, getValue: (r) => r.status || 'Aprovado' }}
            onRowClick={(r) => setSelectedId(r.id)}
          />
        </div>
      )}

      {selectedId && (
        <FinancialDetail
          id={selectedId}
          user={user}
          lookups={lookups}
          vendors={vendors}
          contracts={contracts}
          onNotify={onNotify}
          onClose={() => setSelectedId(null)}
          onChanged={load}
        />
      )}
    </ModuleFrame>
  );
};

const FinancialDetail: React.FC<{
  id: number;
  user: AuthUser;
  lookups: LookupsData;
  vendors: any[];
  contracts: any[];
  onNotify: NotifyFn;
  onClose: () => void;
  onChanged: () => void;
}> = ({ id, user, lookups, vendors, contracts, onNotify, onClose, onChanged }) => {
  const [data, setData] = useState<any | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const canEdit = can(user, 'it-financial', 'edit');

  const load = async () => {
    try {
      const res = await apiFetch<any>(`/api/financial/${id}`);
      setData(res);
      setEdit({
        status: res.record.status || 'Aprovado',
        actualAmount: res.record.actualAmount,
        budgetAmount: res.record.budgetAmount,
        invoiceRef: res.record.invoiceRef || '',
        vendorId: res.record.vendorId ? String(res.record.vendorId) : '',
        contractId: res.record.contractId ? String(res.record.contractId) : '',
        departmentId: res.record.departmentId ? String(res.record.departmentId) : '',
        varianceNotes: res.record.varianceNotes || '',
      });
    } catch (e: any) {
      onNotify('error', 'Erro ao abrir lançamento', e.message);
      onClose();
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const save = async () => {
    try {
      await apiFetch(`/api/financial/${id}`, { method: 'PATCH', body: JSON.stringify(edit) });
      onNotify('success', 'Lançamento actualizado');
      await load();
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar', e.message);
    }
  };

  const r = data?.record;
  const budget = Number(r?.budgetAmount || 0);
  const actual = Number(r?.actualAmount || 0);
  const pct = budget ? Math.round((actual / budget) * 100) : 0;
  const contractSigned = data?.documents?.contract?.some((d: any) => d.category === 'Contrato assinado') || data?.documents?.record?.some((d: any) => d.category === 'Contrato assinado');

  return (
    <SideDrawer
      open
      onClose={onClose}
      eyebrow={r ? `${r.refCode} · ${r.recordType} · ${r.fiscalPeriod}` : 'A carregar…'}
      title={r?.description || 'Lançamento financeiro'}
      subtitle={r && <StatusTag value={r.status || 'Aprovado'} />}
      footer={
        canEdit && edit ? (
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">Fechar</button>
            <button type="button" onClick={save} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar alterações</button>
          </div>
        ) : undefined
      }
    >
      {!data ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <section className="space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <Field label="Orçamento">{formatCurrency(r.budgetAmount, r.currency)}</Field>
              <Field label="Executado">{formatCurrency(r.actualAmount, r.currency)}</Field>
              <Field label="Desvio">
                <span className={actual > budget ? 'text-red-700' : 'text-emerald-700'}>
                  {formatCurrency(actual - budget, r.currency)} ({pct}% executado)
                </span>
              </Field>
              <Field label="Categoria">{r.category}</Field>
              <Field label="Departamento">{data.department ? `${data.department.name} (${data.department.costCenter})` : '—'}</Field>
              <Field label="ROI">{r.roiPercent}%</Field>
              <Field label="Ref. factura / encomenda">{r.invoiceRef}</Field>
              <Field label="Registado em">{formatDateTimePt(r.createdAt)}</Field>
              <Field label="Fornecedor">{data.vendor ? `${data.vendor.code} — ${data.vendor.name}` : '—'}</Field>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden" aria-label={`${pct}% executado`}>
              <div className={`h-full ${actual > budget ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
            {r.varianceNotes && <p className="text-xs p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">{r.varianceNotes}</p>}
          </section>

          <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
            <h4 className="text-xs font-bold text-slate-900">Contrato associado</h4>
            {data.contract ? (
              <>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <p><span className="text-slate-500">Contrato:</span> <span className="font-mono font-semibold">{data.contract.contractCode}</span></p>
                  <p><span className="text-slate-500">Estado:</span> <StatusTag value={data.contract.status} /></p>
                  <p className="col-span-2"><span className="text-slate-500">Objecto:</span> {data.contract.title}</p>
                  <p><span className="text-slate-500">Valor:</span> {formatCurrency(data.contract.contractValue, data.contract.currency)}</p>
                  <p><span className="text-slate-500">Vigência:</span> {data.contract.startDate} a {data.contract.endDate}</p>
                </div>
                <p className={`text-[11px] flex items-center gap-1.5 ${contractSigned ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {contractSigned ? <CheckCircle2 className="w-3.5 h-3.5" /> : <FileWarning className="w-3.5 h-3.5" />}
                  {contractSigned ? 'Contrato assinado carregado.' : 'O contrato assinado ainda não foi carregado.'}
                </p>
                {data.documents.contract.length > 0 && (
                  <ul className="text-[11px] text-slate-600 list-disc pl-4">
                    {data.documents.contract.map((d: any) => (
                      <li key={d.id}>{d.category}: {d.fileName}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-[11px] text-slate-500">Sem contrato associado. Associe um contrato abaixo ou carregue o contrato assinado nos documentos deste lançamento.</p>
            )}
          </section>

          <RecordDocuments entityType="financial_record" record={r} user={user} onNotify={onNotify} title="Documentos do lançamento" onChanged={() => onChanged()} />
          {data.contract && (
            <RecordDocuments entityType="contract" record={data.contract} user={user} onNotify={onNotify} title={`Documentos do contrato ${data.contract.contractCode}`} />
          )}

          {canEdit && edit && (
            <section className="rounded-xl border border-slate-200 p-3.5 space-y-3">
              <h4 className="text-xs font-bold text-slate-900">Actualizar lançamento</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label>
                  <span className={labelCls}>Estado</span>
                  <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} className={inputCls}>
                    {STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>
                  <span className={labelCls}>Ref. factura / encomenda</span>
                  <input value={edit.invoiceRef} onChange={(e) => setEdit({ ...edit, invoiceRef: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Orçamento ({r.currency})</span>
                  <input type="number" min="0" step="0.01" value={edit.budgetAmount} onChange={(e) => setEdit({ ...edit, budgetAmount: e.target.value })} className={`${inputCls} font-mono`} />
                </label>
                <label>
                  <span className={labelCls}>Executado ({r.currency})</span>
                  <input type="number" min="0" step="0.01" value={edit.actualAmount} onChange={(e) => setEdit({ ...edit, actualAmount: e.target.value })} className={`${inputCls} font-mono`} />
                </label>
                <label>
                  <span className={labelCls}>Fornecedor</span>
                  <select value={edit.vendorId} onChange={(e) => setEdit({ ...edit, vendorId: e.target.value })} className={inputCls}>
                    <option value="">— Nenhum —</option>
                    {vendors.map((v) => <option key={v.id} value={v.id}>{v.code} — {v.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className={labelCls}>Contrato</span>
                  <select value={edit.contractId} onChange={(e) => setEdit({ ...edit, contractId: e.target.value })} className={inputCls}>
                    <option value="">— Nenhum —</option>
                    {(edit.vendorId ? contracts.filter((c) => String(c.vendorId) === edit.vendorId) : contracts).map((c) => (
                      <option key={c.id} value={c.id}>{c.contractCode} — {c.title}</option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className={labelCls}>Departamento</span>
                  <select value={edit.departmentId} onChange={(e) => setEdit({ ...edit, departmentId: e.target.value })} className={inputCls}>
                    <option value="">— Nenhum —</option>
                    {lookups.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className={labelCls}>Notas / justificação de desvio</span>
                  <textarea rows={2} value={edit.varianceNotes} onChange={(e) => setEdit({ ...edit, varianceNotes: e.target.value })} className={inputCls} />
                </label>
              </div>
            </section>
          )}
        </>
      )}
    </SideDrawer>
  );
};
