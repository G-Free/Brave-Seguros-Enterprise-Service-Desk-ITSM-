/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, FileDown, Users } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { can } from '../lib/permissions';
import { buildPolicyPdf, downloadPolicyPdf } from '../lib/policyPdf';
import { DocumentViewer, ViewerSource } from '../components/DocumentViewer';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { PolicyContent } from '../components/PolicyContent';
import { RecordDocuments } from '../components/RecordDocuments';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, ReportsPanel, countBy } from '../components/Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
type Sections = { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };

export const DOC_TYPES = ['Política', 'Memorando', 'Norma', 'Procedimento', 'Circular', 'Regulamento'];
const STATUSES = ['Rascunho', 'Em revisão', 'Aprovado', 'Publicado', 'Obsoleto'];
const AUDIENCES = ['Todos', 'Área de TI', 'Departamento'];

const TEMPLATES: Record<string, string> = {
  Política: '# 1. Objectivo\n\n# 2. Âmbito\n\n# 3. Definições\n\n# 4. Princípios e regras\n- \n\n# 5. Responsabilidades\n\n# 6. Incumprimento\n\n# 7. Revisão\nEsta política é revista anualmente.',
  Memorando: '# Assunto\n\n# Enquadramento\n\n# Determinação\n\n# Entrada em vigor\n',
  Norma: '# 1. Objectivo\n\n# 2. Âmbito de aplicação\n\n# 3. Requisitos\n- \n\n# 4. Verificação e conformidade\n',
  Procedimento: '# 1. Objectivo\n\n# 2. Âmbito\n\n# 3. Responsáveis\n\n# 4. Passos\n- Passo 1\n- Passo 2\n\n# 5. Registos e evidências\n',
  Circular: '# Assunto\n\n# Comunicação\n\n# Destinatários\n',
  Regulamento: '# Capítulo I — Disposições gerais\n\n# Capítulo II — Regras\n\n# Capítulo III — Disposições finais\n',
};

const emptyForm = (type = 'Política') => ({
  docType: type,
  title: '',
  summary: '',
  content: TEMPLATES[type],
  framework: 'ISO/IEC 27001',
  audience: 'Todos',
  departmentId: '',
  requiresAck: true,
  effectiveDate: '',
  reviewDate: `${new Date().getFullYear() + 1}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`,
  linkedRiskIds: [] as number[],
});

