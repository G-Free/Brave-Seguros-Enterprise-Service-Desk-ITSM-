/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useMemo, useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import { can } from '../lib/permissions';
import type { AuthUser, LookupsData } from '../types/itsm';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, countBy } from '../components/Charts';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { Btn, Meter, MiniTable, NotifyFn, Panel, Pill, Sections, kz, send, useApi } from '../components/SuiteKit';

const TYPES = ['Por utilizador', 'Por dispositivo', 'Por núcleo', 'Subscrição', 'Site'];
const statusTone = (s: string) => (s === 'Expirada' ? 'red' : s === 'A expirar' ? 'amber' : s === 'Cancelada' ? 'slate' : 'emerald');
const complianceTone = (c: string) => (c === 'Excesso de utilização' ? 'red' : c === 'No limite' ? 'amber' : 'emerald');

export const LicensesSection: React.FC<{ user: AuthUser; lookups?: LookupsData; vendors: any[]; contracts: any[]; onNotify: NotifyFn; sections: Sections }> = ({
  user,
  lookups,
  vendors,
  contracts,
  onNotify,
  sections,
}) => {
  const { data: rows, loading, reload } = useApi<any[]>('/api/licenses', onNotify, []);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const expiring = rows.filter((r) => r.status === 'A expirar');
  const expired = rows.filter((r) => r.status === 'Expirada');
  const excess = rows.filter((r) => r.compliance === 'Excesso de utilização');
  const annual = rows.filter((r) => r.status !== 'Cancelada').reduce((s, r) => s + Number(r.annualCost || 0), 0);
  const usage = useMemo(
    () => rows.filter((r) => r.licenseType !== 'Site').slice(0, 8).map((r) => ({ name: r.name.slice(0, 18), Usadas: r.used, Disponíveis: r.available })),
    [rows]
  );

  return (
    <ModuleFrame
      sections={sections}
      title="Activos & Configuração (CMDB)"
      description="Licenças de software, direitos de utilização, associação a activos e utilizadores, renovações e conformidade."
      alerts={[
        ...(excess.length ? [{ label: `${excess.length} licença(s) com mais instalações do que direitos adquiridos`, severity: 'critical' as const }] : []),
        ...(expiring.length ? [{ label: `${expiring.length} licença(s) a expirar dentro do prazo de alerta`, severity: 'warning' as const }] : []),
      ]}
      kpis={[
        { label: 'Licenças', value: rows.length, tone: 'indigo' },
        { label: 'A expirar', value: expiring.length, tone: expiring.length ? 'amber' : 'default' },
        { label: 'Expiradas', value: expired.length, tone: expired.length ? 'red' : 'default' },
        { label: 'Custo anual', value: kz(annual), tone: 'default' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records']}
      tabLabelOverrides={{ records: 'Licenças' }}
      canCreate={(can(user, 'asset-management', 'create') || can(user, 'contracts-vendors', 'create'))}
      createLabel="Nova licença"
      onCreateClick={() => setCreating(true)}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Utilização vs direitos adquiridos" empty={!usage.length}>
            <BarChartBlock data={usage} bars={[{ key: 'Usadas', label: 'Usadas', color: '#0f172a' }, { key: 'Disponíveis', label: 'Disponíveis', color: '#10b981' }]} />
          </ChartCard>
          <ChartCard title="Estado das licenças" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'status')} />
          </ChartCard>
          <ChartCard title="Conformidade" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'compliance')} />
          </ChartCard>
          <ChartCard title="Por tipo de licenciamento" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'licenseType')} semantic={false} />
          </ChartCard>
        </OverviewGrid>
      ) : (
        <DataTable
          rows={rows}
          loading={loading}
          searchPlaceholder="Pesquisar licença, fabricante ou código"
          searchFilter={(r: any, q) => `${r.code} ${r.name} ${r.publisher}`.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: ['Activa', 'A expirar', 'Expirada', 'Cancelada'], getValue: (r: any) => r.status }}
          onRowClick={(r: any) => setSelectedId(r.id)}
          emptyTitle="Sem licenças registadas"
          columns={[
            { key: 'code', label: 'Código', render: (r: any) => <span className="font-mono text-xs">{r.code}</span>, sortable: true, sortValue: (r: any) => r.code },
            { key: 'name', label: 'Licença', render: (r: any) => <div><p className="text-xs font-semibold">{r.name}</p><p className="text-[11px] text-slate-500">{r.publisher} · {r.licenseType}</p></div> },
            {
              key: 'use',
              label: 'Utilização',
              render: (r: any) =>
                r.licenseType === 'Site' ? (
                  <span className="text-xs">Ilimitada · {r.used} em uso</span>
                ) : (
                  <div className="min-w-[110px]">
                    <Meter pct={r.quantity ? (r.used / r.quantity) * 100 : 0} />
                    <p className="text-[11px] text-slate-600 mt-1">
                      {r.used} / {r.quantity}
                    </p>
                  </div>
                ),
            },
            { key: 'cost', label: 'Custo anual', align: 'right', render: (r: any) => <span className="text-xs tabular-nums">{kz(r.annualCost, r.currency)}</span>, sortable: true, sortValue: (r: any) => Number(r.annualCost) },
            { key: 'end', label: 'Fim', render: (r: any) => <div className="text-xs">{r.endDate || '—'}{r.daysToExpiry !== null && r.daysToExpiry >= 0 && r.daysToExpiry <= 120 ? <p className="text-[11px] text-slate-500">{r.daysToExpiry} dias</p> : null}</div>, sortable: true, sortValue: (r: any) => r.endDate || '9999' },
            { key: 'status', label: 'Estado', render: (r: any) => <Pill tone={statusTone(r.status)}>{r.status}</Pill> },
            { key: 'comp', label: 'Conformidade', render: (r: any) => <Pill tone={complianceTone(r.compliance)}>{r.compliance}</Pill> },
          ]}
        />
      )}
      {creating && <LicenseForm vendors={vendors} contracts={contracts} lookups={lookups} onNotify={onNotify} onClose={() => setCreating(false)} onSaved={(id) => { setCreating(false); reload(); setSelectedId(id); }} />}
      {selectedId && <LicenseDetail id={selectedId} user={user} lookups={lookups} onNotify={onNotify} onClose={() => setSelectedId(null)} onChanged={reload} />}
    </ModuleFrame>
  );
};

