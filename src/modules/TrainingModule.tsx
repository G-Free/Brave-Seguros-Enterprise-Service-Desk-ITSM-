/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { can } from '../lib/permissions';
import { AuthUser, LookupsData } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { RecordDocuments } from '../components/RecordDocuments';
import { Field, SideDrawer, inputCls, labelCls } from '../components/SideDrawer';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, ReportsPanel, countBy, sumBy } from '../components/Charts';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

const STATUSES = ['Planeada', 'Inscrições', 'Em curso', 'Concluída', 'Cancelada'];
const MODALITIES = ['Presencial', 'Online', 'Híbrido', 'E-learning'];
const AREAS = ['Infra-estrutura', 'Redes & Telecomunicações', 'Segurança da Informação', 'Desenvolvimento & Aplicações', 'Service Desk & ITSM', 'Dados & BI', 'Cloud', 'Governação & Compliance', 'Soft skills'];
const ATTENDANCE = ['Inscrito', 'Presente', 'Faltou', 'Concluiu', 'Desistiu'];
const RATES: Record<string, number> = { AOA: 1, USD: 920, EUR: 985 };
const toAoa = (v: any, c: string) => (Number(v) || 0) * (RATES[c] || 1);

const emptyForm = {
  title: '',
  area: 'Infra-estrutura',
  objective: '',
  provider: '',
  vendorId: '',
  departmentId: '',
  modality: 'Presencial',
  location: '',
  startDate: '',
  endDate: '',
  hours: '',
  cost: '',
  currency: 'AOA',
  capacity: '',
  certification: '',
  status: 'Planeada',
};

