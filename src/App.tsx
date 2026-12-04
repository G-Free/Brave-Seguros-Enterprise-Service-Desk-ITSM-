/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { BookOpen, Bot } from 'lucide-react';
import { auth } from './lib/firebase';
import { apiFetch, getAuthToken, setAuthToken } from './lib/api';
import { DocumentExportPayload } from './lib/exportDocs';
import { AuthUser, LookupsData, ModuleId, ToastMessage } from './types/itsm';
import { BraveSegurosLogo, ToastContainer } from './components/BrandUI';
import { AuthScreen } from './components/AuthScreen';
import { GlobalShell } from './components/GlobalShell';
import { HubCentral } from './components/HubCentral';
import { DocumentPreviewModal } from './components/DocumentPreviewModal';
import { AIAssistantDrawer } from './components/AIAssistantDrawer';
import { ServiceDeskModule } from './modules/ServiceDeskModule';
import {
  ChangeManagementModule,
  IncidentManagementModule,
  ProblemManagementModule,
  ServiceRequestModule,
  SlaManagementModule,
} from './modules/ItsmCoreModules';
import {
  AssetManagementModule,
  CmdbModule,
  KnowledgeBaseModule,
  ServiceCatalogModule,
} from './modules/AssetsAndServicesModules';
import {
  ContractsVendorsModule,
  ItOperationsModule,
  UserAccessModule,
} from './modules/InfraAndVendorsModules';
import {
  ItFinancialModule,
  ProjectsTasksModule,
  ReportsAndExecutiveModule,
  RiskComplianceModule,
} from './modules/GovernanceAndBiModules';
import { SystemAdminModule } from './modules/SystemAdminModule';
import { IntegrationsCommModule } from './modules/IntegrationsCommModule';

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [activeModule, setActiveModule] = useState<ModuleId>('hub');
  const [highlightRef, setHighlightRef] = useState<string | undefined>(undefined);
  const [preselectedService, setPreselectedService] = useState<string | undefined>(undefined);
  const [lookups, setLookups] = useState<LookupsData | null>(null);
  const [moduleMetrics, setModuleMetrics] = useState<
    Record<string, { count: number; alertCount: number; status: string }>
  >({});
  const [environment, setEnvironment] = useState<string>('Desenvolvimento');
  const [exportPayload, setExportPayload] = useState<DocumentExportPayload | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, type, title, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshHubMetrics = useCallback(async () => {
    try {
      const hub = await apiFetch<{
        moduleMetrics: Record<string, { count: number; alertCount: number; status: string }>;
      }>('/api/hub/summary');
      setModuleMetrics(hub.moduleMetrics || {});
    } catch {
      // silent refresh failure
    }
  }, []);

  const hydrateSession = useCallback(async () => {
    const [meRes, lkp, hub, statusRes] = await Promise.all([
      apiFetch<{ user: AuthUser }>('/api/auth/me'),
      apiFetch<LookupsData>('/api/lookups'),
      apiFetch<{
        moduleMetrics: Record<string, { count: number; alertCount: number; status: string }>;
      }>('/api/hub/summary'),
      apiFetch<{ environment: string }>('/api/auth/status').catch(() => ({
        environment: 'Desenvolvimento',
      })),
    ]);

    setAuthUser(meRes.user);
    setLookups(lkp);
    setModuleMetrics(hub.moduleMetrics || {});
    setEnvironment(statusRes.environment || 'Desenvolvimento');
  }, []);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (fbUser && !getAuthToken()) {
          const idToken = await fbUser.getIdToken();
          setAuthToken(idToken);
          await hydrateSession();
        } else if (getAuthToken()) {
          await hydrateSession();
        }
      } catch {
        setAuthToken(null);
        if (mounted) setAuthUser(null);
      } finally {
        if (mounted) setInitializing(false);
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [hydrateSession]);

  const handleAuthenticated = useCallback(async () => {
    await hydrateSession();
    setActiveModule('hub');
    setHighlightRef(undefined);
  }, [hydrateSession]);

  const handleRefreshUser = useCallback(async () => {
    const meRes = await apiFetch<{ user: AuthUser }>('/api/auth/me');
    setAuthUser(meRes.user);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if token already expired
    }
    try {
      await signOut(auth);
    } catch {
      // ignore firebase signout errors if local auth was used
    }
    setAuthToken(null);
    setAuthUser(null);
    setLookups(null);
    setModuleMetrics({});
    setAiDrawerOpen(false);
    setExportPayload(null);
    setActiveModule('hub');
    setHighlightRef(undefined);
    notify('info', 'Sessão encerrada com segurança');
  }, [notify]);

  const handleNavigate = useCallback((mod: ModuleId, ref?: string) => {
    if (mod === 'ai-assistant') {
      setAiDrawerOpen(true);
      return;
    }
    if (mod !== 'service-requests') {
      setPreselectedService(undefined);
    }
    setHighlightRef(ref);
    setActiveModule(mod);
  }, []);

  if (initializing) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-6">
        <BraveSegurosLogo size={52} inverted />
        <p className="mt-4 text-sm font-bold tracking-tight">
          Brave Seguros • Enterprise Service Desk
        </p>
        <p className="mt-1 text-xs text-amber-400">
          A validar credenciais e serviços corporativos...
        </p>
      </div>
    );
  }

  if (!authUser || !lookups) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const canAccessModule = (modId: string) => {
    if (authUser.roleCode === 'super_admin') return true;
    const perms = authUser.permissions;
    if (!perms) return false;
    const globalPerms = perms['*'];
    if (globalPerms && (globalPerms.includes('*') || globalPerms.includes('view'))) {
      return true;
    }
    const list = perms[modId];
    return Boolean(list && (list.includes('*') || list.includes('view')));
  };

  const renderActiveWorkspace = () => {
    if (activeModule === 'hub') {
      return (
        <HubCentral
          user={authUser}
          moduleMetrics={moduleMetrics}
          onNavigate={(mod) => handleNavigate(mod)}
        />
      );
    }

    if (!canAccessModule(activeModule)) {
      return (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <h2 className="text-base font-bold text-slate-900">
            Acesso Restrito pelo Perfil RBAC ({authUser.roleName})
          </h2>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            O seu perfil actual não possui permissão de visualização para este módulo.
            Solicite autorização ao Administrador do Sistema caso necessite de acesso.
          </p>
          <button
            type="button"
            onClick={() => setActiveModule('hub')}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
          >
            Regressar ao Hub Central
          </button>
        </div>
      );
    }

    switch (activeModule) {
      case 'executive-dashboard':
        return (
          <ReportsAndExecutiveModule
            mode="executive-dashboard"
            user={authUser}
            lookups={lookups}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'service-desk':
        return (
          <ServiceDeskModule
            user={authUser}
            lookups={lookups}
            highlightRef={highlightRef}
            onNotify={notify}
            onOpenExport={setExportPayload}
            onRefreshMetrics={refreshHubMetrics}
          />
        );
      case 'incident-management':
        return (
          <IncidentManagementModule
            user={authUser}
            lookups={lookups}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'problem-management':
        return (
          <ProblemManagementModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'change-management':
        return (
          <ChangeManagementModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
            onRefreshMetrics={refreshHubMetrics}
          />
        );
      case 'service-requests':
        return (
          <ServiceRequestModule
            user={authUser}
            lookups={lookups}
            preselectedService={preselectedService}
            onNotify={notify}
            onOpenExport={setExportPayload}
            onRefreshMetrics={refreshHubMetrics}
          />
        );
      case 'sla-management':
        return (
          <SlaManagementModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'asset-management':
        return (
          <AssetManagementModule
            user={authUser}
            lookups={lookups}
            highlightRef={highlightRef}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'cmdb':
        return (
          <CmdbModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'knowledge-base':
        return (
          <KnowledgeBaseModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'service-catalog':
        return (
          <ServiceCatalogModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
            onRequestService={(serviceName) => {
              setPreselectedService(serviceName);
              setHighlightRef(undefined);
              setActiveModule('service-requests');
            }}
          />
        );
      case 'user-access':
        return (
          <UserAccessModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'it-operations':
        return (
          <ItOperationsModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'contracts-vendors':
        return (
          <ContractsVendorsModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'it-financial':
        return (
          <ItFinancialModule
            user={authUser}
            lookups={lookups}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'risk-compliance':
        return (
          <RiskComplianceModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'projects-tasks':
        return (
          <ProjectsTasksModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'reports-bi':
        return (
          <ReportsAndExecutiveModule
            mode="reports-bi"
            user={authUser}
            lookups={lookups}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'system-admin':
        return (
          <SystemAdminModule
            user={authUser}
            onNotify={notify}
            onOpenExport={setExportPayload}
          />
        );
      case 'integrations-comm':
        return (
          <IntegrationsCommModule
            user={authUser}
            lookups={lookups}
            onNotify={notify}
            onOpenExport={setExportPayload}
            onRefreshMetrics={refreshHubMetrics}
          />
        );
      default:
        return null;
    }
  };

  return (
    <>
      <GlobalShell
        user={authUser}
        activeModule={activeModule}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onRefreshUser={handleRefreshUser}
        moduleMetrics={moduleMetrics}
        environment={environment}
        onNotify={notify}
      >
        {renderActiveWorkspace()}
      </GlobalShell>

      <DocumentPreviewModal
        open={Boolean(exportPayload)}
        onClose={() => setExportPayload(null)}
        payload={exportPayload}
        onNotify={notify}
      />

      <AIAssistantDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        user={authUser}
        onNavigate={(mod) => handleNavigate(mod)}
      />

      {!aiDrawerOpen && (
        <button
          type="button"
          onClick={() => setAiDrawerOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 shadow-xl text-xs font-bold transition-all no-print whitespace-nowrap"
          aria-label="Abrir Chat com IA e Manual da Plataforma"
        >
          <span className="w-6 h-6 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
            <Bot className="w-3.5 h-3.5" />
          </span>
          <span>Chat IA & Manual</span>
          <BookOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        </button>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
