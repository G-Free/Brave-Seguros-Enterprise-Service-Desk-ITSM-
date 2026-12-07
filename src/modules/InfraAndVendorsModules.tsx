/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, countBy } from '../components/Charts';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { can } from '../lib/permissions';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

// User & Access Management: ./UserAccessModule.tsx · Contracts & Vendors: ./ContractsVendorsModule.tsx


// ============================================================================
// MODULE 12 — IT OPERATIONS MANAGEMENT
// ============================================================================
export const ItOperationsModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };
}> = ({ user, onNotify, onOpenExport, sections}) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selectedOp, setSelectedOp] = useState<any | null>(null);
  const [opNote, setOpNote] = useState('');
  const [form, setForm] = useState({ targetName: '', targetType: 'Servidor' });
  // Maintenance windows are owned by Change Management (RFCs with schedule and conflict detection).
  const [windows, setWindows] = useState<any[] | null>(null);
  useEffect(() => {
    if (!can(user, 'change-management', 'view')) return;
    const today = new Date().toISOString().slice(0, 10);
    apiFetch<any[]>('/api/changes?limit=200')
      .then((cs) => setWindows(cs.filter((c) => ['Aprovada', 'Agendada', 'Em Execução'].includes(c.status) && String(c.scheduledEnd || c.scheduledStart).slice(0, 10) >= today).sort((a, b) => String(a.scheduledStart).localeCompare(String(b.scheduledStart))).slice(0, 8)))
      .catch(() => setWindows([]));
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/it-operations'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar operações de TI', e.message);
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
      await apiFetch('/api/it-operations', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Alvo operacional registado para monitorização');
      setForm({ ...form, targetName: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar componente', e.message);
    }
  };

  const handleUpdateOp = async (id: number, status: string, note: string) => {
    try {
      const up = await apiFetch(`/api/it-operations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          lastIntervention: note || `Estado actualizado para ${status} por ${user.fullName}`,
          alertMessage: status === 'Operacional' ? '' : note || `Atenção: estado ${status}`,
        }),
      });
      setSelectedOp(up);
      setOpNote('');
      onNotify('success', `Componente actualizado para ${status}`);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar operação', e.message);
    }
  };

  const buildExport = (): DocumentExportPayload => ({
          title: 'Relatório de Operações de TI & Disponibilidade',
          reference: `REL-OPS-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Infra-estrutura', 'Tipo', 'Uptime %', 'CPU %', 'Memória %', 'Latência', 'Estado'],
          rows: rows.map((r) => [r.checkCode, r.targetName, r.targetType, r.availabilityPct, r.cpuLoad, r.memoryLoad, `${r.latencyMs}ms`, r.status]),
        });

  return (
    <ModuleFrame
      sections={sections}
      title="IT Operations Management"
      description="Monitorização operacional de servidores, aplicações, redes, capacidade e desempenho, com as próximas janelas de manutenção vindas de Gestão de Mudanças."
      alerts={
        rows.some((r) => r.status !== 'Operacional')
          ? [{ label: 'Alerta técnico activo em componente monitorizado', severity: 'warning' }]
          : []
      }
      kpis={[
        { label: 'Componentes', value: rows.length },
        { label: 'Operacionais', value: rows.filter((r) => r.status === 'Operacional').length, tone: 'emerald' },
        { label: 'Degradados', value: rows.filter((r) => r.status !== 'Operacional').length, tone: 'amber' },
        { label: 'Disponibilidade Média', value: rows.length ? `${(rows.reduce((s, r) => s + Number(r.availabilityPct), 0) / rows.length).toFixed(2)}%` : '—', tone: 'emerald' },
        { label: 'CPU Médio', value: rows.length ? `${Math.round(rows.reduce((s, r) => s + r.cpuLoad, 0) / rows.length)}%` : '—' },
        { label: 'Latência Média', value: rows.length ? `${Math.round(rows.reduce((s, r) => s + r.latencyMs, 0) / rows.length)} ms` : '—' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Componente"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Estado dos componentes" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'status')} />
          </ChartCard>
          <ChartCard title="CPU e memória por componente" subtitle="% de utilização" className="lg:col-span-2" empty={!rows.length}>
            <BarChartBlock
              data={rows.slice(0, 10).map((r) => ({ name: r.checkCode, CPU: r.cpuLoad, Memória: r.memoryLoad }))}
              bars={[
                { key: 'CPU', label: 'CPU %', color: '#0f172a' },
                { key: 'Memória', label: 'Memória %', color: '#f59e0b' },
              ]}
            />
          </ChartCard>
          <ChartCard title="Componentes por tipo" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'targetType')} semantic={false} />
          </ChartCard>
          <ChartCard title="Disponibilidade mais baixa" subtitle="% uptime">
            <RankList data={[...rows].sort((a, b) => Number(a.availabilityPct) - Number(b.availabilityPct)).slice(0, 6).map((r) => ({ name: r.targetName, value: Number(r.availabilityPct) }))} format={(v) => `${v.toFixed(2)}%`} />
          </ChartCard>
          <ChartCard title="Latência por componente" subtitle="ms" empty={!rows.length}>
            <BarChartBlock horizontal data={[...rows].sort((a, b) => b.latencyMs - a.latencyMs).slice(0, 6).map((r) => ({ name: r.targetName, value: r.latencyMs }))} bars={[{ key: 'value', label: 'Latência (ms)', color: '#6366f1' }]} />
          </ChartCard>
          {windows && (
            <ChartCard title="Próximas janelas de manutenção" subtitle="Mudanças aprovadas e agendadas (Gestão de Mudanças)" className="lg:col-span-3" empty={!windows.length}>
              <ul className="divide-y divide-slate-100 text-xs">
                {windows.map((c) => (
                  <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span><span className="font-mono font-bold">{c.rfcCode}</span> · {c.title} <span className="text-slate-500">({c.maintenanceWindow})</span></span>
                    <span className="text-slate-600">{String(c.scheduledStart).replace('T', ' ').slice(0, 16)} → {String(c.scheduledEnd).replace('T', ' ').slice(0, 16)} · <StatusTag value={c.status} /></span>
                  </li>
                ))}
              </ul>
            </ChartCard>
          )}
        </OverviewGrid>
      ) : tab === 'reports' ? (
        <ReportsPanel title='Relatório de operações e disponibilidade' description='Componentes monitorizados com disponibilidade, CPU, memória, latência e estado.' highlights={[{ label: 'Componentes', value: rows.length }, { label: 'Operacionais', value: rows.filter((r) => r.status === 'Operacional').length }, { label: 'Degradados', value: rows.filter((r) => r.status !== 'Operacional').length }, { label: 'Uptime médio', value: rows.length ? `${(rows.reduce((s, r) => s + Number(r.availabilityPct), 0) / rows.length).toFixed(2)}%` : '—' }]} onPreview={() => onOpenExport(buildExport())} />
      ) : tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Registar Monitorização de Infra-estrutura</h3>
          <input required placeholder="Nome do Servidor / Serviço *" value={form.targetName} onChange={(e) => setForm({ ...form, targetName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <select value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
            <option value="Servidor">Servidor</option>
            <option value="Aplicação">Aplicação</option>
            <option value="Rede">Rede</option>
            <option value="Base de Dados">Base de Dados</option>
          </select>
          <p className="text-[11px] text-slate-500">As janelas de manutenção são marcadas em Gestão de Mudanças (RFC agendada), onde os conflitos são detectados.</p>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar</button>
        </form>
      ) : (
        <DataTable
          rows={rows}
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.checkCode}</span> },
            {
              key: 'name',
              label: 'Componente & Capacidade',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.targetName}</p>
                  <p className="text-[11px] text-slate-500">{r.capacityNote || r.targetType}</p>
                </div>
              ),
            },
            { key: 'uptime', label: 'Disponib.', align: 'right', render: (r) => `${r.availabilityPct}%` },
            { key: 'cpu', label: 'CPU / RAM', align: 'right', render: (r) => `${r.cpuLoad}% / ${r.memoryLoad}%` },
            { key: 'lat', label: 'Latência', align: 'right', render: (r) => `${r.latencyMs} ms` },
            { key: 'st', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
          ]}
          searchFilter={(r, q) => r.targetName.toLowerCase().includes(q) || r.checkCode.toLowerCase().includes(q)}
          onRowClick={(r) => setSelectedOp(r)}
        />
      )}

      {selectedOp && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelectedOp(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">{selectedOp.checkCode} · {selectedOp.targetType}</p>
                <h3 className="text-base font-bold">{selectedOp.targetName}</h3>
              </div>
              <button type="button" onClick={() => setSelectedOp(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Disponibilidade</p>
                  <p className="font-mono font-bold mt-0.5">{selectedOp.availabilityPct}%</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">CPU / RAM</p>
                  <p className="font-mono font-bold mt-0.5">{selectedOp.cpuLoad}% / {selectedOp.memoryLoad}%</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Estado</p>
                  <div className="mt-0.5"><StatusTag value={selectedOp.status} /></div>
                </div>
              </div>
              {selectedOp.lastIntervention && (
                <p className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
                  <strong>Última intervenção:</strong> {selectedOp.lastIntervention}
                </p>
              )}
              <input
                value={opNote}
                onChange={(e) => setOpNote(e.target.value)}
                placeholder="Nota técnica da verificação / intervenção..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
              />
              <div className="flex flex-wrap gap-2">
                {['Operacional', 'Degradado', 'Manutenção'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleUpdateOp(selectedOp.id, st, opNote)}
                    className={`px-3 py-1.5 rounded-lg border font-semibold ${
                      selectedOp.status === st ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Marcar {st}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};
