/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { AlarmClock, FlaskConical, GitMerge, ListChecks, Play, Repeat, Undo2, Wallet } from 'lucide-react';
import { formatDateTimePt } from '../lib/api';
import { can } from '../lib/permissions';
import type { AuthUser } from '../types/itsm';
import { inputCls, labelCls } from './SideDrawer';
import { Btn, Meter, MiniTable, NotifyFn, Panel, Pill, kz, send, useApi } from './SuiteKit';

const leftLabel = (m: number | null) => {
  if (m === null) return '—';
  const a = Math.abs(m);
  const t = a >= 1440 ? `${Math.round(a / 1440)} d` : a >= 60 ? `${Math.round(a / 60)} h` : `${a} min`;
  return m < 0 ? `ultrapassado há ${t}` : `faltam ${t}`;
};

/** SLA: tickets close to (or past) the resolution deadline and the escalation log. */
export const SlaAtRiskPanel: React.FC<{ user: AuthUser; onNotify: NotifyFn }> = ({ user, onNotify }) => {
  const { data, reload } = useApi<any>('/api/sla/at-risk', onNotify, { rows: [], events: [], totals: { atRisk: 0, breached: 0, watch: 0 } });
  const [running, setRunning] = useState(false);
  const isAdmin = user.roleCode === 'super_admin' || can(user, 'service-desk', 'admin');
  const run = async () => {
    setRunning(true);
    const r = await send<any>(onNotify, '/api/automation/run', 'POST', {});
    setRunning(false);
    if (r) {
      onNotify('success', 'Automatismos executados', `Alertas SLA: ${r.sla?.warned ?? 0} · Incumprimentos: ${r.sla?.breached ?? 0} · Renovações: ${r.renewalAlerts ?? 0}`);
      reload();
    }
  };
  return (
    <Panel
      title="SLA em risco e escalonamentos"
      icon={<AlarmClock className="w-4 h-4 text-amber-600" />}
      tone={data.totals.breached ? 'red' : data.totals.atRisk ? 'amber' : 'default'}
      actions={
        isAdmin && (
          <Btn variant="ghost" onClick={run} disabled={running}>
            <Play className="w-3.5 h-3.5" /> {running ? 'A executar…' : 'Verificar agora'}
          </Btn>
        )
      }
    >
      <p className="text-xs text-slate-600 mb-3">
        Ao atingir a percentagem de escalonamento da política (75% por omissão), o técnico e os gestores são avisados e o ticket sem técnico é encaminhado. Ao ultrapassar o prazo, um ticket do N1 ainda sem investigação sobe automaticamente de nível. A verificação corre a cada ciclo do agendador.
      </p>
      <div className="flex flex-wrap gap-2 mb-3">
        <Pill tone="red">{data.totals.breached} incumpridos</Pill>
        <Pill tone="amber">{data.totals.atRisk} em risco (≥75%)</Pill>
        <Pill>{data.totals.watch} em observação (50–75%)</Pill>
      </div>
      <MiniTable
        rows={data.rows.slice(0, 12)}
        empty="Nenhum ticket acima de 50% do prazo."
        cols={[
          { label: 'Ticket', render: (r: any) => <span className="font-mono">{r.ticketNumber}</span> },
          { label: 'Assunto', render: (r: any) => <span className="line-clamp-1">{r.title}</span> },
          { label: 'Prioridade', render: (r: any) => r.priority },
          { label: 'Equipa / técnico', render: (r: any) => `${r.supportGroup}${r.assigneeName ? ` · ${r.assigneeName}` : ''}` },
          {
            label: 'Prazo consumido',
            render: (r: any) => (
              <div className="min-w-[120px]">
                <Meter pct={r.consumedPct} />
                <p className={`mt-1 text-[11px] ${r.breached ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
                  {Math.round(r.consumedPct)}% · {leftLabel(r.minutesLeft)}
                  {r.paused ? ' · em pausa' : ''}
                </p>
              </div>
            ),
          },
        ]}
      />
      {data.events.length > 0 && (
        <details className="mt-3">
          <summary className="text-xs font-semibold text-slate-700 cursor-pointer">Últimos escalonamentos ({data.events.length})</summary>
          <ul className="mt-2 space-y-1 text-[11px] text-slate-600">
            {data.events.slice(0, 15).map((e: any) => (
              <li key={e.id}>
                <span className="font-mono">{e.ticketNumber}</span> · {e.eventType} · {formatDateTimePt(e.triggeredAt)}
                {e.notes ? ` · ${e.notes}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
};

/** Problems: clusters of similar incidents in the last N days, one click to open/link a problem. */
export const RecurrencePanel: React.FC<{ user: AuthUser; problems: any[]; onNotify: NotifyFn; onCreated: () => void }> = ({ user, problems, onNotify, onCreated }) => {
  const [days, setDays] = useState(30);
  const { data, reload } = useApi<any[]>(`/api/problems/recurrence?days=${days}`, onNotify, []);
  const [target, setTarget] = useState<Record<string, string>>({});
  const canCreate = can(user, 'problem-management', 'create');
  const open = async (c: any) => {
    const problemId = target[c.key] ? Number(target[c.key]) : null;
    const r = await send<any>(onNotify, '/api/problems/from-recurrence', 'POST', { ticketIds: c.tickets.map((t: any) => t.id), problemId }, problemId ? 'Incidentes ligados ao problema' : 'Problema aberto');
    if (r) {
      reload();
      onCreated();
    }
  };
  return (
    <Panel
      title="Incidentes recorrentes"
      icon={<Repeat className="w-4 h-4 text-amber-600" />}
      tone={data.length ? 'amber' : 'default'}
      actions={
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" aria-label="Período">
          {[7, 30, 90].map((d) => (
            <option key={d} value={d}>
              Últimos {d} dias
            </option>
          ))}
        </select>
      }
    >
      <p className="text-xs text-slate-600 mb-3">Três ou mais incidentes do mesmo serviço ou categoria, com descrição semelhante e ainda sem problema associado.</p>
      {data.length === 0 ? (
        <p className="text-xs text-slate-500">Sem recorrências no período.</p>
      ) : (
        <ul className="space-y-2.5">
          {data.map((c) => (
            <li key={c.key} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900">
                    {c.tickets.length}× {c.label}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {c.serviceName || c.category}
                    {c.keywords.length ? ` · palavras comuns: ${c.keywords.join(', ')}` : ''}
                  </p>
                  <p className="mt-1 text-[11px] font-mono text-slate-600">{c.tickets.map((t: any) => t.ticketNumber).join('  ')}</p>
                </div>
                {canCreate && (
                  <div className="flex items-center gap-2">
                    <select value={target[c.key] || ''} onChange={(e) => setTarget({ ...target, [c.key]: e.target.value })} className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white max-w-[200px]" aria-label="Problema">
                      <option value="">Novo problema</option>
                      {problems
                        .filter((p) => p.status !== 'Resolvido')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            Ligar a {p.problemCode}
                          </option>
                        ))}
                    </select>
                    <Btn onClick={() => open(c)}>
                      <GitMerge className="w-3.5 h-3.5" /> {target[c.key] ? 'Ligar' : 'Abrir problema'}
                    </Btn>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

/** Changes: test plan → test result → close with implementation outcome / rollback. */
export const ChangeTestingPanel: React.FC<{ change: any; user: AuthUser; onNotify: NotifyFn; onChanged: (c: any) => void }> = ({ change, user, onNotify, onChanged }) => {
  const [plan, setPlan] = useState(change.testPlan || '');
  const [results, setResults] = useState(change.testResults || '');
  const [close, setClose] = useState({ implementationOutcome: 'Sucesso', postValidation: '', rollbackExecuted: false, rollbackNotes: '', executionNotes: change.executionNotes || '' });
  useEffect(() => {
    setPlan(change.testPlan || '');
    setResults(change.testResults || '');
  }, [change.id]);
  const editable = can(user, 'change-management', 'edit') && !['Concluída', 'Rejeitada', 'Falhada'].includes(change.status);
  const emergency = change.changeType === 'Emergency';
  const approved = change.technicalApproval === 'Aprovada' && change.businessApproval === 'Aprovada';
  const testsOk = change.testStatus === 'Aprovado em testes';
  const failing = ['Falhou', 'Revertida'].includes(close.implementationOutcome);

  const saveTests = async (testStatus?: string) => {
    const r = await send(onNotify, `/api/changes/${change.id}/testing`, 'PATCH', { testPlan: plan, testResults: results, ...(testStatus ? { testStatus } : {}) }, testStatus ? `Testes: ${testStatus}` : 'Plano de testes guardado');
    if (r) onChanged(r);
  };
  const doClose = async () => {
    const r = await send(onNotify, `/api/changes/${change.id}/close`, 'POST', close, 'Mudança fechada');
    if (r) onChanged(r);
  };

  return (
    <Panel title="Testes & fecho" icon={<FlaskConical className="w-4 h-4 text-amber-600" />} tone={change.status === 'Falhada' ? 'red' : change.status === 'Concluída' ? 'emerald' : 'default'}>
      <div className="flex flex-wrap gap-2 mb-3 text-[11px]">
        <Pill tone={testsOk ? 'emerald' : change.testStatus === 'Falhou nos testes' ? 'red' : 'amber'}>{change.testStatus}</Pill>
        {change.implementationOutcome && <Pill tone={['Falhou', 'Revertida'].includes(change.implementationOutcome) ? 'red' : 'emerald'}>Resultado: {change.implementationOutcome}</Pill>}
        {change.rollbackExecuted && <Pill tone="red">Reversão executada</Pill>}
        {emergency && <Pill tone="indigo">Emergência: testes após implementação</Pill>}
      </div>
      <div className="space-y-3">
        <label className="block">
          <span className={labelCls}>Plano de testes {emergency ? '' : '*'}</span>
          <textarea rows={3} value={plan} onChange={(e) => setPlan(e.target.value)} disabled={!editable} className={inputCls} placeholder="Ambiente, casos de teste, critérios de aceitação e quem valida." />
        </label>
        <label className="block">
          <span className={labelCls}>Resultados dos testes</span>
          <textarea rows={3} value={results} onChange={(e) => setResults(e.target.value)} disabled={!editable} className={inputCls} placeholder="Casos executados, falhas encontradas, evidências." />
        </label>
        <p className="text-[11px] text-slate-500">
          <Undo2 className="inline w-3.5 h-3.5 mr-1" />
          Plano de reversão: {change.rollbackPlan || <em>em falta</em>}
        </p>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <Btn variant="ghost" onClick={() => saveTests()}>
              Guardar
            </Btn>
            <Btn variant="success" onClick={() => saveTests('Aprovado em testes')}>
              Aprovar em testes
            </Btn>
            <Btn variant="danger" onClick={() => saveTests('Falhou nos testes')}>
              Falhou nos testes
            </Btn>
          </div>
        )}
      </div>

      {editable && (
        <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
          <p className="text-xs font-bold text-slate-900">Fechar a mudança</p>
          {!approved && <p className="text-[11px] text-amber-800">Faltam aprovações técnica e de negócio.</p>}
          {approved && !testsOk && !emergency && <p className="text-[11px] text-amber-800">Aprove primeiro em testes.</p>}
          <div className="grid grid-cols-2 gap-2">
            {['Sucesso', 'Sucesso parcial', 'Falhou', 'Revertida'].map((o) => (
              <label key={o} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer ${close.implementationOutcome === o ? 'border-slate-900 bg-slate-50' : 'border-slate-200'}`}>
                <input type="radio" name={`outcome-${change.id}`} checked={close.implementationOutcome === o} onChange={() => setClose({ ...close, implementationOutcome: o })} /> {o}
              </label>
            ))}
          </div>
          <label className="block">
            <span className={labelCls}>Validação pós-implementação *</span>
            <textarea rows={2} value={close.postValidation} onChange={(e) => setClose({ ...close, postValidation: e.target.value })} className={inputCls} placeholder="Quem validou, o que foi verificado e o estado do serviço." />
          </label>
          {failing && (
            <>
              <label className="flex items-center gap-2 text-xs text-slate-800">
                <input type="checkbox" checked={close.rollbackExecuted} onChange={(e) => setClose({ ...close, rollbackExecuted: e.target.checked })} /> O plano de reversão foi executado
              </label>
              <label className="block">
                <span className={labelCls}>O que foi feito na reversão ou contenção *</span>
                <textarea rows={2} value={close.rollbackNotes} onChange={(e) => setClose({ ...close, rollbackNotes: e.target.value })} className={inputCls} />
              </label>
            </>
          )}
          <Btn onClick={doClose} disabled={!approved || (!testsOk && !emergency) || close.postValidation.trim().length < 10}>
            Fechar com resultado "{close.implementationOutcome}"
          </Btn>
        </div>
      )}
    </Panel>
  );
};

/** Service requests: cost-centre approval and sequential fulfilment tasks across teams. */
export const RequestFulfilmentPanel: React.FC<{ request: any; user: AuthUser; teams: any[]; technicians: any[]; onNotify: NotifyFn; onChanged: () => void }> = ({
  request,
  user,
  teams,
  technicians,
  onNotify,
  onChanged,
}) => {
  const { data, reload } = useApi<any>(`/api/service-requests/${request.id}/fulfilment`, onNotify, { request, tasks: [], canApproveCost: false });
  const [note, setNote] = useState('');
  const [newTask, setNewTask] = useState({ title: '', teamId: '', assigneeId: '' });
  const r = data.request || request;
  const canEdit = can(user, 'service-requests', 'edit');
  const closed = ['Concluído', 'Cancelado'].includes(r.fulfillmentStatus);

  const refresh = async () => {
    await reload();
    onChanged();
  };
  const decide = async (decision: string) => {
    if (await send(onNotify, `/api/service-requests/${r.id}/cost-approval`, 'POST', { decision, note }, `Custo ${decision.toLowerCase()}`)) {
      setNote('');
      refresh();
    }
  };
  const setTask = async (t: any, body: any, ok?: string) => {
    const res = await send<any>(onNotify, `/api/request-tasks/${t.id}`, 'PATCH', body, ok);
    if (res) {
      if (res.requestCompleted) onNotify('success', 'Pedido concluído', 'Todas as tarefas terminaram; o ticket foi resolvido.');
      refresh();
    }
  };
  const addTask = async () => {
    if (
      await send(onNotify, `/api/service-requests/${r.id}/tasks`, 'POST', { title: newTask.title, teamId: newTask.teamId || null, assigneeId: newTask.assigneeId || null }, 'Tarefa adicionada')
    ) {
      setNewTask({ title: '', teamId: '', assigneeId: '' });
      refresh();
    }
  };

  return (
    <Panel title="Execução do pedido" icon={<ListChecks className="w-4 h-4 text-amber-600" />}>
      {r.costApprovalStatus !== 'Não requerida' && (
        <div className={`mb-4 rounded-xl border p-3 ${r.costApprovalStatus === 'Pendente' ? 'border-amber-300 bg-amber-50/60' : r.costApprovalStatus === 'Rejeitada' ? 'border-red-300 bg-red-50/60' : 'border-emerald-300 bg-emerald-50/60'}`}>
          <p className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Wallet className="w-4 h-4" /> Aprovação de custo: {r.costApprovalStatus}
          </p>
          <p className="text-[11px] text-slate-700 mt-1">
            Custo estimado {kz(r.estimatedCost)} · centro de custo {r.costCenter || 'n/d'}
            {r.costApprovalNote ? ` · ${r.costApprovalNote}` : ''}
          </p>
          {data.canApproveCost && (
            <div className="mt-2 flex flex-wrap gap-2 items-center">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (obrigatória para rejeitar)" className={`${inputCls} max-w-xs`} />
              <Btn variant="success" onClick={() => decide('Aprovada')}>
                Aprovar custo
              </Btn>
              <Btn variant="danger" onClick={() => decide('Rejeitada')}>
                Rejeitar
              </Btn>
            </div>
          )}
        </div>
      )}
      <MiniTable
        rows={data.tasks}
        empty="Sem tarefas de execução. Adicione as tarefas de cada equipa."
        cols={[
          { label: '#', render: (t: any) => t.seq },
          { label: 'Tarefa', render: (t: any) => <span className="font-semibold">{t.title}</span> },
          {
            label: 'Equipa / técnico',
            render: (t: any) =>
              canEdit && !closed && t.status !== 'Concluída' ? (
                <select value={t.assigneeId || ''} onChange={(e) => setTask(t, { assigneeId: e.target.value || null }, 'Técnico atribuído')} className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white max-w-[160px]" aria-label="Técnico">
                  <option value="">{t.teamName || 'Por atribuir'}</option>
                  {technicians.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              ) : (
                `${t.teamName}${t.assigneeName ? ` · ${t.assigneeName}` : ''}` || '—'
              ),
          },
          { label: 'Estado', render: (t: any) => <Pill tone={t.status === 'Concluída' ? 'emerald' : t.status === 'Em curso' ? 'indigo' : 'slate'}>{t.status}</Pill> },
          {
            label: '',
            render: (t: any) =>
              canEdit &&
              !closed && (
                <div className="flex gap-1 justify-end">
                  {t.status === 'Pendente' && (
                    <Btn variant="ghost" onClick={() => setTask(t, { status: 'Em curso' }, 'Tarefa iniciada')}>
                      Iniciar
                    </Btn>
                  )}
                  {['Pendente', 'Em curso'].includes(t.status) && (
                    <Btn variant="success" onClick={() => setTask(t, { status: 'Concluída' }, 'Tarefa concluída')}>
                      Concluir
                    </Btn>
                  )}
                </div>
              ),
          },
        ]}
      />
      {canEdit && !closed && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-[1fr_160px_auto] gap-2">
          <input value={newTask.title} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} placeholder="Nova tarefa (ex.: Configurar VPN)" className={inputCls} />
          <select value={newTask.teamId} onChange={(e) => setNewTask({ ...newTask, teamId: e.target.value })} className={inputCls} aria-label="Equipa">
            <option value="">Equipa…</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <Btn onClick={addTask} disabled={newTask.title.trim().length < 3}>
            Adicionar
          </Btn>
        </div>
      )}
      <p className="mt-2 text-[11px] text-slate-500">As tarefas correm por ordem; cada uma só começa quando a anterior termina. O pedido fica concluído e o ticket resolvido quando a última tarefa terminar.</p>
    </Panel>
  );
};