export const TrainingModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, lookups, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [form, setForm] = useState({ ...emptyForm });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const canCreate = can(user, 'training', 'create');

  const load = async () => {
    setLoading(true);
    try {
      setRows(await apiFetch<any[]>('/api/trainings'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar formações', e.message);
    } finally {
      setLoading(false);
    }
    apiFetch<any>('/api/contracts-vendors')
      .then((r) => setVendors(r.vendors || []))
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
  }, []);

  const valid = rows.filter((r) => r.status !== 'Cancelada');
  const totalHours = valid.reduce((s, r) => s + Number(r.hours || 0), 0);
  const totalCostAoa = valid.reduce((s, r) => s + toAoa(r.cost, r.currency), 0);
  const participants = valid.reduce((s, r) => s + (r.participants || 0), 0);
  const completed = valid.reduce((s, r) => s + (r.completed || 0), 0);
  const certified = valid.reduce((s, r) => s + (r.certified || 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = valid.filter((r) => r.startDate && r.startDate >= today && r.status !== 'Concluída').sort((a, b) => a.startDate.localeCompare(b.startDate));

  const charts = useMemo(() => {
    const status = countBy(rows, 'status');
    const hoursByArea = sumBy(valid, (r) => r.area, (r) => Number(r.hours || 0));
    const costByArea = sumBy(valid, (r) => r.area, (r) => toAoa(r.cost, r.currency), 6);
    const modality = countBy(valid, 'modality');
    const year = new Date().getFullYear();
    const byMonth = Array.from({ length: 12 }, (_, m) => {
      const key = `${year}-${String(m + 1).padStart(2, '0')}`;
      const inMonth = valid.filter((r) => String(r.startDate).startsWith(key));
      return {
        name: new Date(year, m, 1).toLocaleDateString('pt-PT', { month: 'short' }).replace('.', ''),
        Formações: inMonth.length,
        Participantes: inMonth.reduce((s, r) => s + (r.participants || 0), 0),
      };
    });
    return { status, hoursByArea, costByArea, modality, byMonth };
  }, [rows]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiFetch<any>('/api/trainings', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Formação registada', `${created.code}. Inscreva agora os participantes.`);
      setForm({ ...emptyForm });
      setTab('records');
      await load();
      setSelectedId(created.id);
    } catch (err: any) {
      onNotify('error', 'Erro ao registar formação', err.message);
    }
  };

  const buildExport = (): DocumentExportPayload => ({
    title: 'Plano e Execução de Formação da Área de TI',
    reference: `REL-FORM-${new Date().toISOString().slice(0, 10)}`,
    issuedBy: user.fullName,
    summaryPairs: [
      { label: 'Horas de formação', value: totalHours.toFixed(1) },
      { label: 'Investimento (AOA)', value: formatCurrency(totalCostAoa, 'AOA') },
      { label: 'Participações / concluídas', value: `${participants} / ${completed}` },
      { label: 'Certificações', value: String(certified) },
    ],
    columns: ['Código', 'Formação', 'Área', 'Entidade', 'Datas', 'Horas', 'Custo', 'Participantes', 'Estado'],
    rows: rows.map((r) => [
      r.code,
      r.title,
      r.area,
      r.provider || '—',
      r.startDate ? `${r.startDate}${r.endDate ? ` a ${r.endDate}` : ''}` : '—',
      r.hours,
      formatCurrency(r.cost, r.currency),
      `${r.participants} (${r.completed} concl.)`,
      r.status,
    ]),
  });

  return (
    <ModuleFrame
      title="Controlo de Formação"
      description="Plano de formação da área de TI: acções, entidades formadoras, participantes, presenças, horas, custos e certificações."
      alerts={upcoming.length ? [{ label: `${upcoming.length} formação(ões) agendada(s); próxima: ${upcoming[0].title} em ${upcoming[0].startDate}`, severity: 'warning' }] : []}
      kpis={[
        { label: 'Formações', value: rows.length },
        { label: 'Em curso', value: rows.filter((r) => r.status === 'Em curso').length, tone: 'indigo' },
        { label: 'Horas', value: totalHours.toFixed(0) },
        { label: 'Participações', value: participants },
        { label: 'Taxa de conclusão', value: participants ? `${Math.round((completed / participants) * 100)}%` : '—', tone: 'emerald' },
        { label: 'Investimento (AOA)', value: `${(totalCostAoa / 1e6).toFixed(1)}M`, tone: 'amber' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={canCreate ? ['overview', 'records', 'create', 'reports'] : ['overview', 'records', 'reports']}
      canCreate={canCreate}
      createLabel="Nova Formação"
      onCreateClick={() => setTab('create')}
      onExportClick={() => onOpenExport(buildExport())}
    >
      {tab === 'overview' && (
        <OverviewGrid>
          <ChartCard title="Formações e participantes por mês" subtitle={`Início em ${new Date().getFullYear()}`} className="lg:col-span-2">
            <BarChartBlock
              data={charts.byMonth}
              bars={[
                { key: 'Formações', label: 'Formações', color: '#0f172a' },
                { key: 'Participantes', label: 'Participantes', color: '#f59e0b' },
              ]}
            />
          </ChartCard>
          <ChartCard title="Formações por estado" empty={!charts.status.length}>
            <DonutChartBlock data={charts.status} />
          </ChartCard>
          <ChartCard title="Horas de formação por área" empty={!charts.hoursByArea.length}>
            <BarChartBlock data={charts.hoursByArea} horizontal bars={[{ key: 'value', label: 'Horas', color: '#6366f1' }]} />
          </ChartCard>
          <ChartCard title="Investimento por área" subtitle="AOA">
            <RankList data={charts.costByArea} format={(v) => `${(v / 1e6).toFixed(2)}M`} />
          </ChartCard>
          <ChartCard title="Modalidade" empty={!charts.modality.length}>
            <DonutChartBlock data={charts.modality} semantic={false} />
          </ChartCard>
          <ChartCard title="Resultado das participações" className="lg:col-span-2">
            <BarChartBlock
              horizontal
              height={150}
              data={[
                { name: 'Inscrições', value: participants },
                { name: 'Concluídas', value: completed },
                { name: 'Certificados', value: certified },
              ]}
              bars={[{ key: 'value', label: 'Participações', color: '#10b981' }]}
            />
          </ChartCard>
          <ChartCard title="Próximas formações">
            <ul className="space-y-2 text-xs">
              {upcoming.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setSelectedId(r.id)} className="w-full text-left p-2.5 rounded-lg bg-slate-50 hover:bg-slate-100">
                    <p className="font-semibold text-slate-900">{r.title}</p>
                    <p className="text-[11px] text-slate-500">{r.startDate} · {r.modality} · {r.participants} inscrito(s)</p>
                  </button>
                </li>
              ))}
              {upcoming.length === 0 && <li className="text-slate-400">Sem formações agendadas.</li>}
            </ul>
          </ChartCard>
        </OverviewGrid>
      )}

      {tab === 'reports' && (
        <ReportsPanel
          title="Relatório de formação da área"
          description="Plano e execução: acções, horas, investimento, participantes e certificações."
          highlights={[
            { label: 'Horas', value: totalHours.toFixed(1) },
            { label: 'Investimento (AOA)', value: `${(totalCostAoa / 1e6).toFixed(2)}M` },
            { label: 'Participações', value: participants },
            { label: 'Certificações', value: certified },
          ]}
          onPreview={() => onOpenExport(buildExport())}
        />
      )}

      {tab === 'create' && (
        <form onSubmit={create} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Nova acção de formação</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="sm:col-span-2">
              <span className={labelCls}>Título *</span>
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} placeholder="Ex.: Fortinet NSE 4 — Network Security Professional" />
            </label>
            <label>
              <span className={labelCls}>Área</span>
              <select value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} className={inputCls}>
                {AREAS.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Estado</span>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputCls}>
                {STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Entidade formadora</span>
              <input value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Fornecedor registado</span>
              <select value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value, provider: form.provider || vendors.find((v) => String(v.id) === e.target.value)?.name || '' })} className={inputCls}>
                <option value="">— Nenhum —</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.code} — {v.name}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Modalidade</span>
              <select value={form.modality} onChange={(e) => setForm({ ...form, modality: e.target.value })} className={inputCls}>
                {MODALITIES.map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
            <label>
              <span className={labelCls}>Local</span>
              <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Início</span>
              <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Fim</span>
              <input type="date" value={form.endDate} min={form.startDate || undefined} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Carga horária (h)</span>
              <input type="number" min="0" step="0.5" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Lotação (0 = sem limite)</span>
              <input type="number" min="0" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className={inputCls} />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2">
                <span className={labelCls}>Custo</span>
                <input type="number" min="0" step="0.01" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} className={inputCls} />
              </label>
              <label>
                <span className={labelCls}>Moeda</span>
                <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputCls}>
                  <option>AOA</option>
                  <option>USD</option>
                  <option>EUR</option>
                </select>
              </label>
            </div>
            <label>
              <span className={labelCls}>Departamento</span>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                <option value="">— Opcional —</option>
                {lookups.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={labelCls}>Certificação obtida</span>
              <input value={form.certification} onChange={(e) => setForm({ ...form, certification: e.target.value })} className={inputCls} placeholder="Ex.: ITIL 4 Foundation" />
            </label>
            <label className="sm:col-span-2">
              <span className={labelCls}>Objectivo</span>
              <textarea rows={2} value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} className={inputCls} />
            </label>
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar formação</button>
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
              label: 'Formação',
              render: (r) => (
                <div>
                  <p className="font-semibold text-slate-900">{r.title}</p>
                  <p className="text-[11px] text-slate-500">{r.area} · {r.modality}{r.provider ? ` · ${r.provider}` : ''}</p>
                </div>
              ),
            },
            { key: 'dates', label: 'Datas', sortValue: (r) => r.startDate || '', render: (r) => <span className="font-mono text-[11px]">{r.startDate || '—'}{r.endDate && r.endDate !== r.startDate ? ` a ${r.endDate}` : ''}</span> },
            { key: 'hours', label: 'Horas', align: 'right', sortValue: (r) => Number(r.hours), render: (r) => Number(r.hours).toFixed(1) },
            { key: 'part', label: 'Participantes', align: 'right', render: (r) => `${r.participants}${r.capacity ? `/${r.capacity}` : ''}` },
            { key: 'cost', label: 'Custo', align: 'right', sortValue: (r) => toAoa(r.cost, r.currency), render: (r) => formatCurrency(r.cost, r.currency) },
            { key: 'st', label: 'Estado', render: (r) => <StatusTag value={r.status} /> },
          ]}
          searchFilter={(r, q) => r.title.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || (r.provider || '').toLowerCase().includes(q)}
          filterOptions={{ label: 'Estado', values: STATUSES, getValue: (r) => r.status }}
          onRowClick={(r) => setSelectedId(r.id)}
          emptyActionLabel={canCreate ? 'Registar formação' : undefined}
          onEmptyAction={canCreate ? () => setTab('create') : undefined}
        />
      )}

      {selectedId && (
        <TrainingDetail id={selectedId} user={user} lookups={lookups} onNotify={onNotify} onClose={() => setSelectedId(null)} onChanged={load} />
      )}
    </ModuleFrame>
  );
};

