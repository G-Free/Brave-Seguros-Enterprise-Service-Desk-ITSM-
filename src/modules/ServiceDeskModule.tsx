/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  MessageSquare,
  Paperclip,
  RotateCcw,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataColumn, DataTable } from '../components/DataTable';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, TrendChartBlock, countBy, perMonth } from '../components/Charts';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { RecordDocuments } from '../components/RecordDocuments';
import { can } from '../lib/permissions';

export interface TicketRow {
  id: number;
  ticketNumber: string;
  type: string;
  title: string;
  description: string;
  requesterId: number | null;
  requesterName: string;
  departmentId: number | null;
  category: string;
  subcategory: string;
  serviceId: number | null;
  assetId: number | null;
  impact: string;
  urgency: string;
  priority: string;
  status: string;
  assigneeId: number | null;
  assigneeName: string;
  supportGroup: string;
  responseDueAt: string | null;
  resolutionDueAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  slaPaused: boolean;
  rootCause: string;
  resolutionSummary: string;
  satisfactionScore: number | null;
  approvalStatus: string;
  duplicateOfId: number | null;
  createdAt: string;
  updatedAt: string;
}

interface TicketDossierData {
  linked?: {
    incident: { id: number; code: string; status: string; severity: string; isMajor: boolean } | null;
    serviceRequest: { id: number; code: string; approvalStatus: string; fulfillmentStatus: string } | null;
  };
  ticket: TicketRow;
  comments: Array<{
    id: number;
    authorName: string;
    body: string;
    isInternal: boolean;
    attachmentName: string | null;
    attachmentSize: string | null;
    createdAt: string;
  }>;
  history: Array<{
    id: number;
    actorName: string;
    field: string;
    oldValue: string;
    newValue: string;
    createdAt: string;
  }>;
  slaEvents: Array<{
    id: number;
    eventType: string;
    triggeredAt: string;
    breached: boolean;
    notes: string;
  }>;
  suggestedArticles: Array<{
    id: number;
    articleCode: string;
    title: string;
    summary: string;
  }>;
}

const TICKET_STATES = [
  'Novo',
  'Aberto',
  'Atribuído',
  'Em análise',
  'Em progresso',
  'Pendente do utilizador',
  'Pendente de fornecedor',
  'Escalado',
  'Resolvido',
  'Encerrado',
  'Reaberto',
];

const CATEGORIES = [
  'Sistemas e aplicações',
  'Redes e comunicações',
  'Acessos e identidades',
  'Equipamentos',
  'Bases de dados',
  'Segurança informática',
  'Infra-estrutura',
  'Suporte ao utilizador',
];

function computeLocalPriority(impact: string, urgency: string): string {
  if (impact === 'Alto' && urgency === 'Alta') return 'Crítica';
  if ((impact === 'Alto' && urgency === 'Média') || (impact === 'Médio' && urgency === 'Alta')) {
    return 'Alta';
  }
  if (impact === 'Baixo' && urgency === 'Baixa') return 'Baixa';
  return 'Média';
}