export const PoliciesSection: React.FC<{
  user: AuthUser;
  lookups?: LookupsData;
  risks: any[];
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
  sections: Sections;
}> = ({ user, lookups, risks, onNotify, onOpenExport, sections }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [form, setForm] = useState(emptyForm());
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const canCreate = can(user, 'risk-compliance', 'create');

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch<any[]>('/api/policies'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar normativos', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const today = new Date().toISOString().slice(0, 10);
  const published = rows.filter((r) => r.publishedVersion);
  const inForce = published.filter((r) => r.status !== 'Obsoleto');
  const inWorkflow = rows.filter((r) => ['Rascunho', 'Em revisão', 'Aprovado'].includes(r.status));
  const reviewOverdue = inForce.filter((r) => r.reviewDate && r.reviewDate < today);
  const ackTotal = inForce.filter((r) => r.requiresAck).reduce((s, r) => s + r.audienceCount, 0);
  const ackDone = inForce.filter((r) => r.requiresAck).reduce((s, r) => s + r.ackCount, 0);

  const charts = useMemo(
    () => ({
      byType: countBy(rows, 'docType'),
      byStatus: countBy(rows, 'status'),
      ackByDoc: inForce
        .filter((r) => r.requiresAck && r.audienceCount)
        .slice(0, 8)
        .map((r) => ({ name: r.code, Confirmadas: r.ackCount, Pendentes: Math.max(0, r.audienceCount - r.ackCount) })),
      reviews: (() => {
        const now = new Date();
        return Array.from({ length: 12 }, (_, i) => {
          const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          return { name: d.toLocaleDateString('pt-PT', { month: 'short' }).replace('.', ''), value: inForce.filter((r) => String(r.reviewDate).startsWith(key)).length };
        });
      })(),
    }),
    [rows]
  );

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<any>('/api/policies', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Documento criado em rascunho', `${created.code}. Reveja e submeta para aprovação.`);
      setForm(emptyForm());
      setTab('records');
      await load();
      setSelectedId(created.id);
    } catch (err: any) {
      onNotify('error', 'Erro ao criar documento', err.message);
    }
  };

  const buildExport = (): DocumentExportPayload => ({
    title: 'Registo de Políticas & Normativos',
    reference: `REL-NORM-${today}`,
    issuedBy: user.fullName,
    summaryPairs: [
      { label: 'Documentos em vigor', value: String(inForce.length) },
      { label: 'Em elaboração / aprovação', value: String(inWorkflow.length) },
      { label: 'Revisão vencida', value: String(reviewOverdue.length) },
      { label: 'Confirmações de leitura', value: ackTotal ? `${ackDone}/${ackTotal} (${Math.round((ackDone / ackTotal) * 100)}%)` : '—' },
    ],
    columns: ['Código', 'Tipo', 'Título', 'Versão', 'Estado', 'Em vigor', 'Revisão', 'Leituras'],
    rows: rows.map((r) => [
      r.code,
      r.docType,
      r.title,
      r.publishedVersion ? `v${r.publishedVersion}${r.version !== r.publishedVersion ? ` (v${r.version} em curso)` : ''}` : `v${r.version}`,
      r.status,
      r.effectiveDate || '—',
      r.reviewDate || '—',
      r.requiresAck ? `${r.ackCount}/${r.audienceCount}` : 'Informativo',
    ]),
  });

  return (
    <ModuleFrame
      title="IT Risk & Compliance"
      description="Políticas, memorandos, normas, procedimentos e circulares: redacção, aprovação, publicação, versões, revisão periódica e confirmação de leitura."
      sections={sections}
      alerts={[
        ...(reviewOverdue.length ? [{ label: `${reviewOverdue.length} documento(s) em vigor com a revisão vencida`, severity: 'warning' as const }] : []),
        ...(rows.filter((r) => r.status === 'Em revisão').length
          ? [{ label: `${rows.filter((r) => r.status === 'Em revisão').length} documento(s) a aguardar aprovação`, severity: 'warning' as const }]
          : []),
      ]}
      kpis={[
        { label: 'Em vigor', value: inForce.length, tone: 'emerald' },
        { label: 'Em elaboração', value: rows.filter((r) => r.status === 'Rascunho').length },
        { label: 'A aguardar aprovação', value: rows.filter((r) => r.status === 'Em revisão').length, tone: 'amber' },
        { label: 'Revisão vencida', value: reviewOverdue.length, tone: reviewOverdue.length ? 'red' : 'default' },
        { label: 'Leituras confirmadas', value: ackTotal ? `${Math.round((ackDone / ackTotal) * 100)}%` : '—', tone: 'indigo' },
        { label: 'Total de documentos', value: rows.length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={canCreate ? ['overview', 'records', 'create', 'reports'] : ['overview', 'records', 'reports']}
      canCreate={canCreate}
      createLabel="Novo Documento"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Documentos por tipo" empty={!rows.length}>
            <DonutChartBlock data={charts.byType} semantic={false} />
          </ChartCard>
          <ChartCard title="Documentos por estado" empty={!rows.length}>
            <BarChartBlock data={charts.byStatus} semantic bars={[{ key: 'value', label: 'Documentos' }]} />
          </ChartCard>
          <ChartCard title="A aguardar a sua acção">
            <ul className="space-y-2 text-xs">
              {inWorkflow.slice(0, 6).map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setSelectedId(r.id)} className="w-full text-left p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100 flex justify-between gap-2">
                    <span>
                      <span className="block font-semibold text-slate-900">{r.title}</span>
                      <span className="block text-[11px] text-slate-500">{r.docType} {r.code} · v{r.version}</span>
                    </span>
                    <StatusTag value={r.status} />
                  </button>
                </li>
              ))}
              {inWorkflow.length === 0 && <li className="text-slate-400">Nenhum documento em elaboração.</li>}
            </ul>
          </ChartCard>
          <ChartCard title="Confirmação de leitura por documento" subtitle="Documentos em vigor que exigem leitura" className="lg:col-span-2" empty={!charts.ackByDoc.length}>
            <BarChartBlock
              horizontal
              data={charts.ackByDoc}
              bars={[
                { key: 'Confirmadas', label: 'Confirmadas', color: '#10b981' },
                { key: 'Pendentes', label: 'Pendentes', color: '#f59e0b' },
              ]}
            />
          </ChartCard>
          <ChartCard title="Revisões nos próximos 12 meses">
            <BarChartBlock data={charts.reviews} bars={[{ key: 'value', label: 'Revisões', color: '#6366f1' }]} />
          </ChartCard>
        </OverviewGrid>
      )}

      {tab === 'reports' && (
        <ReportsPanel
          title="Registo de políticas e normativos"
          description="Lista de documentos com tipo, versão em vigor, estado, datas de vigência e revisão e taxa de confirmação de leitura."
          highlights={[
            { label: 'Em vigor', value: inForce.length },
            { label: 'Em elaboração', value: inWorkflow.length },
            { label: 'Revisão vencida', value: reviewOverdue.length },
            { label: 'Leituras', value: ackTotal ? `${ackDone}/${ackTotal}` : '—' },
          ]}
          onPreview={() => onOpenExport(buildExport())}
        />
      )}

      {tab === 'create' && (
        <form onSubmit={create} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-4xl space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Novo documento normativo</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Fica em rascunho. Depois de submetido, é aprovado por outra pessoa com permissão de aprovação e só então publicado aos destinatários.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label>
              <span className={labelCls}>Tipo</span>
              <select
                value={form.docType}
                onChange={(e) => {
                  const t = e.target.value;
                  const untouched = form.content === TEMPLATES[form.docType];
                  setForm({ ...form, docType: t, content: untouched ? TEMPLATES[t] : form.content });
                }}
                className={inputCls}
              >
                {DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            {form.docType === 'Procedimento' && (
              <p className="sm:col-span-3 text-[11px] text-indigo-700 bg-indigo-50 rounded-lg px-3 py-2 order-last">
                Aqui ficam os procedimentos que exigem aprovação e confirmação de leitura. Guias técnicos e passo-a-passo de resolução vão para a Base de Conhecimento.
              </p>
            )}
            <label className="sm:col-span-2">
              <span className={labelCls}>Título *</span>
              <input required minLength={3} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} placeholder="Ex.: Política de Segurança da Informação" />
            </label>
          </div>
          <label className="block">
            <span className={labelCls}>Resumo</span>
            <input value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} className={inputCls} />
          </label>
          <label className="block">
            <span className={labelCls}>Conteúdo (use "# " para títulos e "- " para pontos)</span>
            <textarea rows={16} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className={`${inputCls} font-mono leading-relaxed`} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label>
              <span className={labelCls}>Destinatários</span>
              <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} className={inputCls}>
                {AUDIENCES.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
            {form.audience === 'Departamento' && (
              <label>
                <span className={labelCls}>Departamento *</span>
                <select required value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                  <option value="">— Seleccione —</option>
                  {(lookups?.departments || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            )}
            <label>
              <span className={labelCls}>Enquadramento</span>
              <input value={form.framework} onChange={(e) => setForm({ ...form, framework: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Em vigor a partir de</span>
              <input type="date" value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Próxima revisão</span>
              <input type="date" value={form.reviewDate} onChange={(e) => setForm({ ...form, reviewDate: e.target.value })} className={inputCls} />
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 mt-5">
              <input type="checkbox" checked={form.requiresAck} onChange={(e) => setForm({ ...form, requiresAck: e.target.checked })} />
              Exigir confirmação de leitura
            </label>
          </div>
          {risks.length > 0 && (
            <fieldset>
              <legend className={labelCls}>Riscos que este documento trata</legend>
              <div className="flex flex-wrap gap-1.5">
                {risks.map((r) => {
                  const on = form.linkedRiskIds.includes(r.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setForm({ ...form, linkedRiskIds: on ? form.linkedRiskIds.filter((x) => x !== r.id) : [...form.linkedRiskIds, r.id] })}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-700'}`}
                    >
                      {r.riskCode} · {r.title.slice(0, 40)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar rascunho</button>
        </form>
      )}

      {tab === 'records' && (
        <DataTable
          rows={rows}
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (r) => <span className="font-mono font-bold">{r.code}</span> },
            {
              key: 'title',
              label: 'Documento',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-[11px] text-slate-500">{r.docType} · {r.audience}{r.framework ? ` · ${r.framework}` : ''}</p>
                </div>
              ),
            },
            {
              key: 'ver',
              label: 'Versão',
              render: (r) => (
                <span className="font-mono text-[11px]">
                  {r.publishedVersion ? `v${r.publishedVersion} em vigor` : `v${r.version}`}
                  {r.publishedVersion && r.version !== r.publishedVersion && <span className="block text-amber-700">v{r.version} em elaboração</span>}
                </span>
              ),
            },
            {
              key: 'review',
              label: 'Revisão',
              sortValue: (r) => r.reviewDate || '',
              render: (r) => <span className={`font-mono text-[11px] ${r.reviewDate && r.reviewDate < today && r.publishedVersion ? 'text-red-600 font-bold' : ''}`}>{r.reviewDate || '—'}</span>,
            },
            {
              key: 'ack',
              label: 'Leituras',
              align: 'right',
              render: (r) => (r.requiresAck ? (r.publishedVersion ? `${r.ackCount}/${r.audienceCount}` : '—') : <span className="text-[11px] text-slate-500">Informativo</span>),
            },
            { key: 'st', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
          ]}
          searchFilter={(r, q) => r.title.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.docType.toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: STATUSES, getValue: (r) => r.status }}
          onRowClick={(r) => setSelectedId(r.id)}
          emptyActionLabel={canCreate ? 'Criar documento' : undefined}
          onEmptyAction={canCreate ? () => setTab('create') : undefined}
        />
      )}

      {selectedId && (
        <PolicyDetail id={selectedId} user={user} lookups={lookups} risks={risks} onNotify={onNotify} onClose={() => setSelectedId(null)} onChanged={load} />
      )}
    </ModuleFrame>
  );
};

const ACTIONS: Record<string, Array<{ action: string; label: string; op: string; tone: 'primary' | 'ok' | 'warn' | 'danger'; needsNote?: boolean }>> = {
  Rascunho: [
    { action: 'submit', label: 'Submeter para aprovação', op: 'edit', tone: 'primary' },
    { action: 'obsolete', label: 'Arquivar', op: 'approve', tone: 'danger' },
  ],
  'Em revisão': [
    { action: 'approve', label: 'Aprovar', op: 'approve', tone: 'ok' },
    { action: 'return', label: 'Devolver para correcção', op: 'approve', tone: 'warn', needsNote: true },
  ],
  Aprovado: [
    { action: 'publish', label: 'Publicar aos destinatários', op: 'approve', tone: 'primary' },
    { action: 'return', label: 'Devolver', op: 'approve', tone: 'warn', needsNote: true },
  ],
  Publicado: [
    { action: 'new-version', label: 'Criar nova versão', op: 'edit', tone: 'primary', needsNote: true },
    { action: 'obsolete', label: 'Revogar (obsoleto)', op: 'approve', tone: 'danger', needsNote: true },
  ],
  Obsoleto: [],
};

const toneCls = {
  primary: 'bg-slate-900 text-white',
  ok: 'bg-emerald-700 text-white',
  warn: 'bg-amber-100 text-amber-900 border border-amber-300',
  danger: 'bg-red-50 text-red-800 border border-red-200',
};

const PolicyDetail: React.FC<{
  id: number;
  user: AuthUser;
  lookups?: LookupsData;
  risks: any[];
  onNotify: NotifyFn;
  onClose: () => void;
  onChanged: () => void;
}> = ({ id, user, lookups, risks, onNotify, onClose, onChanged }) => {
  const [data, setData] = useState<any | null>(null);
  const [view, setView] = useState<'doc' | 'readers' | 'versions'>('doc');
  const [pdfView, setPdfView] = useState<ViewerSource | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<any>(null);
  const [readerFilter, setReaderFilter] = useState<'all' | 'pending' | 'done'>('all');

  const load = async () => {
    try {
      const res = await apiFetch<any>(`/api/policies/${id}`);
      setData(res);
      const d = res.document;
      setDraft({
        title: d.title,
        summary: d.summary,
        content: d.content,
        framework: d.framework,
        audience: d.audience,
        departmentId: d.departmentId ? String(d.departmentId) : '',
        requiresAck: d.requiresAck,
        effectiveDate: d.effectiveDate,
        reviewDate: d.reviewDate,
        changeNote: d.changeNote,
      });
    } catch (e: any) {
      onNotify('error', 'Erro ao abrir documento', e.message);
      onClose();
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const doc = data?.document;
  const textEditable = doc && ['Rascunho', 'Em revisão'].includes(doc.status) && can(user, 'risk-compliance', 'edit');

  const save = async () => {
    try {
      const body: Record<string, unknown> = { ...draft };
      if (!textEditable) {
        delete body.title;
        delete body.content;
      }
      await apiFetch(`/api/policies/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      onNotify('success', 'Documento guardado');
      setEditing(false);
      await load();
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Erro ao guardar', e.message);
    }
  };

  const run = async (a: { action: string; label: string; needsNote?: boolean }) => {
    let note = '';
    if (a.needsNote) {
      const v = window.prompt(a.action === 'new-version' ? 'O que muda nesta nova versão?' : `Motivo (${a.label.toLowerCase()}):`);
      if (v === null) return;
      note = v.trim();
      if (!note) return onNotify('error', 'Indique o motivo para continuar.');
    }
    try {
      if (editing) await save();
      await apiFetch(`/api/policies/${id}/${a.action}`, { method: 'POST', body: JSON.stringify(note ? { note } : {}) });
      onNotify('success', `${doc.code}: ${a.label.toLowerCase()}`);
      await load();
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Não foi possível concluir', e.message);
    }
  };

  const readers = data?.readers || [];
  const pending = readers.filter((r: any) => !r.acknowledgedAt);
  const visibleReaders = readerFilter === 'pending' ? pending : readerFilter === 'done' ? readers.filter((r: any) => r.acknowledgedAt) : readers;
  const actions = doc ? (ACTIONS[doc.status] || []).filter((a) => can(user, 'risk-compliance', a.op)) : [];
  const linked = doc ? risks.filter((r) => (doc.linkedRiskIds || []).includes(r.id)) : [];

  return (
    <SideDrawer
      open
      onClose={onClose}
      width="xl"
      eyebrow={doc ? `${doc.docType} ${doc.code} · versão ${doc.version}` : 'A carregar…'}
      title={doc?.title || 'Documento'}
      subtitle={doc && (
        <span className="flex flex-wrap items-center gap-2">
          <StatusTag value={doc.status} />
          {data.publishedVersion && <span>v{data.publishedVersion} em vigor</span>}
        </span>
      )}
      footer={
        doc ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setPdfView({ kind: 'bytes', data: buildPolicyPdf({ ...doc, approvedByName: data.approverName }, user.fullName).output('arraybuffer'), fileName: `${doc.code}-v${doc.version}.pdf`, mimeType: 'application/pdf' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
            >
              <FileDown className="w-3.5 h-3.5" /> Ver PDF oficial
            </button>
            <div className="flex flex-wrap gap-2">
              {editing && (
                <button type="button" onClick={save} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar</button>
              )}
              {!editing && can(user, 'risk-compliance', 'edit') && doc.status !== 'Obsoleto' && (
                <button type="button" onClick={() => setEditing(true)} className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
                  {textEditable ? 'Editar' : 'Editar dados'}
                </button>
              )}
              {actions.map((a) => (
                <button key={a.action} type="button" onClick={() => run(a)} className={`px-3.5 py-2 rounded-xl text-xs font-semibold ${toneCls[a.tone]}`}>
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        ) : undefined
      }
    >
      {!doc ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <Field label="Destinatários">{doc.audience === 'Departamento' ? lookups?.departments.find((d) => d.id === doc.departmentId)?.name || 'Departamento' : doc.audience}</Field>
            <Field label="Em vigor desde">{doc.effectiveDate}</Field>
            <Field label="Próxima revisão">{doc.reviewDate}</Field>
            <Field label="Leitura">{doc.requiresAck ? (data.publishedVersion ? `${readers.length - pending.length}/${readers.length} confirmadas` : 'Exigida') : 'Informativo'}</Field>
            <Field label="Redigido por">{data.createdByName}</Field>
            <Field label="Aprovado por">{data.approverName ? `${data.approverName}${doc.approvedAt ? ` · ${formatDateTimePt(doc.approvedAt)}` : ''}` : '—'}</Field>
            <Field label="Enquadramento">{doc.framework}</Field>
            <Field label="Actualizado">{formatDateTimePt(doc.updatedAt)}</Field>
          </div>
          {linked.length > 0 && (
            <p className="text-[11px] text-slate-600">
              Riscos tratados: {linked.map((r) => `${r.riskCode} (${r.exposureLevel})`).join(', ')}
            </p>
          )}

          <div className="flex gap-1.5 text-xs">
            {(
              [
                ['doc', 'Documento'],
                ['readers', `Leituras (${readers.length - pending.length}/${readers.length})`],
                ['versions', `Versões (${data.versions.length})`],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg font-semibold ${view === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
                {l}
              </button>
            ))}
          </div>

          {view === 'doc' &&
            (editing && draft ? (
              <section className="space-y-3">
                {textEditable ? (
                  <>
                    <label className="block">
                      <span className={labelCls}>Título</span>
                      <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={inputCls} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Conteúdo</span>
                      <textarea rows={18} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} className={`${inputCls} font-mono leading-relaxed`} />
                    </label>
                  </>
                ) : (
                  <p className="text-[11px] p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    O texto está {doc.status.toLowerCase()} e não pode ser alterado. Para mudar o conteúdo, use "Criar nova versão".
                  </p>
                )}
                <label className="block">
                  <span className={labelCls}>Resumo</span>
                  <input value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} className={inputCls} />
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label>
                    <span className={labelCls}>Destinatários</span>
                    <select value={draft.audience} onChange={(e) => setDraft({ ...draft, audience: e.target.value })} className={inputCls}>
                      {AUDIENCES.map((a) => <option key={a}>{a}</option>)}
                    </select>
                  </label>
                  {draft.audience === 'Departamento' && (
                    <label>
                      <span className={labelCls}>Departamento</span>
                      <select value={draft.departmentId} onChange={(e) => setDraft({ ...draft, departmentId: e.target.value })} className={inputCls}>
                        <option value="">— Seleccione —</option>
                        {(lookups?.departments || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </label>
                  )}
                  <label>
                    <span className={labelCls}>Enquadramento</span>
                    <input value={draft.framework} onChange={(e) => setDraft({ ...draft, framework: e.target.value })} className={inputCls} />
                  </label>
                  <label>
                    <span className={labelCls}>Em vigor a partir de</span>
                    <input type="date" value={draft.effectiveDate} onChange={(e) => setDraft({ ...draft, effectiveDate: e.target.value })} className={inputCls} />
                  </label>
                  <label>
                    <span className={labelCls}>Próxima revisão</span>
                    <input type="date" value={draft.reviewDate} onChange={(e) => setDraft({ ...draft, reviewDate: e.target.value })} className={inputCls} />
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 mt-5">
                    <input type="checkbox" checked={draft.requiresAck} onChange={(e) => setDraft({ ...draft, requiresAck: e.target.checked })} />
                    Exigir confirmação de leitura
                  </label>
                </div>
                <button type="button" onClick={() => { setEditing(false); load(); }} className="text-xs text-slate-500 underline">Cancelar edição</button>
              </section>
            ) : (
              <article className="rounded-xl border border-slate-200 p-5 space-y-3">
                {doc.summary && <p className="text-sm italic text-slate-600">{doc.summary}</p>}
                {doc.changeNote && doc.version > 1 && <p className="text-xs p-2.5 rounded-lg bg-indigo-50 text-indigo-900">Alterações nesta versão: {doc.changeNote}</p>}
                <PolicyContent text={doc.content} />
              </article>
            ))}

          {view === 'readers' && (
            <section className="space-y-3">
              {!data.publishedVersion ? (
                <p className="text-xs text-slate-500">As leituras contam a partir da publicação. Destinatários previstos: {readers.length}.</p>
              ) : (
                <>
                  <div className="flex gap-1.5 text-[11px]">
                    {(
                      [
                        ['all', `Todos (${readers.length})`],
                        ['pending', `Por confirmar (${pending.length})`],
                        ['done', `Confirmadas (${readers.length - pending.length})`],
                      ] as const
                    ).map(([k, l]) => (
                      <button key={k} type="button" onClick={() => setReaderFilter(k)} className={`px-2.5 py-1 rounded-lg font-semibold ${readerFilter === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {visibleReaders.map((r: any) => (
                      <li key={r.userId} className="px-3.5 py-2.5 flex justify-between gap-3 text-xs">
                        <span>
                          <span className="block font-semibold text-slate-900">{r.fullName}</span>
                          <span className="block text-[11px] text-slate-500">{r.email}</span>
                        </span>
                        {r.acknowledgedAt ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="w-3.5 h-3.5" /> {formatDateTimePt(r.acknowledgedAt)}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700"><Clock className="w-3.5 h-3.5" /> Pendente</span>
                        )}
                      </li>
                    ))}
                    {visibleReaders.length === 0 && <li className="px-3.5 py-3 text-xs text-slate-500 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Ninguém nesta lista.</li>}
                  </ul>
                </>
              )}
            </section>
          )}

          {view === 'versions' && (
            <ul className="space-y-2">
              {data.versions.map((v: any) => (
                <li key={v.id} className="p-3 rounded-xl border border-slate-200 text-xs">
                  <p className="font-semibold text-slate-900">
                    Versão {v.version} · publicada em {formatDateTimePt(v.publishedAt)}
                  </p>
                  <p className="text-[11px] text-slate-500">{v.approvedByName ? `Aprovada por ${v.approvedByName}` : ''}{v.changeNote ? ` · ${v.changeNote}` : ''}</p>
                </li>
              ))}
              {data.versions.length === 0 && <li className="text-xs text-slate-500">Ainda sem versões publicadas.</li>}
            </ul>
          )}

          <RecordDocuments entityType="policy" record={doc} user={user} onNotify={onNotify} title="Documento assinado, pareceres e anexos" />
        </>
      )}
      <DocumentViewer
        source={pdfView}
        onClose={() => setPdfView(null)}
        watermark={user.fullName}
        subtitle={doc ? `${doc.docType} · versão ${doc.version} · ${doc.status}` : undefined}
        onDownload={doc ? () => downloadPolicyPdf({ ...doc, approvedByName: data.approverName }, user.fullName) : undefined}
      />
    </SideDrawer>
  );
};
