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
  Copy,
  KeyRound,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { AuthUser, MODULES_CATALOG } from '../types/itsm';
import { StatusTag } from '../components/BrandUI';
import { DataTable } from '../components/DataTable';
import { BarChartBlock, ChartCard, DonutChartBlock, countBy } from '../components/Charts';
import { ModuleFrame, ModuleSubTab } from '../components/ModuleFrame';
import { can } from '../lib/permissions';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

interface DirUser {
  id: number;
  email: string;
  fullName: string;
  roleId: number;
  departmentId: number | null;
  teamId: number | null;
  jobTitle: string;
  phone: string | null;
  mfaEnabled: boolean;
  status: string;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  mustChangePassword: boolean;
  hasPassword: boolean;
  createdAt: string;
}
interface Role {
  id: number;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  dataScope: string;
  permissionsJson: Record<string, string[]>;
  userCount: number;
}
interface Directory {
  users: DirUser[];
  roles: Role[];
  departments: Array<{ id: number; name: string; code?: string; branch?: string; costCenter?: string; managerName?: string }>;
  teams: Array<{ id: number; name: string; departmentId: number | null; supportLevel?: string; leadName?: string }>;
}
interface AuditRow {
  id: number;
  actorEmail: string;
  operation: string;
  entityType: string;
  entityId: string;
  origin: string;
  result: string;
  createdAt: string;
}

const OPERATIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'admin'] as const;
const OP_LABELS: Record<string, string> = {
  view: 'Ver', create: 'Criar', edit: 'Editar', delete: 'Eliminar', approve: 'Aprovar', export: 'Exportar', admin: 'Admin',
};
const SCOPE_LABELS: Record<string, string> = {
  own: 'Próprios registos', team: 'Equipa', department: 'Departamento', all: 'Toda a organização',
};
const PERMISSION_MODULES = [
  ...MODULES_CATALOG.map((m) => ({ id: m.id, label: m.mergedInto ? `${MODULES_CATALOG.find((h) => h.id === m.mergedInto)?.shortTitle} › ${m.shortTitle}` : m.shortTitle })),
  { id: 'ai-assistant', label: 'IA · Assistente Inteligente' },
].filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i);

const OPERATION_LABELS: Record<string, string> = {
  LOGIN: 'Início de sessão', LOGOUT: 'Fim de sessão', LOGIN_FAILED: 'Tentativa de login falhada',
  CREATE: 'Conta criada', UPDATE_PROFILE: 'Perfil actualizado', UPDATE_ACCESS: 'Acesso alterado',
  PASSWORD_CHANGE: 'Palavra-passe alterada', PASSWORD_RESET_BY_ADMIN: 'Palavra-passe redefinida pelo administrador',
  ACCOUNT_UNLOCK: 'Conta desbloqueada', MFA_ENABLED: 'MFA activado', MFA_DISABLED: 'MFA desactivado',
  MFA_RESET_BY_ADMIN: 'MFA reposto pelo administrador', SESSIONS_REVOKED: 'Sessões terminadas', ADMIN_BOOTSTRAP: 'Activação inicial',
};

const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white disabled:bg-slate-50 disabled:text-slate-500';
const btnCls = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold disabled:opacity-50';

function isLocked(u: DirUser) {
  return Boolean(u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now());
}

