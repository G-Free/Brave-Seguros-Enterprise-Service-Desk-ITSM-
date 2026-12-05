/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  LogOut,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTimePt } from '../lib/api';
import { AuthUser, MODULES_CATALOG, ModuleId } from '../types/itsm';
import { BraveWordmark, InstitutionalWatermark } from './BrandUI';

interface SearchGroup {
  category: string;
  module: ModuleId;
  items: Array<{ id: number; code: string; label: string; meta: string }>;
}

interface NotificationRow {
  id: number;
  eventType: string;
  title: string;
  message: string;
  linkModule: string;
  linkEntityId: string;
  isRead: boolean;
  createdAt: string;
  isOwn?: boolean;
  recipientName?: string;
}

export const GlobalShell: React.FC<{
  user: AuthUser;
  activeModule: ModuleId;
  onNavigate: (mod: ModuleId, highlightRef?: string) => void;
  onLogout: () => void;
  onRefreshUser: () => Promise<void>;
  moduleMetrics: Record<string, { count: number; alertCount: number; status: string }>;
  environment: string;
  onNotify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
  children: React.ReactNode;
}> = ({
  user,
  activeModule,
  onNavigate,
  onLogout,
  onRefreshUser,
  moduleMetrics,
  environment,
  onNotify,
  children,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchGroups, setSearchGroups] = useState<SearchGroup[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [prefs, setPrefs] = useState(
    user.notificationPrefs || {
      inApp: true,
      email: true,
      teams: false,
      slaAlerts: true,
      approvals: true,
    }
  );
  const [newPwd, setNewPwd] = useState('');
  const searchRef = useRef<HTMLDivElement>(null);

  const loadNotifications = async () => {
    try {
      const data = await apiFetch<NotificationRow[]>('/api/notifications');
      setNotifications(data);
    } catch {
      // silent
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [activeModule]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (searchQuery.trim().length < 2) {
        setSearchGroups([]);
        return;
      }
      try {
        const res = await apiFetch<{ groups: SearchGroup[] }>(
          `/api/search?q=${encodeURIComponent(searchQuery.trim())}`
        );
        setSearchGroups(res.groups || []);
        setSearchOpen(true);
      } catch {
        setSearchGroups([]);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const isMaster = notifications.some((n) => n.recipientName !== undefined);
  const [notifView, setNotifView] = useState<'mine' | 'all'>('mine');
  const ownNotifications = notifications.filter((n) => n.isOwn !== false);
  const visibleNotifications = isMaster && notifView === 'all' ? notifications : ownNotifications;
  const unreadCount = ownNotifications.filter((n) => !n.isRead).length;
  const criticalAlertCount = Object.values(moduleMetrics).reduce(
    (sum, m) => sum + (m.alertCount || 0),
    0
  );

  const activeMeta = MODULES_CATALOG.find((m) => m.id === activeModule);
  const pageTitle =
    activeModule === 'hub'
      ? 'Hub Central'
      : activeModule === 'executive-dashboard'
      ? 'Dashboard Executivo de Gestão'
      : activeModule === 'ai-assistant'
      ? 'Assistente Inteligente ITSM'
      : activeMeta?.title || 'Módulo';

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      loadNotifications();
    } catch (err: any) {
      onNotify('error', 'Erro ao actualizar notificações', err.message);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ok: boolean; token?: string }>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({
          notificationPrefs: prefs,
          newPassword: newPwd.trim() || undefined,
          currentPassword: currentPwd || undefined,
        }),
      });
      setNewPwd('');
      setCurrentPwd('');
      await onRefreshUser();
      onNotify('success', 'Preferências actualizadas', 'Configurações pessoais guardadas com segurança.');
    } catch (err: any) {
      onNotify('error', 'Erro ao guardar preferências', err.message);
    }
  };

  const startMfaSetup = async () => {
    setMfaBusy(true);
    try {
      const res = await apiFetch<{ secret: string; qrDataUrl: string }>('/api/auth/mfa/setup', { method: 'POST' });
      setMfaSetup(res);
      setMfaCode('');
    } catch (err: any) {
      onNotify('error', 'Erro MFA', err.message);
    } finally {
      setMfaBusy(false);
    }
  };

  const confirmMfa = async (action: 'confirm' | 'disable') => {
    setMfaBusy(true);
    try {
      await apiFetch(`/api/auth/mfa/${action}`, { method: 'POST', body: JSON.stringify({ code: mfaCode }) });
      setMfaSetup(null);
      setMfaCode('');
      await onRefreshUser();
      onNotify('success', action === 'confirm' ? 'MFA activado' : 'MFA desactivado', 'Configuração de segurança actualizada.');
    } catch (err: any) {
      onNotify('error', 'Erro MFA', err.message);
    } finally {
      setMfaBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col relative">
      <InstitutionalWatermark />

      {/* Fixed 64px Header */}
      <header className="sticky top-0 z-40 h-16 bg-slate-900 text-white border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0 no-print">
        {/* Left: Brand & Environment */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('hub')}
            className="flex items-center gap-2.5 text-left"
          >
            <BraveWordmark size={34} inverted compact />
          </button>

          <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-300 whitespace-nowrap">
            {environment}
          </span>
        </div>

        {/* Center: Global Intelligent Search */}
        <div ref={searchRef} className="relative flex-1 max-w-xl">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => searchGroups.length > 0 && setSearchOpen(true)}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar tickets, activos, utilizadores, serviços, fornecedores..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-amber-400"
            />
          </div>

          {searchOpen && searchGroups.length > 0 && (
            <div className="absolute left-0 right-0 mt-1.5 bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xl max-h-96 overflow-y-auto z-50">
              {searchGroups.map((group) => (
                <div key={group.category} className="border-b border-slate-100 last:border-none">
                  <div className="px-3.5 py-1.5 bg-slate-50 text-[11px] font-bold text-slate-500">
                    {group.category}
                  </div>
                  {group.items.map((item) => (
                    <button
                      key={`${group.category}-${item.id}`}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery('');
                        onNavigate(group.module, item.code);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-amber-50/50 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{item.label}</p>
                        <p className="text-[11px] text-slate-500 font-mono truncate">{item.code}</p>
                      </div>
                      <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                        {item.meta}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Alerts, Notifications, Profile */}
        <div className="flex items-center gap-2 shrink-0">

          <button
            type="button"
            onClick={() => onNavigate('service-desk')}
            title="Alertas críticos e tarefas pendentes"
            className="relative p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            {criticalAlertCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                {criticalAlertCount}
              </span>
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              title="Notificações"
              className="relative p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-mono font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xl z-50 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">
                    Centro de Notificações ({unreadCount})
                  </span>
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="text-xs font-semibold text-amber-700 hover:text-amber-800"
                  >
                    Marcar todas lidas
                  </button>
                </div>
                {isMaster && (
                  <div className="px-4 py-2 border-b border-slate-200 flex gap-1.5 text-[11px] font-semibold">
                    {(['mine', 'all'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setNotifView(v)}
                        className={`px-2.5 py-1 rounded-lg ${notifView === v ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
                      >
                        {v === 'mine' ? 'As minhas' : 'Todos os utilizadores'}
                      </button>
                    ))}
                  </div>
                )}
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {visibleNotifications.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 text-center">
                      Sem notificações registadas.
                    </p>
                  ) : (
                    visibleNotifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={async () => {
                          if (!n.isRead && n.isOwn !== false) {
                            try {
                              await apiFetch(`/api/notifications/${n.id}/read`, { method: 'PATCH' });
                              loadNotifications();
                            } catch {
                              // silent notification read error
                            }
                          }
                          setNotifOpen(false);
                          if (n.linkModule) {
                            onNavigate(n.linkModule as ModuleId, n.linkEntityId);
                          }
                        }}
                        className={`w-full p-3.5 text-left hover:bg-slate-50 transition-colors ${
                          n.isRead ? 'opacity-70' : 'bg-amber-50/30'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-amber-700">
                            {n.eventType}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {formatDateTimePt(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-900 mt-0.5">{n.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                        {n.recipientName && notifView === 'all' && (
                          <p className="text-[10px] text-slate-400 mt-1">Para: {n.recipientName}</p>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Profile Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="flex items-center gap-2.5 pl-2 pr-2.5 py-1 rounded-lg hover:bg-slate-800 transition-colors"
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  className="w-7 h-7 rounded-full object-cover border border-amber-400/60"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center">
                  {(user.fullName || user.email || 'BS')
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase()}
                </div>
              )}
              <div className="hidden md:block text-left">
                <p className="text-xs font-semibold text-white leading-none">{user.fullName}</p>
                <p className="text-[11px] text-amber-400 leading-none mt-1">{user.roleName}</p>
              </div>
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-white text-slate-900 rounded-xl border border-slate-200 shadow-xl z-50 overflow-hidden">
                <div className="p-4 bg-slate-50 border-b border-slate-200">
                  <p className="text-sm font-bold text-slate-900">{user.fullName}</p>
                  <p className="text-xs text-slate-600 font-mono truncate">{user.email}</p>
                  <div className="mt-2.5 space-y-1 text-xs text-slate-600">
                    <p>
                      Departamento: <strong className="text-slate-900">{user.departmentName}</strong>
                    </p>
                    <p>
                      Perfil RBAC: <strong className="text-amber-700">{user.roleName}</strong>
                    </p>
                  </div>
                </div>
                <div className="p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Settings className="w-4 h-4" />
                    <span>Configurações Pessoais & MFA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Encerrar Sessão com Segurança</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body Layout: Full-Width Workspace without Sidebar */}
      <div className="flex flex-1 min-h-0 relative">
        {/* Main Workspace Container */}
        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="max-w-[1440px] mx-auto p-4 sm:p-6 lg:p-8">
            {/* Breadcrumb & Back to Hub Bar */}
            {activeModule !== 'hub' && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 no-print">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <button
                    type="button"
                    onClick={() => onNavigate('hub')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-800 font-semibold transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Voltar ao Hub</span>
                  </button>
                  <span className="text-slate-400">/</span>
                  {activeMeta && (
                    <>
                      <span>{activeMeta.category}</span>
                      <span className="text-slate-400">/</span>
                    </>
                  )}
                  <span className="font-semibold text-slate-900">{pageTitle}</span>
                </div>
              </div>
            )}

            {children}
          </div>
        </main>
      </div>

      {/* Personal Settings & MFA Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={() => setSettingsOpen(false)}>
          <div role="dialog" aria-modal="true" className="bg-white shadow-2xl max-w-xl w-full h-dvh max-h-dvh overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 z-10 px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Configurações Pessoais & Segurança</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePrefs} className="p-6 space-y-5">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p>
                  <strong>Utilizador:</strong> {user.fullName} ({user.email})
                </p>
                <p>
                  <strong>Perfil RBAC:</strong> {user.roleName} · <strong>Âmbito:</strong> {user.dataScope}
                </p>
                <p>
                  <strong>Departamento:</strong> {user.departmentName}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-800">Preferências de Notificação</p>
                {(
                  [
                    ['inApp', 'Notificações dentro da aplicação'],
                    ['email', 'Notificações por email institucional'],
                    ['teams', 'Alertas integrados Microsoft Teams'],
                    ['slaAlerts', 'Alertas preventivos e incumprimento de SLA'],
                    ['approvals', 'Pedidos e aprovações CAB pendentes'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={prefs[key]}
                      onChange={(e) => setPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-800">Autenticação Multifactor (MFA · TOTP)</p>
                    <p className="text-[11px] text-slate-500">
                      Estado: <strong>{user.mfaEnabled ? 'Activo' : 'Inactivo'}</strong> · Microsoft/Google Authenticator, Authy.
                    </p>
                  </div>
                  {!user.mfaEnabled && !mfaSetup && (
                    <button type="button" disabled={mfaBusy} onClick={startMfaSetup}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-[11px] font-semibold">
                      Configurar
                    </button>
                  )}
                </div>
                {mfaSetup && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                    <p>1. Leia o código QR com a aplicação autenticadora (ou introduza a chave manualmente).</p>
                    <img src={mfaSetup.qrDataUrl} alt="Código QR MFA" className="w-40 h-40 bg-white rounded" />
                    <p className="font-mono break-all select-all">{mfaSetup.secret}</p>
                    <p>2. Introduza o código de 6 dígitos gerado para confirmar.</p>
                  </div>
                )}
                {(mfaSetup || user.mfaEnabled) && (
                  <div className="flex gap-2">
                    <input inputMode="numeric" maxLength={6} value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000" className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono" />
                    <button type="button" disabled={mfaBusy || mfaCode.length !== 6}
                      onClick={() => confirmMfa(mfaSetup ? 'confirm' : 'disable')}
                      className="px-3 py-2 rounded-lg bg-slate-900 text-white text-[11px] font-semibold disabled:opacity-50">
                      {mfaSetup ? 'Activar MFA' : 'Desactivar MFA'}
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Definir / Alterar Palavra-Passe Local (opcional)
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  placeholder="Palavra-passe actual (se já definida)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="Nova: mín. 10 caracteres, maiúsc./minúsc./números/símbolos"
                  minLength={10}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                >
                  Guardar Configurações
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