const TrainingDetail: React.FC<{ id: number; user: AuthUser; lookups: LookupsData; onNotify: NotifyFn; onClose: () => void; onChanged: () => void }> = ({
  id,
  user,
  lookups,
  onNotify,
  onClose,
  onChanged,
}) => {
  const [data, setData] = useState<{ training: any; participants: any[] } | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [newP, setNewP] = useState({ userId: '', participantName: '' });
  const canEdit = can(user, 'training', 'edit');

  const load = async () => {
    try {
      const res = await apiFetch<any>(`/api/trainings/${id}`);
      setData(res);
      const t = res.training;
      setEdit({ status: t.status, startDate: t.startDate, endDate: t.endDate, hours: t.hours, cost: t.cost, currency: t.currency, capacity: t.capacity, location: t.location, provider: t.provider, certification: t.certification, objective: t.objective });
    } catch (e: any) {
      onNotify('error', 'Erro ao abrir formação', e.message);
      onClose();
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const save = async () => {
    try {
      await apiFetch(`/api/trainings/${id}`, { method: 'PATCH', body: JSON.stringify(edit) });
      onNotify('success', 'Formação actualizada');
      await load();
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar formação', e.message);
    }
  };

  const addParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/trainings/${id}/participants`, { method: 'POST', body: JSON.stringify(newP.userId ? { userId: newP.userId } : { participantName: newP.participantName }) });
      setNewP({ userId: '', participantName: '' });
      await load();
      onChanged();
    } catch (err: any) {
      onNotify('error', 'Não foi possível inscrever', err.message);
    }
  };

  const updateP = async (pid: number, body: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/training-participants/${pid}`, { method: 'PATCH', body: JSON.stringify(body) });
      await load();
      onChanged();
    } catch (err: any) {
      onNotify('error', 'Erro ao actualizar participante', err.message);
    }
  };

  const removeP = async (p: any) => {
    if (!window.confirm(`Retirar ${p.participantName} desta formação?`)) return;
    try {
      await apiFetch(`/api/training-participants/${p.id}`, { method: 'DELETE' });
      await load();
      onChanged();
    } catch (err: any) {
      onNotify('error', 'Erro ao retirar participante', err.message);
    }
  };

  const t = data?.training;
  const enrolledIds = new Set((data?.participants || []).map((p) => p.userId).filter(Boolean));
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setEdit({ ...edit, [k]: e.target.value });

  return (
    <SideDrawer
      open
      onClose={onClose}
      width="xl"
      eyebrow={t ? `${t.code} · ${t.area}` : 'A carregar…'}
      title={t?.title || 'Formação'}
      subtitle={t && <StatusTag value={t.status} />}
      footer={
        canEdit && edit ? (
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white">Fechar</button>
            <button type="button" onClick={save} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar alterações</button>
          </div>
        ) : undefined
      }
    >
      {!t ? (
        <p className="text-xs text-slate-500">A carregar…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <Field label="Datas">{t.startDate || '—'}{t.endDate ? ` a ${t.endDate}` : ''}</Field>
            <Field label="Carga horária">{Number(t.hours).toFixed(1)} h</Field>
            <Field label="Custo">{formatCurrency(t.cost, t.currency)}</Field>
            <Field label="Lotação">{t.capacity ? `${data!.participants.length}/${t.capacity}` : `${data!.participants.length} (sem limite)`}</Field>
            <Field label="Modalidade">{t.modality}</Field>
            <Field label="Local">{t.location}</Field>
            <Field label="Entidade">{t.provider}</Field>
            <Field label="Departamento">{lookups.departments.find((d) => d.id === t.departmentId)?.name}</Field>
            {t.certification && <Field label="Certificação" className="col-span-2 sm:col-span-4">{t.certification}</Field>}
            {t.objective && <Field label="Objectivo" className="col-span-2 sm:col-span-4">{t.objective}</Field>}
          </div>

          <section className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <h4 className="text-xs font-bold text-slate-900">Participantes ({data!.participants.length})</h4>
            {canEdit && (
              <form onSubmit={addParticipant} className="flex flex-wrap gap-2 items-end">
                <label className="flex-1 min-w-[200px]">
                  <span className={labelCls}>Colaborador</span>
                  <select value={newP.userId} onChange={(e) => setNewP({ userId: e.target.value, participantName: '' })} className={inputCls}>
                    <option value="">— Escolher utilizador —</option>
                    {lookups.users.filter((u) => u.status === 'Activo' && !enrolledIds.has(u.id)).map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </select>
                </label>
                <label className="flex-1 min-w-[160px]">
                  <span className={labelCls}>ou nome (externo)</span>
                  <input value={newP.participantName} disabled={!!newP.userId} onChange={(e) => setNewP({ userId: '', participantName: e.target.value })} className={inputCls} />
                </label>
                <button type="submit" disabled={!newP.userId && !newP.participantName.trim()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-40">
                  <UserPlus className="w-3.5 h-3.5" /> Inscrever
                </button>
              </form>
            )}
            {data!.participants.length === 0 ? (
              <p className="text-[11px] text-slate-500">Sem participantes inscritos.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-2">Participante</th>
                      <th className="py-2 pr-2">Presença</th>
                      <th className="py-2 pr-2">Nota</th>
                      <th className="py-2 pr-2">Certificado</th>
                      <th className="py-2 pr-2">Validade</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data!.participants.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 pr-2 font-semibold text-slate-900">{p.participantName}{!p.userId && <span className="ml-1 text-[10px] text-slate-400">(externo)</span>}</td>
                        <td className="py-2 pr-2">
                          {canEdit ? (
                            <select value={p.attendance} onChange={(e) => updateP(p.id, { attendance: e.target.value })} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]">
                              {ATTENDANCE.map((a) => <option key={a}>{a}</option>)}
                            </select>
                          ) : (
                            <StatusTag value={p.attendance} />
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          {canEdit ? (
                            <input type="number" min="0" max="100" defaultValue={p.score ?? ''} onBlur={(e) => e.target.value !== String(p.score ?? '') && updateP(p.id, { score: e.target.value })} className="w-16 px-2 py-1 rounded-lg border border-slate-200 text-[11px]" />
                          ) : (
                            p.score ?? '—'
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          {canEdit ? (
                            <input defaultValue={p.certificateCode} placeholder="N.º" onBlur={(e) => e.target.value !== p.certificateCode && updateP(p.id, { certificateCode: e.target.value })} className="w-28 px-2 py-1 rounded-lg border border-slate-200 text-[11px]" />
                          ) : (
                            p.certificateCode || '—'
                          )}
                        </td>
                        <td className="py-2 pr-2">
                          {canEdit ? (
                            <input type="date" defaultValue={p.certificateExpiry} onBlur={(e) => e.target.value !== p.certificateExpiry && updateP(p.id, { certificateExpiry: e.target.value })} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px]" />
                          ) : (
                            p.certificateExpiry || '—'
                          )}
                        </td>
                        <td className="py-2 text-right">
                          {canEdit && (
                            <button type="button" onClick={() => removeP(p)} className="p-1 rounded hover:bg-red-50 text-red-500" aria-label={`Retirar ${p.participantName}`}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <RecordDocuments entityType="training" record={t} user={user} onNotify={onNotify} title="Certificados, presenças e documentos" />

          {canEdit && edit && (
            <section className="rounded-xl border border-slate-200 p-3.5 space-y-3">
              <h4 className="text-xs font-bold text-slate-900">Editar formação</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label>
                  <span className={labelCls}>Estado</span>
                  <select value={edit.status} onChange={set('status')} className={inputCls}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
                </label>
                <label><span className={labelCls}>Início</span><input type="date" value={edit.startDate} onChange={set('startDate')} className={inputCls} /></label>
                <label><span className={labelCls}>Fim</span><input type="date" value={edit.endDate} onChange={set('endDate')} className={inputCls} /></label>
                <label><span className={labelCls}>Horas</span><input type="number" min="0" step="0.5" value={edit.hours} onChange={set('hours')} className={inputCls} /></label>
                <label><span className={labelCls}>Custo</span><input type="number" min="0" step="0.01" value={edit.cost} onChange={set('cost')} className={inputCls} /></label>
                <label>
                  <span className={labelCls}>Moeda</span>
                  <select value={edit.currency} onChange={set('currency')} className={inputCls}><option>AOA</option><option>USD</option><option>EUR</option></select>
                </label>
                <label><span className={labelCls}>Lotação</span><input type="number" min="0" value={edit.capacity} onChange={set('capacity')} className={inputCls} /></label>
                <label><span className={labelCls}>Local</span><input value={edit.location} onChange={set('location')} className={inputCls} /></label>
                <label><span className={labelCls}>Entidade</span><input value={edit.provider} onChange={set('provider')} className={inputCls} /></label>
                <label className="sm:col-span-3"><span className={labelCls}>Certificação</span><input value={edit.certification} onChange={set('certification')} className={inputCls} /></label>
                <label className="sm:col-span-3"><span className={labelCls}>Objectivo</span><textarea rows={2} value={edit.objective} onChange={set('objective')} className={inputCls} /></label>
              </div>
            </section>
          )}
        </>
      )}
    </SideDrawer>
  );
};