export const UserAccessModule: React.FC<{
  user: AuthUser;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, onNotify, onOpenExport }) => {
  const [data, setData] = useState<Directory>({ users: [], roles: [], departments: [], teams: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ModuleSubTab>('records');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [secret, setSecret] = useState<{ title: string; email: string; password: string } | null>(null);

  const perms = user.permissions || {};
  const has = (mod: string, op: string) =>
    user.roleCode === 'super_admin' || Boolean(perms['*']?.includes('*') || perms[mod]?.includes(op) || perms[mod]?.includes('*'));
  const canCreate = has('user-access', 'create');
  const canEdit = has('user-access', 'edit');
  const canAdminRoles = has('system-admin', 'admin');

  const roleById = useMemo(() => Object.fromEntries(data.roles.map((r) => [r.id, r])), [data.roles]);
  const deptById = useMemo(() => Object.fromEntries(data.departments.map((d) => [d.id, d.name])), [data.departments]);

  const load = async () => {
    setLoading(true);
    try {
      setData(await apiFetch<Directory>('/api/users'));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar directório', e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const stats = useMemo(() => {
    const u = data.users;
    const stale = Date.now() - 30 * 86400000;
    return {
      total: u.length,
      active: u.filter((x) => x.status === 'Activo').length,
      blocked: u.filter((x) => x.status !== 'Activo').length,
      locked: u.filter(isLocked).length,
      mfa: u.filter((x) => x.mfaEnabled).length,
      pendingPwd: u.filter((x) => x.mustChangePassword || !x.hasPassword).length,
      neverOrStale: u.filter((x) => x.status === 'Activo' && (!x.lastLoginAt || new Date(x.lastLoginAt).getTime() < stale)).length,
    };
  }, [data.users]);

  const selected = data.users.find((u) => u.id === selectedId) || null;

  return (
    <ModuleFrame
      title="Gestão de Utilizadores & Acessos"
      description="Contas de acesso à plataforma: criação, perfil, perfis RBAC, estado, palavras-passe, MFA, sessões e auditoria. Só entra quem o administrador criar."
      alerts={[
        ...(stats.locked ? [{ label: `${stats.locked} conta(s) bloqueada(s) por tentativas falhadas`, severity: 'critical' as const }] : []),
        ...(stats.total - stats.mfa > 0 ? [{ label: `${stats.total - stats.mfa} utilizador(es) sem MFA`, severity: 'warning' as const }] : []),
      ]}
      kpis={[
        { label: 'Utilizadores', value: stats.total },
        { label: 'Activos', value: stats.active, tone: 'emerald' },
        { label: 'Bloqueados / Inactivos', value: stats.blocked, tone: 'red' },
        { label: 'Com MFA', value: stats.mfa, tone: 'indigo' },
        { label: 'Palavra-passe pendente', value: stats.pendingPwd, tone: 'amber' },
        { label: 'Perfis RBAC', value: data.roles.length },
      ]}
      activeTab={tab}
      onTabChange={setTab}
      availableTabs={['overview', 'records', ...(canCreate ? (['create'] as ModuleSubTab[]) : []), 'history', 'settings']}
      tabLabelOverrides={{ history: 'Estrutura orgânica' }}
      canCreate={canCreate}
      createLabel="Novo Utilizador"
      onCreateClick={() => setTab('create')}
      onExportClick={() =>
        onOpenExport({
          title: 'Relatório de Utilizadores & Controlo de Acessos',
          reference: `REL-IAM-${new Date().toISOString().slice(0, 10)}`,
          issuedBy: user.fullName,
          columns: ['Nome', 'Email', 'Perfil RBAC', 'Departamento', 'MFA', 'Último acesso', 'Estado'],
          rows: data.users.map((u) => [
            u.fullName,
            u.email,
            roleById[u.roleId]?.name || '—',
            (u.departmentId && deptById[u.departmentId]) || '—',
            u.mfaEnabled ? 'Sim' : 'Não',
            u.lastLoginAt ? formatDateTimePt(u.lastLoginAt) : 'Nunca',
            u.status,
          ]),
        })
      }
    >
      {tab === 'history' && <OrgStructure data={data} canAdmin={can(user, 'user-access', 'admin') || can(user, 'system-admin', 'admin')} onNotify={onNotify} reload={load} />}

      {tab === 'overview' && <Overview data={data} stats={stats} roleById={roleById} deptById={deptById} onOpen={(id) => { setSelectedId(id); setTab('records'); }} />}

      {tab === 'records' && (
        <DataTable
          rows={data.users}
          loading={loading}
          searchPlaceholder="Pesquisar por nome, email ou função..."
          onRowClick={(u) => setSelectedId(u.id)}
          filterOptions={{ label: 'Estado', values: ['Activo', 'Bloqueado', 'Desactivado', 'Suspenso'], getValue: (u) => u.status }}
          columns={[
            {
              key: 'name',
              label: 'Utilizador',
              sortable: true,
              sortValue: (u) => u.fullName,
              render: (u) => (
                <div>
                  <p className="font-semibold text-slate-900">{u.fullName}</p>
                  <p className="text-[11px] font-mono text-slate-500">{u.email}</p>
                </div>
              ),
            },
            { key: 'role', label: 'Perfil RBAC', sortable: true, sortValue: (u) => roleById[u.roleId]?.name || '', render: (u) => roleById[u.roleId]?.name || '—' },
            { key: 'dept', label: 'Departamento', render: (u) => (u.departmentId && deptById[u.departmentId]) || '—' },
            {
              key: 'security',
              label: 'Segurança',
              render: (u) => (
                <div className="flex flex-wrap gap-1">
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${u.mfaEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                    {u.mfaEnabled ? 'MFA' : 'Sem MFA'}
                  </span>
                  {isLocked(u) && <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-red-50 text-red-700">Bloqueio temporário</span>}
                  {(u.mustChangePassword || !u.hasPassword) && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-700">
                      {u.hasPassword ? 'Troca pendente' : 'Sem palavra-passe'}
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: 'last',
              label: 'Último acesso',
              sortable: true,
              sortValue: (u) => (u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : 0),
              render: (u) => (u.lastLoginAt ? formatDateTimePt(u.lastLoginAt) : <span className="text-slate-400">Nunca</span>),
            },
            { key: 'status', label: 'Estado', render: (u) => <StatusTag value={u.status} /> },
          ]}
          searchFilter={(u, q) =>
            u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.jobTitle || '').toLowerCase().includes(q)
          }
        />
      )}

      {tab === 'create' && canCreate && (
        <CreateUserForm
          data={data}
          actor={user}
          onNotify={onNotify}
          onCreated={(created, tempPwd) => {
            load();
            setTab('records');
            setSelectedId(created.id);
            if (tempPwd) setSecret({ title: 'Conta criada', email: created.email, password: tempPwd });
          }}
        />
      )}

      {tab === 'settings' && <RolesMatrix data={data} actor={user} canAdmin={canAdminRoles} onNotify={onNotify} onChanged={load} />}

      {selected && (
        <UserDrawer
          key={selected.id}
          target={selected}
          data={data}
          actor={user}
          canEdit={canEdit}
          onClose={() => setSelectedId(null)}
          onNotify={onNotify}
          onChanged={load}
          onSecret={(password) => setSecret({ title: 'Palavra-passe redefinida', email: selected.email, password })}
        />
      )}

      {secret && <SecretModal {...secret} onClose={() => setSecret(null)} />}
    </ModuleFrame>
  );
};

// ---------------------------------------------------------------------------
const Overview: React.FC<{
  data: Directory;
  stats: Record<string, number>;
  roleById: Record<number, Role>;
  deptById: Record<number, string>;
  onOpen: (id: number) => void;
}> = ({ data, stats, roleById, deptById, onOpen }) => {
  const byRole = data.roles.filter((r) => r.userCount > 0).sort((a, b) => b.userCount - a.userCount);
  const byDept = Object.entries(
    data.users.reduce<Record<string, number>>((acc, u) => {
      const k = (u.departmentId && deptById[u.departmentId]) || 'Sem departamento';
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);
  const attention = data.users.filter((u) => isLocked(u) || !u.mfaEnabled || u.mustChangePassword || !u.hasPassword).slice(0, 8);
  const max = Math.max(1, ...byRole.map((r) => r.userCount), ...byDept.map((d) => d[1]));

  const Bars = ({ items }: { items: Array<[string, number]> }) => (
    <div className="space-y-2">
      {items.map(([label, n]) => (
        <div key={label} className="text-xs">
          <div className="flex justify-between text-slate-700"><span>{label}</span><span className="font-semibold">{n}</span></div>
          <div className="h-1.5 rounded-full bg-slate-100 mt-1"><div className="h-1.5 rounded-full bg-slate-800" style={{ width: `${(n / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Utilizadores por perfil RBAC</h3>
        <Bars items={byRole.map((r) => [r.name, r.userCount])} />
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-3">Utilizadores por departamento</h3>
        <Bars items={byDept} />
      </div>
      <ChartCard title="Estado das contas" empty={!data.users.length}>
        <DonutChartBlock data={countBy(data.users, (u) => (isLocked(u) ? 'Bloqueado' : u.status))} />
      </ChartCard>
      <ChartCard title="Segurança de acesso" subtitle="Contas activas">
        <BarChartBlock
          horizontal
          height={200}
          data={[
            { name: 'Com MFA', value: data.users.filter((u) => u.status === 'Activo' && u.mfaEnabled).length },
            { name: 'Sem MFA', value: data.users.filter((u) => u.status === 'Activo' && !u.mfaEnabled).length },
            { name: 'Troca pendente', value: data.users.filter((u) => u.status === 'Activo' && u.mustChangePassword).length },
            { name: 'Sem acesso 30d', value: stats.neverOrStale || 0 },
          ]}
          bars={[{ key: 'value', label: 'Contas', color: '#0f172a' }]}
        />
      </ChartCard>
      <ChartCard title="Âmbito de dados dos perfis" empty={!data.roles.length}>
        <DonutChartBlock semantic={false} data={countBy(data.roles.filter((r) => r.userCount > 0), (r) => ({ all: 'Global', department: 'Departamento', team: 'Equipa', own: 'Próprio' } as Record<string, string>)[r.dataScope] || r.dataScope)} />
      </ChartCard>
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h3 className="text-sm font-bold text-slate-900 mb-1">Requer atenção</h3>
        <p className="text-[11px] text-slate-500 mb-3">
          {stats.neverOrStale} conta(s) activa(s) sem acesso há mais de 30 dias.
        </p>
        <ul className="space-y-2">
          {attention.length === 0 && <li className="text-xs text-slate-500">Sem pendências de segurança.</li>}
          {attention.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => onOpen(u.id)} className="w-full text-left text-xs hover:bg-slate-50 rounded-lg p-1.5">
                <span className="font-semibold text-slate-900">{u.fullName}</span>
                <span className="block text-[11px] text-slate-500">
                  {[isLocked(u) && 'bloqueio temporário', !u.mfaEnabled && 'sem MFA', !u.hasPassword && 'sem palavra-passe', u.mustChangePassword && 'troca de palavra-passe pendente', roleById[u.roleId]?.name]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
const CreateUserForm: React.FC<{
  data: Directory;
  actor: AuthUser;
  onNotify: NotifyFn;
  onCreated: (u: DirUser, temporaryPassword?: string) => void;
}> = ({ data, actor, onNotify, onCreated }) => {
  const defaultRole = data.roles.find((r) => r.code === 'employee')?.id || data.roles[0]?.id || '';
  const [form, setForm] = useState({
    fullName: '', email: '', jobTitle: '', phone: '',
    roleId: String(defaultRole), departmentId: String(data.departments[0]?.id || ''), teamId: '',
    passwordMode: 'auto' as 'auto' | 'manual', initialPassword: '',
  });
  const [busy, setBusy] = useState(false);
  const assignable = data.roles.filter((r) => actor.roleCode === 'super_admin' || (r.code !== 'super_admin' && !r.permissionsJson?.['*']));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<DirUser & { temporaryPassword?: string }>('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: form.fullName, email: form.email, jobTitle: form.jobTitle || undefined, phone: form.phone || undefined,
          roleId: Number(form.roleId), departmentId: form.departmentId ? Number(form.departmentId) : null,
          teamId: form.teamId ? Number(form.teamId) : null,
          initialPassword: form.passwordMode === 'manual' ? form.initialPassword : undefined,
        }),
      });
      onNotify('success', 'Utilizador criado', `${res.fullName} terá de definir a sua palavra-passe no primeiro acesso.`);
      onCreated(res, res.temporaryPassword);
    } catch (err: any) {
      onNotify('error', 'Erro ao criar utilizador', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-5">
      <div>
        <h3 className="text-sm font-bold text-slate-900">Novo utilizador da plataforma</h3>
        <p className="text-[11px] text-slate-500">A conta fica activa de imediato. No primeiro acesso, o utilizador é obrigado a definir uma palavra-passe pessoal.</p>
      </div>
      <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <legend className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">Identificação</legend>
        <input required minLength={2} placeholder="Nome completo *" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} />
        <input required type="email" placeholder="Email institucional *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
        <input placeholder="Cargo / função" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className={inputCls} />
        <input placeholder="Telefone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} />
      </fieldset>
      <fieldset className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <legend className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">Acesso</legend>
        <label className="text-[11px] text-slate-600">Perfil RBAC *
          <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} className={inputCls}>
            {assignable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-slate-600">Departamento
          <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value, teamId: '' })} className={inputCls}>
            <option value="">—</option>
            {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-slate-600">Equipa de suporte
          <select value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} className={inputCls}>
            <option value="">—</option>
            {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {form.roleId && roleById(data, Number(form.roleId)) && (
          <p className="sm:col-span-3 text-[11px] text-slate-500">
            {roleById(data, Number(form.roleId))!.description} · Âmbito: {SCOPE_LABELS[roleById(data, Number(form.roleId))!.dataScope] || roleById(data, Number(form.roleId))!.dataScope}
          </p>
        )}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">Palavra-passe inicial</legend>
        <label className="flex items-center gap-2 text-xs">
          <input type="radio" checked={form.passwordMode === 'auto'} onChange={() => setForm({ ...form, passwordMode: 'auto' })} />
          Gerar palavra-passe temporária segura (recomendado — mostrada uma única vez)
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input type="radio" checked={form.passwordMode === 'manual'} onChange={() => setForm({ ...form, passwordMode: 'manual' })} />
          Definir manualmente
        </label>
        {form.passwordMode === 'manual' && (
          <input type="password" autoComplete="new-password" required minLength={10} placeholder="Mín. 10 caracteres, 3 tipos (maiúsc., minúsc., números, símbolos)" value={form.initialPassword} onChange={(e) => setForm({ ...form, initialPassword: e.target.value })} className={inputCls} />
        )}
      </fieldset>
      <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">
        {busy ? 'A criar…' : 'Criar utilizador'}
      </button>
    </form>
  );
};

function roleById(data: Directory, id: number) {
  return data.roles.find((r) => r.id === id);
}

// ---------------------------------------------------------------------------
const UserDrawer: React.FC<{
  target: DirUser;
  data: Directory;
  actor: AuthUser;
  canEdit: boolean;
  onClose: () => void;
  onNotify: NotifyFn;
  onChanged: () => void;
  onSecret: (password: string) => void;
}> = ({ target, data, actor, canEdit, onClose, onNotify, onChanged, onSecret }) => {
  const [form, setForm] = useState({
    fullName: target.fullName, email: target.email, jobTitle: target.jobTitle || '', phone: target.phone || '',
    roleId: String(target.roleId), departmentId: target.departmentId ? String(target.departmentId) : '',
    teamId: target.teamId ? String(target.teamId) : '', status: target.status,
  });
  const [busy, setBusy] = useState('');
  const [activity, setActivity] = useState<AuditRow[] | null>(null);
  const [confirm, setConfirm] = useState<null | { label: string; run: () => Promise<void> }>(null);

  const isSelf = target.id === actor.id;
  const targetRole = data.roles.find((r) => r.id === target.roleId);
  const privileged = Boolean(targetRole && (targetRole.code === 'super_admin' || targetRole.permissionsJson?.['*']));
  const canManage = canEdit && !isSelf && (actor.roleCode === 'super_admin' || !privileged);
  const assignable = data.roles.filter((r) => actor.roleCode === 'super_admin' || (r.code !== 'super_admin' && !r.permissionsJson?.['*']));

  useEffect(() => {
    apiFetch<AuditRow[]>(`/api/users/${target.id}/activity`).then(setActivity).catch(() => setActivity([]));
  }, [target.id]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e: any) {
      onNotify('error', 'Operação não concluída', e.message);
    } finally {
      setBusy('');
    }
  };

  const save = () =>
    run('save', async () => {
      await apiFetch(`/api/users/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: form.fullName, email: form.email, jobTitle: form.jobTitle, phone: form.phone,
          roleId: Number(form.roleId), departmentId: form.departmentId ? Number(form.departmentId) : null,
          teamId: form.teamId ? Number(form.teamId) : null, status: form.status,
        }),
      });
      onNotify('success', 'Utilizador actualizado', 'Alterações de perfil ou estado terminam as sessões abertas do utilizador.');
      onChanged();
    });

  const action = (path: string, label: string, success: string, withSecret = false) => () =>
    setConfirm({
      label,
      run: async () => {
        const res = await apiFetch<{ ok: boolean; temporaryPassword?: string }>(`/api/users/${target.id}/${path}`, { method: 'POST', body: '{}' });
        onNotify('success', success);
        if (withSecret && res.temporaryPassword) onSecret(res.temporaryPassword);
        onChanged();
      },
    });

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={onClose}>
      <aside role="dialog" aria-modal="true" className="w-full max-w-xl h-dvh max-h-dvh bg-white shadow-2xl overflow-y-auto overscroll-contain pb-10" onClick={(e) => e.stopPropagation()}>
        <header className="sticky top-0 bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-3 z-10">
          <div>
            <p className="text-sm font-bold text-slate-900">{target.fullName}</p>
            <p className="text-[11px] font-mono text-slate-500">{target.email}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5 items-center">
              <StatusTag value={target.status} />
              <span className="text-[11px] text-slate-500">{targetRole?.name}</span>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100" aria-label="Fechar"><X className="w-4 h-4" /></button>
        </header>

        <div className="p-5 space-y-6">
          {isSelf && (
            <p className="text-[11px] p-3 rounded-xl bg-indigo-50 text-indigo-800">
              Esta é a sua conta. Altere palavra-passe e MFA em ⚙️ Configurações no topo da página.
            </p>
          )}
          {!isSelf && canEdit && privileged && actor.roleCode !== 'super_admin' && (
            <p className="text-[11px] p-3 rounded-xl bg-amber-50 text-amber-800">Conta privilegiada: apenas o Super Administrador a pode gerir.</p>
          )}

          <section className="space-y-3">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" /> Dados e acesso</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-[11px] text-slate-600">Nome<input disabled={!canManage} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} /></label>
              <label className="text-[11px] text-slate-600">Email<input disabled={!canManage} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} /></label>
              <label className="text-[11px] text-slate-600">Cargo<input disabled={!canManage} value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className={inputCls} /></label>
              <label className="text-[11px] text-slate-600">Telefone<input disabled={!canManage} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} /></label>
              <label className="text-[11px] text-slate-600">Perfil RBAC
                <select disabled={!canManage} value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} className={inputCls}>
                  {(canManage ? assignable : data.roles).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">Estado da conta
                <select disabled={!canManage} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={inputCls}>
                  {['Activo', 'Bloqueado', 'Suspenso', 'Desactivado'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">Departamento
                <select disabled={!canManage} value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                  <option value="">—</option>
                  {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">Equipa
                <select disabled={!canManage} value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} className={inputCls}>
                  <option value="">—</option>
                  {data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
            </div>
            {canManage && (
              <button type="button" disabled={busy === 'save'} onClick={save} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">
                {busy === 'save' ? 'A guardar…' : 'Guardar alterações'}
              </button>
            )}
          </section>

          <section className="space-y-3">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Segurança da conta</h4>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50"><dt className="text-[10px] text-slate-500">MFA</dt><dd className="font-semibold">{target.mfaEnabled ? 'Activo' : 'Não configurado'}</dd></div>
              <div className="p-2.5 rounded-xl bg-slate-50"><dt className="text-[10px] text-slate-500">Palavra-passe</dt><dd className="font-semibold">{!target.hasPassword ? 'Não definida' : target.mustChangePassword ? 'Temporária (troca pendente)' : 'Definida'}</dd></div>
              <div className="p-2.5 rounded-xl bg-slate-50"><dt className="text-[10px] text-slate-500">Último acesso</dt><dd className="font-semibold">{target.lastLoginAt ? formatDateTimePt(target.lastLoginAt) : 'Nunca'}</dd></div>
              <div className="p-2.5 rounded-xl bg-slate-50"><dt className="text-[10px] text-slate-500">Tentativas falhadas</dt><dd className="font-semibold">{target.failedLoginAttempts}{isLocked(target) ? ` · bloqueado até ${formatDateTimePt(target.lockedUntil)}` : ''}</dd></div>
              <div className="p-2.5 rounded-xl bg-slate-50 col-span-2"><dt className="text-[10px] text-slate-500">Conta criada</dt><dd className="font-semibold">{formatDateTimePt(target.createdAt)}</dd></div>
            </dl>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnCls} onClick={action('reset-password', `Gerar nova palavra-passe temporária para ${target.fullName}? As sessões abertas serão terminadas.`, 'Palavra-passe redefinida', true)}>
                  <KeyRound className="w-3.5 h-3.5" /> Redefinir palavra-passe
                </button>
                <button type="button" className={btnCls} disabled={!isLocked(target) && target.failedLoginAttempts === 0} onClick={action('unlock', `Desbloquear a conta de ${target.fullName}?`, 'Conta desbloqueada')}>
                  <Unlock className="w-3.5 h-3.5" /> Desbloquear
                </button>
                <button type="button" className={btnCls} disabled={!target.mfaEnabled} onClick={action('reset-mfa', `Repor o MFA de ${target.fullName}? O utilizador terá de o configurar de novo.`, 'MFA reposto')}>
                  <ShieldOff className="w-3.5 h-3.5" /> Repor MFA
                </button>
                <button type="button" className={btnCls} onClick={action('revoke-sessions', `Terminar todas as sessões abertas de ${target.fullName}?`, 'Sessões terminadas')}>
                  <LogOut className="w-3.5 h-3.5" /> Terminar sessões
                </button>
                {target.status === 'Activo' ? (
                  <button type="button" className={`${btnCls} text-red-700`} onClick={() => setConfirm({ label: `Bloquear o acesso de ${target.fullName}?`, run: async () => { await apiFetch(`/api/users/${target.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Bloqueado' }) }); onNotify('success', 'Acesso bloqueado'); onChanged(); } })}>
                    <Lock className="w-3.5 h-3.5" /> Bloquear acesso
                  </button>
                ) : (
                  <button type="button" className={`${btnCls} text-emerald-700`} onClick={() => run('activate', async () => { await apiFetch(`/api/users/${target.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Activo' }) }); onNotify('success', 'Conta reactivada'); onChanged(); })}>
                    <Unlock className="w-3.5 h-3.5" /> Reactivar conta
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Actividade e auditoria</h4>
            {activity === null && <p className="text-xs text-slate-500">A carregar…</p>}
            {activity?.length === 0 && <p className="text-xs text-slate-500">Sem registos de actividade.</p>}
            <ol className="space-y-1.5">
              {activity?.map((a) => (
                <li key={a.id} className="text-xs flex gap-3 border-b border-slate-100 pb-1.5">
                  <span className="text-[10px] text-slate-500 w-28 shrink-0">{formatDateTimePt(a.createdAt)}</span>
                  <span className="flex-1">
                    <span className={`font-semibold ${a.result !== 'Sucesso' ? 'text-red-700' : 'text-slate-900'}`}>{OPERATION_LABELS[a.operation] || `${a.operation} · ${a.entityType} ${a.entityId}`}</span>
                    <span className="block text-[10px] text-slate-500">por {a.actorEmail} · {a.origin}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {confirm && (
          <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40">
            <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain">
              <div className="sticky top-0 z-10 bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold">Confirmar acção</h3>
          <button type="button" onClick={() => setConfirm(null)} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
              <div className="p-5 space-y-4">
              <p className="text-sm text-slate-800">{confirm.label}</p>
              <div className="flex justify-end gap-2">
                <button type="button" className={btnCls} onClick={() => setConfirm(null)}>Cancelar</button>
                <button
                  type="button"
                  disabled={busy === 'confirm'}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
                  onClick={async () => {
                    const c = confirm;
                    await run('confirm', c.run);
                    setConfirm(null);
                  }}
                >
                  Confirmar
                </button>
              </div>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};

// ---------------------------------------------------------------------------
const SecretModal: React.FC<{ title: string; email: string; password: string; onClose: () => void }> = ({ title, email, password, onClose }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40">
      <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain">
        <div className="sticky top-0 z-10 bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 space-y-4">
        <p className="text-xs text-slate-600">
          Palavra-passe temporária de <span className="font-mono">{email}</span>. É mostrada <strong>apenas agora</strong>: entregue-a ao utilizador por um canal seguro. No primeiro acesso será obrigado a definir uma palavra-passe pessoal.
        </p>
        <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-900 text-amber-300 font-mono text-sm select-all break-all">
          <span className="flex-1">{password}</span>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(password);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
            className="p-1.5 rounded-lg hover:bg-slate-700 text-white"
            aria-label="Copiar"
          >
            <Copy className="w-4 h-4" />
          </button>
        </div>
        {copied && <p className="text-[11px] text-emerald-700">Copiada para a área de transferência.</p>}
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Já registei, fechar</button>
        </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
const RolesMatrix: React.FC<{
  data: Directory;
  actor: AuthUser;
  canAdmin: boolean;
  onNotify: NotifyFn;
  onChanged: () => void;
}> = ({ data, actor, canAdmin, onNotify, onChanged }) => {
  const [roleId, setRoleId] = useState<number | null>(data.roles[0]?.id ?? null);
  const role = data.roles.find((r) => r.id === roleId) || null;
  const [draft, setDraft] = useState<{ name: string; description: string; dataScope: string; permissions: Record<string, string[]> } | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (role) setDraft({ name: role.name, description: role.description, dataScope: role.dataScope, permissions: JSON.parse(JSON.stringify(role.permissionsJson || {})) });
  }, [roleId, data.roles]);

  const isSuper = role?.code === 'super_admin';
  const editable = Boolean(canAdmin && role && !isSuper && (!role.isSystem || actor.roleCode === 'super_admin'));

  const toggle = (mod: string, op: string) => {
    if (!draft || !editable) return;
    const cur = new Set(draft.permissions[mod] || []);
    if (cur.has(op)) {
      cur.delete(op);
      if (op === 'view') OPERATIONS.forEach((o) => cur.delete(o)); // no other right without "view"
    } else {
      cur.add(op);
      cur.add('view');
    }
    setDraft({ ...draft, permissions: { ...draft.permissions, [mod]: OPERATIONS.filter((o) => cur.has(o)) } });
  };

  const save = async () => {
    if (!role || !draft) return;
    setBusy(true);
    try {
      await apiFetch(`/api/roles/${role.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: draft.name, description: draft.description, dataScope: draft.dataScope, permissionsJson: draft.permissions }),
      });
      onNotify('success', 'Perfil RBAC actualizado', 'As permissões aplicam-se de imediato a todos os utilizadores deste perfil.');
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Erro ao guardar perfil', e.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!role) return;
    setBusy(true);
    try {
      await apiFetch(`/api/roles/${role.id}`, { method: 'DELETE' });
      onNotify('success', 'Perfil removido');
      setRoleId(data.roles[0]?.id ?? null);
      onChanged();
    } catch (e: any) {
      onNotify('error', 'Não foi possível remover', e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-1 h-fit">
        <div className="flex items-center justify-between px-2 py-1">
          <h3 className="text-xs font-bold text-slate-900">Perfis RBAC</h3>
          {canAdmin && (
            <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-900">
              <Plus className="w-3.5 h-3.5" /> Novo
            </button>
          )}
        </div>
        {data.roles.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRoleId(r.id)}
            className={`w-full text-left px-2.5 py-2 rounded-xl text-xs ${r.id === roleId ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'}`}
          >
            <span className="font-semibold">{r.name}</span>
            <span className={`block text-[10px] ${r.id === roleId ? 'text-slate-300' : 'text-slate-500'}`}>
              {r.userCount} utilizador(es) · {r.isSystem ? 'sistema' : 'personalizado'}
            </span>
          </button>
        ))}
      </div>

      {role && draft && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 overflow-x-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-[11px] text-slate-600">Nome<input disabled={!editable} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputCls} /></label>
            <label className="text-[11px] text-slate-600 sm:col-span-2">Descrição<input disabled={!editable} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className={inputCls} /></label>
            <label className="text-[11px] text-slate-600">Âmbito dos dados
              <select disabled={!editable} value={draft.dataScope} onChange={(e) => setDraft({ ...draft, dataScope: e.target.value })} className={inputCls}>
                {Object.entries(SCOPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <p className="sm:col-span-2 text-[11px] text-slate-500 self-end">
              Código <span className="font-mono">{role.code}</span>
              {isSuper && ' · acesso total a todos os módulos (não editável).'}
              {!isSuper && role.isSystem && actor.roleCode !== 'super_admin' && ' · perfil de sistema (só o Super Administrador o pode alterar).'}
              {!canAdmin && ' · consulta (requer permissão de administração do sistema para editar).'}
            </p>
          </div>

          {!isSuper && (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-[10px] uppercase text-slate-500">
                  <th className="text-left py-2 pr-3">Módulo</th>
                  {OPERATIONS.map((op) => <th key={op} className="px-1.5 py-2 text-center">{OP_LABELS[op]}</th>)}
                </tr>
              </thead>
              <tbody>
                {PERMISSION_MODULES.map((m) => (
                  <tr key={m.id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3 text-slate-800 whitespace-nowrap">{m.label}</td>
                    {OPERATIONS.map((op) => (
                      <td key={op} className="text-center">
                        <input
                          type="checkbox"
                          aria-label={`${m.label} — ${OP_LABELS[op]}`}
                          disabled={!editable}
                          checked={Boolean(draft.permissions[m.id]?.includes(op) || draft.permissions[m.id]?.includes('*'))}
                          onChange={() => toggle(m.id, op)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {editable && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">Guardar perfil</button>
              {!role.isSystem && (
                <button type="button" disabled={busy || role.userCount > 0} onClick={remove} className={`${btnCls} text-red-700`} title={role.userCount > 0 ? 'Reatribua os utilizadores antes de remover' : ''}>
                  <Trash2 className="w-3.5 h-3.5" /> Remover perfil
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {creating && (
        <NewRoleModal
          roles={data.roles}
          actor={actor}
          onClose={() => setCreating(false)}
          onNotify={onNotify}
          onCreated={(id) => {
            setCreating(false);
            onChanged();
            setRoleId(id);
          }}
        />
      )}
    </div>
  );
};

const NewRoleModal: React.FC<{
  roles: Role[];
  actor: AuthUser;
  onClose: () => void;
  onNotify: NotifyFn;
  onCreated: (id: number) => void;
}> = ({ roles, actor, onClose, onNotify, onCreated }) => {
  const clonable = roles.filter((r) => r.code !== 'super_admin' && (actor.roleCode === 'super_admin' || !r.permissionsJson?.['*']));
  const [form, setForm] = useState({ name: '', description: '', dataScope: 'own', cloneFrom: String(clonable.find((r) => r.code === 'employee')?.id || '') });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const base = roles.find((r) => r.id === Number(form.cloneFrom));
      const code = `custom_${form.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || Date.now()}`;
      const created = await apiFetch<Role>('/api/roles', {
        method: 'POST',
        body: JSON.stringify({ name: form.name, description: form.description || undefined, dataScope: form.dataScope, code, permissionsJson: base?.permissionsJson || {} }),
      });
      onNotify('success', 'Perfil criado', 'Ajuste as permissões na matriz e guarde.');
      onCreated(created.id);
    } catch (err: any) {
      onNotify('error', 'Erro ao criar perfil', err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={onClose}>
      <form onSubmit={submit} role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold">Novo perfil RBAC</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 space-y-3">
        <input required minLength={2} placeholder="Nome do perfil *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
        <input placeholder="Descrição" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} />
        <label className="text-[11px] text-slate-600 block">Âmbito dos dados
          <select value={form.dataScope} onChange={(e) => setForm({ ...form, dataScope: e.target.value })} className={inputCls}>
            {Object.entries(SCOPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="text-[11px] text-slate-600 block">Copiar permissões de
          <select value={form.cloneFrom} onChange={(e) => setForm({ ...form, cloneFrom: e.target.value })} className={inputCls}>
            <option value="">Nenhum (sem permissões)</option>
            {clonable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btnCls}>Cancelar</button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50">Criar perfil</button>
        </div>
        </div>
      </form>
    </div>
  );
};

/** Organisational structure (departments / cost centres and their teams) next to the people who belong to it. */
const OrgStructure: React.FC<{ data: Directory; canAdmin: boolean; onNotify: (t: 'success' | 'error' | 'info', title: string, d?: string) => void; reload: () => void }> = ({ data, canAdmin, onNotify, reload }) => {
  const [f, setF] = useState({ code: '', name: '', branch: 'Sede Luanda', costCenter: '', managerName: '' });
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/departments', { method: 'POST', body: JSON.stringify(f) });
      onNotify('success', 'Departamento registado');
      setF({ code: '', name: '', branch: 'Sede Luanda', costCenter: '', managerName: '' });
      reload();
    } catch (err: any) {
      onNotify('error', 'Erro ao criar departamento', err.message);
    }
  };
  const inp = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-xs';
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {canAdmin && (
        <form onSubmit={create} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 h-fit">
          <h3 className="text-sm font-bold text-slate-900">Novo departamento / centro de custo</h3>
          <input required placeholder="Código (ex: DEP-COM) *" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className={`${inp} font-mono`} />
          <input required placeholder="Nome do departamento *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inp} />
          <input placeholder="Filial / localização" value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} className={inp} />
          <input required placeholder="Centro de custo *" value={f.costCenter} onChange={(e) => setF({ ...f, costCenter: e.target.value })} className={`${inp} font-mono`} />
          <input placeholder="Responsável" value={f.managerName} onChange={(e) => setF({ ...f, managerName: e.target.value })} className={inp} />
          <button type="submit" className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Adicionar departamento</button>
        </form>
      )}
      <div className={canAdmin ? 'lg:col-span-2' : 'lg:col-span-3'}>
        <DataTable
          rows={data.departments}
          columns={[
            { key: 'code', label: 'Código', render: (d: any) => <span className="font-mono font-bold">{d.code}</span> },
            { key: 'name', label: 'Departamento', render: (d: any) => <div><p className="font-semibold">{d.name}</p><p className="text-[11px] text-slate-500">{d.branch} · {d.managerName}</p></div> },
            { key: 'cc', label: 'Centro de custo', render: (d: any) => <span className="font-mono">{d.costCenter}</span> },
            { key: 'teams', label: 'Equipas', render: (d: any) => <span className="text-xs">{data.teams.filter((t) => t.departmentId === d.id).map((t) => `${t.name}${t.supportLevel ? ` (${t.supportLevel})` : ''}`).join(', ') || '—'}</span> },
            { key: 'people', label: 'Pessoas', align: 'right', render: (d: any) => data.users.filter((u) => u.departmentId === d.id).length },
          ]}
          searchFilter={(d: any, q) => `${d.name} ${d.code} ${d.costCenter}`.toLowerCase().includes(q)}
        />
      </div>
    </div>
  );
};
