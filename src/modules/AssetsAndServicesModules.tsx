/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AssetSoftwarePanel } from './InventorySection';
import { BookOpen, Network, QrCode, ThumbsUp, X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, countBy, sumBy } from '../components/Charts';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { can } from '../lib/permissions';

type Sections = React.ComponentProps<typeof ModuleFrame>['sections'];

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

// ============================================================================
// MODULE 07 — ASSET MANAGEMENT (with QR Code Generator & Lifecycle)
// ============================================================================
export const AssetManagementModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  highlightRef?: string;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: Sections;
  focusAssetId?: number | null;
  onOpenCi?: (ciId: number) => void;
}> = ({ user, lookups, highlightRef, onNotify, onOpenExport, sections, focusAssetId, onOpenCi }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [cis, setCis] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selected, setSelected] = useState<any | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [maintNote, setMaintNote] = useState('');
  const [form, setForm] = useState({
    name: '',
    category: 'Portáteis',
    brand: 'Lenovo',
    model: '',
    serialNumber: '',
    ipAddress: '',
    macAddress: '',
    location: 'Sede Luanda',
    acquisitionValue: '1500000',
    currency: 'AOA',
    warrantyEnd: '2028-12-31',
  });

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<any[]>('/api/assets');
      setRows(data);
      const focus = data.find((a) => (highlightRef && a.assetTag === highlightRef) || (focusAssetId && a.id === focusAssetId));
      if (focus) openAsset(focus);
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar activos', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    if (can(user, 'cmdb', 'view')) {
      apiFetch<{ items: any[] }>('/api/cmdb')
        .then((r) => setCis(r.items))
        .catch(() => undefined);
    }
  }, []);

  const openAsset = async (asset: any) => {
    setSelected(asset);
    try {
      const qr = await QRCode.toDataURL(
        `BRAVE-ASSET|TAG:${asset.assetTag}|SN:${asset.serialNumber}|NAME:${asset.name}`,
        { width: 180, margin: 1 }
      );
      setQrUrl(qr);
    } catch {
      setQrUrl('');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/assets', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Activo tecnológico registado no inventário');
      setForm({ ...form, name: '', model: '', serialNumber: '', ipAddress: '', macAddress: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar activo', e.message);
    }
  };

  const handleAddMaintenance = async () => {
    if (!selected || !maintNote.trim()) return;
    try {
      const updated = await apiFetch(`/api/assets/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ maintenanceNote: maintNote.trim() }),
      });
      setSelected(updated);
      setMaintNote('');
      onNotify('success', 'Intervenção de manutenção registada');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar manutenção', e.message);
    }
  };

  const buildExport = (): DocumentExportPayload => ({
          title: 'Inventário Patrimonial de Activos Tecnológicos',
          reference: `REL-AST-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Nome', 'Categoria', 'Marca/Modelo', 'Nº Série', 'Localização', 'Valor', 'Estado'],
          rows: rows.map((r) => [
            r.assetTag,
            r.name,
            r.category,
            `${r.brand} ${r.model}`,
            r.serialNumber,
            r.location,
            formatCurrency(r.acquisitionValue, r.currency),
            r.status,
          ]),
        });

  return (
    <ModuleFrame
      title="Activos & Configuração (CMDB)"
      description="Inventário patrimonial de computadores, servidores, redes, impressoras, software, licenças, garantias e etiqueta QR Code."
      sections={sections}
      kpis={[
        { label: 'Total Activos', value: rows.length },
        { label: 'Activos', value: rows.filter((r) => r.status === 'Activo').length, tone: 'emerald' },
        { label: 'Em Manutenção', value: rows.filter((r) => r.status === 'Em Manutenção').length, tone: 'amber' },
        { label: 'Em Stock', value: rows.filter((r) => r.status === 'Em Stock').length, tone: 'indigo' },
        { label: 'Servidores & Rede', value: rows.filter((r) => ['Servidores', 'Equipamentos de rede', 'Equipamentos de segurança'].includes(r.category)).length },
        { label: 'Licenças & Software', value: rows.filter((r) => ['Software', 'Licenças'].includes(r.category)).length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Registar Activo"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Activos por categoria" className="lg:col-span-2" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'category')} bars={[{ key: 'value', label: 'Activos', color: '#0f172a' }]} />
          </ChartCard>
          <ChartCard title="Por estado" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'status')} />
          </ChartCard>
          <ChartCard title="Ciclo de vida" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'lifecycleStage')} semantic={false} />
          </ChartCard>
          <ChartCard title="Valor de aquisição por categoria" subtitle="AOA (USD x920, EUR x985)">
            <RankList data={sumBy(rows, (r: any) => r.category, (r: any) => (Number(r.acquisitionValue) || 0) * (r.currency === 'USD' ? 920 : r.currency === 'EUR' ? 985 : 1), 6)} format={(v) => `${(v / 1e6).toFixed(1)}M`} />
          </ChartCard>
          <ChartCard title="Garantias" subtitle="Situação face à data de hoje" empty={!rows.length}>
            <DonutChartBlock
              data={[
                { name: 'Garantia expirada', value: rows.filter((r) => r.warrantyEnd && new Date(r.warrantyEnd) < new Date()).length },
                { name: 'Expira em 90 dias', value: rows.filter((r) => r.warrantyEnd && new Date(r.warrantyEnd) >= new Date() && new Date(r.warrantyEnd).getTime() - Date.now() < 90 * 864e5).length },
                { name: 'Em garantia', value: rows.filter((r) => r.warrantyEnd && new Date(r.warrantyEnd).getTime() - Date.now() >= 90 * 864e5).length },
                { name: 'Sem data', value: rows.filter((r) => !r.warrantyEnd).length },
              ].filter((d) => d.value)}
            />
          </ChartCard>
          <ChartCard title="Activos por localização" className="lg:col-span-2 xl:col-span-3">
            <BarChartBlock data={countBy(rows, 'location', 8)} bars={[{ key: 'value', label: 'Activos', color: '#f59e0b' }]} />
          </ChartCard>
        </OverviewGrid>
      ) : tab === 'reports' ? (
        <ReportsPanel title='Inventário patrimonial' description='Lista completa de activos com categoria, marca/modelo, número de série, localização, valor e estado.' highlights={[{ label: 'Activos', value: rows.length }, { label: 'Em manutenção', value: rows.filter((r) => r.status === 'Em Manutenção').length }, { label: 'Em stock', value: rows.filter((r) => r.status === 'Em Stock').length }, { label: 'Categorias', value: new Set(rows.map((r) => r.category)).size }]} onPreview={() => onOpenExport(buildExport())} />
      ) : tab !== 'create' ? (
        <DataTable
          rows={rows}
          loading={loading}
          columns={[
            { key: 'tag', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.assetTag}</span> },
            {
              key: 'name',
              label: 'Activo & Modelo',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {r.brand} {r.model} · S/N: <span className="font-mono">{r.serialNumber}</span>
                  </p>
                </div>
              ),
            },
            { key: 'cat', label: 'Categoria', render: (r) => r.category },
            { key: 'loc', label: 'Localização', render: (r) => r.location },
            {
              key: 'val',
              label: 'Valor Aquisição',
              align: 'right',
              render: (r) => formatCurrency(r.acquisitionValue, r.currency),
            },
            { key: 'status', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
            {
              key: 'qr',
              label: 'QR',
              render: () => <QrCode className="w-4 h-4 text-slate-600" />,
            },
          ]}
          searchFilter={(r, q) =>
            r.assetTag.toLowerCase().includes(q) ||
            r.name.toLowerCase().includes(q) ||
            r.serialNumber.toLowerCase().includes(q)
          }
          onRowClick={(r) => openAsset(r)}
        />
      ) : (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Cadastro de Activo Tecnológico</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input required placeholder="Nome do Activo *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {['Computadores', 'Portáteis', 'Servidores', 'Impressoras', 'Monitores', 'Equipamentos de rede', 'Dispositivos móveis', 'Periféricos', 'Software', 'Licenças', 'Equipamentos de segurança'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input required placeholder="Marca *" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input required placeholder="Modelo *" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input required placeholder="Número de Série *" value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input placeholder="Localização" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input placeholder="Endereço IP" value={form.ipAddress} onChange={(e) => setForm({ ...form, ipAddress: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input placeholder="Endereço MAC" value={form.macAddress} onChange={(e) => setForm({ ...form, macAddress: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input type="number" placeholder="Valor de Aquisição" value={form.acquisitionValue} onChange={(e) => setForm({ ...form, acquisitionValue: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input type="date" value={form.warrantyEnd} onChange={(e) => setForm({ ...form, warrantyEnd: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Registar Activo & Gerar QR Code
          </button>
        </form>
      )}

      {/* Asset 360° & QR Code Modal */}
      {selected && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelected(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-2xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">{selected.assetTag}</p>
                <h3 className="text-base font-bold">{selected.name}</h3>
              </div>
              <button type="button" onClick={() => setSelected(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="flex flex-col sm:flex-row gap-5 items-start">
                {qrUrl && (
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center shrink-0">
                    <img src={qrUrl} alt={`QR ${selected.assetTag}`} className="w-32 h-32" referrerPolicy="no-referrer" />
                    <span className="font-mono text-[11px] font-bold text-slate-800 mt-1.5">{selected.assetTag}</span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2.5 flex-1">
                  <p><strong>Categoria:</strong> {selected.category}</p>
                  <p><strong>Estado:</strong> <StatusTag value={selected.status} /></p>
                  <p><strong>Marca / Modelo:</strong> {selected.brand} {selected.model}</p>
                  <p><strong>Série:</strong> <span className="font-mono">{selected.serialNumber}</span></p>
                  <p><strong>IP:</strong> <span className="font-mono">{selected.ipAddress || '—'}</span></p>
                  <p><strong>MAC:</strong> <span className="font-mono">{selected.macAddress || '—'}</span></p>
                  <p><strong>Garantia até:</strong> <span className="font-mono">{selected.warrantyEnd}</span></p>
                  <p><strong>Ciclo de Vida:</strong> {selected.lifecycleStage}</p>
                </div>
              </div>

              {can(user, 'cmdb', 'view') && (
                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <p className="font-bold text-slate-800">Itens de configuração (CMDB) ligados</p>
                  {cis.filter((c) => c.assetId === selected.id).length === 0 ? (
                    <p className="text-[11px] text-slate-500">Nenhum CI aponta para este activo. Associe-o na área Configuração (CMDB).</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {cis
                        .filter((c) => c.assetId === selected.id)
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setSelected(null);
                              onOpenCi?.(c.id);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-semibold hover:bg-indigo-100"
                          >
                            {c.ciCode} · {c.name} · <StatusTag value={c.operationalStatus} />
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Alterar Estado</label>
                  <select
                    value={selected.status}
                    onChange={async (e) => {
                      try {
                        const up = await apiFetch(`/api/assets/${selected.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: e.target.value }),
                        });
                        setSelected(up);
                        onNotify('success', `Estado do activo alterado para ${e.target.value}`);
                        load();
                      } catch (err: any) {
                        onNotify('error', 'Erro ao actualizar activo', err.message);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                  >
                    {['Activo', 'Em Manutenção', 'Em Stock', 'Abatido'].map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Localização</label>
                  <input
                    value={selected.location || ''}
                    onChange={(e) => setSelected({ ...selected, location: e.target.value })}
                    onBlur={async (e) => {
                      try {
                        const up = await apiFetch(`/api/assets/${selected.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ location: e.target.value }),
                        });
                        setSelected(up);
                        load();
                      } catch (err: any) {
                        onNotify('error', 'Erro ao actualizar localização', err.message);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenExport({
                        title: `Ficha Patrimonial de Activo — ${selected.assetTag}`,
                        reference: selected.assetTag,
                        issuedBy: user.fullName,
                        summaryPairs: [
                          { label: 'Nome', value: selected.name },
                          { label: 'Categoria', value: selected.category },
                          { label: 'Marca / Modelo', value: `${selected.brand} ${selected.model}` },
                          { label: 'Nº Série', value: selected.serialNumber },
                          { label: 'Estado', value: selected.status },
                          { label: 'Localização', value: selected.location },
                        ],
                        columns: ['Data', 'Intervenção de Manutenção', 'Técnico'],
                        rows: (selected.maintenanceHistoryJson || []).map((m: any) => [
                          m.date,
                          m.description,
                          m.technician,
                        ]),
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold"
                  >
                    Exportar Ficha PDF
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-2">
                <p className="font-bold text-slate-900">Histórico de Manutenção</p>
                {(selected.maintenanceHistoryJson || []).length === 0 ? (
                  <p className="text-slate-400">Sem intervenções registadas.</p>
                ) : (
                  (selected.maintenanceHistoryJson || []).map((m: any, idx: number) => (
                    <div key={idx} className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex justify-between">
                      <span>{m.description} ({m.technician})</span>
                      <span className="font-mono text-slate-500">{m.date}</span>
                    </div>
                  ))
                )}
                <div className="flex gap-2 mt-2">
                  <input
                    value={maintNote}
                    onChange={(e) => setMaintNote(e.target.value)}
                    placeholder="Registar nova manutenção..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                  <button type="button" onClick={handleAddMaintenance} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold">
                    Registar
                  </button>
                </div>
              </div>

              <AssetSoftwarePanel assetId={selected.id} onNotify={onNotify} />
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 08 — CMDB & INTERACTIVE DEPENDENCY MAP
// ============================================================================
export const CmdbModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: Sections;
  focusCiId?: number | null;
  onOpenAsset?: (assetId: number) => void;
}> = ({ user, onNotify, onOpenExport, sections, focusCiId, onOpenAsset }) => {
  const [data, setData] = useState<{ items: any[]; relationships: any[] }>({ items: [], relationships: [] });
  const [assetList, setAssetList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>(focusCiId ? 'records' : 'overview');
  const [selectedCiId, setSelectedCiId] = useState<number | null>(focusCiId ?? null);
  const [newCi, setNewCi] = useState({ name: '', ciType: 'Aplicação', criticality: 'Alta', environment: 'Produção' });
  const [relForm, setRelForm] = useState({ sourceCiId: '', targetCiId: '', relationshipType: 'Depende de', impactWeight: 'Alto', notes: '' });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: any[]; relationships: any[] }>('/api/cmdb');
      setData(res);
      if (res.items.length > 0 && !selectedCiId) setSelectedCiId(res.items[0].id);
      if (res.items.length >= 2 && !relForm.sourceCiId) {
        setRelForm((f) => ({ ...f, sourceCiId: String(res.items[0].id), targetCiId: String(res.items[1].id) }));
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar CMDB', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (can(user, 'asset-management', 'view')) {
      apiFetch<any[]>('/api/assets')
        .then(setAssetList)
        .catch(() => undefined);
    }
  }, []);

  const linkAsset = async (ciId: number, assetId: string) => {
    try {
      await apiFetch(`/api/cmdb/items/${ciId}`, { method: 'PATCH', body: JSON.stringify({ assetId: assetId || null }) });
      onNotify('success', assetId ? 'Activo associado ao CI' : 'Associação removida');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao associar activo', e.message);
    }
  };

  const handleCreateCi = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/cmdb/items', { method: 'POST', body: JSON.stringify(newCi) });
      onNotify('success', 'Item de Configuração (CI) registado na CMDB');
      setNewCi({ ...newCi, name: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar CI', e.message);
    }
  };

  const handleCreateRel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!relForm.sourceCiId || !relForm.targetCiId || relForm.sourceCiId === relForm.targetCiId) {
      onNotify('error', 'Seleccione dois CIs distintos para associar');
      return;
    }
    try {
      await apiFetch('/api/cmdb/relationships', { method: 'POST', body: JSON.stringify(relForm) });
      onNotify('success', 'Dependência CMDB registada');
      setRelForm((f) => ({ ...f, notes: '' }));
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao associar CIs', e.message);
    }
  };

  const handleUpdateCiStatus = async (ciId: number, operationalStatus: string) => {
    try {
      await apiFetch(`/api/cmdb/items/${ciId}`, {
        method: 'PATCH',
        body: JSON.stringify({ operationalStatus }),
      });
      onNotify('success', `Estado do CI actualizado para ${operationalStatus}`);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar CI', e.message);
    }
  };

  const selectedCi = data.items.find((i) => i.id === selectedCiId) || data.items[0];
  const impactedBySelected = selectedCi
    ? data.relationships.filter((r) => r.targetCiId === selectedCi.id || r.sourceCiId === selectedCi.id)
    : [];

  const buildExport = (): DocumentExportPayload => ({
          title: 'Inventário CMDB & Mapa de Dependências',
          reference: `REL-CMDB-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código CI', 'Nome', 'Tipo', 'Criticidade', 'Responsável', 'Estado'],
          rows: data.items.map((i) => [i.ciCode, i.name, i.ciType, i.criticality, i.ownerName, i.operationalStatus]),
        });

  return (
    <ModuleFrame
      title="Activos & Configuração (CMDB)"
      description="Configuration Items (CI), activos físicos associados, mapa de dependências e análise de impacto de alterações em sistemas críticos."
      sections={sections}
      kpis={[
        { label: 'Total CIs', value: data.items.length },
        { label: 'Operacionais', value: data.items.filter((i) => i.operationalStatus === 'Operacional').length, tone: 'emerald' },
        { label: 'Degradados', value: data.items.filter((i) => i.operationalStatus !== 'Operacional').length, tone: 'amber' },
        { label: 'Criticidade Crítica', value: data.items.filter((i) => i.criticality === 'Crítica').length, tone: 'red' },
        { label: 'Relacionamentos', value: data.relationships.length, tone: 'indigo' },
        { label: 'Produção', value: data.items.filter((i) => i.environment === 'Produção').length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Adicionar CI"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="CIs por tipo" className="lg:col-span-2" empty={!data.items.length}>
            <BarChartBlock data={countBy(data.items, 'ciType')} bars={[{ key: 'value', label: 'CIs', color: '#6366f1' }]} />
          </ChartCard>
          <ChartCard title="Por criticidade" empty={!data.items.length}>
            <DonutChartBlock data={countBy(data.items, 'criticality')} />
          </ChartCard>
          <ChartCard title="Estado operacional" empty={!data.items.length}>
            <DonutChartBlock data={countBy(data.items, 'operationalStatus')} />
          </ChartCard>
          <ChartCard title="Por ambiente" empty={!data.items.length}>
            <DonutChartBlock data={countBy(data.items, 'environment')} semantic={false} />
          </ChartCard>
          <ChartCard title="CIs com mais dependências" subtitle="Número de relações em que participam">
            <RankList
              data={data.items
                .map((i) => ({ name: i.name, value: data.relationships.filter((r) => r.sourceCiId === i.id || r.targetCiId === i.id).length }))
                .filter((d) => d.value)
                .sort((a, b) => b.value - a.value)
                .slice(0, 6)}
            />
          </ChartCard>
          <ChartCard title="Tipos de relação" className="lg:col-span-2 xl:col-span-3" empty={!data.relationships.length}>
            <BarChartBlock data={countBy(data.relationships, 'relationshipType')} horizontal bars={[{ key: 'value', label: 'Relações', color: '#0f172a' }]} height={180} />
          </ChartCard>
        </OverviewGrid>
      ) : tab === 'reports' ? (
        <ReportsPanel title='Inventário CMDB e dependências' description='Configuration Items com tipo, criticidade, responsável e estado operacional.' highlights={[{ label: 'CIs', value: data.items.length }, { label: 'Relacionamentos', value: data.relationships.length }, { label: 'Críticos', value: data.items.filter((i) => i.criticality === 'Crítica').length }, { label: 'Degradados', value: data.items.filter((i) => i.operationalStatus !== 'Operacional').length }]} onPreview={() => onOpenExport(buildExport())} />
      ) : tab === 'create' ? (
        <form onSubmit={handleCreateCi} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Novo Configuration Item (CI)</h3>
          <input required placeholder="Nome do CI *" value={newCi.name} onChange={(e) => setNewCi({ ...newCi, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-3 gap-3">
            <select value={newCi.ciType} onChange={(e) => setNewCi({ ...newCi, ciType: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {['Servidor', 'Aplicação', 'Base de Dados', 'Serviço', 'Rede', 'Integração', 'Sistema Crítico'].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select value={newCi.criticality} onChange={(e) => setNewCi({ ...newCi, criticality: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="Crítica">Crítica</option>
              <option value="Alta">Alta</option>
              <option value="Média">Média</option>
            </select>
            <select value={newCi.environment} onChange={(e) => setNewCi({ ...newCi, environment: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="Produção">Produção</option>
              <option value="Homologação">Homologação</option>
            </select>
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar CI</button>
        </form>
      ) : (
        <div className="space-y-5">
          {/* Interactive Dependency Map & Blast Radius */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Network className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-900">Mapa Interactivo de Dependências & Análise de Impacto</h3>
              </div>
              <span className="text-xs text-slate-500">Clique num CI para inspecionar dependências</span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-3">
                {data.items.map((ci) => {
                  const isSel = selectedCi?.id === ci.id;
                  const isLinked = impactedBySelected.some((r) => r.sourceCiId === ci.id || r.targetCiId === ci.id);
                  return (
                    <button
                      key={ci.id}
                      type="button"
                      onClick={() => setSelectedCiId(ci.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        isSel
                          ? 'bg-slate-900 text-white border-slate-900 shadow-md'
                          : isLinked
                          ? 'bg-amber-50 border-amber-300 text-slate-900'
                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-white'
                      }`}
                    >
                      <p className={`text-[10px] font-mono ${isSel ? 'text-amber-400' : 'text-slate-500'}`}>
                        {ci.ciCode} · {ci.ciType}
                      </p>
                      <p className="text-xs font-bold mt-0.5 truncate">{ci.name}</p>
                      <p className={`text-[11px] mt-1 ${isSel ? 'text-slate-300' : 'text-slate-500'}`}>
                        {ci.operationalStatus}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                {selectedCi ? (
                  <>
                    <p className="font-mono text-amber-700 font-bold">{selectedCi.ciCode}</p>
                    <p className="text-sm font-bold text-slate-900">{selectedCi.name}</p>
                    <p><strong>Responsável:</strong> {selectedCi.ownerName}</p>
                    <p><strong>Versão:</strong> {selectedCi.version} · <strong>Ambiente:</strong> {selectedCi.environment}</p>
                    {(() => {
                      const asset = assetList.find((a) => a.id === selectedCi.assetId);
                      return (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold text-slate-600">Activo físico</p>
                          {asset ? (
                            <button type="button" onClick={() => onOpenAsset?.(asset.id)} className="text-left text-[11px] font-semibold text-indigo-800 underline">
                              {asset.assetTag} · {asset.name}
                            </button>
                          ) : (
                            <p className="text-[11px] text-slate-500">{selectedCi.assetId ? `Activo #${selectedCi.assetId}` : 'Sem activo associado.'}</p>
                          )}
                          {can(user, 'cmdb', 'edit') && assetList.length > 0 && (
                            <select
                              value={selectedCi.assetId || ''}
                              onChange={(e) => linkAsset(selectedCi.id, e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                              aria-label="Associar activo"
                            >
                              <option value="">— Sem activo —</option>
                              {assetList.map((a) => (
                                <option key={a.id} value={a.id}>{a.assetTag} · {a.name}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })()}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Estado Operacional</label>
                      <select
                        value={selectedCi.operationalStatus}
                        onChange={(e) => handleUpdateCiStatus(selectedCi.id, e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        {['Operacional', 'Degradado', 'Em Manutenção', 'Indisponível'].map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </div>
                    <div className="pt-2 border-t border-slate-200 space-y-1.5">
                      <p className="font-bold text-slate-800">Relações & Impacto ({impactedBySelected.length})</p>
                      {impactedBySelected.map((rel) => {
                        const src = data.items.find((x) => x.id === rel.sourceCiId);
                        const tgt = data.items.find((x) => x.id === rel.targetCiId);
                        return (
                          <div key={rel.id} className="p-2 rounded-lg bg-white border border-slate-200">
                            <p className="font-semibold text-slate-900">
                              {src?.ciCode} <span className="text-amber-700">{rel.relationshipType}</span> {tgt?.ciCode}
                            </p>
                            <p className="text-[11px] text-slate-500">Impacto: {rel.impactWeight} · {rel.notes}</p>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className="text-slate-500">Seleccione um CI.</p>
                )}
              </div>
            </div>

            {/* Associate Dependency Relationship Form */}
            <form onSubmit={handleCreateRel} className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">CI Origem</label>
                <select value={relForm.sourceCiId} onChange={(e) => setRelForm({ ...relForm, sourceCiId: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50">
                  {data.items.map((ci) => <option key={ci.id} value={ci.id}>{ci.ciCode} — {ci.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tipo de Relação</label>
                <select value={relForm.relationshipType} onChange={(e) => setRelForm({ ...relForm, relationshipType: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50">
                  <option value="Depende de">Depende de</option>
                  <option value="Alojado em">Alojado em</option>
                  <option value="Integra com">Integra com</option>
                  <option value="Suporta">Suporta</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">CI Destino</label>
                <select value={relForm.targetCiId} onChange={(e) => setRelForm({ ...relForm, targetCiId: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50">
                  {data.items.map((ci) => <option key={ci.id} value={ci.id}>{ci.ciCode} — {ci.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Notas de Impacto</label>
                <input placeholder="Ex: Crítico em produção" value={relForm.notes} onChange={(e) => setRelForm({ ...relForm, notes: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-slate-200" />
              </div>
              <button type="submit" className="py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold">
                Associar Dependência
              </button>
            </form>
          </div>

          <DataTable
            rows={data.items}
            loading={loading}
            columns={[
              { key: 'code', label: 'CI', render: (r) => <span className="font-mono font-bold">{r.ciCode}</span> },
              { key: 'name', label: 'Nome', render: (r) => <span className="font-semibold">{r.name}</span> },
              { key: 'type', label: 'Tipo', render: (r) => r.ciType },
              { key: 'crit', label: 'Criticidade', render: (r) => <StatusTag value={r.criticality} /> },
              { key: 'owner', label: 'Responsável', render: (r) => r.ownerName },
              { key: 'status', label: 'Estado', render: (r) => <StatusTag value={r.operationalStatus} /> },
            ]}
            searchFilter={(r, q) => r.ciCode.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)}
            onRowClick={(r) => setSelectedCiId(r.id)}
          />
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 09 — KNOWLEDGE BASE
// ============================================================================
export const KnowledgeBaseModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selected, setSelected] = useState<any | null>(null);
  const [form, setForm] = useState({ title: '', category: 'Sistemas e aplicações', tags: '', summary: '', content: '' });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/knowledge'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar Base de Conhecimento', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openArticle = async (article: any) => {
    setSelected(article);
    try {
      const updated = await apiFetch(`/api/knowledge/${article.id}/view`, { method: 'POST' });
      setSelected(updated);
      setRows((prev) => prev.map((r) => (r.id === article.id ? updated : r)));
    } catch {
      // ignore view count failure
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/knowledge', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Artigo publicado na Base de Conhecimento');
      setForm({ title: '', category: 'Sistemas e aplicações', tags: '', summary: '', content: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao publicar artigo', e.message);
    }
  };

  const handleVote = async (id: number, helpful: boolean) => {
    try {
      const up = await apiFetch(`/api/knowledge/${id}/vote`, {
        method: 'POST',
        body: JSON.stringify({ helpful }),
      });
      setSelected(up);
      onNotify('success', helpful ? 'Feedback positivo registado' : 'Feedback registado');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar avaliação', e.message);
    }
  };

  const buildExport = (): DocumentExportPayload => ({
          title: 'Catálogo de Artigos — Base de Conhecimento',
          reference: `REL-KB-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Título', 'Categoria', 'Versão', 'Autor', 'Estado'],
          rows: rows.map((r) => [r.articleCode, r.title, r.category, r.version, r.authorName, r.editorialStatus]),
        });

  return (
    <ModuleFrame
      title="Knowledge Base"
      description="Artigos técnicos, procedimentos operacionais padrão (SOP), guias de resolução e versionamento editorial."
      kpis={[
        { label: 'Total Artigos', value: rows.length },
        { label: 'Publicados', value: rows.filter((r) => r.editorialStatus === 'Publicado').length, tone: 'emerald' },
        { label: 'Em Revisão', value: rows.filter((r) => r.editorialStatus === 'Em Revisão').length, tone: 'amber' },
        { label: 'Visualizações', value: rows.reduce((s, r) => s + (r.viewsCount || 0), 0), tone: 'indigo' },
        { label: 'Avaliações Úteis', value: rows.reduce((s, r) => s + (r.helpfulCount || 0), 0), tone: 'emerald' },
        { label: 'Categorias', value: new Set(rows.map((r) => r.category)).size },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Artigo"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Artigos por categoria" className="lg:col-span-2" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'category')} bars={[{ key: 'value', label: 'Artigos', color: '#0f172a' }]} />
          </ChartCard>
          <ChartCard title="Estado editorial" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'editorialStatus')} />
          </ChartCard>
          <ChartCard title="Artigos mais consultados">
            <RankList data={[...rows].sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0)).slice(0, 6).map((r) => ({ name: r.title, value: r.viewsCount || 0 }))} />
          </ChartCard>
          <ChartCard title="Utilidade (avaliações)" empty={!rows.length}>
            <DonutChartBlock
              semantic={false}
              data={[
                { name: 'Útil', value: rows.reduce((s, r) => s + (r.helpfulCount || 0), 0) },
                { name: 'Não útil', value: rows.reduce((s, r) => s + (r.notHelpfulCount || 0), 0) },
              ].filter((d) => d.value)}
            />
          </ChartCard>
          <ChartCard title="Nível de acesso" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'accessLevel')} semantic={false} />
          </ChartCard>
        </OverviewGrid>
      ) : tab === 'reports' ? (
        <ReportsPanel title='Relatório da base de conhecimento' description='Artigos, estado editorial, autoria, visualizações e avaliações de utilidade.' highlights={[{ label: 'Artigos', value: rows.length }, { label: 'Publicados', value: rows.filter((r) => r.editorialStatus === 'Publicado').length }, { label: 'Visualizações', value: rows.reduce((s, r) => s + (r.viewsCount || 0), 0) }, { label: 'Úteis', value: rows.reduce((s, r) => s + (r.helpfulCount || 0), 0) }]} onPreview={() => onOpenExport(buildExport())} />
      ) : tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Publicar Artigo na Base de Conhecimento</h3>
          <input required placeholder="Título do artigo *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {['Sistemas e aplicações', 'Redes e comunicações', 'Acessos e identidades', 'Equipamentos', 'Segurança informática'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input placeholder="Etiquetas (separadas por vírgula)" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          </div>
          <input required placeholder="Resumo curto *" value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <p className="text-[11px] text-slate-500">Base de Conhecimento: guias técnicos, soluções de contorno e passo-a-passo. Procedimentos que precisam de aprovação e confirmação de leitura são criados em IT Risk &amp; Compliance → Políticas &amp; Normativos.</p>
          <textarea rows={5} required placeholder="Conteúdo técnico / passo-a-passo *" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Publicar Artigo</button>
        </form>
      ) : (
        <DataTable
          rows={rows}
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.articleCode}</span> },
            {
              key: 'title',
              label: 'Artigo & Resumo',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-[11px] text-slate-500">{r.category} · Tags: {r.tags}</p>
                </div>
              ),
            },
            { key: 'ver', label: 'Versão', render: (r) => <span className="font-mono">v{r.version}</span> },
            { key: 'views', label: 'Leituras', align: 'right', render: (r) => r.viewsCount },
            { key: 'status', label: 'Estado', render: (r) => <StatusTag value={r.editorialStatus} /> },
          ]}
          searchFilter={(r, q) =>
            r.articleCode.toLowerCase().includes(q) ||
            r.title.toLowerCase().includes(q) ||
            r.tags.toLowerCase().includes(q)
          }
          onRowClick={(r) => openArticle(r)}
        />
      )}

      {selected && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelected(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-2xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <BookOpen className="w-4 h-4 text-amber-400" />
                <div>
                  <p className="text-xs font-mono text-amber-400">{selected.articleCode} · v{selected.version}</p>
                  <h3 className="text-sm font-bold">{selected.title}</h3>
                </div>
              </div>
              <button type="button" onClick={() => setSelected(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-600">{selected.summary}</p>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 whitespace-pre-wrap leading-relaxed text-slate-900 max-h-64 overflow-y-auto">
                {selected.content}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <span className="text-slate-500">
                  Autor: <strong>{selected.authorName}</strong> · Leituras: <strong className="font-mono">{selected.viewsCount}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const next = selected.editorialStatus === 'Publicado' ? 'Em Revisão' : 'Publicado';
                      try {
                        const up = await apiFetch(`/api/knowledge/${selected.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ editorialStatus: next }),
                        });
                        setSelected(up);
                        onNotify('success', `Artigo marcado como ${next}`);
                        load();
                      } catch (e: any) {
                        onNotify('error', 'Erro ao alterar estado', e.message);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                  >
                    {selected.editorialStatus === 'Publicado' ? 'Enviar p/ Revisão' : 'Publicar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleVote(selected.id, true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold"
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Útil ({selected.helpfulCount})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 10 — SERVICE CATALOG
// ============================================================================
export const ServiceCatalogModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  onRequestService: (serviceName?: string) => void;
  sections?: Sections;
}> = ({ user, onNotify, onOpenExport, onRequestService, sections }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selectedSrv, setSelectedSrv] = useState<any | null>(null);
  const [srvEdit, setSrvEdit] = useState<{ offerings: string; tasks: string; slaPolicyId: string; publicationStatus: string } | null>(null);
  const [slaPolicies, setSlaPolicies] = useState<any[]>([]);
  const canEditCatalog = can(user, 'service-catalog', 'edit');
  useEffect(() => {
    if (can(user, 'sla-management', 'view')) apiFetch<any>('/api/sla-policies').then((d) => setSlaPolicies(d.policies || [])).catch(() => undefined);
  }, []);
  const openSrv = (r: any) => {
    setSelectedSrv(r);
    setSrvEdit({ offerings: (r.requestOfferingsJson || []).join('\n'), tasks: (r.fulfillmentTasksJson || []).join('\n'), slaPolicyId: r.slaPolicyId ? String(r.slaPolicyId) : '', publicationStatus: r.publicationStatus });
  };
  const saveSrv = async () => {
    if (!selectedSrv || !srvEdit) return;
    const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
    try {
      const body: Record<string, unknown> = { requestOfferings: lines(srvEdit.offerings), fulfillmentTasks: lines(srvEdit.tasks), publicationStatus: srvEdit.publicationStatus };
      if (slaPolicies.length) body.slaPolicyId = srvEdit.slaPolicyId ? Number(srvEdit.slaPolicyId) : null;
      const updated = await apiFetch<any>(`/api/service-catalog/${selectedSrv.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      onNotify('success', 'Serviço actualizado');
      setSelectedSrv(updated);
      load();
    } catch (e: any) {
      onNotify('error', 'Não foi possível guardar', e.message);
    }
  };
  const [form, setForm] = useState({
    name: '',
    category: 'Sistemas e aplicações',
    description: '',
    criticality: 'Alta',
    availabilityHours: '24x7',
    approvalRequired: true,
  });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/service-catalog'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar catálogo de serviços', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/service-catalog', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Serviço publicado no Catálogo');
      setForm({ ...form, name: '', description: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao adicionar serviço', e.message);
    }
  };

  const buildExport = (): DocumentExportPayload => ({
          title: 'Catálogo Corporativo de Serviços de TI',
          reference: `REL-CAT-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Serviço', 'Categoria', 'Criticidade', 'Disponibilidade', 'Responsável'],
          rows: rows.map((r) => [r.code, r.name, r.category, r.criticality, r.availabilityHours, r.ownerName]),
        });

  return (
    <ModuleFrame
      sections={sections}
      title="Catálogo & Pedidos de Serviço"
      description="Catálogo oficial de serviços de TI: categoria, criticidade, disponibilidade, SLA, aprovação e os pedidos que cada serviço oferece."
      kpis={[
        { label: 'Total Serviços', value: rows.length },
        { label: 'Publicados', value: rows.filter((r) => r.publicationStatus === 'Publicado').length, tone: 'emerald' },
        { label: 'Críticos', value: rows.filter((r) => r.criticality === 'Crítica').length, tone: 'red' },
        { label: 'Disponibilidade 24x7', value: rows.filter((r) => r.availabilityHours.includes('24x7')).length, tone: 'indigo' },
        { label: 'Com Aprovação', value: rows.filter((r) => r.approvalRequired).length, tone: 'amber' },
        { label: 'Categorias', value: new Set(rows.map((r) => r.category)).size },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Serviço"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Serviços por categoria" className="lg:col-span-2" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'category')} bars={[{ key: 'value', label: 'Serviços', color: '#0f172a' }]} />
          </ChartCard>
          <ChartCard title="Por criticidade" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'criticality')} />
          </ChartCard>
          <ChartCard title="Estado de publicação" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'publicationStatus')} />
          </ChartCard>
          <ChartCard title="Horário de disponibilidade" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'availabilityHours', 6)} horizontal bars={[{ key: 'value', label: 'Serviços', color: '#6366f1' }]} />
          </ChartCard>
          <ChartCard title="Responsáveis de serviço">
            <RankList data={countBy(rows, 'ownerName', 6)} />
          </ChartCard>
        </OverviewGrid>
      ) : tab === 'reports' ? (
        <ReportsPanel title='Catálogo de serviços de TI' description='Serviços publicados com categoria, responsável, criticidade, disponibilidade e necessidade de aprovação.' highlights={[{ label: 'Serviços', value: rows.length }, { label: 'Publicados', value: rows.filter((r) => r.publicationStatus === 'Publicado').length }, { label: 'Críticos', value: rows.filter((r) => r.criticality === 'Crítica').length }, { label: 'Com aprovação', value: rows.filter((r) => r.approvalRequired).length }]} onPreview={() => onOpenExport(buildExport())} />
      ) : tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Registar Serviço no Catálogo</h3>
          <input required placeholder="Nome do Serviço *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {['Infra-estrutura', 'Sistemas e aplicações', 'Redes e comunicações', 'Segurança informática', 'Equipamentos', 'Acessos e identidades', 'Bases de dados', 'Desenvolvimento', 'Suporte ao utilizador'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select value={form.criticality} onChange={(e) => setForm({ ...form, criticality: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              <option value="Crítica">Crítica</option>
              <option value="Alta">Alta</option>
              <option value="Média">Média</option>
            </select>
            <input placeholder="Disponibilidade (ex: 24x7)" value={form.availabilityHours} onChange={(e) => setForm({ ...form, availabilityHours: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
          </div>
          <textarea rows={3} required placeholder="Descrição funcional e requisitos *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={form.approvalRequired} onChange={(e) => setForm({ ...form, approvalRequired: e.target.checked })} />
            <span>Requer aprovação prévia da chefia/TI</span>
          </label>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar Serviço</button>
        </form>
      ) : (
        <DataTable
          rows={rows}
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.code}</span> },
            {
              key: 'name',
              label: 'Serviço',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.name}</p>
                  <p className="text-[11px] text-slate-500">{r.category} · {r.dependenciesText || 'Serviço padrão'}</p>
                </div>
              ),
            },
            { key: 'crit', label: 'Criticidade', render: (r) => <StatusTag value={r.criticality} /> },
            { key: 'avail', label: 'Disponibilidade', render: (r) => <span className="font-mono text-xs">{r.availabilityHours}</span> },
            {
              key: 'act',
              label: 'Acção',
              render: (r) => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestService(r.name);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                >
                  Solicitar
                </button>
              ),
            },
          ]}
          searchFilter={(r, q) => r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)}
          onRowClick={(r) => openSrv(r)}
        />
      )}

      {selectedSrv && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelectedSrv(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">{selectedSrv.code} · {selectedSrv.category}</p>
                <h3 className="text-base font-bold">{selectedSrv.name}</h3>
              </div>
              <button type="button" onClick={() => setSelectedSrv(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-3 text-xs">
              <p className="text-slate-700 leading-relaxed">{selectedSrv.description}</p>
              <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p><strong>Criticidade:</strong> <StatusTag value={selectedSrv.criticality} /></p>
                <p><strong>Disponibilidade:</strong> <span className="font-mono">{selectedSrv.availabilityHours}</span></p>
                <p><strong>Responsável:</strong> {selectedSrv.ownerName}</p>
                <p><strong>Aprovação:</strong> {selectedSrv.approvalRequired ? 'Obrigatória' : 'Pré-aprovado'}</p>
                <p><strong>Estado:</strong> {selectedSrv.publicationStatus}</p>
                <p><strong>SLA:</strong> {slaPolicies.find((p) => p.id === selectedSrv.slaPolicyId)?.name || (selectedSrv.slaPolicyId ? `Política #${selectedSrv.slaPolicyId}` : '—')}</p>
              </div>
              {srvEdit && (
                <div className="space-y-3 pt-1">
                  <label className="block">
                    <span className="font-semibold">Pedidos disponíveis (um por linha)</span>
                    <span className="block text-[11px] text-slate-500 mb-1">É o que os colaboradores escolhem no formulário de pedido. Vazio: o pedido é o próprio serviço.</span>
                    <textarea rows={4} disabled={!canEditCatalog} value={srvEdit.offerings} onChange={(e) => setSrvEdit({ ...srvEdit, offerings: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs disabled:bg-slate-50" />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Tarefas de execução (uma por linha)</span>
                    <textarea rows={3} disabled={!canEditCatalog} value={srvEdit.tasks} onChange={(e) => setSrvEdit({ ...srvEdit, tasks: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs disabled:bg-slate-50" />
                  </label>
                  {canEditCatalog && (
                    <div className="grid grid-cols-2 gap-2">
                      {slaPolicies.length > 0 && (
                        <label className="block"><span className="font-semibold">Política de SLA</span>
                          <select value={srvEdit.slaPolicyId} onChange={(e) => setSrvEdit({ ...srvEdit, slaPolicyId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
                            <option value="">Sem SLA específico</option>
                            {slaPolicies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </label>
                      )}
                      <label className="block"><span className="font-semibold">Publicação</span>
                        <select value={srvEdit.publicationStatus} onChange={(e) => setSrvEdit({ ...srvEdit, publicationStatus: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
                          {['Publicado', 'Rascunho', 'Arquivado'].map((x) => <option key={x}>{x}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                  {canEditCatalog && <button type="button" onClick={saveSrv} className="px-4 py-2 rounded-xl border border-slate-900 font-semibold">Guardar alterações</button>}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSelectedSrv(null)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Fechar</button>
                <button
                  type="button"
                  onClick={() => {
                    const name = selectedSrv.name;
                    setSelectedSrv(null);
                    onRequestService(name);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
                >
                  Solicitar Este Serviço
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};