const LicenseForm: React.FC<{ vendors: any[]; contracts: any[]; lookups?: LookupsData; onNotify: NotifyFn; onClose: () => void; onSaved: (id: number) => void }> = ({ vendors, contracts, lookups, onNotify, onClose, onSaved }) => {
  const year = new Date().getFullYear();
  const [f, setF] = useState({ name: '', publisher: '', licenseType: 'Por utilizador', quantity: '10', unitCost: '0', startDate: `${year}-01-01`, endDate: `${year}-12-31`, renewalAlertDays: '60', vendorId: '', contractId: '', serviceId: '', usageRights: '', keyReference: '' });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await send<any>(onNotify, '/api/licenses', 'POST', { ...f, quantity: Number(f.quantity), unitCost: Number(f.unitCost), renewalAlertDays: Number(f.renewalAlertDays) }, 'Licença registada');
    if (r) onSaved(r.id);
  };
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <SideDrawer open onClose={onClose} eyebrow="Nova licença" title="Registar licença de software">
      <form onSubmit={save} className="grid grid-cols-2 gap-3">
        <label className="col-span-2"><span className={labelCls}>Produto *</span><input required minLength={2} value={f.name} onChange={set('name')} className={inputCls} placeholder="Ex.: Microsoft 365 E3" /></label>
        <label><span className={labelCls}>Fabricante</span><input value={f.publisher} onChange={set('publisher')} className={inputCls} /></label>
        <label><span className={labelCls}>Modelo de licenciamento</span><select value={f.licenseType} onChange={set('licenseType')} className={inputCls}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label><span className={labelCls}>Direitos adquiridos</span><input type="number" min={0} value={f.quantity} onChange={set('quantity')} className={inputCls} /></label>
        <label><span className={labelCls}>Custo unitário anual (Kz)</span><input type="number" min={0} value={f.unitCost} onChange={set('unitCost')} className={inputCls} /></label>
        <label><span className={labelCls}>Início</span><input type="date" value={f.startDate} onChange={set('startDate')} className={inputCls} /></label>
        <label><span className={labelCls}>Fim / renovação</span><input type="date" value={f.endDate} onChange={set('endDate')} className={inputCls} /></label>
        <label><span className={labelCls}>Alertar com (dias)</span><input type="number" min={0} value={f.renewalAlertDays} onChange={set('renewalAlertDays')} className={inputCls} /></label>
        <label><span className={labelCls}>Fornecedor</span><select value={f.vendorId} onChange={set('vendorId')} className={inputCls}><option value="">—</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label><span className={labelCls}>Contrato</span><select value={f.contractId} onChange={set('contractId')} className={inputCls}><option value="">—</option>{contracts.map((c) => <option key={c.id} value={c.id}>{c.contractCode} · {c.title}</option>)}</select></label>
        <label><span className={labelCls}>Serviço que usa</span><select value={f.serviceId} onChange={set('serviceId')} className={inputCls}><option value="">—</option>{(lookups?.services || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="col-span-2"><span className={labelCls}>Direitos de utilização</span><textarea rows={2} value={f.usageRights} onChange={set('usageRights')} className={inputCls} placeholder="Ex.: uso corporativo, até 5 dispositivos por utilizador, só produção." /></label>
        <label className="col-span-2"><span className={labelCls}>Referência da chave (não guarde a chave)</span><input value={f.keyReference} onChange={set('keyReference')} className={inputCls} placeholder="Ex.: Portal do fabricante, conta corporativa" /></label>
        <p className="col-span-2 text-[11px] text-slate-500">Custo anual = direitos × custo unitário. Pode corrigi-lo depois no detalhe.</p>
        <div className="col-span-2"><Btn type="submit">Registar licença</Btn></div>
      </form>
    </SideDrawer>
  );
};

