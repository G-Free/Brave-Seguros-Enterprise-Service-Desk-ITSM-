import React, { useEffect, useState } from 'react';
import { Download, Play, ShieldCheck, Workflow } from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, MODULES_CATALOG } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { BarChartBlock, ChartCard, DonutChartBlock, OverviewGrid, RankList, TrendChartBlock, countBy, perMonth } from '../components/Charts';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

export const SystemAdminModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [data, setData] = useState<{
    settings: any[];
    workflows: any[];
    workflowExecutions: any[];
    integrations: any[];
    auditLogs: any[];
    departments: any[];
    teams: any[];
    roles: any[];
  }>({
    settings: [],
    workflows: [],
    workflowExecutions: [],
    integrations: [],
    auditLogs: [],
    departments: [],
    teams: [],
    roles: [],
  });

  const [tab, setTab] = useState<ModuleSubTab>('overview');
  const [adminSection, setAdminSection] = useState<'general' | 'org' | 'rbac' | 'workflows' | 'integrations' | 'audit'>('general');
  const [generalCfg, setGeneralCfg] = useState({
    appName: 'BRAVE Enterprise Service Desk (ITSM)',
    language: 'Português (AO/PT)',
    timezone: 'Africa/Luanda (WAT UTC+1)',
    currency: 'AOA',
    dateFormat: 'DD/MM/YYYY',
  });
  const [wfForm, setWfForm] = useState({ name: '', triggerEntity: 'Ticket', conditionExpr: 'SE prioridade == Crítica', actionExpr: 'Notificar imediatamente Gestor de Service Desk', description: '' });
  const [deptForm, setDeptForm] = useState({ code: '', name: '', branch: 'Sede Luanda', costCenter: '', managerName: '' });
  const [roleForm, setRoleForm] = useState({ name: '', code: '', description: '', dataScope: 'department' });

  const load = async () => {
    try {
      const res = await apiFetch<any>('/api/admin/overview');
      setData(res);
      const gen = res.settings.find((s: any) => s.settingKey === 'general');
      if (gen?.settingValueJson) {
        setGeneralCfg((prev) => ({ ...prev, ...gen.settingValueJson }));
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar administração', e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings/general', {
        method: 'PATCH',
        body: JSON.stringify({ category: 'Configuração Geral', value: generalCfg }),
      });
      onNotify('success', 'Configuração geral guardada e registada em auditoria');
      load();
    } catch (e: any) {
      onNotify('error', 'Permissão insuficiente', e.message);
    }
  };

  const createWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/workflows', { method: 'POST', body: JSON.stringify(wfForm) });
      onNotify('success', 'Regra de automação criada');
      setWfForm({ ...wfForm, name: '', description: '' });
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar workflow', e.message);
    }
  };

  const toggleWorkflow = async (id: number) => {
    try {
      await apiFetch(`/api/admin/workflows/${id}/toggle`, { method: 'PATCH' });
      onNotify('success', 'Estado da regra actualizado');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao alterar workflow', e.message);
    }
  };

  const createDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/departments', { method: 'POST', body: JSON.stringify(deptForm) });
      onNotify('success', 'Departamento registado');
      setDeptForm({ code: '', name: '', branch: 'Sede Luanda', costCenter: '', managerName: '' });
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar departamento', e.message);
    }
  };

  const createCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/roles', {
        method: 'POST',
        body: JSON.stringify({
          ...roleForm,
          permissionsJson: {
            'service-desk': ['view', 'create', 'edit'],
            'knowledge-base': ['view'],
            'service-catalog': ['view'],
          },
        }),
      });
      onNotify('success', 'Perfil RBAC personalizado criado');
      setRoleForm({ name: '', code: '', description: '', dataScope: 'department' });
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar perfil', e.message);
    }
  };

  const exportBackup = async () => {
    try {
      const backup = await apiFetch('/api/admin/backup');
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `brave-itsm-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('success', 'Backup de configurações exportado');
    } catch (e: any) {
      onNotify('error', 'Erro ao exportar backup', e.message);
    }
  };

  return (
    <ModuleFrame
      title="System Administration & Configuration"
      description="Configuração geral, estrutura orgânica, perfis RBAC, motor de workflows, integrações externas, backups e trilha imutável de auditoria."
      kpis={[
        { label: 'Perfis RBAC', value: data.roles.length },
        { label: 'Departamentos', value: data.departments.length },
        { label: 'Regras Workflow', value: data.workflows.length, tone: 'indigo' },
        { label: 'Execuções WF', value: data.workflowExecutions.length, tone: 'emerald' },
        { label: 'Integrações', value: data.integrations.length },
        { label: 'Registos Auditoria', value: data.auditLogs.length },
      ]}
      activeTab={tab}
      onTabChange={(t) => {
        setTab(t);
        if (t === 'history') setAdminSection('audit');
      }}
      availableTabs={['overview', 'settings', 'history', 'reports']}
      canCreate={false}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Trilha de Auditoria & Governação Administrativa',
          reference: `REL-AUD-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Data/Hora', 'Utilizador', 'Perfil', 'Operação', 'Entidade', 'ID', 'Resultado'],
          rows: data.auditLogs.map((a) => [
            formatDateTimePt(a.createdAt),
            a.actorEmail,
            a.actorRole,
            a.operation,
            a.entityType,
            a.entityId,
            a.result,
          ]),
        })
      }
    >
      {tab === 'reports' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">Relatório de Auditoria & Governação Administrativa</h3>
          <p className="text-slate-600">Exporte a trilha imutável de auditoria administrativa e alterações de configuração em PDF, Excel ou CSV.</p>
          <button
            type="button"
            onClick={() =>
              onOpenExport({
                title: 'Relatório de Trilha de Auditoria & Governação Administrativa',
                reference: `REL-AUD-${new Date().toISOString().slice(0, 10)}`,
                issuedBy: user.fullName,
                columns: ['Data/Hora', 'Utilizador', 'Perfil', 'Operação', 'Entidade', 'ID', 'Resultado'],
                rows: data.auditLogs.map((a) => [
                  formatDateTimePt(a.createdAt),
                  a.actorEmail,
                  a.actorRole,
                  a.operation,
                  a.entityType,
                  a.entityId,
                  a.result,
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
          <ChartCard title="Actividade auditada por mês" className="lg:col-span-2">
            <TrendChartBlock data={perMonth(data.auditLogs, (a: any) => a.createdAt)} label="Eventos" color="#6366f1" />
          </ChartCard>
          <ChartCard title="Operações" empty={!data.auditLogs.length}>
            <DonutChartBlock data={countBy(data.auditLogs, 'operation', 6)} semantic={false} />
          </ChartCard>
          <ChartCard title="Entidades mais alteradas">
            <RankList data={countBy(data.auditLogs, 'entityType', 6)} />
          </ChartCard>
          <ChartCard title="Utilizadores mais activos">
            <RankList data={countBy(data.auditLogs, 'actorEmail', 6)} />
          </ChartCard>
          <ChartCard title="Resultado das operações" empty={!data.auditLogs.length}>
            <DonutChartBlock data={countBy(data.auditLogs, 'result')} />
          </ChartCard>
          <ChartCard title="Execuções por regra de workflow" className="lg:col-span-2 xl:col-span-3" empty={!data.workflows.length}>
            <BarChartBlock horizontal data={data.workflows.slice(0, 8).map((w: any) => ({ name: w.name, value: w.executionCount || 0 }))} bars={[{ key: 'value', label: 'Execuções', color: '#0f172a' }]} />
          </ChartCard>
        </OverviewGrid>
      ) : (
        <>
      {/* Sub-Section Switcher */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-xl border border-slate-200">
          {(
            [
              ['general', 'Configuração Geral'],
              ['org', 'Estrutura Orgânica'],
              ['rbac', 'Perfis RBAC'],
              ['workflows', 'Motor de Workflows'],
              ['integrations', 'Integrações API / AD'],
              ['audit', 'Trilha de Auditoria'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setAdminSection(k)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                adminSection === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={exportBackup}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
        >
          <Download className="w-4 h-4" />
          <span>Exportar Backup Config (JSON)</span>
        </button>
      </div>

      {adminSection === 'general' && (
        <form onSubmit={saveGeneral} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Parâmetros Institucionais da Plataforma</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold mb-1">Nome da Aplicação</label>
              <input value={generalCfg.appName} onChange={(e) => setGeneralCfg({ ...generalCfg, appName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Idioma</label>
              <input value={generalCfg.language} onChange={(e) => setGeneralCfg({ ...generalCfg, language: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Fuso Horário</label>
              <input value={generalCfg.timezone} onChange={(e) => setGeneralCfg({ ...generalCfg, timezone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Moeda Padrão</label>
              <select value={generalCfg.currency} onChange={(e) => setGeneralCfg({ ...generalCfg, currency: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200">
                <option value="AOA">AOA — Kwanza Angolano</option>
                <option value="USD">USD — Dólar Americano</option>
                <option value="EUR">EUR — Euro</option>
              </select>
            </div>
          </div>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
            Guardar Parâmetros Gerais
          </button>
        </form>
      )}

      {adminSection === 'org' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={createDepartment} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 h-fit">
            <h3 className="text-sm font-bold text-slate-900">Novo Departamento / Centro de Custo</h3>
            <input required placeholder="Código (ex: DEP-COM) *" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input required placeholder="Nome do Departamento *" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input placeholder="Filial / Localização" value={deptForm.branch} onChange={(e) => setDeptForm({ ...deptForm, branch: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input required placeholder="Centro de Custo *" value={deptForm.costCenter} onChange={(e) => setDeptForm({ ...deptForm, costCenter: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            <input placeholder="Responsável" value={deptForm.managerName} onChange={(e) => setDeptForm({ ...deptForm, managerName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <button type="submit" className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Adicionar Unidade</button>
          </form>

          <div className="lg:col-span-2">
            <DataTable
              rows={data.departments}
              columns={[
                { key: 'code', label: 'Código', render: (d) => <span className="font-mono font-bold">{d.code}</span> },
                { key: 'name', label: 'Departamento', render: (d) => <span className="font-semibold">{d.name}</span> },
                { key: 'branch', label: 'Filial', render: (d) => d.branch },
                { key: 'cc', label: 'Centro Custo', render: (d) => <span className="font-mono">{d.costCenter}</span> },
                { key: 'mgr', label: 'Responsável', render: (d) => d.managerName },
              ]}
              searchFilter={(d, q) => d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q)}
            />
          </div>
        </div>
      )}

      {adminSection === 'rbac' && (
        <div className="space-y-5">
          <form onSubmit={createCustomRole} className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Nome do Perfil *</label>
              <input required value={roleForm.name} onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })} placeholder="Ex: Operador NOC" className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Código *</label>
              <input required value={roleForm.code} onChange={(e) => setRoleForm({ ...roleForm, code: e.target.value })} placeholder="noc_operator" className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Âmbito de Dados</label>
              <select value={roleForm.dataScope} onChange={(e) => setRoleForm({ ...roleForm, dataScope: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="all">Global (Organização)</option>
                <option value="department">Departamento</option>
                <option value="team">Equipa</option>
                <option value="own">Próprio</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Descrição</label>
              <input value={roleForm.description} onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            </div>
            <button type="submit" className="py-2 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold">Criar Perfil RBAC</button>
          </form>

          <DataTable
            rows={data.roles}
            columns={[
              { key: 'name', label: 'Perfil RBAC', render: (r) => <span className="font-bold text-slate-900">{r.name}</span> },
              { key: 'code', label: 'Código', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
              { key: 'scope', label: 'Âmbito', render: (r) => <StatusTag value={r.dataScope} /> },
              { key: 'desc', label: 'Descrição', render: (r) => r.description },
              {
                key: 'mods',
                label: 'Módulos Autorizados',
                align: 'right',
                render: (r) =>
                  r.permissionsJson?.['*']
                    ? `Todos (${MODULES_CATALOG.length})`
                    : Object.values(r.permissionsJson || {}).filter((arr: any) => Array.isArray(arr) && arr.length > 0).length,
              },
            ]}
            searchFilter={(r, q) => r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)}
          />
        </div>
      )}

      {adminSection === 'workflows' && (
        <div className="space-y-5">
          <form onSubmit={createWorkflow} className="bg-white rounded-2xl border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Nome da Regra *</label>
              <input required value={wfForm.name} onChange={(e) => setWfForm({ ...wfForm, name: e.target.value })} placeholder="Ex: Escalonamento Auto" className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Entidade</label>
              <select value={wfForm.triggerEntity} onChange={(e) => setWfForm({ ...wfForm, triggerEntity: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="Ticket">Ticket</option>
                <option value="Mudança">Mudança</option>
                <option value="Activo">Activo</option>
                <option value="Contrato">Contrato</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">SE (Condição) *</label>
              <input required value={wfForm.conditionExpr} onChange={(e) => setWfForm({ ...wfForm, conditionExpr: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">ENTÃO (Acção) *</label>
              <input required value={wfForm.actionExpr} onChange={(e) => setWfForm({ ...wfForm, actionExpr: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            </div>
            <button type="submit" className="py-2 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5">
              <Workflow className="w-3.5 h-3.5 text-amber-400" />
              <span>Criar Regra</span>
            </button>
          </form>

          <DataTable
            rows={data.workflows}
            columns={[
              { key: 'code', label: 'Código', render: (w) => <span className="font-mono font-bold">{w.code}</span> },
              {
                key: 'name',
                label: 'Regra & Condição SE → ENTÃO',
                render: (w) => (
                  <div>
                    <p className="font-semibold text-slate-900">{w.name}</p>
                    <p className="text-[11px] text-slate-600">
                      <span className="font-mono text-amber-700">{w.conditionExpr}</span> → {w.actionExpr}
                    </p>
                  </div>
                ),
              },
              { key: 'ent', label: 'Entidade', render: (w) => w.triggerEntity },
              { key: 'exec', label: 'Execuções', align: 'right', render: (w) => w.executionCount },
              {
                key: 'act',
                label: 'Estado',
                render: (w) => (
                  <button
                    type="button"
                    onClick={() => toggleWorkflow(w.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                      w.active ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                    <span>{w.active ? 'Activa' : 'Pausada'}</span>
                  </button>
                ),
              },
            ]}
            searchFilter={(w, q) => w.name.toLowerCase().includes(q) || w.code.toLowerCase().includes(q)}
          />
        </div>
      )}

      {adminSection === 'integrations' && (
        <DataTable
          rows={data.integrations}
          columns={[
            { key: 'code', label: 'Código', render: (i) => <span className="font-mono font-bold">{i.code}</span> },
            { key: 'name', label: 'Integração', render: (i) => <span className="font-semibold">{i.name}</span> },
            { key: 'type', label: 'Protocolo / Tipo', render: (i) => i.integrationType },
            { key: 'url', label: 'Endpoint', render: (i) => <span className="font-mono text-[11px]">{i.endpointUrl}</span> },
            { key: 'auth', label: 'Autenticação', render: (i) => i.authMode },
            { key: 'status', label: 'Estado', render: (i) => <StatusTag value={i.status} /> },
          ]}
          searchFilter={(i, q) => i.name.toLowerCase().includes(q) || i.integrationType.toLowerCase().includes(q)}
        />
      )}

      {adminSection === 'audit' && (
        <div className="space-y-3">
          <div className="p-3 rounded-xl bg-slate-900 text-slate-200 text-xs flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Trilha imutável de auditoria: todas as autenticações, alterações, aprovações e exportações ficam registadas.</span>
          </div>
          <DataTable
            rows={data.auditLogs}
            columns={[
              { key: 'dt', label: 'Data / Hora', render: (a) => <span className="font-mono text-[11px]">{formatDateTimePt(a.createdAt)}</span> },
              { key: 'actor', label: 'Utilizador', render: (a) => <span className="font-mono text-xs">{a.actorEmail}</span> },
              { key: 'role', label: 'Perfil', render: (a) => a.actorRole },
              { key: 'op', label: 'Operação', render: (a) => <span className="font-mono font-bold">{a.operation}</span> },
              { key: 'ent', label: 'Entidade / ID', render: (a) => `${a.entityType} · ${a.entityId}` },
              { key: 'res', label: 'Resultado', render: (a) => <StatusTag value={a.result} /> },
            ]}
            searchFilter={(a, q) =>
              a.actorEmail.toLowerCase().includes(q) ||
              a.operation.toLowerCase().includes(q) ||
              a.entityType.toLowerCase().includes(q) ||
              a.entityId.toLowerCase().includes(q)
            }
          />
        </div>
      )}
        </>
      )}
    </ModuleFrame>
  );
};
