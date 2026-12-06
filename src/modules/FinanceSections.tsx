/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { can } from '../lib/permissions';
import type { AuthUser, LookupsData } from '../types/itsm';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid } from '../components/Charts';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, Meter, MiniTable, NotifyFn, Panel, Pill, Sections, kz, send, useApi } from '../components/SuiteKit';

const thisYear = new Date().getFullYear();
const YEARS = [thisYear - 1, thisYear, thisYear + 1];
const CATEGORIES = ['Licenciamento', 'Infra-estrutura', 'Manutenção', 'Fornecedores', 'Projectos', 'Formação', 'Comunicações', 'Segurança'];
const healthTone = (h: string) => (h === 'Excedido' ? 'red' : h === 'Em risco' ? 'amber' : 'emerald');
const isApprover = (u: AuthUser) => u.roleCode === 'super_admin' || can(u, 'it-financial', 'approve');

const YearPicker: React.FC<{ year: number; onChange: (y: number) => void }> = ({ year, onChange }) => (
  <select value={year} onChange={(e) => onChange(Number(e.target.value))} className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" aria-label="Ano">
    {YEARS.map((y) => (
      <option key={y} value={y}>
        Ano {y}
      </option>
    ))}
  </select>
);

const Frame: React.FC<{ sections: Sections; description: string; kpis: any[]; alerts?: any[]; canCreate?: boolean; createLabel?: string; onCreate?: () => void; tab: ModuleSubTab; setTab: (t: ModuleSubTab) => void; tabs: ModuleSubTab[]; labels?: Partial<Record<ModuleSubTab, string>>; children: React.ReactNode }> = (p) => (
  <ModuleFrame
    sections={p.sections}
    title="IT Financial Management"
    description={p.description}
    alerts={p.alerts || []}
    kpis={p.kpis}
    activeTab={p.tab}
    onTabChange={p.setTab}
    availableTabs={p.tabs}
    tabLabelOverrides={p.labels}
    canCreate={p.canCreate}
    createLabel={p.createLabel}
    onCreateClick={p.onCreate}
  >
    {p.children}
  </ModuleFrame>
);

