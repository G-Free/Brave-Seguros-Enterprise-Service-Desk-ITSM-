/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { Check, Eye, FileText, Forward, Flame, Send, Sparkles, X } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { RecordDocuments } from '../components/RecordDocuments';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';

type Sections = React.ComponentProps<typeof ModuleFrame>['sections'];
import { useTicketRefs } from '../lib/ticketRefs';
import { can } from '../lib/permissions';
import { ChangeTestingPanel, RecurrencePanel, RequestFulfilmentPanel, SlaAtRiskPanel } from '../components/OperationsPanels';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, TrendChartBlock, countBy, perMonth } from '../components/Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

// ============================================================================
// MODULE 02 — INCIDENT MANAGEMENT & MAJOR INCIDENT WAR ROOM
// ============================================================================
export const IncidentManagementModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  highlightRef?: string;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, lookups, highlightRef, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const ticketRefs = useTicketRefs(rows);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selected, setSelected] = useState<any | null>(null);
  const [timelineEntry, setTimelineEntry] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    severity: 'Alta',
    isMajor: false,
    impactAnalysis: '',
    recoveryPlan: '',
    teamsInvolved: 'Engenharia & Sistemas N3, Infra-estrutura & Redes',
  });

  const load = async () => {
    setLoading(true);
    try {
      const list = await apiFetch<any[]>('/api/incidents');
      setRows(list);
      if (highlightRef) {
        const hit = list.find((r) => r.incidentCode === highlightRef);
        if (hit) setSelected(hit);
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar incidentes', e.message);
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
      const created = await apiFetch<any>('/api/incidents', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Incidente registado', created.ticketNumber ? `${created.incidentCode} · ticket ${created.ticketNumber} aberto no Service Desk` : created.incidentCode);
      setForm({ ...form, title: '', description: '', impactAnalysis: '', recoveryPlan: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar incidente', e.message);
    }
  };

  const handleUpdate = async (id: number, body: Record<string, unknown>, msg: string) => {
    try {
      const updated = await apiFetch(`/api/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setSelected(updated);
      onNotify('success', msg);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar', e.message);
    }
  };

  const majorActive = rows.filter((r) => r.isMajor && !['Resolvido', 'Encerrado'].includes(r.status));

  return (
    <ModuleFrame
      title="Incident Management"
      description="Gestão de incidentes críticos, comunicação de indisponibilidades, planos de recuperação e Sala de Coordenação (Major Incident War Room)."
      alerts={
        majorActive.length > 0
          ? [{ label: `${majorActive.length} Major Incident(s) activo(s) em War Room`, severity: 'critical' }]
          : []
      }
      kpis={[
        { label: 'Total Incidentes', value: rows.length },
        { label: 'Em Curso', value: rows.filter((r) => r.status === 'Em Curso').length, tone: 'indigo' },
        { label: 'Major Incidents', value: rows.filter((r) => r.isMajor).length, tone: 'red' },
        { label: 'Mitigados', value: rows.filter((r) => r.status === 'Mitigado').length, tone: 'amber' },
        { label: 'Resolvidos', value: rows.filter((r) => r.status === 'Resolvido').length, tone: 'emerald' },
        { label: 'Críticos', value: rows.filter((r) => r.severity === 'Crítica').length, tone: 'red' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'history', 'reports']}
      createLabel="Registar Incidente"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Gestão de Incidentes & Major Incidents',
          reference: `REL-INC-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Título', 'Severidade', 'Major', 'Comandante', 'Estado'],
          rows: rows.map((r) => [
            r.incidentCode,
            r.title,
            r.severity,
            r.isMajor ? r.warRoomCode : 'Não',
            r.commanderName,
            r.status,
          ]),
        })
      }
    >
      {tab === 'overview' && (
        <div className="space-y-4">
          {majorActive.length > 0 && (
            <div className="bg-slate-900 text-white rounded-2xl p-5 border border-red-500/40 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 text-amber-400 font-bold text-sm"><Flame className="w-5 h-5 text-red-400" /> War Room activa: {majorActive[0].warRoomCode}</p>
                <p className="text-xs text-slate-300 mt-1">{majorActive[0].title}</p>
              </div>
              <button type="button" onClick={() => setSelected(majorActive[0])} className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold">Entrar na Sala de Coordenação</button>
            </div>
          )}
          <OverviewGrid>
            <ChartCard title="Incidentes por mês" subtitle="Últimos 6 meses" className="lg:col-span-2">
              <TrendChartBlock data={perMonth(rows, (r) => r.createdAt)} label="Incidentes" color="#ef4444" />
            </ChartCard>
            <ChartCard title="Por severidade" empty={!rows.length}>
              <DonutChartBlock data={countBy(rows, 'severity')} />
            </ChartCard>
            <ChartCard title="Por estado" empty={!rows.length}>
              <BarChartBlock data={countBy(rows, 'status')} semantic bars={[{ key: 'value', label: 'Incidentes' }]} />
            </ChartCard>
            <ChartCard title="Major vs operacionais" empty={!rows.length}>
              <DonutChartBlock semantic={false} data={[{ name: 'Major Incident', value: rows.filter((r) => r.isMajor).length }, { name: 'Operacional', value: rows.filter((r) => !r.isMajor).length }].filter((d) => d.value)} />
            </ChartCard>
            <ChartCard title="Responsáveis com mais incidentes">
              <RankList data={countBy(rows, 'commanderName', 6)} />
            </ChartCard>
          </OverviewGrid>
        </div>
      )}

      {tab === 'reports' && (
        <ReportsPanel
          title="Relatório de incidentes e Major Incidents"
          description="Lista completa com severidade, War Room, responsável e estado, pronta a exportar."
          highlights={[
            { label: 'Total', value: rows.length },
            { label: 'Em curso', value: rows.filter((r) => r.status === 'Em Curso').length },
            { label: 'Major', value: rows.filter((r) => r.isMajor).length },
            { label: 'Resolvidos', value: rows.filter((r) => ['Resolvido', 'Encerrado'].includes(r.status)).length },
          ]}
          onPreview={() =>
            onOpenExport({
              title: 'Relatório de Gestão de Incidentes & Major Incidents',
              reference: `REL-INC-${new Date().toISOString().slice(0, 10)}`,
              issuedBy: user.fullName,
              columns: ['Código', 'Título', 'Severidade', 'Major', 'Comandante', 'Estado'],
              rows: rows.map((r) => [r.incidentCode, r.title, r.severity, r.isMajor ? r.warRoomCode : 'Não', r.commanderName, r.status]),
            })
          }
        />
      )}

      {(tab === 'records' || tab === 'history') && (
        <div className="space-y-4">
          <DataTable
            rows={tab === 'history' ? rows.filter((r) => ['Resolvido', 'Encerrado'].includes(r.status)) : rows}
            loading={loading}
            columns={[
              { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.incidentCode}</span> },
              { key: 'ticket', label: 'Ticket', render: (r) => <span className="font-mono text-[11px] text-slate-600">{ticketRefs[r.ticketId]?.ticketNumber || '—'}</span> },
              {
                key: 'title',
                label: 'Incidente',
                render: (r) => (
                  <div>
                    <p className="font-semibold text-slate-900">{r.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {r.isMajor ? `War Room: ${r.warRoomCode}` : 'Incidente Operacional'} · {r.teamsInvolved}
                    </p>
                  </div>
                ),
              },
              { key: 'severity', label: 'Severidade', render: (r) => <StatusTag value={r.severity} /> },
              { key: 'commander', label: 'Responsável', render: (r) => r.commanderName },
              { key: 'status', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
            ]}
            searchFilter={(r, q) => r.incidentCode.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)}
            onRowClick={(r) => setSelected(r)}
          />
        </div>
      )}

      {tab === 'create' && (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Registo de Incidente / Major Incident</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Título *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Severidade</label>
              <select
                value={form.severity}
                onChange={(e) => setForm({ ...form, severity: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="Crítica">Crítica</option>
                <option value="Alta">Alta</option>
                <option value="Média">Média</option>
                <option value="Baixa">Baixa</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Descrição & Sintomas *</label>
            <textarea
              rows={3}
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Análise de Impacto</label>
              <input
                value={form.impactAnalysis}
                onChange={(e) => setForm({ ...form, impactAnalysis: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Plano de Recuperação</label>
              <input
                value={form.recoveryPlan}
                onChange={(e) => setForm({ ...form, recoveryPlan: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-red-800">
            <input
              type="checkbox"
              checked={form.isMajor}
              onChange={(e) => setForm({ ...form, isMajor: e.target.checked })}
            />
            <span>Activar War Room de Major Incident</span>
          </label>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Registar Incidente
          </button>
        </form>
      )}


      {/* Incident 360° & War Room Modal */}
      {selected && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelected(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-3xl w-full h-dvh max-h-dvh flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">
                  {selected.incidentCode} {selected.isMajor && `· ${selected.warRoomCode}`}
                </p>
                <h3 className="text-base font-bold">{selected.title}</h3>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="text-slate-300 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <RecordDocuments entityType="incident" record={selected} user={user} onNotify={onNotify} />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Estado</p>
                  <div className="mt-1"><StatusTag value={selected.status} /></div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Severidade</p>
                  <div className="mt-1"><StatusTag value={selected.severity} /></div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Comandante</p>
                  <p className="font-bold mt-1">{selected.commanderName}</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Equipas</p>
                  <p className="font-semibold mt-1">{selected.teamsInvolved}</p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p><strong>Impacto:</strong> {selected.impactAnalysis || 'Não detalhado'}</p>
                <p><strong>Plano de Recuperação:</strong> {selected.recoveryPlan || 'Em definição'}</p>
                <p><strong>Plano de Comunicação:</strong> {selected.commPlan || 'Standard'}</p>
              </div>

              <div>
                <p className="font-bold text-slate-900 mb-2">Cronologia War Room</p>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {(selected.timelineJson || []).map((t: any, idx: number) => (
                    <div key={idx} className="p-2.5 rounded-lg border border-slate-200 flex justify-between gap-2">
                      <span><strong>{t.author}:</strong> {t.entry}</span>
                      <span className="font-mono text-slate-400 shrink-0">{t.timestamp}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    value={timelineEntry}
                    onChange={(e) => setTimelineEntry(e.target.value)}
                    placeholder="Adicionar actualização na cronologia..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!timelineEntry.trim()) return;
                      handleUpdate(selected.id, { timelineEntry }, 'Cronologia actualizada');
                      setTimelineEntry('');
                    }}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold"
                  >
                    Registar
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-200">
                {['Em Curso', 'Mitigado', 'Resolvido', 'Encerrado'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleUpdate(selected.id, { status: st }, `Estado alterado para ${st}`)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                      selected.status === st
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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

// ============================================================================
// MODULE 03 — PROBLEM MANAGEMENT (5 Whys & Ishikawa)
// ============================================================================
export const ProblemManagementModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selected, setSelected] = useState<any | null>(null);
  const [aiRcaLoading, setAiRcaLoading] = useState(false);
  const [form, setForm] = useState({
    title: '',
    description: '',
    category: 'Sistemas e aplicações',
    priority: 'Alta',
    workaround: '',
    remediationPlan: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/problems'));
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
      await apiFetch('/api/problems', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Problema registado para análise de causa-raiz');
      setForm({ ...form, title: '', description: '', workaround: '', remediationPlan: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar problema', e.message);
    }
  };

  const handleAiRca = async () => {
    if (!selected) return;
    setAiRcaLoading(true);
    try {
      const res = await apiFetch<{ rca: any }>('/api/ai/rca', {
        method: 'POST',
        body: JSON.stringify({ title: selected.title, description: selected.description }),
      });
      const rca = res.rca;
      const updated = await apiFetch(`/api/problems/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fiveWhysJson: rca.fiveWhys || selected.fiveWhysJson,
          rootCause: rca.rootCauseHypothesis || selected.rootCause,
          workaround: rca.workaroundSuggestion || selected.workaround,
          remediationPlan: rca.remediationPlanSuggestion || selected.remediationPlan,
        }),
      });
      setSelected(updated);
      onNotify('success', 'Rascunho RCA gerado com IA');
      load();
    } catch (e: any) {
      onNotify('error', 'Falha na análise IA', e.message);
    } finally {
      setAiRcaLoading(false);
    }
  };

  return (
    <ModuleFrame
      title="Problem Management"
      description="Identificação de problemas recorrentes, método dos 5 Porquês, Diagrama de Ishikawa, Erros Conhecidos (KEDB) e planos definitivos."
      kpis={[
        { label: 'Total Problemas', value: rows.length },
        { label: 'Em Análise', value: rows.filter((r) => r.status === 'Em Análise').length, tone: 'indigo' },
        { label: 'Erros Conhecidos', value: rows.filter((r) => r.status === 'Erro Conhecido').length, tone: 'amber' },
        { label: 'Em Remediação', value: rows.filter((r) => r.status === 'Em Remediação').length, tone: 'indigo' },
        { label: 'Resolvidos', value: rows.filter((r) => r.status === 'Resolvido').length, tone: 'emerald' },
        { label: 'Prioridade Alta', value: rows.filter((r) => r.priority === 'Alta').length, tone: 'red' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'history', 'reports']}
      createLabel="Registar Problema"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Problemas & Erros Conhecidos (KEDB)',
          reference: `REL-PRB-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Título', 'Erro Conhecido', 'Causa-Raiz', 'Estado'],
          rows: rows.map((r) => [r.problemCode, r.title, r.knownErrorCode || '—', r.rootCause || '—', r.status]),
        })
      }
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório de Problemas & Base KEDB</h3>
          <p className="text-slate-600">Exporte a matriz completa de causa-raiz e erros conhecidos em PDF, Excel ou CSV.</p>
          <button
            type="button"
            onClick={() =>
              onOpenExport({
                title: 'Relatório de Problemas & Erros Conhecidos (KEDB)',
                reference: `REL-PRB-${new Date().toISOString().slice(0, 10)}`,
                issuedBy: user.fullName,
                columns: ['Código', 'Título', 'Erro Conhecido', 'Causa-Raiz', 'Estado'],
                rows: rows.map((r) => [r.problemCode, r.title, r.knownErrorCode || '—', r.rootCause || '—', r.status]),
              })
            }
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
          >
            Abrir Pré-Visualização de Relatório
          </button>
        </div>
      ) : tab === 'overview' ? (
        <>
        <div className="mb-4">
          <RecurrencePanel user={user} problems={rows} onNotify={onNotify} onCreated={load} />
        </div>
        <OverviewGrid>
          <ChartCard title="Problemas por estado" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'status')} />
          </ChartCard>
          <ChartCard title="Por prioridade" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'priority')} semantic bars={[{ key: 'value', label: 'Problemas' }]} />
          </ChartCard>
          <ChartCard title="Por categoria" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'category', 6)} horizontal bars={[{ key: 'value', label: 'Problemas', color: '#6366f1' }]} />
          </ChartCard>
          <ChartCard title="Problemas abertos por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(rows, (r) => r.createdAt)} label="Problemas" />
          </ChartCard>
          <ChartCard title="Base de erros conhecidos (KEDB)" empty={!rows.length}>
            <DonutChartBlock
              semantic={false}
              data={[
                { name: 'Com erro conhecido', value: rows.filter((r) => r.knownErrorCode).length },
                { name: 'Com causa-raiz', value: rows.filter((r) => r.rootCause && !r.knownErrorCode).length },
                { name: 'Em análise', value: rows.filter((r) => !r.rootCause && !r.knownErrorCode).length },
              ].filter((d) => d.value)}
            />
          </ChartCard>
        </OverviewGrid>
        </>
      ) : tab !== 'create' ? (
        <DataTable
          rows={tab === 'history' ? rows.filter((r) => r.status === 'Resolvido') : rows}
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.problemCode}</span> },
            {
              key: 'title',
              label: 'Problema & Causa-Raiz',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-[11px] text-slate-500">
                    KEDB: {r.knownErrorCode || 'Pendente'} · Responsável: {r.ownerName}
                  </p>
                </div>
              ),
            },
            { key: 'prio', label: 'Prioridade', render: (r) => <StatusTag value={r.priority} /> },
            { key: 'status', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
          ]}
          searchFilter={(r, q) => r.problemCode.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)}
          onRowClick={(r) => setSelected(r)}
        />
      ) : (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Novo Registo de Problema</h3>
          <input
            required
            placeholder="Título do problema recorrente *"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <textarea
            rows={3}
            required
            placeholder="Descrição e padrão de recorrência *"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input
              placeholder="Workaround (Solução de Contorno)"
              value={form.workaround}
              onChange={(e) => setForm({ ...form, workaround: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <input
              placeholder="Plano de Remediação Definitiva"
              value={form.remediationPlan}
              onChange={(e) => setForm({ ...form, remediationPlan: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Guardar Problema
          </button>
        </form>
      )}

      {selected && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelected(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-3xl w-full h-dvh max-h-dvh flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">
                  {selected.problemCode} · {selected.knownErrorCode || 'Análise em curso'}
                </p>
                <h3 className="text-base font-bold">{selected.title}</h3>
              </div>
              <button type="button" onClick={() => setSelected(null)} className="text-slate-300 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusTag value={selected.status} />
                <button
                  type="button"
                  onClick={handleAiRca}
                  disabled={aiRcaLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{aiRcaLoading ? 'A gerar...' : 'Assistente IA: Gerar 5 Porquês & Causa-Raiz'}</span>
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-bold text-slate-900">Método dos 5 Porquês</p>
                {(selected.fiveWhysJson || []).map((why: string, i: number) => (
                  <p key={i} className="text-slate-700">{why}</p>
                ))}
              </div>

              <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                <p className="font-bold text-slate-900">Diagrama de Ishikawa (6M)</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {Object.entries(selected.ishikawaJson || {}).map(([branch, items]: [string, any]) => (
                    <div key={branch} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <p className="font-bold text-amber-700">{branch}</p>
                      <ul className="mt-1 space-y-1 text-[11px] text-slate-700">
                        {(Array.isArray(items) ? items : []).map((it: string, idx: number) => (
                          <li key={idx}>• {it}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <p className="font-bold text-slate-900">Causa-Raiz, Workaround & Remediação</p>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Causa-Raiz</label>
                  <input
                    value={selected.rootCause || ''}
                    onChange={(e) => setSelected({ ...selected, rootCause: e.target.value })}
                    placeholder="Descreva a causa-raiz apurada..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Workaround (Contorno)</label>
                  <input
                    value={selected.workaround || ''}
                    onChange={(e) => setSelected({ ...selected, workaround: e.target.value })}
                    placeholder="Procedimento temporário..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Plano de Remediação</label>
                  <input
                    value={selected.remediationPlan || ''}
                    onChange={(e) => setSelected({ ...selected, remediationPlan: e.target.value })}
                    placeholder="Acção definitiva..."
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const up = await apiFetch(`/api/problems/${selected.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          rootCause: selected.rootCause,
                          workaround: selected.workaround,
                          remediationPlan: selected.remediationPlan,
                        }),
                      });
                      setSelected(up);
                      onNotify('success', 'Análise de Problema guardada');
                      load();
                    } catch (e: any) {
                      onNotify('error', 'Erro ao guardar análise', e.message);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  Guardar Análise Técnica
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {['Em Análise', 'Erro Conhecido', 'Em Remediação', 'Resolvido'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={async () => {
                      try {
                        const up = await apiFetch(`/api/problems/${selected.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: st }),
                        });
                        setSelected(up);
                        onNotify('success', `Problema actualizado para "${st}"`);
                        load();
                      } catch (e: any) {
                        onNotify('error', 'Erro ao actualizar problema', e.message);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg border font-semibold ${
                      selected.status === st ? 'bg-slate-900 text-white' : 'bg-white border-slate-200'
                    }`}
                  >
                    {st}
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

// ============================================================================
// MODULE 04 — CHANGE MANAGEMENT & CAB
// ============================================================================
export const ChangeManagementModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  onRefreshMetrics: () => void;
}> = ({ user, onNotify, onOpenExport, onRefreshMetrics }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [selected, setSelected] = useState<any | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    changeType: 'Normal',
    riskLevel: 'Médio',
    implementationPlan: '',
    rollbackPlan: '',
    maintenanceWindow: 'Domingo Madrugada (02:00–04:00 WAT)',
  });

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch('/api/changes'));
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
      await apiFetch('/api/changes', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Pedido de Mudança (RFC) submetido');
      setForm({ ...form, title: '', description: '', implementationPlan: '', rollbackPlan: '' });
      setTab('records');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao submeter RFC', e.message);
    }
  };

  const updateChange = async (id: number, body: Record<string, unknown>, msg: string) => {
    try {
      const updated = await apiFetch(`/api/changes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setSelected(updated);
      onNotify('success', msg);
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Acesso ou regra', e.message);
    }
  };

  return (
    <ModuleFrame
      title="Change Management"
      description="Controlo de mudanças (RFC), avaliação de risco, planos de rollback, aprovações CAB, janelas de manutenção e conflitos."
      alerts={
        rows.some((r) => r.conflictDetected)
          ? [{ label: 'Conflito de janela de manutenção detectado em RFCs agendadas', severity: 'warning' }]
          : []
      }
      kpis={[
        { label: 'Total RFCs', value: rows.length },
        { label: 'Em Avaliação', value: rows.filter((r) => r.status === 'Avaliação').length, tone: 'amber' },
        { label: 'Aprovadas / Agendadas', value: rows.filter((r) => ['Aprovada', 'Agendada'].includes(r.status)).length, tone: 'indigo' },
        { label: 'Concluídas', value: rows.filter((r) => r.status === 'Concluída').length, tone: 'emerald' },
        { label: 'Emergência', value: rows.filter((r) => r.changeType === 'Emergency').length, tone: 'red' },
        { label: 'Conflitos Janela', value: rows.filter((r) => r.conflictDetected).length, tone: 'amber' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'approvals', 'history', 'reports']}
      createLabel="Submeter RFC"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Gestão de Mudanças & CAB',
          reference: `REL-CHG-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['RFC', 'Título', 'Tipo', 'Risco', 'CAB', 'Janela', 'Estado'],
          rows: rows.map((r) => [r.rfcCode, r.title, r.changeType, r.riskLevel, r.cabStatus, r.maintenanceWindow, r.status]),
        })
      }
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório de Mudanças & Comité CAB</h3>
          <p className="text-slate-600">Exporte o registo completo de RFCs, aprovações técnicas/negócio e janelas de manutenção.</p>
          <button
            type="button"
            onClick={() =>
              onOpenExport({
                title: 'Relatório de Gestão de Mudanças & CAB',
                reference: `REL-CHG-${new Date().toISOString().slice(0, 10)}`,
                issuedBy: user.fullName,
                columns: ['RFC', 'Título', 'Tipo', 'Risco', 'CAB', 'Janela', 'Estado'],
                rows: rows.map((r) => [r.rfcCode, r.title, r.changeType, r.riskLevel, r.cabStatus, r.maintenanceWindow, r.status]),
              })
            }
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
          >
            Abrir Pré-Visualização de Relatório
          </button>
        </div>
      ) : tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Mudanças por estado" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'status')} />
          </ChartCard>
          <ChartCard title="Por nível de risco" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'riskLevel')} semantic bars={[{ key: 'value', label: 'RFCs' }]} />
          </ChartCard>
          <ChartCard title="Por tipo de mudança" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'changeType')} semantic={false} />
          </ChartCard>
          <ChartCard title="RFCs registadas por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(rows, (r) => r.createdAt)} label="RFCs" color="#6366f1" />
          </ChartCard>
          <ChartCard title="Decisão do CAB" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'cabStatus')} semantic horizontal bars={[{ key: 'value', label: 'RFCs' }]} />
          </ChartCard>
        </OverviewGrid>
      ) : tab !== 'create' ? (
        <DataTable
          rows={
            tab === 'approvals'
              ? rows.filter((r) => r.technicalApproval === 'Pendente' || r.businessApproval === 'Pendente')
              : tab === 'history'
              ? rows.filter((r) => ['Concluída', 'Rejeitada'].includes(r.status))
              : rows
          }
          loading={loading}
          columns={[
            { key: 'code', label: 'RFC', render: (r) => <span className="font-mono font-bold">{r.rfcCode}</span> },
            {
              key: 'title',
              label: 'Mudança & Janela',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-[11px] text-slate-500">
                    {r.changeType} · {r.maintenanceWindow} {r.conflictDetected ? '· Conflito detectado' : ''}
                  </p>
                </div>
              ),
            },
            { key: 'risk', label: 'Risco', render: (r) => <StatusTag value={r.riskLevel} /> },
            { key: 'cab', label: 'CAB', render: (r) => <span className="text-xs">{r.cabStatus}</span> },
            { key: 'status', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
          ]}
          searchFilter={(r, q) => r.rfcCode.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)}
          onRowClick={(r) => setSelected(r)}
        />
      ) : (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Novo Pedido de Mudança (RFC)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Título da Mudança *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Classificação</label>
              <select
                value={form.changeType}
                onChange={(e) => setForm({ ...form, changeType: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="Standard">Standard (Pré-aprovada)</option>
                <option value="Normal">Normal (CAB)</option>
                <option value="Emergency">Emergency (ECAB)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Nível de Risco</label>
              <select
                value={form.riskLevel}
                onChange={(e) => setForm({ ...form, riskLevel: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="Baixo">Baixo</option>
                <option value="Médio">Médio</option>
                <option value="Alto">Alto</option>
                <option value="Crítico">Crítico</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Janela de Manutenção</label>
              <input
                value={form.maintenanceWindow}
                onChange={(e) => setForm({ ...form, maintenanceWindow: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Plano de Implementação *</label>
            <textarea
              rows={2}
              required
              value={form.implementationPlan}
              onChange={(e) => setForm({ ...form, implementationPlan: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Plano de Rollback (Obrigatório) *</label>
            <textarea
              rows={2}
              required
              value={form.rollbackPlan}
              onChange={(e) => setForm({ ...form, rollbackPlan: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Submeter RFC
          </button>
        </form>
      )}

      {selected && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelected(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-2xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">
                  {selected.rfcCode} · {selected.changeType}
                </p>
                <h3 className="text-base font-bold">{selected.title}</h3>
              </div>
              <button type="button" onClick={() => setSelected(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4 text-xs overflow-y-auto">
              <RecordDocuments entityType="change" record={selected} user={user} onNotify={onNotify} />
              <ChangeTestingPanel change={selected} user={user} onNotify={onNotify} onChanged={(c) => { setSelected(c); load(); }} />
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Aprovação Técnica</p>
                  <div className="mt-1"><StatusTag value={selected.technicalApproval} /></div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="text-slate-500">Aprovação de Negócio</p>
                  <div className="mt-1"><StatusTag value={selected.businessApproval} /></div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p><strong>Implementação:</strong> {selected.implementationPlan}</p>
                <p><strong>Rollback:</strong> {selected.rollbackPlan}</p>
                <p><strong>Membros CAB:</strong> {selected.cabMembers}</p>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => updateChange(selected.id, { technicalApproval: 'Aprovada' }, 'Aprovação técnica registada')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
                >
                  <Check className="w-3.5 h-3.5" /> Aprovar Técnico
                </button>
                <button
                  type="button"
                  onClick={() => updateChange(selected.id, { businessApproval: 'Aprovada', cabStatus: 'Aprovado CAB' }, 'Aprovação de negócio registada')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold"
                >
                  <Check className="w-3.5 h-3.5 text-amber-400" /> Aprovar Negócio / CAB
                </button>
                <button
                  type="button"
                  onClick={() => updateChange(selected.id, { status: 'Rejeitada', cabStatus: 'Rejeitado CAB' }, 'Mudança rejeitada pelo CAB')}
                  className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-800 font-semibold"
                >
                  Rejeitar CAB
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
// MODULE 05 — SERVICE REQUEST MANAGEMENT
// ============================================================================
export const ServiceRequestModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  preselectedService?: string;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  onRefreshMetrics: () => void;
  highlightRef?: string;
  sections?: Sections;
}> = ({ user, lookups, preselectedService, onNotify, onOpenExport, onRefreshMetrics, highlightRef, sections }) => {
  const [rows, setRows] = useState<any[]>([]);
  const ticketRefs = useTicketRefs(rows);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>(preselectedService ? 'create' : 'overview');
  const [selected, setSelected] = useState<any | null>(null);
  const [requestType, setRequestType] = useState('');
  const [catalog, setCatalog] = useState<any[]>([]);
  const [catalogItemId, setCatalogItemId] = useState('');
  const catalogItem = catalog.find((c) => String(c.id) === catalogItemId);
  const offerings: string[] = catalogItem?.requestOfferings || [];
  const [targetUser, setTargetUser] = useState('');
  const [createTargetUserId, setCreateTargetUserId] = useState('');
  const [createTargetDeptId, setCreateTargetDeptId] = useState('');
  const [justification, setJustification] = useState('');

  // Forward inside modal
  const [forwardUserId, setForwardUserId] = useState('');
  const [forwardDeptId, setForwardDeptId] = useState('');
  const [forwardNote, setForwardNote] = useState('');
  const [notifyByEmail, setNotifyByEmail] = useState(true);
  const [forwarding, setForwarding] = useState(false);
  const [dispatchingExt, setDispatchingExt] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<any[]>('/api/service-requests');
      setRows(data);
      if (selected) {
        const refreshed = data.find((r) => r.id === selected.id);
        if (refreshed) setSelected(refreshed);
      } else if (highlightRef) {
        const hit = data.find((r) => r.requestCode === highlightRef);
        if (hit) setSelected(hit);
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar pedidos', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Request form: services and their request offerings come from the Service Catalogue.
  useEffect(() => {
    if (!can(user, 'service-requests', 'create')) return;
    apiFetch<any[]>('/api/service-requests/catalog').then(setCatalog).catch(() => setCatalog([]));
  }, []);

  useEffect(() => {
    if (!preselectedService || !catalog.length) return;
    const hit = catalog.find((c) => c.name === preselectedService || (c.requestOfferings || []).includes(preselectedService));
    if (hit) {
      setCatalogItemId(String(hit.id));
      setRequestType((hit.requestOfferings || []).includes(preselectedService) ? preselectedService : hit.requestOfferings?.[0] || hit.name);
    }
    setTab('create');
  }, [preselectedService, catalog]);

  const openDetails = (reqRow: any) => {
    setSelected(reqRow);
    setForwardUserId('');
    setForwardDeptId(reqRow.departmentId ? String(reqRow.departmentId) : '');
    setForwardNote('');
    setNotifyByEmail(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/service-requests', {
        method: 'POST',
        body: JSON.stringify({
          catalogItemId: catalogItemId || undefined,
          requestType: catalogItem && !offerings.length ? catalogItem.name : requestType,
          targetUserId: createTargetUserId || undefined,
          targetDepartmentId: createTargetDeptId || undefined,
          formDataJson: { Beneficiário: targetUser || user.fullName, Justificação: justification },
        }),
      });
      onNotify('success', 'Pedido de serviço submetido para aprovação');
      setTargetUser('');
      setCreateTargetUserId('');
      setCreateTargetDeptId('');
      setJustification('');
      setTab('records');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar pedido', e.message);
    }
  };

  const handleAction = async (id: number, body: Record<string, unknown>, msg: string) => {
    try {
      const updated = await apiFetch(`/api/service-requests/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (selected?.id === id) setSelected(updated);
      onNotify('success', msg);
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Regra de negócio / Permissão', e.message);
    }
  };

  const handleForward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!forwardUserId && !forwardDeptId) {
      onNotify('error', 'Seleccione um utilizador ou área de destino');
      return;
    }
    setForwarding(true);
    try {
      const updated = await apiFetch(`/api/service-requests/${selected.id}/forward`, {
        method: 'POST',
        body: JSON.stringify({
          targetUserId: forwardUserId || null,
          targetDepartmentId: forwardDeptId || null,
          note: forwardNote,
          notifyByEmail,
        }),
      });
      setSelected(updated);
      setForwardNote('');
      onNotify('success', 'Pedido submetido para o utilizador / área seleccionada');
      load();
      onRefreshMetrics();
    } catch (e: any) {
      onNotify('error', 'Erro ao encaminhar pedido', e.message);
    } finally {
      setForwarding(false);
    }
  };

  const handleDispatchExternal = async (reqId: number) => {
    setDispatchingExt(true);
    try {
      const res = await apiFetch<{ diagnostic: string }>('/api/integrations-hub/outbound-dispatch', {
        method: 'POST',
        body: JSON.stringify({ serviceRequestId: reqId }),
      });
      onNotify('info', 'Comunicação Service Desk Externo', res.diagnostic);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao enviar para Service Desk externo', e.message);
    } finally {
      setDispatchingExt(false);
    }
  };

  const deptNameById = (deptId: number | null) =>
    lookups.departments.find((d) => d.id === deptId)?.name || 'Corporativo';

  return (
    <ModuleFrame
      sections={sections}
      title="Catálogo & Pedidos de Serviço"
      description="Pedidos dos serviços do catálogo (acessos, software, equipamentos, rede) com aprovação, tarefas de execução e encaminhamento entre áreas."
      kpis={[
        { label: 'Total Pedidos', value: rows.length },
        { label: 'Aprovação Pendente', value: rows.filter((r) => r.approvalStatus === 'Pendente').length, tone: 'amber' },
        { label: 'Aprovados', value: rows.filter((r) => r.approvalStatus === 'Aprovado').length, tone: 'emerald' },
        { label: 'Em Execução', value: rows.filter((r) => r.fulfillmentStatus === 'Em Execução').length, tone: 'indigo' },
        { label: 'Concluídos', value: rows.filter((r) => r.fulfillmentStatus === 'Concluído').length, tone: 'emerald' },
        { label: 'Rejeitados', value: rows.filter((r) => r.approvalStatus === 'Rejeitado').length, tone: 'red' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'approvals', 'history', 'reports']}
      createLabel="Novo Pedido"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Pedidos de Serviço',
          reference: `REL-REQ-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Tipo', 'Solicitante', 'Área Actual', 'Aprovação', 'Execução'],
          rows: rows.map((r) => [
            r.requestCode,
            r.requestType,
            r.requesterName,
            deptNameById(r.departmentId),
            r.approvalStatus,
            r.fulfillmentStatus,
          ]),
        })
      }
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório Consolidado de Pedidos de Serviço</h3>
          <p className="text-slate-600">Exporte todos os pedidos com estado de aprovação, área responsável e execução em PDF, Excel ou CSV.</p>
          <button
            type="button"
            onClick={() =>
              onOpenExport({
                title: 'Relatório de Pedidos de Serviço',
                reference: `REL-REQ-${new Date().toISOString().slice(0, 10)}`,
                issuedBy: user.fullName,
                columns: ['Código', 'Tipo', 'Solicitante', 'Área Actual', 'Aprovação', 'Execução'],
                rows: rows.map((r) => [
                  r.requestCode,
                  r.requestType,
                  r.requesterName,
                  deptNameById(r.departmentId),
                  r.approvalStatus,
                  r.fulfillmentStatus,
                ]),
              })
            }
            className="px-4 py-2 rounded-xl bg-slate-900 text-white font-semibold"
          >
            Abrir Pré-Visualização de Relatório
          </button>
        </div>
      ) : tab === 'overview' ? (
        <OverviewGrid>
          <ChartCard title="Pedidos por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(rows, (r) => r.createdAt)} label="Pedidos" color="#0ea5e9" />
          </ChartCard>
          <ChartCard title="Estado de aprovação" empty={!rows.length}>
            <DonutChartBlock data={countBy(rows, 'approvalStatus')} />
          </ChartCard>
          <ChartCard title="Estado de execução" empty={!rows.length}>
            <BarChartBlock data={countBy(rows, 'fulfillmentStatus')} semantic bars={[{ key: 'value', label: 'Pedidos' }]} />
          </ChartCard>
          <ChartCard title="Tipos de pedido mais frequentes">
            <RankList data={countBy(rows, 'requestType', 6)} />
          </ChartCard>
          <ChartCard title="Pedidos por área responsável">
            <RankList data={countBy(rows, (r: any) => deptNameById(r.departmentId), 6)} />
          </ChartCard>
        </OverviewGrid>
      ) : tab !== 'create' ? (
        <DataTable
          rows={
            tab === 'approvals'
              ? rows.filter((r) => r.approvalStatus === 'Pendente')
              : tab === 'history'
              ? rows.filter((r) => r.fulfillmentStatus === 'Concluído' || r.approvalStatus === 'Rejeitado')
              : rows
          }
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.requestCode}</span> },
            { key: 'ticket', label: 'Ticket', render: (r) => <span className="font-mono text-[11px] text-slate-600">{ticketRefs[r.ticketId]?.ticketNumber || '—'}</span> },
            {
              key: 'type',
              label: 'Pedido & Detalhes',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.requestType}</p>
                  <p className="text-[11px] text-slate-500">
                    Solicitante: {r.requesterName} · Área: {deptNameById(r.departmentId)} · Fase: {r.workflowStage}
                  </p>
                </div>
              ),
            },
            { key: 'app', label: 'Aprovação', render: (r) => <StatusTag value={r.approvalStatus} /> },
            { key: 'ful', label: 'Execução', render: (r) => <StatusTag value={r.fulfillmentStatus} /> },
            {
              key: 'actions',
              label: 'Acções',
              render: (r) => (
                <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => openDetails(r)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-semibold"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Detalhes</span>
                  </button>
                  {r.approvalStatus === 'Pendente' && (
                    <button
                      type="button"
                      onClick={() => handleAction(r.id, { approvalStatus: 'Aprovado', workflowStage: 'Execução TI' }, 'Pedido aprovado')}
                      className="px-2 py-1 rounded bg-emerald-700 text-white text-[11px] font-semibold"
                    >
                      Aprovar
                    </button>
                  )}
                  {r.approvalStatus === 'Aprovado' && r.fulfillmentStatus !== 'Concluído' && (
                    <button
                      type="button"
                      onClick={() => handleAction(r.id, { fulfillmentStatus: 'Concluído', workflowStage: 'Encerrado' }, 'Pedido concluído')}
                      className="px-2 py-1 rounded bg-slate-900 text-white text-[11px] font-semibold"
                    >
                      Concluir
                    </button>
                  )}
                </div>
              ),
            },
          ]}
          searchFilter={(r, q) =>
            r.requestCode.toLowerCase().includes(q) ||
            r.requestType.toLowerCase().includes(q) ||
            r.requesterName.toLowerCase().includes(q)
          }
          onRowClick={(r) => openDetails(r)}
        />
      ) : (
        <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Solicitar Serviço Corporativo</h3>
          <div>
            <label className="block text-xs font-semibold mb-1">Serviço do catálogo *</label>
            <select
              required
              value={catalogItemId}
              onChange={(e) => {
                const item = catalog.find((c) => String(c.id) === e.target.value);
                setCatalogItemId(e.target.value);
                setRequestType(item?.requestOfferings?.[0] || item?.name || '');
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            >
              <option value="">Seleccione o serviço</option>
              {[...new Set(catalog.map((c) => c.category))].map((cat) => (
                <optgroup key={cat} label={cat}>
                  {catalog.filter((c) => c.category === cat).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
            {!catalog.length && <p className="text-[11px] text-amber-700 mt-1">Ainda não há serviços publicados no catálogo.</p>}
          </div>
          {catalogItem && (
            <div className="space-y-3">
              {offerings.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Pedido *</label>
                  <select value={requestType} onChange={(e) => setRequestType(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
                    {offerings.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
              )}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600 space-y-1">
                <p>{catalogItem.description}</p>
                <p>
                  {catalogItem.approvalRequired ? 'Requer aprovação' : 'Pré-aprovado'}
                  {catalogItem.slaName ? ` · ${/^SLA/i.test(catalogItem.slaName) ? '' : 'SLA '}${catalogItem.slaName}` : ''}
                  {catalogItem.fulfillmentTasks ? ` · ${catalogItem.fulfillmentTasks} tarefa(s) de execução` : ''}
                  {catalogItem.estimatedCost ? ` · custo estimado ${Number(catalogItem.estimatedCost).toLocaleString('pt-PT')} Kz` : ''}
                </p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Área / Departamento Destino</label>
              <select
                value={createTargetDeptId}
                onChange={(e) => setCreateTargetDeptId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="">Departamento do Solicitante</option>
                {lookups.departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Submeter para Utilizador (opcional)</label>
              <select
                value={createTargetUserId}
                onChange={(e) => setCreateTargetUserId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="">Fila Geral da Área</option>
                {lookups.users.map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Colaborador Beneficiário</label>
            <input
              value={targetUser}
              onChange={(e) => setTargetUser(e.target.value)}
              placeholder={user.fullName}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Justificação de Negócio *</label>
            <textarea
              rows={3}
              required
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Submeter Pedido
          </button>
        </form>
      )}

      {/* Full-Info Service Request Detail & Forwarding Modal */}
      {selected && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelected(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-4xl w-full h-dvh max-h-dvh flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-mono text-amber-400">
                  {selected.requestCode} · {selected.workflowStage}
                </p>
                <h3 className="text-base font-bold truncate">{selected.requestType}</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onOpenExport({
                      title: `Ficha de Pedido de Serviço — ${selected.requestCode}`,
                      reference: selected.requestCode,
                      issuedBy: user.fullName,
                      summaryPairs: [
                        { label: 'Solicitante', value: selected.requesterName },
                        { label: 'Área Actual', value: deptNameById(selected.departmentId) },
                        { label: 'Aprovação', value: selected.approvalStatus },
                        { label: 'Execução', value: selected.fulfillmentStatus },
                        { label: 'Fase', value: selected.workflowStage },
                      ],
                      columns: ['Campo / Detalhe', 'Informação'],
                      rows: Object.entries(selected.formDataJson || {}).map(([k, v]) => [k, String(v)]),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-400" />
                  <span>Exportar Ficha</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
                  aria-label="Fechar detalhes"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 text-xs">
              <RecordDocuments entityType="service_request" record={selected} user={user} onNotify={onNotify} />
              <RequestFulfilmentPanel
                request={selected}
                user={user}
                teams={lookups.teams}
                technicians={lookups.users.filter((u) => u.status === 'Activo')}
                onNotify={onNotify}
                onChanged={load}
              />
              {/* Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500">Solicitante</p>
                  <p className="font-bold text-slate-900 mt-0.5">{selected.requesterName}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500">Área / Departamento</p>
                  <p className="font-bold text-slate-900 mt-0.5">{deptNameById(selected.departmentId)}</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500">Aprovação</p>
                  <div className="mt-1"><StatusTag value={selected.approvalStatus} /></div>
                  {selected.approverName && (
                    <p className="text-[10px] text-slate-500 mt-1">Por: {selected.approverName}</p>
                  )}
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[11px] text-slate-500">Execução & Data</p>
                  <div className="mt-1"><StatusTag value={selected.fulfillmentStatus} /></div>
                  <p className="text-[10px] font-mono text-slate-500 mt-1">{formatDateTimePt(selected.createdAt)}</p>
                </div>
              </div>

              {/* Complete Request Information (formDataJson) */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h4 className="font-bold text-slate-900">Informação Completa do Pedido</h4>
                  <span className="font-mono text-[11px] text-slate-500">ID #{selected.id}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {Object.entries(selected.formDataJson || {}).length === 0 ? (
                    <p className="p-4 text-slate-500">Sem detalhes adicionais registados.</p>
                  ) : (
                    Object.entries(selected.formDataJson || {}).map(([key, val]) => (
                      <div key={key} className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <span className="font-semibold text-slate-600">{key}</span>
                        <span className="sm:col-span-2 text-slate-900 whitespace-pre-wrap">{String(val)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Submeter / Encaminhar para Outro Utilizador ou Área */}
              <form onSubmit={handleForward} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Forward className="w-4 h-4 text-amber-600" />
                  <h4 className="font-bold text-slate-900">Submeter Pedido para Outro Utilizador ou Área</h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Utilizador Destinatário
                    </label>
                    <select
                      value={forwardUserId}
                      onChange={(e) => setForwardUserId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="">(Manter / Apenas encaminhar para Área)</option>
                      {lookups.users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.email})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Área / Departamento Destino
                    </label>
                    <select
                      value={forwardDeptId}
                      onChange={(e) => setForwardDeptId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="">(Seleccionar área)</option>
                      {lookups.departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Nota / Instruções de Encaminhamento
                  </label>
                  <textarea
                    rows={2}
                    value={forwardNote}
                    onChange={(e) => setForwardNote(e.target.value)}
                    placeholder="Indique o motivo do encaminhamento, contexto ou acção esperada..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyByEmail}
                      onChange={(e) => setNotifyByEmail(e.target.checked)}
                    />
                    <span>Notificar destinatário por Email configurado</span>
                  </label>
                  <button
                    type="submit"
                    disabled={forwarding}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5 text-amber-400" />
                    <span>{forwarding ? 'A submeter...' : 'Submeter para Utilizador / Área'}</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Footer Workflow & External Integration Actions */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={dispatchingExt}
                onClick={() => handleDispatchExternal(selected.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-amber-600" />
                <span>{dispatchingExt ? 'A enviar...' : 'Enviar para Service Desk Externo'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {selected.approvalStatus === 'Pendente' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleAction(selected.id, { approvalStatus: 'Rejeitado', workflowStage: 'Rejeitado' }, 'Pedido rejeitado')}
                      className="px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-800 text-xs font-semibold"
                    >
                      Rejeitar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(selected.id, { approvalStatus: 'Aprovado', workflowStage: 'Execução TI' }, 'Pedido aprovado')}
                      className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                    >
                      Aprovar Pedido
                    </button>
                  </>
                )}
                {selected.approvalStatus === 'Aprovado' && selected.fulfillmentStatus !== 'Concluído' && (
                  <>
                    {selected.fulfillmentStatus !== 'Em Execução' && (
                      <button
                        type="button"
                        onClick={() => handleAction(selected.id, { fulfillmentStatus: 'Em Execução', workflowStage: 'Em Execução Técnica' }, 'Execução iniciada')}
                        className="px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold"
                      >
                        Iniciar Execução
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleAction(selected.id, { fulfillmentStatus: 'Concluído', workflowStage: 'Encerrado' }, 'Pedido concluído')}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                    >
                      Concluir Pedido
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 06 — SLA & PERFORMANCE MANAGEMENT
// ============================================================================
export const SlaManagementModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections?: Sections;
}> = ({ user, onNotify, onOpenExport, sections }) => {
  const [data, setData] = useState<{ policies: any[]; events: any[] }>({ policies: [], events: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [form, setForm] = useState({
    name: '',
    priority: 'Alta',
    firstResponseMinutes: 30,
    resolutionMinutes: 480,
    escalationPercent: 75,
  });

  const load = async () => {
    setLoading(true);
    try {
      setData(await apiFetch('/api/sla-policies'));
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
      await apiFetch('/api/sla-policies', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Política SLA criada');
      setForm({ ...form, name: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar SLA', e.message);
    }
  };

  return (
    <ModuleFrame
      sections={sections}
      title="Catálogo & Pedidos de Serviço"
      description="Definição de acordos de nível de serviço, calendários úteis, feriados, alertas preventivos e monitorização de incumprimentos."
      kpis={[
        { label: 'Políticas SLA', value: data.policies.length },
        { label: 'Activas', value: data.policies.filter((p) => p.active).length, tone: 'emerald' },
        { label: 'Eventos SLA', value: data.events.length, tone: 'indigo' },
        { label: 'Alertas 75%', value: data.events.filter((e) => e.eventType.includes('75')).length, tone: 'amber' },
        { label: 'Incumprimentos', value: data.events.filter((e) => e.breached).length, tone: 'red' },
        { label: 'Cumpridos', value: data.events.filter((e) => !e.breached).length, tone: 'emerald' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'history', 'reports']}
      createLabel="Nova Política SLA"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Políticas e Cumprimento de SLA',
          reference: `REL-SLA-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Política', 'Prioridade', '1.ª Resposta (min)', 'Resolução (min)', 'Calendário', 'Alerta'],
          rows: data.policies.map((p) => [
            p.name,
            p.priority,
            p.firstResponseMinutes,
            p.resolutionMinutes,
            p.calendarName,
            `${p.escalationPercent}%`,
          ]),
        })
      }
    >
      {tab === 'overview' ? (
        <>
        {can(user, 'service-desk', 'edit') && (
          <div className="mb-4">
            <SlaAtRiskPanel user={user} onNotify={onNotify} />
          </div>
        )}
        <OverviewGrid>
          <ChartCard title="Eventos SLA por tipo" empty={!data.events.length}>
            <DonutChartBlock data={countBy(data.events, 'eventType')} />
          </ChartCard>
          <ChartCard title="Cumprimento" empty={!data.events.length}>
            <DonutChartBlock
              data={[
                { name: 'Cumprido', value: data.events.filter((e) => !e.breached).length },
                { name: 'Incumprimento', value: data.events.filter((e) => e.breached).length },
              ].filter((d) => d.value)}
            />
          </ChartCard>
          <ChartCard title="Tempo de resolução por política" subtitle="Minutos (objectivo)" empty={!data.policies.length}>
            <BarChartBlock
              horizontal
              data={data.policies.slice(0, 8).map((p) => ({ name: p.name, '1.ª resposta': p.firstResponseMinutes, Resolução: p.resolutionMinutes }))}
              bars={[
                { key: '1.ª resposta', label: '1.ª resposta', color: '#f59e0b' },
                { key: 'Resolução', label: 'Resolução', color: '#0f172a' },
              ]}
            />
          </ChartCard>
          <ChartCard title="Eventos SLA por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(data.events, (e) => e.triggeredAt)} label="Eventos" color="#ef4444" />
          </ChartCard>
          <ChartCard title="Políticas por prioridade" empty={!data.policies.length}>
            <BarChartBlock data={countBy(data.policies, 'priority')} semantic bars={[{ key: 'value', label: 'Políticas' }]} />
          </ChartCard>
        </OverviewGrid>
        </>
      ) : tab === 'reports' ? (
        <ReportsPanel
          title="Relatório de políticas e cumprimento de SLA"
          description="Políticas, tempos objectivo, calendário e limiar de alerta, com os indicadores de cumprimento."
          highlights={[
            { label: 'Políticas activas', value: data.policies.filter((p) => p.active).length },
            { label: 'Eventos SLA', value: data.events.length },
            { label: 'Incumprimentos', value: data.events.filter((e) => e.breached).length },
            { label: 'Cumprimento', value: data.events.length ? `${Math.round((data.events.filter((e) => !e.breached).length / data.events.length) * 100)}%` : '—' },
          ]}
          onPreview={() =>
            onOpenExport({
              title: 'Relatório de Políticas e Cumprimento de SLA',
              reference: `REL-SLA-${new Date().toISOString().slice(0, 10)}`,
              issuedBy: user.fullName,
              columns: ['Política', 'Prioridade', '1.ª Resposta (min)', 'Resolução (min)', 'Calendário', 'Alerta'],
              rows: data.policies.map((p) => [p.name, p.priority, p.firstResponseMinutes, p.resolutionMinutes, p.calendarName, `${p.escalationPercent}%`]),
            })
          }
        />
      ) : tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Configurar Nova Política SLA</h3>
          <input
            required
            placeholder="Nome da Política SLA *"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
          />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Prioridade</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs"
              >
                <option value="Crítica">Crítica</option>
                <option value="Alta">Alta</option>
                <option value="Média">Média</option>
                <option value="Baixa">Baixa</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">1.ª Resposta (min)</label>
              <input
                type="number"
                value={form.firstResponseMinutes}
                onChange={(e) => setForm({ ...form, firstResponseMinutes: Number(e.target.value) })}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Resolução (min)</label>
              <input
                type="number"
                value={form.resolutionMinutes}
                onChange={(e) => setForm({ ...form, resolutionMinutes: Number(e.target.value) })}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Alerta (%)</label>
              <input
                type="number"
                value={form.escalationPercent}
                onChange={(e) => setForm({ ...form, escalationPercent: Number(e.target.value) })}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
            </div>
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Guardar Política SLA
          </button>
        </form>
      ) : tab === 'history' ? (
        <DataTable
          rows={data.events}
          loading={loading}
          columns={[
            { key: 'ev', label: 'Evento', render: (e) => <StatusTag value={e.eventType} /> },
            { key: 'notes', label: 'Detalhes', render: (e) => e.notes || '—' },
            { key: 'time', label: 'Data/Hora', render: (e) => <span className="font-mono">{formatDateTimePt(e.triggeredAt)}</span> },
          ]}
          searchFilter={(e, q) => e.eventType.toLowerCase().includes(q) || (e.notes || '').toLowerCase().includes(q)}
        />
      ) : (
        <DataTable
          rows={data.policies}
          loading={loading}
          columns={[
            { key: 'name', label: 'Política SLA', render: (p) => <span className="font-semibold text-slate-900">{p.name}</span> },
            { key: 'prio', label: 'Prioridade', render: (p) => <StatusTag value={p.priority} /> },
            { key: 'resp', label: '1.ª Resposta', align: 'right', render: (p) => `${p.firstResponseMinutes} min` },
            { key: 'res', label: 'Resolução', align: 'right', render: (p) => `${p.resolutionMinutes} min` },
            { key: 'cal', label: 'Calendário', render: (p) => p.calendarName },
            { key: 'esc', label: 'Alerta', align: 'right', render: (p) => `${p.escalationPercent}%` },
            {
              key: 'active',
              label: 'Estado',
              render: (p) => (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiFetch(`/api/sla-policies/${p.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ active: !p.active }),
                      });
                      onNotify('success', `Política SLA ${!p.active ? 'activada' : 'pausada'}`);
                      load();
                    } catch (e: any) {
                      onNotify('error', 'Erro ao alterar política SLA', e.message);
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                    p.active
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {p.active ? 'Activa' : 'Pausada'}
                </button>
              ),
            },
          ]}
          searchFilter={(p, q) => p.name.toLowerCase().includes(q) || p.priority.toLowerCase().includes(q)}
        />
      )}
    </ModuleFrame>
  );
};
