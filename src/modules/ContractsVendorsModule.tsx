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
import { can } from '../lib/permissions';
import { AuthUser } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { RecordDocuments } from '../components/RecordDocuments';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, countBy } from '../components/Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
type DocCounts = Record<number, { total: number; contracts: number }>;

export const VENDOR_STATUSES = ['Activo', 'Proposta recebida', 'Em avaliação', 'Não seleccionado', 'Inactivo'];
const CONTRACT_STATUSES = ['Vigente', 'A Vencer', 'Em Renovação', 'Expirado'];
const VENDOR_CATEGORIES = ['Serviços TI', 'Software & Licenciamento', 'Hardware', 'Telecomunicações', 'Cloud & Datacenter', 'Segurança', 'Consultoria', 'Formação', 'Outro'];
const RATES: Record<string, number> = { AOA: 1, USD: 920, EUR: 985 };
const toAoa = (v: any, c: string) => (Number(v) || 0) * (RATES[c] || 1);
const daysTo = (date: string) => Math.ceil((new Date(`${date}T00:00:00`).getTime() - Date.now()) / 86_400_000);

const emptyVendor = {
  name: '',
  taxId: '',
  category: 'Serviços TI',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  website: '',
  address: '',
  status: 'Proposta recebida',
  proposalSubject: '',
  proposalDate: new Date().toISOString().slice(0, 10),
  proposalValue: '',
  proposalCurrency: 'AOA',
  notes: '',
};

const emptyContract = {
  vendorId: '',
  title: '',
  servicesCovered: '',
  contractValue: '',
  currency: 'AOA',
  startDate: new Date().toISOString().slice(0, 10),
  endDate: `${new Date().getFullYear() + 1}-12-31`,
  contractualSla: '99.9%',
};