// ===========================================================================
// Budget
// ===========================================================================
export const BudgetSection: React.FC<{ user: AuthUser; lookups: LookupsData; onNotify: NotifyFn; sections: Sections }> = ({ user, lookups, onNotify, sections }) => {
  const [year, setYear] = useState(thisYear);
  const { data, loading, reload } = useApi<any>(`/api/budgets?year=${year}`, onNotify, { rows: [], totals: { planned: 0, actual: 0, committed: 0, available: 0 } });
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ name: '', recordType: 'OPEX', category: 'Licenciamento', departmentId: '', serviceId: '', plannedAmount: '', ownerName: user.fullName });
  const t = data.totals;
  const exceeded = data.rows.filter((r: any) => r.health === 'Excedido');
  const chart = useMemo(() => data.rows.slice(0, 10).map((r: any) => ({ name: r.name.slice(0, 18), Real: r.actual, Comprometido: r.committed, Disponível: Math.max(0, r.available) })), [data]);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await send(onNotify, '/api/budgets', 'POST', { ...f, fiscalYear: year, plannedAmount: Number(f.plannedAmount) }, 'Rubrica criada')) {
      setCreating(false);
      setF({ ...f, name: '', plannedAmount: '' });
      reload();
    }
  };
  const setStatus = async (r: any, status: string) => (await send(onNotify, `/api/budgets/${r.id}`, 'PATCH', { status }, `Rubrica ${status.toLowerCase()}`)) && reload();
  return (
    <Frame
      sections={sections}
      description="Orçamento anual por rubrica: planeado, comprometido (ordens aprovadas), real (despesas registadas) e disponível."
      alerts={exceeded.length ? [{ label: `${exceeded.length} rubrica(s) acima do orçamento`, severity: 'critical' }] : []}
      kpis={[
        { label: `Orçamento ${year}`, value: kz(t.planned), tone: 'indigo' },
        { label: 'Real', value: kz(t.actual) },
        { label: 'Comprometido', value: kz(t.committed), tone: 'amber' },
        { label: 'Disponível', value: kz(t.available), tone: t.available < 0 ? 'red' : 'emerald' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records']}
      labels={{ records: 'Rubricas' }}
      canCreate={can(user, 'it-financial', 'create')}
      createLabel="Nova rubrica"
      onCreate={() => setCreating(true)}
    >
      <div className="mb-3 flex justify-end"><YearPicker year={year} onChange={setYear} /></div>
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Execução por rubrica" className="lg:col-span-2" empty={!chart.length}>
            <BarChartBlock data={chart} bars={[{ key: 'Real', label: 'Real', color: '#0f172a' }, { key: 'Comprometido', label: 'Comprometido', color: '#f59e0b' }, { key: 'Disponível', label: 'Disponível', color: '#10b981' }]} />
          </ChartCard>
          <ChartCard title="OPEX vs CAPEX planeado" empty={!data.rows.length}>
            <DonutChartBlock data={['OPEX', 'CAPEX'].map((k) => ({ name: k, value: data.rows.filter((r: any) => r.recordType === k).reduce((s: number, r: any) => s + Number(r.plannedAmount), 0) }))} semantic={false} />
          </ChartCard>
        </OverviewGrid>
      ) : (
        <DataTable
          rows={data.rows}
          loading={loading}
          searchPlaceholder="Pesquisar rubrica"
          searchFilter={(r: any, q) => `${r.code} ${r.name} ${r.category}`.toLowerCase().includes(q)}
          emptyTitle={`Sem orçamento para ${year}`}
          columns={[
            { key: 'code', label: 'Rubrica', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500 font-mono">{r.code} · {r.recordType} · {r.category}</p></div> },
            { key: 'planned', label: 'Planeado', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.plannedAmount)}</span> },
            { key: 'actual', label: 'Real', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.actual)}</span> },
            { key: 'comm', label: 'Comprometido', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.committed)}</span> },
            { key: 'avail', label: 'Disponível', align: 'right', render: (r: any) => <span className={`text-xs tabular-nums ${r.available < 0 ? 'text-red-700 font-semibold' : ''}`}>{kz(r.available)}</span> },
            { key: 'pct', label: 'Execução', render: (r: any) => <div className="min-w-[100px]"><Meter pct={r.consumedPct} /><p className="text-[11px] mt-1">{r.consumedPct}%</p></div> },
            { key: 'health', label: 'Situação', render: (r: any) => <Pill tone={healthTone(r.health)}>{r.health}</Pill> },
            {
              key: 'status',
              label: 'Estado',
              render: (r: any) =>
                r.status === 'Proposto' && isApprover(user) ? (
                  <Btn variant="ghost" onClick={(e) => { e.stopPropagation(); setStatus(r, 'Aprovado'); }}>Aprovar</Btn>
                ) : (
                  <Pill tone={r.status === 'Aprovado' ? 'emerald' : 'slate'}>{r.status}</Pill>
                ),
            },
          ]}
        />
      )}
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow={`Orçamento ${year}`} title="Nova rubrica orçamental">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Nome *</span><input required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} placeholder="Ex.: Manutenção da infra do sistema de apólices" /></label>
            <label><span className={labelCls}>Tipo</span><select value={f.recordType} onChange={(e) => setF({ ...f, recordType: e.target.value })} className={inputCls}><option>OPEX</option><option>CAPEX</option></select></label>
            <label><span className={labelCls}>Categoria</span><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={inputCls}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label><span className={labelCls}>Departamento</span><select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })} className={inputCls}><option value="">Todos</option>{lookups.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label><span className={labelCls}>Serviço</span><select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })} className={inputCls}><option value="">Todos</option>{lookups.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label><span className={labelCls}>Valor planeado (Kz) *</span><input required type="number" min={0} value={f.plannedAmount} onChange={(e) => setF({ ...f, plannedAmount: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Responsável</span><input value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} className={inputCls} /></label>
            <p className="col-span-2 text-[11px] text-slate-500">As despesas contam para a rubrica quando têm o mesmo ano, tipo e categoria (e departamento/serviço, se indicados). A rubrica fica "Proposto" até ser aprovada.</p>
            <div className="col-span-2"><Btn type="submit">Criar rubrica</Btn></div>
          </form>
        </SideDrawer>
      )}
    </Frame>
  );
};