export const ServiceDeskModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  highlightRef?: string;
  onNotify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
  onOpenExport: (payload: DocumentExportPayload) => void;
  onRefreshMetrics: () => void;
  onNavigate?: (mod: any, ref?: string) => void;
}> = ({ user, lookups, highlightRef, onNotify, onOpenExport, onRefreshMetrics, onNavigate }) => {
  const [rows, setRows] = useState<TicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [selectedDossier, setSelectedDossier] = useState<TicketDossierData | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);

  // Create Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState('Incidente');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [subcategory, setSubcategory] = useState('Geral');
  const [departmentId, setDepartmentId] = useState(String(user.departmentId || lookups.departments[0]?.id || ''));
  const [serviceId, setServiceId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [impact, setImpact] = useState('Médio');
  const [urgency, setUrgency] = useState('Média');
  const [assigneeId, setAssigneeId] = useState('');
  const [aiTriaging, setAiTriaging] = useState(false);
  const [aiRecommendation, setAiRecommendation] = useState<any>(null);
  const [kbMatches, setKbMatches] = useState<Array<{ id: number; articleCode: string; title: string; summary: string }>>([]);

  // Dossier Action States
  const [commentBody, setCommentBody] = useState('');
  const [commentInternal, setCommentInternal] = useState(false);
  const [attachmentName, setAttachmentName] = useState('');
  const [resolutionCause, setResolutionCause] = useState('');
  const [resolutionSolution, setResolutionSolution] = useState('');
  const [csatScore, setCsatScore] = useState(5);

  const perms = user.permissions['*']?.includes('*')
    ? ['view', 'create', 'edit', 'delete', 'approve', 'export', 'admin']
    : user.permissions['service-desk'] || [];
  const canCreate = perms.includes('create') || perms.includes('*');
  const canEdit = perms.includes('edit') || perms.includes('*');
  const canDelete = perms.includes('delete') || perms.includes('*');

  const loadTickets = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<TicketRow[]>('/api/tickets');
      setRows(data);
      if (highlightRef) {
        const match = data.find((t) => t.ticketNumber === highlightRef);
        if (match) openDossier(match.id);
      }
    } catch (err: any) {
      onNotify('error', 'Erro ao carregar tickets', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets();
  }, []);

  useEffect(() => {
    if (tab === 'create' && (title.length > 3 || category)) {
      apiFetch<Array<{ id: number; articleCode: string; title: string; summary: string; category: string; tags: string }>>(
        '/api/knowledge'
      )
        .then((articles) => {
          const q = `${title} ${description}`.toLowerCase();
          const matched = articles
            .filter(
              (a) =>
                a.category === category ||
                a.tags.split(',').some((tag) => q.includes(tag.trim().toLowerCase()))
            )
            .slice(0, 3);
          setKbMatches(matched);
        })
        .catch(() => {});
    }
  }, [tab, title, description, category]);

  const openDossier = async (id: number) => {
    setDossierLoading(true);
    try {
      const data = await apiFetch<TicketDossierData>(`/api/tickets/${id}/dossier`);
      setSelectedDossier(data);
      setResolutionCause(data.ticket.rootCause || '');
      setResolutionSolution(data.ticket.resolutionSummary || '');
    } catch (err: any) {
      onNotify('error', 'Erro ao abrir dossiê', err.message);
    } finally {
      setDossierLoading(false);
    }
  };

  const handleAiTriage = async () => {
    if (!title.trim() && !description.trim()) {
      onNotify('info', 'Preencha o título ou descrição', 'A IA precisa de contexto para classificar.');
      return;
    }
    setAiTriaging(true);
    try {
      const res = await apiFetch<{ suggestion: any }>('/api/ai/triage', {
        method: 'POST',
        body: JSON.stringify({ title, description }),
      });
      const s = res.suggestion;
      setAiRecommendation(s);
      if (s.suggestedCategory && CATEGORIES.includes(s.suggestedCategory)) {
        setCategory(s.suggestedCategory);
      }
      if (s.suggestedSubcategory) setSubcategory(s.suggestedSubcategory);
      if (['Alto', 'Médio', 'Baixo'].includes(s.suggestedImpact)) setImpact(s.suggestedImpact);
      if (['Alta', 'Média', 'Baixa'].includes(s.suggestedUrgency)) setUrgency(s.suggestedUrgency);
      onNotify('success', 'Sugestão IA aplicada', `Prioridade recomendada: ${s.suggestedPriority}`);
    } catch (err: any) {
      onNotify('error', 'Erro na triagem IA', err.message);
    } finally {
      setAiTriaging(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      onNotify('error', 'Campos obrigatórios', 'Preencha título e descrição.');
      return;
    }
    try {
      const tech = lookups.users.find((u) => String(u.id) === assigneeId);
      const created = await apiFetch<TicketRow>('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          type,
          title: title.trim(),
          description: description.trim(),
          category,
          subcategory,
          departmentId: departmentId ? Number(departmentId) : null,
          serviceId: serviceId ? Number(serviceId) : null,
          assetId: assetId ? Number(assetId) : null,
          impact,
          urgency,
          assigneeId: tech ? tech.id : null,
          assigneeName: tech ? tech.fullName : '',
        }),
      });
      onNotify('success', `Ticket ${created.ticketNumber} criado`, `Prioridade ${created.priority} atribuída.`);
      setTitle('');
      setDescription('');
      setAiRecommendation(null);
      setTab('records');
      loadTickets();
      onRefreshMetrics();
    } catch (err: any) {
      onNotify('error', 'Erro ao criar ticket', err.message);
    }
  };

  const handleUpdateTicket = async (updates: Record<string, unknown>, msg: string) => {
    if (!selectedDossier) return;
    try {
      await apiFetch(`/api/tickets/${selectedDossier.ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      onNotify('success', msg);
      await openDossier(selectedDossier.ticket.id);
      loadTickets();
      onRefreshMetrics();
    } catch (err: any) {
      onNotify('error', 'Erro ao actualizar ticket', err.message);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDossier || !commentBody.trim()) return;
    try {
      await apiFetch(`/api/tickets/${selectedDossier.ticket.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          body: commentBody.trim(),
          isInternal: commentInternal,
          attachmentName: attachmentName.trim() || null,
          attachmentSize: attachmentName.trim() ? '248 KB' : null,
        }),
      });
      setCommentBody('');
      setAttachmentName('');
      onNotify('success', commentInternal ? 'Nota interna registada' : 'Resposta enviada ao solicitante');
      await openDossier(selectedDossier.ticket.id);
    } catch (err: any) {
      onNotify('error', 'Erro ao adicionar comentário', err.message);
    }
  };

  const handleArchiveTicket = async (id: number, ticketNum: string) => {
    try {
      await apiFetch(`/api/tickets/${id}`, { method: 'DELETE' });
      onNotify('success', `Ticket ${ticketNum} arquivado`, 'Conservado para trilha de auditoria.');
      setSelectedDossier(null);
      loadTickets();
      onRefreshMetrics();
    } catch (err: any) {
      onNotify('error', 'Erro ao arquivar', err.message);
    }
  };

  const stats = useMemo(() => {
    const total = rows.length;
    const open = rows.filter((r) => ['Novo', 'Aberto', 'Atribuído', 'Reaberto'].includes(r.status)).length;
    const inProgress = rows.filter((r) => ['Em análise', 'Em progresso', 'Escalado'].includes(r.status)).length;
    const pending = rows.filter((r) => r.status.startsWith('Pendente')).length;
    const done = rows.filter((r) => ['Resolvido', 'Encerrado'].includes(r.status)).length;
    const breached = rows.filter(
      (r) => r.resolutionDueAt && new Date(r.resolutionDueAt).getTime() < Date.now() && !['Resolvido', 'Encerrado'].includes(r.status)
    ).length;
    return { total, open, inProgress, pending, done, breached };
  }, [rows]);

  const columns: DataColumn<TicketRow>[] = [
    {
      key: 'ticketNumber',
      label: 'Número',
      sortable: true,
      sortValue: (r) => r.ticketNumber,
      render: (r) => <span className="font-mono font-bold text-slate-900">{r.ticketNumber}</span>,
    },
    {
      key: 'title',
      label: 'Assunto & Categoria',
      sortable: true,
      sortValue: (r) => r.title,
      render: (r) => (
        <div className="max-w-xs">
          <p className="font-semibold text-slate-900 truncate">{r.title}</p>
          <p className="text-[11px] text-slate-500 truncate">
            {r.type} · {r.category} · {r.requesterName}
          </p>
        </div>
      ),
    },
    {
      key: 'priority',
      label: 'Prioridade',
      sortable: true,
      sortValue: (r) => r.priority,
      render: (r) => <StatusTag value={r.priority} />,
    },
    {
      key: 'status',
      label: 'Estado',
      sortable: true,
      sortValue: (r) => r.status,
      render: (r) => <StatusTag value={r.status} />,
    },
    {
      key: 'assigneeName',
      label: 'Técnico / Fila',
      render: (r) => (
        <div>
          <p className="text-xs font-medium text-slate-800">{r.assigneeName || 'Por atribuir'}</p>
          <p className="text-[11px] text-slate-500">{r.supportGroup}</p>
        </div>
      ),
    },
    {
      key: 'resolutionDueAt',
      label: 'Prazo SLA',
      sortable: true,
      sortValue: (r) => r.resolutionDueAt || '',
      render: (r) => {
        const overdue =
          r.resolutionDueAt &&
          new Date(r.resolutionDueAt).getTime() < Date.now() &&
          !['Resolvido', 'Encerrado'].includes(r.status);
        return (
          <span className={`font-mono text-xs ${overdue ? 'text-red-700 font-bold' : 'text-slate-600'}`}>
            {formatDateTimePt(r.resolutionDueAt)}
          </span>
        );
      },
    },
  ];

  const calculatedPriority = computeLocalPriority(impact, urgency);

  const openListExport = () => {
    onOpenExport({
      title: 'Relatório Operacional — Service Desk & Central de Atendimento',
      reference: `REL-SD-${new Date().toISOString().slice(0, 10)}`,
      issuedBy: user.fullName,
      summaryPairs: [
        { label: 'Total de Tickets', value: String(stats.total) },
        { label: 'Em Progresso', value: String(stats.inProgress) },
        { label: 'Concluídos', value: String(stats.done) },
        { label: 'SLA em Incumprimento', value: String(stats.breached) },
      ],
      columns: ['Número', 'Tipo', 'Título', 'Solicitante', 'Prioridade', 'Estado', 'Responsável', 'Prazo SLA'],
      rows: rows.map((r) => [
        r.ticketNumber,
        r.type,
        r.title,
        r.requesterName,
        r.priority,
        r.status,
        r.assigneeName || 'Por atribuir',
        formatDateTimePt(r.resolutionDueAt),
      ]),
    });
  };

  return (
    <ModuleFrame
      title="Service Desk / Central de Atendimento"
      description="Gestão centralizada de incidentes, pedidos de serviço, filas de atendimento, matriz automática de prioridade e ciclo de vida ITIL 4."
      alerts={[
        ...(stats.breached > 0
          ? [{ label: `${stats.breached} ticket(s) com SLA de resolução ultrapassado`, severity: 'critical' as const }]
          : []),
        ...(rows.filter((r) => r.priority === 'Crítica' && !['Resolvido', 'Encerrado'].includes(r.status)).length > 0
          ? [{ label: 'Existem tickets de prioridade Crítica em curso', severity: 'warning' as const }]
          : []),
      ]}
      kpis={[
        { label: 'Total de Registos', value: stats.total },
        { label: 'Em Aberto / Novos', value: stats.open, tone: 'indigo' },
        { label: 'Em Progresso', value: stats.inProgress, tone: 'indigo' },
        { label: 'Pendentes', value: stats.pending, tone: 'amber' },
        { label: 'Resolvidos / Encerrados', value: stats.done, tone: 'emerald' },
        { label: 'SLA Ultrapassado', value: stats.breached, tone: stats.breached > 0 ? 'red' : 'default' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      canCreate={canCreate}
      createLabel="Abrir Novo Ticket"
      onCreateClick={() => setTab('create')}
      onExportClick={openListExport}
    >
      {tab === 'overview' && (
        <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {['Service Desk N1', 'Suporte Especializado N2', 'Engenharia & Sistemas N3'].map((grp) => {
                const count = rows.filter(
                  (r) => r.supportGroup === grp && !['Resolvido', 'Encerrado'].includes(r.status)
                ).length;
                return (
                  <div key={grp} className="bg-white rounded-xl border border-slate-200 p-4">
                    <p className="text-xs text-slate-500">Fila de Atendimento</p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">{grp}</p>
                    <p className="text-2xl font-mono font-bold text-slate-900 mt-2 tabular-nums">
                      {count} <span className="text-xs font-normal text-slate-500">activos</span>
                    </p>
                  </div>
                );
              })}
            </div>
          <OverviewGrid>
            <ChartCard title="Tickets abertos por mês" subtitle="Últimos 6 meses" className="lg:col-span-2">
              <TrendChartBlock data={perMonth(rows, (r) => r.createdAt)} label="Tickets" />
            </ChartCard>
            <ChartCard title="Por estado" empty={!rows.length}>
              <DonutChartBlock data={countBy(rows, 'status')} />
            </ChartCard>
            <ChartCard title="Por prioridade" empty={!rows.length}>
              <BarChartBlock data={countBy(rows, 'priority')} semantic bars={[{ key: 'value', label: 'Tickets' }]} />
            </ChartCard>
            <ChartCard title="Incidente vs pedido" empty={!rows.length}>
              <DonutChartBlock data={countBy(rows, 'type')} semantic={false} />
            </ChartCard>
            <ChartCard title="Categorias mais frequentes">
              <RankList data={countBy(rows, 'category', 6)} />
            </ChartCard>
          </OverviewGrid>
        </div>
      )}

      {tab === 'records' && (
        <div className="space-y-4">
          <DataTable
            rows={rows}
            columns={columns}
            loading={loading}
            searchPlaceholder="Pesquisar por número (TKT-...), título, solicitante ou categoria..."
            searchFilter={(r, q) =>
              r.ticketNumber.toLowerCase().includes(q) ||
              r.title.toLowerCase().includes(q) ||
              r.requesterName.toLowerCase().includes(q) ||
              r.category.toLowerCase().includes(q)
            }
            filterOptions={{
              label: 'Estado',
              values: TICKET_STATES,
              getValue: (r) => r.status,
            }}
            onRowClick={(r) => openDossier(r.id)}
            emptyActionLabel={canCreate ? 'Abrir Primeiro Ticket' : undefined}
            onEmptyAction={() => setTab('create')}
          />
        </div>
      )}

      {tab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateTicket}
            className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">Abertura de Ticket Service Desk</h2>
              <button
                type="button"
                onClick={handleAiTriage}
                disabled={aiTriaging}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold transition-colors disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{aiTriaging ? 'A classificar...' : 'Assistente IA: Classificar & Sugerir'}</span>
              </button>
            </div>

            {aiRecommendation && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                <p className="font-bold">Recomendação IA (Triagem Consultiva):</p>
                <p>{aiRecommendation.rationale}</p>
                {aiRecommendation.possibleDuplicateTicketNumber && (
                  <p className="font-semibold text-red-800">
                    Possível duplicado detectado: {aiRecommendation.possibleDuplicateTicketNumber}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Registo</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  <option value="Incidente">Incidente</option>
                  <option value="Pedido de Serviço">Pedido de Serviço</option>
                  <option value="Dúvida">Dúvida / Orientação</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Departamento</label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  {lookups.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Título / Assunto *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Falha de autenticação VPN na Agência Benguela"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição Detalhada *</label>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descreva os sintomas, utilizadores afectados, mensagens de erro e impacto operacional..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Categoria</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subcategoria</label>
                <input
                  type="text"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Técnico Responsável</label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  <option value="">Atribuição automática à fila</option>
                  {lookups.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Serviço Afectado</label>
                <select
                  value={serviceId}
                  onChange={(e) => setServiceId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  <option value="">Seleccionar serviço...</option>
                  {lookups.services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Activo Associado</label>
                <select
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                >
                  <option value="">Nenhum activo específico</option>
                  {lookups.assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.assetTag} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Automatic Impact x Urgency Matrix */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Impacto</label>
                <select
                  value={impact}
                  onChange={(e) => setImpact(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="Alto">Alto (Unidade / Crítico)</option>
                  <option value="Médio">Médio (Equipa)</option>
                  <option value="Baixo">Baixo (Individual)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Urgência</label>
                <select
                  value={urgency}
                  onChange={(e) => setUrgency(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="Alta">Alta (Imediata)</option>
                  <option value="Média">Média (Normal)</option>
                  <option value="Baixa">Baixa (Planeável)</option>
                </select>
              </div>
              <div>
                <p className="text-[11px] text-slate-500 mb-1">Prioridade Calculada (Matriz ITIL)</p>
                <StatusTag value={calculatedPriority} />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTab('records')}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
              >
                Registar Ticket
              </button>
            </div>
          </form>

          {/* Auto KB Suggestions Sidebar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
              <BookOpen className="w-4 h-4 text-amber-600" />
              <span>Sugestões da Base de Conhecimento</span>
            </div>
            <p className="text-xs text-slate-500">
              Artigos sugeridos automaticamente com base na categoria e assunto do ticket:
            </p>
            {kbMatches.length === 0 ? (
              <p className="text-xs text-slate-400 italic">
                Sem artigos correspondentes até ao momento.
              </p>
            ) : (
              <div className="space-y-3">
                {kbMatches.map((kb) => (
                  <div key={kb.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] font-mono text-amber-700 font-bold">{kb.articleCode}</p>
                    <p className="text-xs font-semibold text-slate-900 mt-0.5">{kb.title}</p>
                    <p className="text-[11px] text-slate-600 mt-1">{kb.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'approvals' && (
        <DataTable
          rows={rows.filter((r) => r.type === 'Pedido de Serviço' || r.status === 'Escalado')}
          columns={columns}
          searchFilter={(r, q) => r.ticketNumber.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)}
          onRowClick={(r) => openDossier(r.id)}
          emptyTitle="Sem aprovações pendentes no Service Desk"
        />
      )}

      {tab === 'history' && (
        <DataTable
          rows={rows.filter((r) => ['Resolvido', 'Encerrado'].includes(r.status))}
          columns={columns}
          searchFilter={(r, q) => r.ticketNumber.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)}
          onRowClick={(r) => openDossier(r.id)}
          emptyTitle="Sem tickets resolvidos ou encerrados"
        />
      )}

      {(tab === 'reports' || tab === 'settings') && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">
            {tab === 'reports'
              ? 'Relatórios Operacionais do Service Desk'
              : 'Matriz de Prioridade & Regras de Atendimento'}
          </h3>
          <p className="text-xs text-slate-600">
            {tab === 'reports'
              ? 'Exporte a ficha consolidada de todos os tickets em formato PDF certificado (SHA-256 + QR), Excel ou CSV.'
              : 'A prioridade é calculada automaticamente pela combinação de Impacto × Urgência segundo o padrão ITIL 4.'}
          </p>
          {tab === 'reports' ? (
            <button
              type="button"
              onClick={openListExport}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
            >
              Abrir Pré-Visualização de Relatório
            </button>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full max-w-lg text-xs border border-slate-200">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="p-2.5">Impacto \ Urgência</th>
                    <th className="p-2.5">Alta</th>
                    <th className="p-2.5">Média</th>
                    <th className="p-2.5">Baixa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-center">
                  <tr>
                    <td className="p-2.5 font-semibold bg-slate-50">Alto</td>
                    <td className="p-2.5 text-red-700 font-bold">Crítica</td>
                    <td className="p-2.5 text-amber-700 font-bold">Alta</td>
                    <td className="p-2.5 text-slate-700">Média</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-semibold bg-slate-50">Médio</td>
                    <td className="p-2.5 text-amber-700 font-bold">Alta</td>
                    <td className="p-2.5 text-slate-700">Média</td>
                    <td className="p-2.5 text-slate-700">Média</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-semibold bg-slate-50">Baixo</td>
                    <td className="p-2.5 text-slate-700">Média</td>
                    <td className="p-2.5 text-slate-700">Média</td>
                    <td className="p-2.5 text-emerald-700">Baixa</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 360° Ticket Dossier Modal */}
      {(selectedDossier || dossierLoading) && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSelectedDossier(null)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-5xl w-full h-dvh max-h-dvh flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            {dossierLoading || !selectedDossier ? (
              <div className="p-10 text-center text-sm text-slate-600">
                A carregar Dossiê 360º...
              </div>
            ) : (
              <>
                <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        {selectedDossier.ticket.ticketNumber}
                      </span>
                      <StatusTag value={selectedDossier.ticket.priority} />
                      <StatusTag value={selectedDossier.ticket.status} />
                    </div>
                    <h3 className="text-base font-bold truncate mt-1">
                      {selectedDossier.ticket.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenExport({
                          title: `Ficha Individual de Ticket — ${selectedDossier.ticket.ticketNumber}`,
                          reference: selectedDossier.ticket.ticketNumber,
                          issuedBy: user.fullName,
                          summaryPairs: [
                            { label: 'Solicitante', value: selectedDossier.ticket.requesterName },
                            { label: 'Prioridade', value: selectedDossier.ticket.priority },
                            { label: 'Estado', value: selectedDossier.ticket.status },
                            { label: 'Responsável', value: selectedDossier.ticket.assigneeName || 'Por atribuir' },
                            { label: 'Prazo SLA', value: formatDateTimePt(selectedDossier.ticket.resolutionDueAt) },
                            { label: 'Causa Raiz', value: selectedDossier.ticket.rootCause || 'Em apuramento' },
                          ],
                          columns: ['Data/Hora', 'Interveniente', 'Campo / Tipo', 'Detalhe'],
                          rows: [
                            ...selectedDossier.history.map((h) => [
                              formatDateTimePt(h.createdAt),
                              h.actorName,
                              h.field,
                              `${h.oldValue} → ${h.newValue}`,
                            ]),
                            ...selectedDossier.comments.map((c) => [
                              formatDateTimePt(c.createdAt),
                              c.authorName,
                              c.isInternal ? 'Nota Interna' : 'Comunicação',
                              c.body,
                            ]),
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold"
                    >
                      <FileText className="w-3.5 h-3.5 text-amber-400" />
                      <span>Ficha PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedDossier(null)}
                      className="p-1.5 rounded-lg text-slate-300 hover:text-white"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1">
                  {/* Left 2 Columns: Description, Resolution, Comments, Timeline */}
                  <div className="lg:col-span-2 space-y-5">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                      <p className="text-xs font-bold text-slate-700 mb-1">Descrição da Solicitação</p>
                      <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">
                        {selectedDossier.ticket.description}
                      </p>
                    </div>

                    {/* Resolution / Reopen Panel */}
                    {canEdit && (
                      <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                        <p className="text-xs font-bold text-slate-900">
                          Registo de Causa & Solução / Acções de Ciclo de Vida
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <input
                            type="text"
                            value={resolutionCause}
                            onChange={(e) => setResolutionCause(e.target.value)}
                            placeholder="Causa identificada..."
                            className="px-3 py-2 rounded-lg border border-slate-200 text-xs"
                          />
                          <input
                            type="text"
                            value={resolutionSolution}
                            onChange={(e) => setResolutionSolution(e.target.value)}
                            placeholder="Solução aplicada..."
                            className="px-3 py-2 rounded-lg border border-slate-200 text-xs"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateTicket(
                                {
                                  status: 'Resolvido',
                                  rootCause: resolutionCause,
                                  resolutionSummary: resolutionSolution,
                                },
                                'Ticket marcado como Resolvido'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Resolver Ticket</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateTicket(
                                {
                                  status: 'Encerrado',
                                  rootCause: resolutionCause,
                                  resolutionSummary: resolutionSolution,
                                  satisfactionScore: csatScore,
                                },
                                'Ticket encerrado com sucesso'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>Encerrar (CSAT {csatScore}/5)</span>
                          </button>

                          <select
                            value={csatScore}
                            onChange={(e) => setCsatScore(Number(e.target.value))}
                            className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                          >
                            {[5, 4, 3, 2, 1].map((n) => (
                              <option key={n} value={n}>
                                Satisfação: {n} ★
                              </option>
                            ))}
                          </select>

                          {['Resolvido', 'Encerrado'].includes(selectedDossier.ticket.status) && (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateTicket({ status: 'Reaberto' }, 'Ticket reaberto')
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reabrir</span>
                            </button>
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() =>
                                handleArchiveTicket(
                                  selectedDossier.ticket.id,
                                  selectedDossier.ticket.ticketNumber
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold ml-auto"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              <span>Arquivar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Comments & Attachments */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <MessageSquare className="w-4 h-4 text-amber-600" />
                        <span>Interacções & Notas ({selectedDossier.comments.length})</span>
                      </div>

                      {canEdit && (
                        <form onSubmit={handleAddComment} className="space-y-2">
                          <textarea
                            rows={2}
                            value={commentBody}
                            onChange={(e) => setCommentBody(e.target.value)}
                            placeholder="Escrever comentário ao solicitante ou nota técnica interna..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={commentInternal}
                                  onChange={(e) => setCommentInternal(e.target.checked)}
                                />
                                <span>Nota interna (apenas TI)</span>
                              </label>
                              <div className="inline-flex items-center gap-1">
                                <Paperclip className="w-3.5 h-3.5 text-slate-400" />
                                <input
                                  type="text"
                                  value={attachmentName}
                                  onChange={(e) => setAttachmentName(e.target.value)}
                                  placeholder="Anexo (ex: log_erro.txt)"
                                  className="px-2 py-1 rounded border border-slate-200 text-[11px]"
                                />
                              </div>
                            </div>
                            <button
                              type="submit"
                              className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                            >
                              Publicar
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="space-y-2">
                        {selectedDossier.comments.map((c) => (
                          <div
                            key={c.id}
                            className={`p-3 rounded-xl border text-xs ${
                              c.isInternal
                                ? 'bg-amber-50/60 border-amber-200'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span className="font-bold text-slate-900">
                                {c.authorName} {c.isInternal && '· Nota Interna'}
                              </span>
                              <span className="font-mono">{formatDateTimePt(c.createdAt)}</span>
                            </div>
                            <p className="mt-1 text-slate-800">{c.body}</p>
                            {c.attachmentName && (
                              <p className="mt-1.5 text-[11px] font-mono text-indigo-700">
                                📎 {c.attachmentName} ({c.attachmentSize})
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* History */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                        <Clock className="w-4 h-4 text-slate-500" />
                        <span>Cronologia de Auditoria</span>
                      </div>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                        {selectedDossier.history.map((h) => (
                          <div key={h.id} className="p-2.5 text-xs flex items-center justify-between gap-2">
                            <span>
                              <strong>{h.actorName}</strong> alterou <strong>{h.field}</strong>:{' '}
                              <span className="text-slate-500">{h.oldValue || '—'}</span> →{' '}
                              <span className="text-slate-900 font-semibold">{h.newValue}</span>
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {formatDateTimePt(h.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Documents, Routing, SLA, KB Suggestions */}
                  <div className="space-y-4">
                    <LinkedRecordsPanel
                      dossier={selectedDossier}
                      user={user}
                      onNotify={onNotify}
                      onChanged={async () => {
                        await openDossier(selectedDossier.ticket.id);
                        loadTickets();
                      }}
                      onNavigate={onNavigate}
                    />
                    <RecordDocuments entityType="ticket" record={selectedDossier.ticket} user={user} onNotify={onNotify} />
                    <div className="p-4 rounded-xl border border-slate-200 space-y-3 text-xs">
                      <p className="font-bold text-slate-900">Gestão & Encaminhamento</p>

                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Alterar Estado</label>
                        <select
                          disabled={!canEdit}
                          value={selectedDossier.ticket.status}
                          onChange={(e) =>
                            handleUpdateTicket({ status: e.target.value }, `Estado alterado para ${e.target.value}`)
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                        >
                          {TICKET_STATES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          <UserPlus className="w-3 h-3 inline mr-1" />
                          Técnico Responsável
                        </label>
                        <select
                          disabled={!canEdit}
                          value={selectedDossier.ticket.assigneeId || ''}
                          onChange={(e) => {
                            const u = lookups.users.find((x) => String(x.id) === e.target.value);
                            handleUpdateTicket(
                              {
                                assigneeId: u ? u.id : null,
                                assigneeName: u ? u.fullName : '',
                                status: u && selectedDossier.ticket.status === 'Novo' ? 'Atribuído' : selectedDossier.ticket.status,
                              },
                              u ? `Atribuído a ${u.fullName}` : 'Atribuição removida'
                            );
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                        >
                          <option value="">Por atribuir</option>
                          {lookups.users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Grupo de Suporte</label>
                        <select
                          disabled={!canEdit}
                          value={selectedDossier.ticket.supportGroup}
                          onChange={(e) =>
                            handleUpdateTicket({ supportGroup: e.target.value }, `Encaminhado para ${e.target.value}`)
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50"
                        >
                          {lookups.teams.map((tm) => (
                            <option key={tm.id} value={tm.name}>
                              {tm.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                        <p>
                          <strong>Solicitante:</strong> {selectedDossier.ticket.requesterName}
                        </p>
                        <p>
                          <strong>Abertura:</strong> {formatDateTimePt(selectedDossier.ticket.createdAt)}
                        </p>
                        <p>
                          <strong>Prazo Resposta:</strong> {formatDateTimePt(selectedDossier.ticket.responseDueAt)}
                        </p>
                        <p>
                          <strong>Prazo Resolução:</strong> {formatDateTimePt(selectedDossier.ticket.resolutionDueAt)}
                        </p>
                      </div>
                    </div>

                    {selectedDossier.suggestedArticles.length > 0 && (
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <p className="text-xs font-bold text-slate-900">Artigos Recomendados (KB)</p>
                        {selectedDossier.suggestedArticles.map((kb) => (
                          <div key={kb.id} className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs">
                            <p className="font-mono text-[10px] text-amber-700 font-bold">{kb.articleCode}</p>
                            <p className="font-semibold text-slate-900">{kb.title}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};

/** Incident / service request linked to this ticket, and the actions to create them. */
const LinkedRecordsPanel: React.FC<{
  dossier: TicketDossierData;
  user: AuthUser;
  onNotify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
  onChanged: () => void;
  onNavigate?: (mod: any, ref?: string) => void;
}> = ({ dossier, user, onNotify, onChanged, onNavigate }) => {
  const [busy, setBusy] = useState(false);
  const t = dossier.ticket;
  const linked = dossier.linked || { incident: null, serviceRequest: null };
  const closed = ['Resolvido', 'Encerrado', 'Cancelado'].includes(t.status);
  const canEscalate = can(user, 'service-desk', 'edit') && can(user, 'incident-management', 'create');
  const canConvert = can(user, 'service-desk', 'edit') && can(user, 'service-requests', 'create');

  const run = async (path: string, body: Record<string, unknown>, ok: (r: any) => string) => {
    setBusy(true);
    try {
      const r = await apiFetch<any>(`/api/tickets/${t.id}/${path}`, { method: 'POST', body: JSON.stringify(body) });
      onNotify('success', ok(r));
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Não foi possível concluir', e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-xl border border-slate-200 space-y-2.5 text-xs">
      <p className="font-bold text-slate-900">Registos ligados</p>
      {linked.incident ? (
        <button
          type="button"
          onClick={() => onNavigate?.('incident-management', linked.incident!.code)}
          className="w-full text-left p-2.5 rounded-lg bg-red-50 border border-red-200 hover:bg-red-100"
        >
          <span className="block font-mono font-bold text-red-900">{linked.incident.code}{linked.incident.isMajor ? ' · Major Incident' : ''}</span>
          <span className="block text-[11px] text-red-800">Severidade {linked.incident.severity} · {linked.incident.status} · abrir</span>
        </button>
      ) : null}
      {linked.serviceRequest ? (
        <button
          type="button"
          onClick={() => onNavigate?.('service-requests', linked.serviceRequest!.code)}
          className="w-full text-left p-2.5 rounded-lg bg-sky-50 border border-sky-200 hover:bg-sky-100"
        >
          <span className="block font-mono font-bold text-sky-900">{linked.serviceRequest.code}</span>
          <span className="block text-[11px] text-sky-800">
            Aprovação {linked.serviceRequest.approvalStatus} · {linked.serviceRequest.fulfillmentStatus} · abrir
          </span>
        </button>
      ) : null}
      {!linked.incident && !linked.serviceRequest && <p className="text-[11px] text-slate-500">Sem incidente nem pedido de serviço ligado.</p>}
      {!closed && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {!linked.incident && canEscalate && (
            <>
              <button type="button" disabled={busy} onClick={() => run('escalate-incident', {}, (r) => `Escalado para ${r.incidentCode}`)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold hover:bg-slate-50 disabled:opacity-50">
                Escalar para incidente
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => window.confirm('Abrir Major Incident com sala de coordenação (War Room)?') && run('escalate-incident', { isMajor: true, severity: 'Crítica' }, (r) => `Major Incident ${r.incidentCode} aberto`)}
                className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white font-semibold disabled:opacity-50"
              >
                Major Incident
              </button>
            </>
          )}
          {!linked.serviceRequest && canConvert && (
            <button type="button" disabled={busy} onClick={() => run('convert-request', {}, (r) => `Pedido ${r.requestCode} criado`)} className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold hover:bg-slate-50 disabled:opacity-50">
              Converter em pedido de serviço
            </button>
          )}
        </div>
      )}
    </div>
  );
};
