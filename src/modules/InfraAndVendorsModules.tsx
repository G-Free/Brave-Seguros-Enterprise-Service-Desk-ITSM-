import React, { useEffect, useState } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import { apiFetch, formatCurrency } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

// ============================================================================
// MODULE 11 — USER & ACCESS MANAGEMENT (RBAC & Directory)
// ============================================================================
export const UserAccessModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [data, setData] = useState<{ users: any[]; roles: any[]; departments: any[]; teams: any[] }>({
    users: [],
    roles: [],
    departments: [],
    teams: [],
  });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [form, setForm] = useState({ fullName: '', email: '', roleId: '', departmentId: '', jobTitle: '', mfaEnabled: true });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/users');
      setData(res);
      if (res.roles.length && !form.roleId) {
        setForm((f) => ({
          ...f,
          roleId: String(res.roles[res.roles.length - 3]?.id || res.roles[0].id),
          departmentId: String(res.departments[0]?.id || ''),
        }));
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar directório', e.message);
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
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(form) });
      onNotify('success', 'Colaborador criado no directório corporativo');
      setForm({ ...form, fullName: '', email: '', jobTitle: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao criar utilizador', e.message);
    }
  };

  const toggleStatus = async (u: any) => {
    const next = u.status === 'Activo' ? 'Bloqueado' : 'Activo';
    try {
      await apiFetch(`/api/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
      onNotify('success', `Utilizador ${u.fullName} alterado para ${next}`);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao alterar estado', e.message);
    }
  };

  const changeRole = async (u: any, roleId: number) => {
    try {
      await apiFetch(`/api/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ roleId }) });
      onNotify('success', `Perfil RBAC actualizado para ${u.fullName}`);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao alterar perfil', e.message);
    }
  };

  return (
    <ModuleFrame
      moduleNumber="11"
      title="User & Access Management"
      description="Directório de colaboradores, unidades orgânicas, equipas de suporte, controlo RBAC, MFA e estado de contas."
      kpis={[
        { label: 'Total Utilizadores', value: data.users.length },
        { label: 'Activos', value: data.users.filter((u) => u.status === 'Activo').length, tone: 'emerald' },
        { label: 'MFA Activo', value: data.users.filter((u) => u.mfaEnabled).length, tone: 'indigo' },
        { label: 'Bloqueados / Inact.', value: data.users.filter((u) => u.status !== 'Activo').length, tone: 'red' },
        { label: 'Perfis RBAC', value: data.roles.length },
        { label: 'Equipas Suporte', value: data.teams.length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Colaborador"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Utilizadores & Controlo de Acessos RBAC',
          reference: `REL-IAM-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Nome', 'Email', 'Função', 'Perfil RBAC', 'MFA', 'Estado'],
          rows: data.users.map((u) => [
            u.fullName,
            u.email,
            u.jobTitle,
            data.roles.find((r) => r.id === u.roleId)?.name || '—',
            u.mfaEnabled ? 'Sim' : 'Não',
            u.status,
          ]),
        })
      }
    >
      {tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Cadastrar Colaborador & Acesso RBAC</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input required placeholder="Nome Completo *" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input required type="email" placeholder="Email Institucional *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <input placeholder="Cargo / Função" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={form.mfaEnabled} onChange={(e) => setForm({ ...form, mfaEnabled: e.target.checked })} />
            <span>Exigir Autenticação Multifactor (MFA)</span>
          </label>
          <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Criar Conta</button>
        </form>
      ) : (
        <DataTable
          rows={data.users}
          loading={loading}
          columns={[
            {
              key: 'name',
              label: 'Colaborador',
              render: (u) => (
                <div>
                  <p className="font-semibold text-slate-900">{u.fullName}</p>
                  <p className="text-[11px] font-mono text-slate-500">{u.email}</p>
                </div>
              ),
            },
            {
              key: 'role',
              label: 'Perfil RBAC',
              render: (u) => (
                <select
                  value={u.roleId}
                  onChange={(e) => changeRole(u, Number(e.target.value))}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs"
                >
                  {data.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              ),
            },
            {
              key: 'dept',
              label: 'Departamento',
              render: (u) => data.departments.find((d) => d.id === u.departmentId)?.name || '—',
            },
            { key: 'mfa', label: 'MFA', render: (u) => (u.mfaEnabled ? 'Activo' : 'Opcional') },
            { key: 'status', label: 'Estado', render: (u) => <StatusTag value={u.status} /> },
            {
              key: 'act',
              label: 'Segurança',
              render: (u) => (
                <button
                  type="button"
                  onClick={() => toggleStatus(u)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold"
                >
                  {u.status === 'Activo' ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  <span>{u.status === 'Activo' ? 'Bloquear' : 'Desbloquear'}</span>
                </button>
              ),
            },
          ]}
          searchFilter={(u, q) => u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)}
        />
      )}
    </ModuleFrame>
  );
};

// ============================================================================
// MODULE 12 — IT OPERATIONS MANAGEMENT
// ============================================================================
export const ItOperationsModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [selectedOp, setSelectedOp] = useState<any | null>(null);
  const [opNote, setOpNote] = useState('');
  const [form, setForm] = useState({ targetName: '', targetType: 'Servidor', maintenanceWindow: 'Domingos 02:00–04:00 WAT' });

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

  return (
    <ModuleFrame
      moduleNumber="12"
      title="IT Operations Management"
      description="Monitorização operacional de servidores, aplicações, redes, capacidade, desempenho e janelas de manutenção."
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
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Operações de TI & Disponibilidade',
          reference: `REL-OPS-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Infra-estrutura', 'Tipo', 'Uptime %', 'CPU %', 'Memória %', 'Latência', 'Estado'],
          rows: rows.map((r) => [r.checkCode, r.targetName, r.targetType, r.availabilityPct, r.cpuLoad, r.memoryLoad, `${r.latencyMs}ms`, r.status]),
        })
      }
    >
      {tab === 'create' ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-xl space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Registar Monitorização de Infra-estrutura</h3>
          <input required placeholder="Nome do Servidor / Serviço *" value={form.targetName} onChange={(e) => setForm({ ...form, targetName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
          <select value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
            <option value="Servidor">Servidor</option>
            <option value="Aplicação">Aplicação</option>
            <option value="Rede">Rede</option>
            <option value="Base de Dados">Base de Dados</option>
          </select>
          <input placeholder="Janela de Manutenção" value={form.maintenanceWindow} onChange={(e) => setForm({ ...form, maintenanceWindow: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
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
                  <p className="text-[11px] text-slate-500">{r.capacityNote || r.maintenanceWindow}</p>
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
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

// ============================================================================
// MODULE 13 — CONTRACT & VENDOR MANAGEMENT
// ============================================================================
export const ContractsVendorsModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [data, setData] = useState<{ vendors: any[]; contracts: any[] }>({ vendors: [], contracts: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [selectedContract, setSelectedContract] = useState<any | null>(null);
  const [vendorForm, setVendorForm] = useState({ name: '', taxId: '', category: 'Serviços TI', contactName: '', contactEmail: '' });
  const [contractForm, setContractForm] = useState({
    vendorId: '',
    title: '',
    servicesCovered: '',
    contractValue: '10000000',
    currency: 'AOA',
    endDate: '2027-12-31',
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/api/contracts-vendors');
      setData(res);
      if (res.vendors.length && !contractForm.vendorId) {
        setContractForm((f) => ({ ...f, vendorId: String(res.vendors[0].id) }));
      }
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar contratos e fornecedores', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/contracts', { method: 'POST', body: JSON.stringify(contractForm) });
      onNotify('success', 'Contrato registado');
      setContractForm({ ...contractForm, title: '', servicesCovered: '' });
      setTab('records');
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar contrato', e.message);
    }
  };

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/vendors', { method: 'POST', body: JSON.stringify(vendorForm) });
      onNotify('success', 'Fornecedor registado no directório');
      setVendorForm({ name: '', taxId: '', category: 'Serviços TI', contactName: '', contactEmail: '' });
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao registar fornecedor', e.message);
    }
  };

  const handleUpdateContract = async (id: number, status: string, endDate?: string) => {
    try {
      const up = await apiFetch(`/api/contracts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(endDate ? { endDate } : {}) }),
      });
      setSelectedContract(up);
      onNotify('success', `Contrato actualizado para "${status}"`);
      load();
    } catch (e: any) {
      onNotify('error', 'Erro ao actualizar contrato', e.message);
    }
  };

  return (
    <ModuleFrame
      moduleNumber="13"
      title="Contract & Vendor Management"
      description="Cadastro de fornecedores tecnológicos, contratos, valores, vigências, renovações, SLA contratuais e alertas de vencimento."
      alerts={
        data.contracts.some((c) => c.status === 'A Vencer')
          ? [{ label: `${data.contracts.filter((c) => c.status === 'A Vencer').length} contrato(s) próximo(s) do vencimento`, severity: 'warning' }]
          : []
      }
      kpis={[
        { label: 'Fornecedores', value: data.vendors.length },
        { label: 'Contratos', value: data.contracts.length },
        { label: 'Vigentes', value: data.contracts.filter((c) => c.status === 'Vigente').length, tone: 'emerald' },
        { label: 'A Vencer', value: data.contracts.filter((c) => c.status === 'A Vencer').length, tone: 'amber' },
        { label: 'Expirados', value: data.contracts.filter((c) => c.status === 'Expirado').length, tone: 'red' },
        { label: 'Score Médio Forn.', value: data.vendors.length ? `${Math.round(data.vendors.reduce((s, v) => s + v.performanceScore, 0) / data.vendors.length)}%` : '—', tone: 'indigo' },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', 'create', 'reports']}
      createLabel="Novo Contrato"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Contratos & Fornecedores Tecnológicos',
          reference: `REL-CTR-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Código', 'Título', 'Fornecedor', 'Valor', 'Vigência Fim', 'SLA', 'Estado'],
          rows: data.contracts.map((c) => [
            c.contractCode,
            c.title,
            data.vendors.find((v) => v.id === c.vendorId)?.name || '—',
            formatCurrency(c.contractValue, c.currency),
            c.endDate,
            c.contractualSla,
            c.status,
          ]),
        })
      }
    >
      {tab === 'create' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleCreateContract} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Registar Novo Contrato Tecnológico</h3>
            <select value={contractForm.vendorId} onChange={(e) => setContractForm({ ...contractForm, vendorId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs">
              {data.vendors.map((v) => <option key={v.id} value={v.id}>{v.code} — {v.name}</option>)}
            </select>
            <input required placeholder="Título do Contrato *" value={contractForm.title} onChange={(e) => setContractForm({ ...contractForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <input placeholder="Serviços Abrangidos" value={contractForm.servicesCovered} onChange={(e) => setContractForm({ ...contractForm, servicesCovered: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <div className="grid grid-cols-3 gap-3">
              <input type="number" placeholder="Valor" value={contractForm.contractValue} onChange={(e) => setContractForm({ ...contractForm, contractValue: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
              <select value={contractForm.currency} onChange={(e) => setContractForm({ ...contractForm, currency: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs">
                <option value="AOA">AOA</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
              <input type="date" value={contractForm.endDate} onChange={(e) => setContractForm({ ...contractForm, endDate: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
            </div>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Guardar Contrato</button>
          </form>

          <form onSubmit={handleCreateVendor} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Cadastrar Novo Fornecedor</h3>
            <input required placeholder="Nome / Razão Social *" value={vendorForm.name} onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="NIF" value={vendorForm.taxId} onChange={(e) => setVendorForm({ ...vendorForm, taxId: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono" />
              <input placeholder="Categoria" value={vendorForm.category} onChange={(e) => setVendorForm({ ...vendorForm, category: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input placeholder="Pessoa de Contacto" value={vendorForm.contactName} onChange={(e) => setVendorForm({ ...vendorForm, contactName: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
              <input type="email" placeholder="Email de Contacto" value={vendorForm.contactEmail} onChange={(e) => setVendorForm({ ...vendorForm, contactEmail: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 text-xs" />
            </div>
            <button type="submit" className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Registar Fornecedor</button>
          </form>
        </div>
      ) : tab === 'overview' ? (
        <DataTable
          rows={data.vendors}
          loading={loading}
          columns={[
            { key: 'code', label: 'Código', render: (v) => <span className="font-mono font-bold">{v.code}</span> },
            { key: 'name', label: 'Fornecedor', render: (v) => <span className="font-semibold">{v.name}</span> },
            { key: 'cat', label: 'Categoria', render: (v) => v.category },
            { key: 'contact', label: 'Contacto', render: (v) => `${v.contactName} (${v.contactEmail})` },
            { key: 'score', label: 'Avaliação', align: 'right', render: (v) => `${v.performanceScore}/100` },
            { key: 'status', label: 'Estado', render: (v) => <StatusTag value={v.status} /> },
          ]}
          searchFilter={(v, q) => v.name.toLowerCase().includes(q) || v.code.toLowerCase().includes(q)}
        />
      ) : (
        <DataTable
          rows={data.contracts}
          loading={loading}
          columns={[
            { key: 'code', label: 'Contrato', render: (c) => <span className="font-mono font-bold">{c.contractCode}</span> },
            {
              key: 'title',
              label: 'Objecto & Fornecedor',
              render: (c) => (
                <div>
                  <p className="font-semibold text-slate-900">{c.title}</p>
                  <p className="text-[11px] text-slate-500">
                    {data.vendors.find((v) => v.id === c.vendorId)?.name || '—'} · SLA: {c.contractualSla}
                  </p>
                </div>
              ),
            },
            { key: 'val', label: 'Valor', align: 'right', render: (c) => formatCurrency(c.contractValue, c.currency) },
            { key: 'end', label: 'Vencimento', render: (c) => <span className="font-mono text-xs">{c.endDate}</span> },
            { key: 'status', label: 'Estado', render: (c) => <StatusTag value={c.status} /> },
          ]}
          searchFilter={(c, q) => c.contractCode.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)}
          onRowClick={(c) => setSelectedContract(c)}
        />
      )}

      {selectedContract && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-amber-400">{selectedContract.contractCode}</p>
                <h3 className="text-base font-bold">{selectedContract.title}</h3>
              </div>
              <button type="button" onClick={() => setSelectedContract(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p><strong>Valor:</strong> {formatCurrency(selectedContract.contractValue, selectedContract.currency)}</p>
                <p><strong>Vencimento:</strong> <span className="font-mono">{selectedContract.endDate}</span></p>
                <p><strong>SLA:</strong> {selectedContract.contractualSla}</p>
                <p><strong>Estado:</strong> <StatusTag value={selectedContract.status} /></p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleUpdateContract(selectedContract.id, 'Vigente', '2028-12-31')}
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white font-semibold"
                >
                  Renovar (+1 Ano / Vigente)
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateContract(selectedContract.id, 'A Vencer')}
                  className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold"
                >
                  Marcar A Vencer
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateContract(selectedContract.id, 'Expirado')}
                  className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-red-800 font-semibold"
                >
                  Encerrar / Expirado
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </ModuleFrame>
  );
};