// ===========================================================================
// Purchase orders
// ===========================================================================
const PO_TONE: Record<string, 'slate' | 'amber' | 'emerald' | 'red' | 'indigo'> = { Rascunho: 'slate', 'Pendente aprovação': 'amber', Aprovada: 'indigo', Encomendada: 'indigo', Recebida: 'emerald', Rejeitada: 'red', Cancelada: 'slate' };

export const PurchaseOrdersSection: React.FC<{ user: AuthUser; lookups: LookupsData; vendors: any[]; onNotify: NotifyFn; sections: Sections }> = ({ user, lookups, vendors, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/purchase-orders', onNotify, []);
  const { data: budgets } = useApi<any>(`/api/budgets?year=${thisYear}`, onNotify, { rows: [] });
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const pending = rows.filter((r) => r.status === 'Pendente aprovação');
  const open = rows.filter((r) => ['Aprovada', 'Encomendada'].includes(r.status));
  return (
    <Frame
      sections={sections}
      description="Pedido de compra → aprovação (com verificação de orçamento e segregação de funções) → encomenda → recepção, que regista a despesa e os activos."
      alerts={pending.length ? [{ label: `${pending.length} ordem(ns) a aguardar aprovação`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Ordens', value: rows.length, tone: 'indigo' },
        { label: 'A aprovar', value: pending.length, tone: pending.length ? 'amber' : 'default' },
        { label: 'Em curso', value: kz(open.reduce((s, r) => s + Number(r.totalAmount), 0)) },
        { label: 'Recebidas', value: rows.filter((r) => r.status === 'Recebida').length, tone: 'emerald' },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['records', 'approvals']}
      labels={{ records: 'Ordens de compra', approvals: 'A aprovar' }}
      canCreate={can(user, 'it-financial', 'create')}
      createLabel="Nova ordem"
      onCreate={() => setCreating(true)}
    >
      <DataTable
        rows={tab === 'approvals' ? pending : rows}
        loading={loading}
        searchPlaceholder="Pesquisar ordem, fornecedor ou descrição"
        searchFilter={(r: any, q) => `${r.code} ${r.title} ${r.vendorName}`.toLowerCase().includes(q)}
        filterOptions={{ label: 'Estado', values: Object.keys(PO_TONE), getValue: (r: any) => r.status }}
        onRowClick={(r: any) => setSelected(r)}
        emptyTitle={tab === 'approvals' ? 'Nada a aprovar' : 'Sem ordens de compra'}
        columns={[
          { key: 'code', label: 'Ordem', render: (r: any) => <span className="font-mono text-xs">{r.code}</span>, sortable: true, sortValue: (r: any) => r.code },
          { key: 'title', label: 'Descrição', render: (r: any) => <div><p className="text-xs font-semibold">{r.title}</p><p className="text-[11px] text-slate-500">{r.vendorName || 'Sem fornecedor'} · {r.requestedByName}</p></div> },
          { key: 'budget', label: 'Rubrica', render: (r: any) => <span className="text-[11px]">{r.budgetName || '—'}</span> },
          { key: 'total', label: 'Total', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.totalAmount, r.currency)}</span>, sortable: true, sortValue: (r: any) => Number(r.totalAmount) },
          { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={PO_TONE[r.status]}>{r.status}</Pill> },
        ]}
      />
      {creating && <PurchaseOrderForm lookups={lookups} vendors={vendors} budgets={budgets.rows} onNotify={onNotify} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
      {selected && <PurchaseOrderDetail po={selected} user={user} onNotify={onNotify} onClose={() => setSelected(null)} onChanged={(p) => { setSelected(p ? { ...selected, ...p } : null); reload(); }} />}
    </Frame>
  );
};

const PurchaseOrderForm: React.FC<{ lookups: LookupsData; vendors: any[]; budgets: any[]; onNotify: NotifyFn; onClose: () => void; onSaved: () => void }> = ({ lookups, vendors, budgets, onNotify, onClose, onSaved }) => {
  const [f, setF] = useState({ title: '', justification: '', vendorId: '', budgetId: '', departmentId: '', serviceId: '', recordType: 'CAPEX', expectedDate: '' });
  const [lines, setLines] = useState([{ description: '', quantity: '1', unitPrice: '0', createAsset: false, assetCategory: 'Equipamento' }]);
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  const budget = budgets.find((b) => String(b.id) === f.budgetId);
  const save = async (submit: boolean) => {
    const body = { ...f, submit, lines: lines.map((l) => ({ ...l, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) })) };
    if (await send(onNotify, '/api/purchase-orders', 'POST', body, submit ? 'Ordem submetida para aprovação' : 'Rascunho guardado')) onSaved();
  };
  const setLine = (i: number, k: string, v: any) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <SideDrawer open onClose={onClose} eyebrow="Nova ordem de compra" title="Pedido de compra" width="xl">
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2"><span className={labelCls}>Título *</span><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputCls} placeholder="Ex.: Renovação de 2 servidores do sistema de apólices" /></label>
        <label className="col-span-2"><span className={labelCls}>Justificação</span><textarea rows={2} value={f.justification} onChange={(e) => setF({ ...f, justification: e.target.value })} className={inputCls} /></label>
        <label><span className={labelCls}>Fornecedor</span><select value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })} className={inputCls}><option value="">—</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label><span className={labelCls}>Rubrica orçamental</span><select value={f.budgetId} onChange={(e) => setF({ ...f, budgetId: e.target.value })} className={inputCls}><option value="">Sem rubrica</option>{budgets.map((b) => <option key={b.id} value={b.id}>{b.code} · {b.name} (disp. {kz(b.available)})</option>)}</select></label>
        <label><span className={labelCls}>Departamento</span><select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })} className={inputCls}><option value="">O meu</option>{lookups.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label><span className={labelCls}>Serviço</span><select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })} className={inputCls}><option value="">—</option>{lookups.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label><span className={labelCls}>Tipo</span><select value={f.recordType} onChange={(e) => setF({ ...f, recordType: e.target.value })} className={inputCls}><option>CAPEX</option><option>OPEX</option></select></label>
        <label><span className={labelCls}>Entrega prevista</span><input type="date" value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value })} className={inputCls} /></label>
      </div>
      <Panel title="Linhas">
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_70px_120px_auto] gap-2 items-center">
              <input value={l.description} onChange={(e) => setLine(i, 'description', e.target.value)} placeholder="Descrição" className={inputCls} aria-label="Descrição" />
              <input type="number" min={1} value={l.quantity} onChange={(e) => setLine(i, 'quantity', e.target.value)} className={inputCls} aria-label="Quantidade" />
              <input type="number" min={0} value={l.unitPrice} onChange={(e) => setLine(i, 'unitPrice', e.target.value)} className={inputCls} aria-label="Preço unitário" />
              <button type="button" aria-label="Remover linha" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-1.5 text-slate-500 hover:text-red-600 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
              <label className="col-span-4 flex items-center gap-2 text-[11px] text-slate-600">
                <input type="checkbox" checked={l.createAsset} onChange={(e) => setLine(i, 'createAsset', e.target.checked)} /> Registar como activo na recepção
                {l.createAsset && <input value={l.assetCategory} onChange={(e) => setLine(i, 'assetCategory', e.target.value)} className="ml-2 px-2 py-1 rounded-lg border border-slate-200 text-[11px]" aria-label="Categoria do activo" />}
              </label>
            </div>
          ))}
          <Btn variant="ghost" onClick={() => setLines([...lines, { description: '', quantity: '1', unitPrice: '0', createAsset: false, assetCategory: 'Equipamento' }])}><Plus className="w-3.5 h-3.5" /> Linha</Btn>
        </div>
        <p className="mt-3 text-sm font-bold text-slate-900">Total: {kz(total)}</p>
        {budget && total > budget.available && <p className="text-[11px] text-red-700 mt-1">Acima do disponível na rubrica ({kz(budget.available)}). A aprovação será bloqueada.</p>}
      </Panel>
      <div className="flex gap-2">
        <Btn onClick={() => save(true)} disabled={f.title.trim().length < 3 || lines.some((l) => l.description.trim().length < 2)}>Submeter para aprovação</Btn>
        <Btn variant="ghost" onClick={() => save(false)} disabled={f.title.trim().length < 3}>Guardar rascunho</Btn>
      </div>
    </SideDrawer>
  );
};