const LicenseDetail: React.FC<{ id: number; user: AuthUser; lookups?: LookupsData; onNotify: NotifyFn; onClose: () => void; onChanged: () => void }> = ({ id, user, lookups, onNotify, onClose, onChanged }) => {
  const { data, reload } = useApi<any>(`/api/licenses/${id}`, onNotify, null);
  const [assign, setAssign] = useState({ assetId: '', userId: '', notes: '' });
  const [edit, setEdit] = useState<{ quantity: string; endDate: string; annualCost: string } | null>(null);
  const canEdit = (can(user, 'asset-management', 'edit') || can(user, 'contracts-vendors', 'edit'));
  const l = data?.license;
  const refresh = () => {
    reload();
    onChanged();
  };
  const add = async (over = false) => {
    const r = await send(onNotify, `/api/licenses/${id}/assignments`, 'POST', { assetId: assign.assetId || null, userId: assign.userId || null, notes: assign.notes, allowOverAllocation: over }, 'Associação registada');
    if (r) {
      setAssign({ assetId: '', userId: '', notes: '' });
      refresh();
    }
  };
  const saveEdit = async () => {
    if (!edit) return;
    const r = await send(onNotify, `/api/licenses/${id}`, 'PATCH', { quantity: Number(edit.quantity), endDate: edit.endDate, annualCost: Number(edit.annualCost) }, 'Licença actualizada');
    if (r) {
      setEdit(null);
      refresh();
    }
  };
  return (
    <SideDrawer open onClose={onClose} eyebrow={l ? `${l.code} · ${l.licenseType}` : 'A carregar…'} title={l?.name || 'Licença'} subtitle={l && <span><Pill tone={statusTone(l.status)}>{l.status}</Pill> <Pill tone={complianceTone(l.compliance)}>{l.compliance}</Pill></span>}>
      {!l ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <Field label="Direitos / em uso">{l.licenseType === 'Site' ? `Ilimitada / ${l.used}` : `${l.quantity} / ${l.used}`}</Field>
            <Field label="Disponíveis">{l.licenseType === 'Site' ? '—' : l.available}</Field>
            <Field label="Instalações detectadas (inventário)">{l.detectedInstalls}</Field>
            <Field label="Custo anual">{kz(l.annualCost, l.currency)}</Field>
            <Field label="Vigência">{l.startDate || '—'} a {l.endDate || '—'}</Field>
            <Field label="Expira em">{l.daysToExpiry === null ? '—' : l.daysToExpiry < 0 ? `há ${-l.daysToExpiry} dias` : `${l.daysToExpiry} dias`}</Field>
            <Field label="Contrato">{data.contract ? `${data.contract.contractCode}` : '—'}</Field>
          </div>
          {l.usageRights && <Field label="Direitos de utilização">{l.usageRights}</Field>}
          {l.shortfall > 0 && <p className="text-xs text-red-700 font-semibold">Faltam {l.shortfall} direito(s) para cobrir as instalações actuais. Adquira licenças ou retire associações.</p>}
          {canEdit && (
            <div>
              {!edit ? (
                <Btn variant="ghost" onClick={() => setEdit({ quantity: String(l.quantity), endDate: l.endDate, annualCost: String(l.annualCost) })}>Renovar ou ajustar direitos</Btn>
              ) : (
                <div className="grid grid-cols-3 gap-2 items-end">
                  <label><span className={labelCls}>Direitos</span><input type="number" min={0} value={edit.quantity} onChange={(e) => setEdit({ ...edit, quantity: e.target.value })} className={inputCls} /></label>
                  <label><span className={labelCls}>Novo fim</span><input type="date" value={edit.endDate} onChange={(e) => setEdit({ ...edit, endDate: e.target.value })} className={inputCls} /></label>
                  <label><span className={labelCls}>Custo anual</span><input type="number" min={0} value={edit.annualCost} onChange={(e) => setEdit({ ...edit, annualCost: e.target.value })} className={inputCls} /></label>
                  <div className="col-span-3 flex gap-2"><Btn onClick={saveEdit}>Guardar</Btn><Btn variant="ghost" onClick={() => setEdit(null)}>Cancelar</Btn></div>
                </div>
              )}
            </div>
          )}
          <Panel title={`Associações (${data.assignments.length})`} icon={<KeyRound className="w-4 h-4 text-amber-600" />}>
            <MiniTable
              rows={data.assignments}
              empty="Ainda não está associada a nenhum activo ou utilizador."
              cols={[
                { label: 'Activo', render: (a: any) => (a.assetTag ? `${a.assetTag} · ${a.assetName}` : '—') },
                { label: 'Utilizador', render: (a: any) => a.userName || '—' },
                { label: 'Notas', render: (a: any) => a.notes || '' },
                {
                  label: '',
                  right: true,
                  render: (a: any) =>
                    canEdit && (
                      <button type="button" aria-label="Retirar" className="p-1 text-slate-500 hover:text-red-600" onClick={async () => (await send(onNotify, `/api/license-assignments/${a.id}`, 'DELETE', undefined, 'Associação retirada')) && refresh()}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ),
                },
              ]}
            />
            {canEdit && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {l.licenseType !== 'Por utilizador' && (
                  <select value={assign.assetId} onChange={(e) => setAssign({ ...assign, assetId: e.target.value })} className={inputCls} aria-label="Activo">
                    <option value="">Activo…</option>
                    {(lookups?.assets || []).map((a) => <option key={a.id} value={a.id}>{a.assetTag} · {a.name}</option>)}
                  </select>
                )}
                {l.licenseType !== 'Por dispositivo' && (
                  <select value={assign.userId} onChange={(e) => setAssign({ ...assign, userId: e.target.value })} className={inputCls} aria-label="Utilizador">
                    <option value="">Utilizador…</option>
                    {(lookups?.users || []).filter((u) => u.status === 'Activo').map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                  </select>
                )}
                <div className="sm:col-span-2 flex flex-wrap gap-2">
                  <Btn onClick={() => add(false)} disabled={!assign.assetId && !assign.userId}>Associar</Btn>
                  {l.available === 0 && l.licenseType !== 'Site' && <Btn variant="ghost" onClick={() => add(true)} disabled={!assign.assetId && !assign.userId}>Associar como excepção (sem direito)</Btn>}
                </div>
              </div>
            )}
          </Panel>
        </>
      )}
    </SideDrawer>
  );
};
