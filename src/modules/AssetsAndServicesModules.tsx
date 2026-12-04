import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { BookOpen, Network, QrCode, ThumbsUp, X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';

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
}> = ({ user, lookups, highlightRef, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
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
      if (highlightRef) {
        const m = data.find((a) => a.assetTag === highlightRef);
        if (m) openAsset(m);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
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

  return (
    <ModuleFrame
      moduleNumber="07"
      title="Asset Management"
      description="Inventário patrimonial de computadores, servidores, redes, impressoras, software, licenças, garantias e etiqueta QR Code."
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
      createLabel="Registar Activo"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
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
        })
      }
    >
      {tab !== 'create' ? (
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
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
}> = ({ user, onNotify, onOpenExport }) => {
  const [data, setData] = useState<{ items: any[]; relationships: any[] }>({ items: [], relationships: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selectedCiId, setSelectedCiId] = useState<number | null>(null);
  const [newCi, setNewCi] = useState({ name: '', ciType: 'Aplicação', criticality: 'Alta', environment: 'Produção' });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: any[]; relationships: any[] }>('/api/cmdb');
      setData(res);
      if (res.items.length > 0 && !selectedCiId) setSelectedCiId(res.items[0].id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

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

  const selectedCi = data.items.find((i) => i.id === selectedCiId) || data.items[0];
  const impactedBySelected = selectedCi
    ? data.relationships.filter((r) => r.targetCiId === selectedCi.id || r.sourceCiId === selectedCi.id)
    : [];

  return (
    <ModuleFrame
      moduleNumber="08"
      title="CMDB / Configuration Management"
      description="Configuration Items (CI), mapa interactivo de dependências e análise de impacto de alterações em sistemas críticos."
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
      createLabel="Adicionar CI"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Inventário CMDB & Mapa de Dependências',
          reference: `REL-CMDB-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código CI', 'Nome', 'Tipo', 'Criticidade', 'Responsável', 'Estado'],
          rows: data.items.map((i) => [i.ciCode, i.name, i.ciType, i.criticality, i.ownerName, i.operationalStatus]),
        })
      }
    >
      {tab === 'create' ? (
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
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [selected, setSelected] = useState<any | null>(null);
  const [form, setForm] = useState({ title: '', category: 'Sistemas e aplicações', tags: '', summary: '', content: '' });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/knowledge'));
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
    const up = await apiFetch(`/api/knowledge/${id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ helpful }),
    });
    setSelected(up);
    load();
  };

  return (
    <ModuleFrame
      moduleNumber="09"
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
      createLabel="Novo Artigo"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Catálogo de Artigos — Base de Conhecimento',
          reference: `REL-KB-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Título', 'Categoria', 'Versão', 'Autor', 'Estado'],
          rows: rows.map((r) => [r.articleCode, r.title, r.category, r.version, r.authorName, r.editorialStatus]),
        })
      }
    >
      {tab === 'create' ? (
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
          <textarea rows={5} required placeholder="Conteúdo técnico / Procedimento passo-a-passo *" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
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
          onRowClick={(r) => setSelected(r)}
        />
      )}

      {selected && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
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
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 whitespace-pre-wrap leading-relaxed text-slate-900">
                {selected.content}
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="text-slate-500">
                  Autor: <strong>{selected.authorName}</strong> · Revisão: <span className="font-mono">{selected.reviewDate}</span>
                </span>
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
  onRequestService: () => void;
}> = ({ user, onNotify, onOpenExport, onRequestService }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [form, setForm] = useState({ name: '', category: 'Sistemas e aplicações', description: '', criticality: 'Alta', availabilityHours: '24x7' });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/service-catalog'));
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

  return (
    <ModuleFrame
      moduleNumber="10"
      title="Service Catalog"
      description="Portfólio corporativo de serviços de TI organizados por categoria, criticidade, disponibilidade, SLA e aprovações."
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
      createLabel="Novo Serviço"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Catálogo Corporativo de Serviços de TI',
          reference: `REL-CAT-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Serviço', 'Categoria', 'Criticidade', 'Disponibilidade', 'Responsável'],
          rows: rows.map((r) => [r.code, r.name, r.category, r.criticality, r.availabilityHours, r.ownerName]),
        })
      }
    >
      {tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Registar Serviço no Catálogo</h3>
          <input required placeholder="Nome do Serviço *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <div className="grid grid-cols-2 gap-3">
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
          </div>
          <textarea rows={3} required placeholder="Descrição funcional e requisitos *" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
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
                  <p className="text-[11px] text-slate-500">{r.category} · {r.dependenciesText}</p>
                </div>
              ),
            },
            { key: 'crit', label: 'Criticidade', render: (r) => <StatusTag value={r.criticality} /> },
            { key: 'avail', label: 'Disponibilidade', render: (r) => <span className="font-mono text-xs">{r.availabilityHours}</span> },
            {
              key: 'act',
              label: 'Acção',
              render: () => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestService();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold"
                >
                  Solicitar
                </button>
              ),
            },
          ]}
          searchFilter={(r, q) => r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)}
        />
      )}
    </ModuleFrame>
  );
};