const PurchaseOrderDetail: React.FC<{ po: any; user: AuthUser; onNotify: NotifyFn; onClose: () => void; onChanged: (p: any | null) => void }> = ({ po, user, onNotify, onClose, onChanged }) => {
  const [note, setNote] = useState('');
  const [invoice, setInvoice] = useState('');
  const act = async (action: string, ok: string, extra: any = {}) => {
    const r = await send<any>(onNotify, `/api/purchase-orders/${po.id}/${action}`, 'POST', { note, ...extra }, ok);
    if (r) {
      if (r.assetsCreated?.length) onNotify('info', 'Activos registados', r.assetsCreated.join(', '));
      onChanged(r);
    }
  };
  const mine = po.requestedById === user.id && user.roleCode !== 'super_admin';
  const canEdit = can(user, 'it-financial', 'edit');
  return (
    <SideDrawer open onClose={onClose} eyebrow={`${po.code} · ${po.recordType}`} title={po.title} subtitle={<Pill tone={PO_TONE[po.status]}>{po.status}</Pill>} width="xl">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <Field label="Total">{kz(po.totalAmount, po.currency)}</Field>
        <Field label="Fornecedor">{po.vendorName}</Field>
        <Field label="Rubrica">{po.budgetName}</Field>
        <Field label="Pedido por">{po.requestedByName}</Field>
        <Field label="Entrega prevista">{po.expectedDate}</Field>
        <Field label="Factura">{po.invoiceRef}</Field>
      </div>
      {po.justification && <Field label="Justificação">{po.justification}</Field>}
      {po.decisionNote && <Field label="Nota da decisão">{po.decisionNote}</Field>}
      <MiniTable
        rows={po.linesJson || []}
        empty="Sem linhas."
        cols={[
          { label: 'Descrição', render: (l: any) => `${l.description}${l.createAsset ? ' (activo)' : ''}` },
          { label: 'Qtd.', right: true, render: (l: any) => l.quantity },
          { label: 'Preço', right: true, render: (l: any) => kz(l.unitPrice) },
          { label: 'Subtotal', right: true, render: (l: any) => kz(l.quantity * l.unitPrice) },
        ]}
      />
      {canEdit && (
        <Panel title="Acções">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (obrigatória para rejeitar)" className={`${inputCls} mb-2`} />
          <div className="flex flex-wrap gap-2">
            {['Rascunho', 'Rejeitada'].includes(po.status) && <Btn onClick={() => act('submit', 'Submetida para aprovação')}>Submeter</Btn>}
            {po.status === 'Pendente aprovação' && isApprover(user) && !mine && (
              <>
                <Btn variant="success" onClick={() => act('approve', 'Ordem aprovada')}>Aprovar</Btn>
                <Btn variant="danger" onClick={() => act('reject', 'Ordem rejeitada')}>Rejeitar</Btn>
              </>
            )}
            {po.status === 'Pendente aprovação' && mine && <p className="text-[11px] text-slate-500">Segregação de funções: a aprovação cabe a outra pessoa.</p>}
            {po.status === 'Aprovada' && <Btn onClick={() => act('order', 'Encomenda enviada')}>Marcar como encomendada</Btn>}
            {po.status === 'Encomendada' && (
              <div className="flex gap-2 items-center">
                <input value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="N.º factura" className={`${inputCls} w-40`} />
                <Btn variant="success" onClick={() => act('receive', 'Recepção registada', { invoiceRef: invoice })}>Registar recepção</Btn>
              </div>
            )}
            {['Rascunho', 'Pendente aprovação', 'Aprovada', 'Encomendada'].includes(po.status) && <Btn variant="ghost" onClick={() => act('cancel', 'Ordem cancelada')}>Cancelar ordem</Btn>}
          </div>
        </Panel>
      )}
    </SideDrawer>
  );
};