export const ContractsVendorsModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };
}> = ({ user, onNotify, onOpenExport, sections}) => {
  const [data, setData] = useState<{ vendors: any[]; contracts: any[] }>({ vendors: [], contracts: [] });
  const [contractDocs, setContractDocs] = useState<DocCounts>({});
  const [vendorDocs, setVendorDocs] = useState<DocCounts>({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [view, setView] = useState<'contracts' | 'vendors'>('contracts');
  const [createKind, setCreateKind] = useState<'vendor' | 'contract'>('vendor');
  const [vendorForm, setVendorForm] = useState({ ...emptyVendor });
  const [contractForm, setContractForm] = useState({ ...emptyContract });
  const [selectedContractId, setSelectedContractId] = useState<number | null>(null);
  const [selectedVendorId, setSelectedVendorId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [res, cDocs, vDocs] = await Promise.all([
        apiFetch<any>('/api/contracts-vendors'),
        apiFetch<DocCounts>('/api/attachments/counts?entityType=contract').catch(() => ({})),
        apiFetch<DocCounts>('/api/attachments/counts?entityType=vendor').catch(() => ({})),
      ]);
      setData(res);
      setContractDocs(cDocs);
      setVendorDocs(vDocs);
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar contratos e fornecedores', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const vendorById = (id: number) => data.vendors.find((v) => v.id === id);
  const activeVendors = data.vendors.filter((v) => v.status === 'Activo');
  const prospects = data.vendors.filter((v) => ['Proposta recebida', 'Em avaliação'].includes(v.status));
  const expiringSoon = data.contracts.filter((c) => c.status !== 'Expirado' && daysTo(c.endDate) <= (c.alertDaysBefore || 45));
  const missingContractDoc = data.contracts.filter((c) => !contractDocs[c.id]?.contracts).length;

  const charts = useMemo(() => {
    const contractStatus = countBy(data.contracts, 'status');
    const vendorStatus = countBy(data.vendors, 'status');
    const vendorCategory = countBy(data.vendors, 'category', 6);
    const valueByVendor = (() => {
      const map = new Map<string, number>();
      for (const c of data.contracts) {
        if (c.status === 'Expirado') continue;
        const name = vendorById(c.vendorId)?.name || '—';
        map.set(name, (map.get(name) || 0) + toAoa(c.contractValue, c.currency));
      }
      return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 6);
    })();
    const now = new Date();
    const timeline = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return { name: d.toLocaleDateString('pt-PT', { month: 'short' }).replace('.', ''), value: data.contracts.filter((c) => String(c.endDate).startsWith(key)).length };
    });
    const scores = [...data.vendors]
      .filter((v) => v.status === 'Activo')
      .sort((a, b) => b.performanceScore - a.performanceScore)
      .slice(0, 6)
      .map((v) => ({ name: v.name, value: v.performanceScore }));
    return { contractStatus, vendorStatus, vendorCategory, valueByVendor, timeline, scores };
  }, [data]);

  const createVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<any>('/api/vendors', { method: 'POST', body: JSON.stringify(vendorForm) });
      onNotify('success', 'Fornecedor registado', `${created.code} — ${created.name} (${created.status}). Anexe a proposta no detalhe.`);
      setVendorForm({ ...emptyVendor });
      setTab('records');
      setView('vendors');
      await load();
      setSelectedVendorId(created.id);
    } catch (err: any) {
      onNotify('error', 'Erro ao registar fornecedor', err.message);
    }
  };

  const createContract = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<any>('/api/contracts', { method: 'POST', body: JSON.stringify(contractForm) });
      onNotify('success', 'Contrato registado', `${created.contractCode}. Carregue o contrato assinado no detalhe.`);
      setContractForm({ ...emptyContract });
      setTab('records');
      setView('contracts');
      await load();
      setSelectedContractId(created.id);
    } catch (err: any) {
      onNotify('error', 'Erro ao registar contrato', err.message);
    }
  };

  const buildExport = (): DocumentExportPayload =>
    view === 'vendors'
      ? {
          title: 'Registo de Fornecedores e Propostas',
          reference: `REL-FOR-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          summaryPairs: [
            { label: 'Fornecedores activos', value: String(activeVendors.length) },
            { label: 'Propostas em análise', value: String(prospects.length) },
          ],
          columns: ['Código', 'Fornecedor', 'Categoria', 'Estado', 'Proposta', 'Data', 'Valor proposto', 'Contacto'],
          rows: data.vendors.map((v) => [
            v.code,
            v.name,
            v.category,
            v.status,
            v.proposalSubject || '—',
            v.proposalDate || '—',
            v.proposalValue ? formatCurrency(v.proposalValue, v.proposalCurrency) : '—',
            [v.contactName, v.contactEmail].filter(Boolean).join(' · ') || '—',
          ]),
        }
      : {
          title: 'Relatório de Contratos & Fornecedores Tecnológicos',
          reference: `REL-CTR-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          summaryPairs: [
            { label: 'Contratos a vencer', value: String(expiringSoon.length) },
            { label: 'Sem contrato assinado carregado', value: String(missingContractDoc) },
          ],
          columns: ['Código', 'Título', 'Fornecedor', 'Valor', 'Fim', 'SLA', 'Estado', 'Assinado'],
          rows: data.contracts.map((c) => [
            c.contractCode,
            c.title,
            vendorById(c.vendorId)?.name || '—',
            formatCurrency(c.contractValue, c.currency),
            c.endDate,
            c.contractualSla,
            c.status,
            contractDocs[c.id]?.contracts ? 'Sim' : 'Não',
          ]),
        };

  const canCreate = can(user, 'contracts-vendors', 'create');

  return (
    <ModuleFrame
      sections={sections}
      title="Contract & Vendor Management"
      description="Registo de fornecedores (incluindo os que só enviaram proposta), contratos, valores, vigências, renovações, SLA e documentos assinados."
      alerts={[
        ...(expiringSoon.length ? [{ label: `${expiringSoon.length} contrato(s) a vencer dentro do prazo de alerta`, severity: 'warning' as const }] : []),
        ...(missingContractDoc && !loading ? [{ label: `${missingContractDoc} contrato(s) sem o documento assinado carregado`, severity: 'warning' as const }] : []),
      ]}
      kpis={[
        { label: 'Fornecedores activos', value: activeVendors.length },
        { label: 'Propostas em análise', value: prospects.length, tone: 'indigo' },
        { label: 'Contratos', value: data.contracts.length },
        { label: 'Vigentes', value: data.contracts.filter((c) => c.status === 'Vigente').length, tone: 'emerald' },
        { label: 'A vencer', value: expiringSoon.length, tone: 'amber' },
        { label: 'Score médio', value: activeVendors.length ? `${Math.round(activeVendors.reduce((s, v) => s + v.performanceScore, 0) / activeVendors.length)}%` : '—', tone: 'indigo' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={canCreate ? ['overview', 'records', 'create', 'reports'] : ['overview', 'records', 'reports']}
      canCreate={canCreate}
      createLabel="Novo Fornecedor / Contrato"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Contratos por estado" empty={!charts.contractStatus.length}>
            <DonutChartBlock data={charts.contractStatus} />
          </ChartCard>
          <ChartCard title="Fornecedores por estado" subtitle="Inclui quem apenas enviou proposta" empty={!charts.vendorStatus.length}>
            <DonutChartBlock data={charts.vendorStatus} />
          </ChartCard>
          <ChartCard title="Fornecedores por categoria" empty={!charts.vendorCategory.length}>
            <BarChartBlock data={charts.vendorCategory} horizontal bars={[{ key: 'value', label: 'Fornecedores', color: '#6366f1' }]} />
          </ChartCard>
          <ChartCard title="Vencimentos nos próximos 12 meses" subtitle="Número de contratos que terminam em cada mês" className="lg:col-span-2">
            <BarChartBlock data={charts.timeline} bars={[{ key: 'value', label: 'Contratos', color: '#f59e0b' }]} />
          </ChartCard>
          <ChartCard title="Valor contratado por fornecedor" subtitle="Contratos não expirados (AOA)">
            <RankList data={charts.valueByVendor} format={(v) => `${(v / 1e6).toFixed(1)}M`} />
          </ChartCard>
          <ChartCard title="Avaliação de desempenho" subtitle="Fornecedores activos (0–100)" className="lg:col-span-2" empty={!charts.scores.length}>
            <BarChartBlock data={charts.scores} horizontal bars={[{ key: 'value', label: 'Score', color: '#10b981' }]} />
          </ChartCard>
          <ChartCard title="Propostas em análise">
            <ul className="space-y-2 text-xs">
              {prospects.slice(0, 6).map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => setSelectedVendorId(v.id)} className="w-full text-left p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100">
                    <p className="font-semibold text-slate-900">{v.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {v.proposalSubject || 'Proposta sem descrição'} · {v.proposalValue ? formatCurrency(v.proposalValue, v.proposalCurrency) : 'sem valor'}
                    </p>
                  </button>
                </li>
              ))}
              {prospects.length === 0 && <li className="text-slate-400">Sem propostas pendentes.</li>}
            </ul>
          </ChartCard>
        </OverviewGrid>
      )}

      {tab === 'reports' && (
        <ReportsPanel
          title={view === 'vendors' ? 'Registo de fornecedores e propostas' : 'Relatório de contratos'}
          description="Escolha o relatório e abra a pré-visualização para exportar em PDF, Excel ou CSV."
          highlights={[
            { label: 'Contratos', value: data.contracts.length },
            { label: 'A vencer', value: expiringSoon.length },
            { label: 'Fornecedores', value: data.vendors.length },
            { label: 'Propostas', value: prospects.length },
          ]}
          extra={
            <div className="flex gap-2 text-xs">
              {(['contracts', 'vendors'] as const).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)} className={`px-3 py-1.5 rounded-lg border font-semibold ${view === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'}`}>
                  {v === 'contracts' ? 'Contratos' : 'Fornecedores & propostas'}
                </button>
              ))}
            </div>
          }
          onPreview={() => onOpenExport(buildExport())}
        />
      )}

      {tab === 'create' && (
        <div className="space-y-4">
          <div className="flex gap-2 text-xs">
            {(['vendor', 'contract'] as const).map((k) => (
              <button key={k} type="button" onClick={() => setCreateKind(k)} className={`px-3.5 py-2 rounded-xl border font-semibold ${createKind === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'}`}>
                {k === 'vendor' ? 'Fornecedor / proposta' : 'Contrato'}
              </button>
            ))}
          </div>

          {createKind === 'vendor' ? (
            <form onSubmit={createVendor} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Registar fornecedor</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">Registe também quem apenas enviou uma proposta: escolha o estado "Proposta recebida" e preencha os dados da proposta.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="sm:col-span-2">
                  <span className={labelCls}>Nome / razão social *</span>
                  <input required value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Estado</span>
                  <select value={vendorForm.status} onChange={(e) => setVendorForm({ ...vendorForm, status: e.target.value })} className={inputCls}>
                    {VENDOR_STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>
                  <span className={labelCls}>Categoria</span>
                  <select value={vendorForm.category} onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })} className={inputCls}>
                    {VENDOR_CATEGORIES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>
                  <span className={labelCls}>NIF</span>
                  <input value={vendorForm.taxId} onChange={(e) => setVendorForm({ ...vendorForm, taxId: e.target.value })} className={`${inputCls} font-mono`} />
                </label>
                <label>
                  <span className={labelCls}>Website</span>
                  <input value={vendorForm.website} onChange={(e) => setVendorForm({ ...vendorForm, website: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Pessoa de contacto</span>
                  <input value={vendorForm.contactName} onChange={(e) => setVendorForm({ ...vendorForm, contactName: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Email</span>
                  <input type="email" value={vendorForm.contactEmail} onChange={(e) => setVendorForm({ ...vendorForm, contactEmail: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Telefone</span>
                  <input value={vendorForm.contactPhone} onChange={(e) => setVendorForm({ ...vendorForm, contactPhone: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Morada</span>
                  <input value={vendorForm.address} onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })} className={inputCls} />
                </label>
              </div>
              <fieldset className="rounded-xl border border-slate-200 p-4 space-y-3">
                <legend className="px-1 text-[11px] font-bold text-slate-700">Proposta recebida (opcional)</legend>
                <label className="block">
                  <span className={labelCls}>Objecto da proposta</span>
                  <input value={vendorForm.proposalSubject} onChange={(e) => setVendorForm({ ...vendorForm, proposalSubject: e.target.value })} className={inputCls} placeholder="Ex.: Renovação do licenciamento de antivírus" />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label>
                    <span className={labelCls}>Data</span>
                    <input type="date" value={vendorForm.proposalDate} onChange={(e) => setVendorForm({ ...vendorForm, proposalDate: e.target.value })} className={`${inputCls} font-mono`} />
                  </label>
                  <label>
                    <span className={labelCls}>Valor proposto</span>
                    <input type="number" min="0" step="0.01" value={vendorForm.proposalValue} onChange={(e) => setVendorForm({ ...vendorForm, proposalValue: e.target.value })} className={`${inputCls} font-mono`} />
                  </label>
                  <label>
                    <span className={labelCls}>Moeda</span>
                    <select value={vendorForm.proposalCurrency} onChange={(e) => setVendorForm({ ...vendorForm, proposalCurrency: e.target.value })} className={inputCls}>
                      <option>AOA</option>
                      <option>USD</option>
                      <option>EUR</option>
                    </select>
                  </label>
                </div>
              </fieldset>
              <label className="block">
                <span className={labelCls}>Notas</span>
                <textarea rows={2} value={vendorForm.notes} onChange={(e) => setVendorForm({ ...vendorForm, notes: e.target.value })} className={inputCls} />
              </label>
              <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Registar fornecedor</button>
            </form>
          ) : (
            <form onSubmit={createContract} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Registar contrato</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="sm:col-span-2">
                  <span className={labelCls}>Fornecedor *</span>
                  <select required value={contractForm.vendorId} onChange={(e) => setContractForm({ ...contractForm, vendorId: e.target.value })} className={inputCls}>
                    <option value="">— Seleccione —</option>
                    {data.vendors.filter((v) => v.status !== 'Inactivo' && v.status !== 'Não seleccionado').map((v) => (
                      <option key={v.id} value={v.id}>{v.code} — {v.name}{v.status !== 'Activo' ? ` (${v.status})` : ''}</option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className={labelCls}>Título / objecto *</span>
                  <input required value={contractForm.title} onChange={(e) => setContractForm({ ...contractForm, title: e.target.value })} className={inputCls} />
                </label>
                <label className="sm:col-span-2">
                  <span className={labelCls}>Serviços abrangidos</span>
                  <input value={contractForm.servicesCovered} onChange={(e) => setContractForm({ ...contractForm, servicesCovered: e.target.value })} className={inputCls} />
                </label>
                <label>
                  <span className={labelCls}>Valor *</span>
                  <input required type="number" min="0" step="0.01" value={contractForm.contractValue} onChange={(e) => setContractForm({ ...contractForm, contractValue: e.target.value })} className={`${inputCls} font-mono`} />
                </label>
                <label>
                  <span className={labelCls}>Moeda</span>
                  <select value={contractForm.currency} onChange={(e) => setContractForm({ ...contractForm, currency: e.target.value })} className={inputCls}>
                    <option>AOA</option>
                    <option>USD</option>
                    <option>EUR</option>
                  </select>
                </label>
                <label>
                  <span className={labelCls}>Início</span>
                  <input type="date" value={contractForm.startDate} onChange={(e) => setContractForm({ ...contractForm, startDate: e.target.value })} className={`${inputCls} font-mono`} />
                </label>
                <label>
                  <span className={labelCls}>Fim</span>
                  <input type="date" value={contractForm.endDate} onChange={(e) => setContractForm({ ...contractForm, endDate: e.target.value })} className={`${inputCls} font-mono`} />
                </label>
                <label>
                  <span className={labelCls}>SLA contratual</span>
                  <input value={contractForm.contractualSla} onChange={(e) => setContractForm({ ...contractForm, contractualSla: e.target.value })} className={inputCls} />
                </label>
              </div>
              <p className="text-[11px] text-slate-500">Ao registar um contrato com um fornecedor em "Proposta recebida", altere o estado do fornecedor para "Activo" no detalhe.</p>
              <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar contrato</button>
            </form>
          )}
        </div>
      )}

      {tab === 'records' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2 text-xs">
              {(['contracts', 'vendors'] as const).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)} className={`px-3.5 py-2 rounded-xl border font-semibold ${view === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200'}`}>
                  {v === 'contracts' ? `Contratos (${data.contracts.length})` : `Fornecedores & propostas (${data.vendors.length})`}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500">Clique numa linha para ver o detalhe e os documentos.</p>
          </div>

          {view === 'contracts' ? (
            <DataTable
              rows={data.contracts}
              loading={loading}
              columns={[
                { key: 'code', label: 'Contrato', render: (c) => <span className="font-mono font-bold">{c.contractCode}</span> },
                {
                  key: 'title',
                  label: 'Objecto & fornecedor',
                  render: (c) => (
                    <div>
                      <p className="font-semibold text-slate-900">{c.title}</p>
                      <p className="text-[11px] text-slate-500">{vendorById(c.vendorId)?.name || '—'} · SLA {c.contractualSla}</p>
                    </div>
                  ),
                },
                { key: 'val', label: 'Valor', align: 'right', sortValue: (c) => toAoa(c.contractValue, c.currency), render: (c) => formatCurrency(c.contractValue, c.currency) },
                {
                  key: 'end',
                  label: 'Vencimento',
                  sortValue: (c) => c.endDate,
                  render: (c) => {
                    const d = daysTo(c.endDate);
                    return (
                      <span className="font-mono text-xs">
                        {c.endDate}
                        {c.status !== 'Expirado' && d <= 90 && <span className={`block text-[10px] ${d < 0 ? 'text-red-600' : 'text-amber-700'}`}>{d < 0 ? `há ${-d} dias` : `em ${d} dias`}</span>}
                      </span>
                    );
                  },
                },
                { key: 'status', label: 'Estado', render: (c) => <StatusTag value={c.status} /> },
                {
                  key: 'doc',
                  label: 'Assinado',
                  render: (c) =>
                    contractDocs[c.id]?.contracts ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> Sim</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700"><FileWarning className="w-3.5 h-3.5" /> Falta</span>
                    ),
                },
              ]}
              searchFilter={(c, q) => c.contractCode.toLowerCase().includes(q) || c.title.toLowerCase().includes(q) || (vendorById(c.vendorId)?.name || '').toLowerCase().includes(q)}
              filterOptions={{ label: 'Estado', values: CONTRACT_STATUSES, getValue: (c) => c.status }}
              onRowClick={(c) => setSelectedContractId(c.id)}
            />
          ) : (
            <DataTable
              rows={data.vendors}
              loading={loading}
              columns={[
                { key: 'code', label: 'Código', render: (v) => <span className="font-mono font-bold">{v.code}</span> },
                {
                  key: 'name',
                  label: 'Fornecedor',
                  render: (v) => (
                    <div>
                      <p className="font-semibold text-slate-900">{v.name}</p>
                      <p className="text-[11px] text-slate-500">{v.category}{v.contactName ? ` · ${v.contactName}` : ''}</p>
                    </div>
                  ),
                },
                {
                  key: 'prop',
                  label: 'Proposta',
                  render: (v) =>
                    v.proposalSubject || v.proposalValue ? (
                      <div className="text-[11px]">
                        <p className="text-slate-800 truncate max-w-[220px]">{v.proposalSubject || '—'}</p>
                        <p className="text-slate-500">{v.proposalDate || ''}{v.proposalValue ? ` · ${formatCurrency(v.proposalValue, v.proposalCurrency)}` : ''}</p>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">—</span>
                    ),
                },
                { key: 'contracts', label: 'Contratos', align: 'right', render: (v) => data.contracts.filter((c) => c.vendorId === v.id).length },
                { key: 'docs', label: 'Docs', align: 'right', render: (v) => (vendorDocs[v.id]?.total ? <span className="inline-flex items-center gap-1"><Paperclip className="w-3 h-3" />{vendorDocs[v.id].total}</span> : '—') },
                { key: 'status', label: 'Estado', render: (v) => <StatusTag value={v.status} /> },
              ]}
              searchFilter={(v, q) => v.name.toLowerCase().includes(q) || v.code.toLowerCase().includes(q) || (v.proposalSubject || '').toLowerCase().includes(q)}
              filterOptions={{ label: 'Estado', values: VENDOR_STATUSES, getValue: (v) => v.status }}
              onRowClick={(v) => setSelectedVendorId(v.id)}
            />
          )}
        </div>
      )}

      {selectedVendorId && (
        <VendorDetail
          vendor={data.vendors.find((v) => v.id === selectedVendorId)}
          contracts={data.contracts.filter((c) => c.vendorId === selectedVendorId)}
          user={user}
          onNotify={onNotify}
          onClose={() => setSelectedVendorId(null)}
          onChanged={load}
          onOpenContract={(id) => {
            setSelectedVendorId(null);
            setSelectedContractId(id);
          }}
        />
      )}
      {selectedContractId && (
        <ContractDetail id={selectedContractId} user={user} onNotify={onNotify} onClose={() => setSelectedContractId(null)} onChanged={load} />
      )}
    </ModuleFrame>
  );
};

const VendorDetail: React.FC<{
  vendor: any;
  contracts: any[];
  user: AuthUser;
  onNotify: NotifyFn;
  onClose: () => void;
  onChanged: () => void;
  onOpenContract: (id: number) => void;
}> = ({ vendor, contracts, user, onNotify, onClose, onChanged, onOpenContract }) => {
  const [edit, setEdit] = useState<any>(() => ({
    name: vendor?.name || '',
    status: vendor?.status || 'Activo',
    category: vendor?.category || '',
    taxId: vendor?.taxId || '',
    contactName: vendor?.contactName || '',
    contactEmail: vendor?.contactEmail || '',
    contactPhone: vendor?.contactPhone || '',
    website: vendor?.website || '',
    address: vendor?.address || '',
    proposalSubject: vendor?.proposalSubject || '',
    proposalDate: vendor?.proposalDate || '',
    proposalValue: vendor?.proposalValue ?? '',
    proposalCurrency: vendor?.proposalCurrency || 'AOA',
    performanceScore: vendor?.performanceScore ?? 90,
    notes: vendor?.notes || '',
  }));
  const canEdit = can(user, 'contracts-vendors', 'edit');
  if (!vendor) return null;

  const save = async () => {
    try {
      await apiFetch(`/api/vendors/${vendor.id}`, { method: 'PATCH', body: JSON.stringify(edit) });
      onNotify('success', 'Fornecedor actualizado');
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar fornecedor', e.message);
    }
  };

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setEdit({ ...edit, [k]: e.target.value });

  return (
    <SideDrawer
      open
      onClose={onClose}
      eyebrow={`${vendor.code} · ${vendor.category}`}
      title={vendor.name}
      subtitle={<StatusTag value={vendor.status} />}
      footer={
        canEdit ? (
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">Fechar</button>
            <button type="button" onClick={save} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar alterações</button>
          </div>
        ) : undefined
      }
    >
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="NIF">{vendor.taxId}</Field>
        <Field label="Contacto">{[vendor.contactName, vendor.contactPhone].filter(Boolean).join(' · ')}</Field>
        <Field label="Email">{vendor.contactEmail}</Field>
        <Field label="Website">{vendor.website}</Field>
        <Field label="Morada" className="col-span-2">{vendor.address}</Field>
        <Field label="Registado em">{formatDateTimePt(vendor.createdAt)}</Field>
        <Field label="Avaliação">{vendor.status === 'Activo' ? `${vendor.performanceScore}/100` : '—'}</Field>
      </div>

      {(vendor.proposalSubject || vendor.proposalValue) && (
        <section className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-xs space-y-1">
          <h4 className="font-bold text-indigo-900">Proposta</h4>
          <p className="text-slate-800">{vendor.proposalSubject || '—'}</p>
          <p className="text-slate-600">
            {vendor.proposalDate || 'Sem data'} · {vendor.proposalValue ? formatCurrency(vendor.proposalValue, vendor.proposalCurrency) : 'Sem valor'}
          </p>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
        <h4 className="text-xs font-bold text-slate-900">Contratos ({contracts.length})</h4>
        {contracts.length === 0 ? (
          <p className="text-[11px] text-slate-500">Ainda sem contratos com este fornecedor.</p>
        ) : (
          <ul className="space-y-1.5">
            {contracts.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpenContract(c.id)} className="w-full text-left p-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-xs flex justify-between gap-2">
                  <span><span className="font-mono font-semibold">{c.contractCode}</span> · {c.title}</span>
                  <StatusTag value={c.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RecordDocuments entityType="vendor" record={vendor} user={user} onNotify={onNotify} title="Propostas e documentos do fornecedor" />

      {canEdit && (
        <section className="rounded-xl border border-slate-200 p-3.5 space-y-3">
          <h4 className="text-xs font-bold text-slate-900">Editar fornecedor</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="sm:col-span-2"><span className={labelCls}>Nome</span><input value={edit.name} onChange={set('name')} className={inputCls} /></label>
            <label>
              <span className={labelCls}>Estado</span>
              <select value={edit.status} onChange={set('status')} className={inputCls}>
                {VENDOR_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Categoria</span>
              <select value={edit.category} onChange={set('category')} className={inputCls}>
                {[...new Set([edit.category, ...VENDOR_CATEGORIES])].filter(Boolean).map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label><span className={labelCls}>NIF</span><input value={edit.taxId} onChange={set('taxId')} className={inputCls} /></label>
            <label><span className={labelCls}>Avaliação (0–100)</span><input type="number" min="0" max="100" value={edit.performanceScore} onChange={set('performanceScore')} className={inputCls} /></label>
            <label><span className={labelCls}>Contacto</span><input value={edit.contactName} onChange={set('contactName')} className={inputCls} /></label>
            <label><span className={labelCls}>Email</span><input type="email" value={edit.contactEmail} onChange={set('contactEmail')} className={inputCls} /></label>
            <label><span className={labelCls}>Telefone</span><input value={edit.contactPhone} onChange={set('contactPhone')} className={inputCls} /></label>
            <label><span className={labelCls}>Website</span><input value={edit.website} onChange={set('website')} className={inputCls} /></label>
            <label className="sm:col-span-2"><span className={labelCls}>Morada</span><input value={edit.address} onChange={set('address')} className={inputCls} /></label>
            <label className="sm:col-span-2"><span className={labelCls}>Objecto da proposta</span><input value={edit.proposalSubject} onChange={set('proposalSubject')} className={inputCls} /></label>
            <label><span className={labelCls}>Data da proposta</span><input type="date" value={edit.proposalDate} onChange={set('proposalDate')} className={inputCls} /></label>
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2"><span className={labelCls}>Valor proposto</span><input type="number" min="0" step="0.01" value={edit.proposalValue} onChange={set('proposalValue')} className={inputCls} /></label>
              <label>
                <span className={labelCls}>Moeda</span>
                <select value={edit.proposalCurrency} onChange={set('proposalCurrency')} className={inputCls}>
                  <option>AOA</option>
                  <option>USD</option>
                  <option>EUR</option>
                </select>
              </label>
            </div>
            <label className="sm:col-span-2"><span className={labelCls}>Notas</span><textarea rows={2} value={edit.notes} onChange={set('notes')} className={inputCls} /></label>
          </div>
        </section>
      )}
    </SideDrawer>
  );
};

const ContractDetail: React.FC<{ id: number; user: AuthUser; onNotify: NotifyFn; onClose: () => void; onChanged: () => void }> = ({ id, user, onNotify, onClose, onChanged }) => {
  const [data, setData] = useState<any | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const canEdit = can(user, 'contracts-vendors', 'edit');

  const load = async () => {
    try {
      const res = await apiFetch<any>(`/api/contracts/${id}`);
      setData(res);
      const c = res.contract;
      setEdit({ title: c.title, servicesCovered: c.servicesCovered, contractValue: c.contractValue, currency: c.currency, startDate: c.startDate, endDate: c.endDate, contractualSla: c.contractualSla, status: c.status, renewalType: c.renewalType, warrantyTerms: c.warrantyTerms });
    } catch (e: any) {
      onNotify('error', 'Erro ao abrir contrato', e.message);
      onClose();
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const patch = async (body: Record<string, unknown>, msg: string) => {
    try {
      await apiFetch(`/api/contracts/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      onNotify('success', msg);
      await load();
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar contrato', e.message);
    }
  };

  const c = data?.contract;
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdit({ ...edit, [k]: e.target.value });

  return (
    <SideDrawer
      open
      onClose={onClose}
      eyebrow={c ? `${c.contractCode} · ${data.vendor?.name || ''}` : 'A carregar…'}
      title={c?.title || 'Contrato'}
      subtitle={c && <StatusTag value={c.status} />}
      footer={
        canEdit && edit ? (
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => patch({ status: 'Vigente', renewYears: 1 }, 'Contrato renovado por mais 1 ano')} className="px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold">Renovar +1 ano</button>
            <button type="button" onClick={() => patch({ status: 'Expirado' }, 'Contrato encerrado')} className="px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-red-800 text-xs font-semibold">Encerrar</button>
            <button type="button" onClick={() => patch(edit, 'Contrato actualizado')} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar alterações</button>
          </div>
        ) : undefined
      }
    >
      {!c ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Field label="Valor">{formatCurrency(c.contractValue, c.currency)}</Field>
            <Field label="Vigência">{c.startDate} a {c.endDate}</Field>
            <Field label="Dias para o fim">{daysTo(c.endDate)}</Field>
            <Field label="SLA contratual">{c.contractualSla}</Field>
            <Field label="Renovação">{c.renewalType}</Field>
            <Field label="Alerta">{c.alertDaysBefore} dias antes</Field>
            <Field label="Serviços abrangidos" className="col-span-2 sm:col-span-3">{c.servicesCovered}</Field>
            {c.warrantyTerms && <Field label="Garantias" className="col-span-2 sm:col-span-3">{c.warrantyTerms}</Field>}
          </div>

          <RecordDocuments entityType="contract" record={c} user={user} onNotify={onNotify} title="Contrato assinado, adendas e documentos" onChanged={() => onChanged()} />

          <section className="rounded-xl border border-slate-200 p-3.5 space-y-2">
            <h4 className="text-xs font-bold text-slate-900">Lançamentos financeiros ligados ({data.linkedFinance.length})</h4>
            {data.linkedFinance.length === 0 ? (
              <p className="text-[11px] text-slate-500">Nenhum lançamento em IT Financial Management aponta para este contrato.</p>
            ) : (
              <ul className="text-xs space-y-1">
                {data.linkedFinance.map((f: any) => (
                  <li key={f.id} className="flex justify-between gap-2 p-2 rounded-lg bg-slate-50">
                    <span><span className="font-mono font-semibold">{f.refCode}</span> · {f.description}</span>
                    <span className="font-mono">{formatCurrency(f.actualAmount, f.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canEdit && edit && (
            <section className="rounded-xl border border-slate-200 p-3.5 space-y-3">
              <h4 className="text-xs font-bold text-slate-900">Editar contrato</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="sm:col-span-2"><span className={labelCls}>Título</span><input value={edit.title} onChange={set('title')} className={inputCls} /></label>
                <label className="sm:col-span-2"><span className={labelCls}>Serviços abrangidos</span><input value={edit.servicesCovered} onChange={set('servicesCovered')} className={inputCls} /></label>
                <label><span className={labelCls}>Valor</span><input type="number" min="0" step="0.01" value={edit.contractValue} onChange={set('contractValue')} className={inputCls} /></label>
                <label>
                  <span className={labelCls}>Moeda</span>
                  <select value={edit.currency} onChange={set('currency')} className={inputCls}><option>AOA</option><option>USD</option><option>EUR</option></select>
                </label>
                <label><span className={labelCls}>Início</span><input type="date" value={edit.startDate} onChange={set('startDate')} className={inputCls} /></label>
                <label><span className={labelCls}>Fim</span><input type="date" value={edit.endDate} onChange={set('endDate')} className={inputCls} /></label>
                <label><span className={labelCls}>SLA</span><input value={edit.contractualSla} onChange={set('contractualSla')} className={inputCls} /></label>
                <label>
                  <span className={labelCls}>Estado</span>
                  <select value={edit.status} onChange={set('status')} className={inputCls}>{CONTRACT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                </label>
                <label><span className={labelCls}>Tipo de renovação</span><input value={edit.renewalType} onChange={set('renewalType')} className={inputCls} /></label>
                <label><span className={labelCls}>Garantias</span><input value={edit.warrantyTerms} onChange={set('warrantyTerms')} className={inputCls} /></label>
              </div>
            </section>
          )}
        </>
      )}
    </SideDrawer>
  );
};