// ===========================================================================
// Investment analysis
// ===========================================================================
function metrics(capex: number, opex: number, benefit: number, years: number, rate: number) {
  const net = benefit - opex;
  let npv = -capex;
  for (let y = 1; y <= years; y++) npv += net / Math.pow(1 + rate / 100, y);
  return { npv: Math.round(npv), payback: net > 0 ? Math.round((capex / net) * 10) / 10 : null, roi: capex ? Math.round((((net * years - capex) / capex) * 100) * 10) / 10 : null };
}
const recTone = (r: string) => (r === 'Viável' ? 'emerald' : r === 'Não viável' ? 'red' : 'amber');

export const InvestmentsSection: React.FC<{ user: AuthUser; lookups: LookupsData; onNotify: NotifyFn; sections: Sections }> = ({ user, lookups, onNotify, sections }) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/investments', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ title: '', description: '', serviceId: '', capex: '', annualOpex: '', annualBenefit: '', years: '3', discountRate: '15' });
  const preview = metrics(Number(f.capex) || 0, Number(f.annualOpex) || 0, Number(f.annualBenefit) || 0, Number(f.years) || 1, Number(f.discountRate) || 0);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { ...f, capex: Number(f.capex), annualOpex: Number(f.annualOpex || 0), annualBenefit: Number(f.annualBenefit), years: Number(f.years), discountRate: Number(f.discountRate) };
    if (await send(onNotify, '/api/investments', 'POST', body, 'Caso de investimento criado')) {
      setCreating(false);
      reload();
    }
  };
  const decide = async (r: any, status: string) => (await send(onNotify, `/api/investments/${r.id}`, 'PATCH', { status }, `Investimento ${status.toLowerCase()}`)) && reload();
  return (
    <Frame
      sections={sections}
      description="Análise de investimentos: valor actual líquido (VAL), taxa interna de rentabilidade (TIR), retorno (ROI) e prazo de recuperação."
      kpis={[
        { label: 'Casos', value: rows.length, tone: 'indigo' },
        { label: 'Em análise', value: rows.filter((r) => r.status === 'Em análise').length, tone: 'amber' },
        { label: 'Viáveis', value: rows.filter((r) => r.recommendation === 'Viável').length, tone: 'emerald' },
        { label: 'CAPEX aprovado', value: kz(rows.filter((r) => ['Aprovado', 'Em execução'].includes(r.status)).reduce((s, r) => s + Number(r.capex), 0)) },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['records']}
      labels={{ records: 'Casos de investimento' }}
      canCreate={can(user, 'it-financial', 'create')}
      createLabel="Novo caso"
      onCreate={() => setCreating(true)}
    >
      <DataTable
        rows={rows}
        loading={loading}
        searchPlaceholder="Pesquisar investimento"
        searchFilter={(r: any, q) => `${r.code} ${r.title}`.toLowerCase().includes(q)}
        emptyTitle="Sem casos de investimento"
        columns={[
          { key: 'title', label: 'Investimento', render: (r: any) => <div><p className="text-xs font-semibold">{r.title}</p><p className="text-[11px] text-slate-500 font-mono">{r.code} · {r.years} anos · taxa {Number(r.discountRate)}%</p></div> },
          { key: 'capex', label: 'CAPEX', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.capex)}</span> },
          { key: 'net', label: 'Benefício líquido/ano', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.netAnnualBenefit)}</span> },
          { key: 'npv', label: 'VAL', align: 'right', render: (r: any) => <span className={`text-xs tabular-nums ${r.npv < 0 ? 'text-red-700' : ''}`}>{kz(r.npv)}</span>, sortable: true, sortValue: (r: any) => r.npv },
          { key: 'irr', label: 'TIR', align: 'right', render: (r: any) => <span className="text-xs">{r.irrPct === null ? '—' : `${r.irrPct}%`}</span> },
          { key: 'pb', label: 'Recuperação', align: 'right', render: (r: any) => <span className="text-xs">{r.paybackYears === null ? '—' : `${r.paybackYears} anos`}</span> },
          { key: 'rec', label: 'Parecer', render: (r: any) => <Pill tone={recTone(r.recommendation)}>{r.recommendation}</Pill> },
          {
            key: 'status',
            label: 'Decisão',
            render: (r: any) =>
              r.status === 'Em análise' && isApprover(user) ? (
                <div className="flex gap-1">
                  <Btn variant="success" onClick={(e) => { e.stopPropagation(); decide(r, 'Aprovado'); }}>Aprovar</Btn>
                  <Btn variant="ghost" onClick={(e) => { e.stopPropagation(); decide(r, 'Rejeitado'); }}>Rejeitar</Btn>
                </div>
              ) : (
                <Pill tone={r.status === 'Aprovado' ? 'emerald' : r.status === 'Rejeitado' ? 'red' : 'slate'}>{r.status}</Pill>
              ),
          },
        ]}
      />
      {creating && (
        <SideDrawer open onClose={() => setCreating(false)} eyebrow="Análise de investimento" title="Novo caso de investimento">
          <form onSubmit={create} className="grid grid-cols-2 gap-3">
            <label className="col-span-2"><span className={labelCls}>Título *</span><input required minLength={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={inputCls} /></label>
            <label className="col-span-2"><span className={labelCls}>Descrição</span><textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Serviço</span><select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })} className={inputCls}><option value="">—</option>{lookups.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label><span className={labelCls}>Investimento inicial (CAPEX) *</span><input required type="number" min={0} value={f.capex} onChange={(e) => setF({ ...f, capex: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Custo anual de operação</span><input type="number" min={0} value={f.annualOpex} onChange={(e) => setF({ ...f, annualOpex: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Benefício anual *</span><input required type="number" min={0} value={f.annualBenefit} onChange={(e) => setF({ ...f, annualBenefit: e.target.value })} className={inputCls} placeholder="Poupanças + receita adicional" /></label>
            <label><span className={labelCls}>Horizonte (anos)</span><input type="number" min={1} max={15} value={f.years} onChange={(e) => setF({ ...f, years: e.target.value })} className={inputCls} /></label>
            <label><span className={labelCls}>Taxa de desconto (%)</span><input type="number" min={0} max={100} value={f.discountRate} onChange={(e) => setF({ ...f, discountRate: e.target.value })} className={inputCls} /></label>
            <div className="col-span-2 grid grid-cols-3 gap-2">
              <Field label="VAL estimado">{kz(preview.npv)}</Field>
              <Field label="Recuperação">{preview.payback === null ? '—' : `${preview.payback} anos`}</Field>
              <Field label="ROI no horizonte">{preview.roi === null ? '—' : `${preview.roi}%`}</Field>
            </div>
            <div className="col-span-2"><Btn type="submit">Criar caso</Btn></div>
          </form>
        </SideDrawer>
      )}
    </Frame>
  );
};

// ===========================================================================
// Cost analysis by service / department
// ===========================================================================
export const CostAnalysisSection: React.FC<{ onNotify: NotifyFn; sections: Sections }> = ({ onNotify, sections }) => {
  const [year, setYear] = useState(thisYear);
  const { data } = useApi<any>(`/api/financial/cost-analysis?year=${year}`, onNotify, { byService: [], byDepartment: [], byCategory: [], assetLifeYears: 4 });
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [open, setOpen] = useState<any | null>(null);
  const total = data.byService.reduce((s: number, r: any) => s + r.total, 0);
  return (
    <Frame
      sections={sections}
      description={`Custo total de cada serviço de TI: despesas OPEX e CAPEX, licenças anuais e amortização dos activos que o suportam (CMDB, ${data.assetLifeYears} anos).`}
      kpis={[
        { label: `Custo dos serviços ${year}`, value: kz(total), tone: 'indigo' },
        { label: 'Serviços com custo', value: data.byService.length },
        { label: 'Serviço mais caro', value: data.byService[0]?.name?.slice(0, 22) || '—' },
        { label: 'Departamentos', value: data.byDepartment.length },
      ]}
      tab={tab}
      setTab={setTab}
      tabs={['overview', 'records', 'reports']}
      labels={{ records: 'Por serviço', reports: 'Por departamento' }}
    >
      <div className="mb-3 flex justify-end"><YearPicker year={year} onChange={setYear} /></div>
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Custo anual por serviço" className="lg:col-span-2" empty={!data.byService.length}>
            <BarChartBlock
              horizontal
              height={Math.max(240, Math.min(10, data.byService.length) * 44)}
              data={data.byService.slice(0, 10).map((s: any) => ({ name: s.name.length > 30 ? `${s.name.slice(0, 29)}…` : s.name, value: s.total }))}
              bars={[{ key: 'value', label: 'Custo anual total', color: '#0f172a' }]}
            />
          </ChartCard>
          <ChartCard title="Por categoria" empty={!data.byCategory.length}>
            <BarChartBlock data={data.byCategory} bars={[{ key: 'opex', label: 'OPEX', color: '#0f172a' }, { key: 'capex', label: 'CAPEX', color: '#f59e0b' }]} />
          </ChartCard>
        </OverviewGrid>
      )}
      {tab === 'records' && (
        <Panel title={`Custo por serviço — ${year}`}>
          <MiniTable
            rows={data.byService}
            onRow={(r: any) => setOpen(r)}
            empty="Sem custos imputados a serviços neste ano. Associe despesas, licenças e activos (via CMDB) aos serviços."
            cols={[
              { label: 'Serviço', render: (r: any) => <span className="font-semibold">{r.name}</span> },
              { label: 'OPEX', right: true, render: (r: any) => kz(r.opex) },
              { label: 'CAPEX', right: true, render: (r: any) => kz(r.capex) },
              { label: 'Licenças', right: true, render: (r: any) => kz(r.licenses) },
              { label: 'Amortização', right: true, render: (r: any) => kz(r.depreciation) },
              { label: 'Total anual', right: true, render: (r: any) => <strong>{kz(r.total)}</strong> },
            ]}
          />
        </Panel>
      )}
      {tab === 'reports' && (
        <Panel title={`Custo por departamento / centro de custo — ${year}`}>
          <MiniTable
            rows={data.byDepartment}
            empty="Sem custos por departamento."
            cols={[
              { label: 'Departamento', render: (r: any) => <span className="font-semibold">{r.name}</span> },
              { label: 'Centro de custo', render: (r: any) => r.costCenter || '—' },
              { label: 'Orçamentado', right: true, render: (r: any) => kz(r.planned) },
              { label: 'Despesas', right: true, render: (r: any) => kz(r.actual) },
              { label: 'Licenças', right: true, render: (r: any) => kz(r.licenses) },
              { label: 'Total', right: true, render: (r: any) => <strong>{kz(r.total)}</strong> },
            ]}
          />
        </Panel>
      )}
      {open && (
        <SideDrawer open onClose={() => setOpen(null)} eyebrow={`${open.code} · ${year}`} title={open.name}>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Custo total anual">{kz(open.total)}</Field>
            <Field label="Activos de suporte (CMDB)">{open.assets}</Field>
            <Field label="Despesas OPEX">{kz(open.opex)}</Field>
            <Field label="Despesas CAPEX">{kz(open.capex)}</Field>
            <Field label="Licenças">{kz(open.licenses)}</Field>
            <Field label={`Amortização (${data.assetLifeYears} anos)`}>{kz(open.depreciation)}</Field>
          </div>
          {open.contracts.length > 0 && <Field label="Contratos">{open.contracts.join(' · ')}</Field>}
          <Panel title="Despesas imputadas">
            <MiniTable rows={open.lines} empty="Sem despesas registadas para este serviço." cols={[{ label: 'Ref.', render: (l: any) => <span className="font-mono">{l.ref}</span> }, { label: 'Descrição', render: (l: any) => l.description }, { label: 'Tipo', render: (l: any) => `${l.type} · ${l.category}` }, { label: 'Valor', right: true, render: (l: any) => kz(l.amount) }]} />
          </Panel>
        </SideDrawer>
      )}
    </Frame>
  );
};
