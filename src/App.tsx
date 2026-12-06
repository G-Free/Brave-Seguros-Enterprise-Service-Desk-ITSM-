/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BookOpen, Bot } from 'lucide-react';
import { apiFetch } from './lib/api';
import type { DocumentExportPayload } from './lib/exportDocs';
import { AuthUser, LookupsData, MODULES_CATALOG, ModuleId, ToastMessage } from './types/itsm';
import { BraveLogo, ToastContainer } from './components/BrandUI';
import { APP_BRAND, APP_NAME, APP_TAGLINE } from './lib/brand';
import { AuthScreen } from './components/AuthScreen';
import { ForcePasswordChange } from './components/ForcePasswordChange';
import { ForceMfaSetup } from './components/ForceMfaSetup';
import { GlobalShell } from './components/GlobalShell';
import { HubCentral } from './components/HubCentral';
import { BrandLoader, ModuleOpening } from './components/BrandLoader';
import { canViewModule, navTarget } from './lib/permissions';
import { PoliciesHubCard, PolicyReader, usePublishedPolicies } from './components/PolicyReader';
// Code-splitting: each ITSM module (and the PDF/Excel exporter) loads on demand.
const ServiceDeskModule = lazy(() => import('./modules/ServiceDeskModule').then((m) => ({ default: m.ServiceDeskModule })));
const ChangeManagementModule = lazy(() => import('./modules/ItsmCoreModules').then((m) => ({ default: m.ChangeManagementModule })));
const IncidentManagementModule = lazy(() => import('./modules/ItsmCoreModules').then((m) => ({ default: m.IncidentManagementModule })));
const ProblemManagementModule = lazy(() => import('./modules/ItsmCoreModules').then((m) => ({ default: m.ProblemManagementModule })));
const ServiceRequestModule = lazy(() => import('./modules/ItsmCoreModules').then((m) => ({ default: m.ServiceRequestModule })));
const SlaManagementModule = lazy(() => import('./modules/ItsmCoreModules').then((m) => ({ default: m.SlaManagementModule })));
const AssetsConfigModule = lazy(() => import('./modules/AssetsConfigModule').then((m) => ({ default: m.AssetsConfigModule })));
const KnowledgeBaseModule = lazy(() => import('./modules/AssetsAndServicesModules').then((m) => ({ default: m.KnowledgeBaseModule })));
const ServiceCatalogModule = lazy(() => import('./modules/AssetsAndServicesModules').then((m) => ({ default: m.ServiceCatalogModule })));
const ContractsVendorsModule = lazy(() => import('./modules/SuiteWrappers').then((m) => ({ default: m.ContractsSuite })));
const ItOperationsModule = lazy(() => import('./modules/SuiteWrappers').then((m) => ({ default: m.OperationsSuite })));
const UserAccessModule = lazy(() => import('./modules/UserAccessModule').then((m) => ({ default: m.UserAccessModule })));
const ItFinancialModule = lazy(() => import('./modules/SuiteWrappers').then((m) => ({ default: m.FinancialSuite })));
const SupportPortalModule = lazy(() => import('./modules/SupportPortalModule').then((m) => ({ default: m.SupportPortalModule })));
const TrainingModule = lazy(() => import('./modules/TrainingModule').then((m) => ({ default: m.TrainingModule })));
const ProjectsTasksModule = lazy(() => import('./modules/SuiteWrappers').then((m) => ({ default: m.ProjectsSuite })));
const ReportsAndExecutiveModule = lazy(() => import('./modules/GovernanceAndBiModules').then((m) => ({ default: m.ReportsAndExecutiveModule })));
const RiskComplianceModule = lazy(() => import('./modules/RiskComplianceModule').then((m) => ({ default: m.RiskComplianceModule })));
const SystemAdminModule = lazy(() => import('./modules/SystemAdminModule').then((m) => ({ default: m.SystemAdminModule })));
const IntegrationsCommModule = lazy(() => import('./modules/IntegrationsCommModule').then((m) => ({ default: m.IntegrationsCommModule })));
const DocumentPreviewModal = lazy(() => import('./components/DocumentPreviewModal').then((m) => ({ default: m.DocumentPreviewModal })));
const AIAssistantDrawer = lazy(() => import('./components/AIAssistantDrawer').then((m) => ({ default: m.AIAssistantDrawer })));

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
  const [assetSection, setAssetSection] = useState<'assets' | 'cmdb'>('assets');
  const [policyReader, setPolicyReader] = useState<{ open: boolean; id: number | null }>({ open: false, id: null });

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
    const meFirst = await apiFetch<{ user: AuthUser }>('/api/auth/me');
    if (meFirst.user.mustChangePassword || meFirst.user.mfaSetupRequired) {
      // Temporary password: only the password-change screen is available until it is replaced.
      setAuthUser(meFirst.user);
      setLookups(null);
      return;
    }
    const [meRes, lkp, hub, statusRes] = await Promise.all([
      Promise.resolve(meFirst),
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
    // Restores the institutional session from the HttpOnly cookie; 401 → login screen.
    hydrateSession()
      .catch(() => {
        if (mounted) setAuthUser(null);
      })
      .finally(() => {
        if (mounted) setInitializing(false);
      });
    return () => {
      mounted = false;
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
    setAuthUser(null);
    setLookups(null);
    setModuleMetrics({});
    setAiDrawerOpen(false);
    setExportPayload(null);
    setActiveModule('hub');
    setHighlightRef(undefined);
    notify('info', 'Sessão encerrada com segurança');
  }, [notify]);

  const handleNavigate = useCallback((mod: ModuleId | 'policies', ref?: string) => {
    if (mod === 'policies') {
      setPolicyReader({ open: true, id: ref && /^\d+$/.test(ref) ? Number(ref) : null });
      return;
    }
    if (mod === 'ai-assistant') {
      setAiDrawerOpen(true);
      return;
    }
    if (mod !== 'service-requests') {
      setPreselectedService(undefined);
    }
    setHighlightRef(ref);
    if (mod === 'cmdb') setAssetSection('cmdb');
    else if (mod === 'asset-management') setAssetSection('assets');
    setActiveModule(navTarget(mod) as ModuleId);
  }, []);

  const publishedPolicies = usePublishedPolicies(Boolean(authUser && !authUser.mustChangePassword && !authUser.mfaSetupRequired && authUser.id));

  useEffect(() => {
    document.title = APP_NAME;
  }, []);

  if (initializing) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6">
        <BrandLoader tone="dark" size={128} label={APP_BRAND} sublabel="A iniciar sessão" />
      </div>
    );
  }

  if (authUser?.mustChangePassword) {
    return (
      <>
        <ForcePasswordChange
          user={authUser}
          onDone={async () => {
            await hydrateSession();
            notify('success', 'Palavra-passe definida', 'Bem-vindo à plataforma.');
          }}
          onLogout={handleLogout}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (authUser?.mfaSetupRequired) {
    return (
      <>
        <ForceMfaSetup
          user={authUser}
          onDone={async () => {
            await hydrateSession();
            notify('success', 'MFA activo', 'A sua conta passa a exigir o código do autenticador.');
          }}
          onLogout={handleLogout}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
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

  const canAccessModule = (modId: string) => canViewModule(authUser, modId);

  const renderActiveWorkspace = () => {
    if (activeModule === 'hub') {
      return (
        <>
        <div className="mb-4">
          <PoliciesHubCard items={publishedPolicies.items} onOpen={() => setPolicyReader({ open: true, id: null })} />
        </div>
        <HubCentral
          user={authUser}
          moduleMetrics={moduleMetrics}
          onNavigate={(mod) => handleNavigate(mod)}
        />
        </>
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
            onNavigate={handleNavigate}
          />
        );
      case 'incident-management':
        return (
          <IncidentManagementModule
            user={authUser}
            lookups={lookups}
            highlightRef={highlightRef}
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
            highlightRef={highlightRef}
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
      case 'cmdb':
        return (
          <AssetsConfigModule
            user={authUser}
            lookups={lookups}
            highlightRef={highlightRef}
            initialSection={assetSection}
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
            lookups={lookups}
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
            lookups={lookups}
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
      case 'support-portal':
        return <SupportPortalModule user={authUser} highlightRef={highlightRef} onNotify={notify} />;
      case 'training':
        return (
          <TrainingModule
            user={authUser}
            lookups={lookups}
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

  const moduleLabel = `A abrir ${MODULES_CATALOG.find((m) => m.id === activeModule)?.title || 'módulo'}`;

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
        <Suspense
          fallback={
            <div className="min-h-[60vh] flex items-center justify-center">
              <BrandLoader label={moduleLabel} sublabel="A preparar a área de trabalho" />
            </div>
          }
        >
          {activeModule === 'hub' ? (
            renderActiveWorkspace()
          ) : (
            <ModuleOpening moduleKey={activeModule} label={moduleLabel}>
              {renderActiveWorkspace()}
            </ModuleOpening>
          )}
        </Suspense>
      </GlobalShell>

      <PolicyReader
        open={policyReader.open}
        initialId={policyReader.id}
        items={publishedPolicies.items}
        user={authUser}
        onNotify={notify}
        onClose={() => setPolicyReader({ open: false, id: null })}
        onChanged={publishedPolicies.reload}
      />

      <Suspense fallback={null}>
        {exportPayload && (
          <DocumentPreviewModal
            open={Boolean(exportPayload)}
            onClose={() => setExportPayload(null)}
            payload={exportPayload}
            onNotify={notify}
          />
        )}
        {aiDrawerOpen && (
          <AIAssistantDrawer
            open={aiDrawerOpen}
            onClose={() => setAiDrawerOpen(false)}
            user={authUser}
            onNavigate={(mod) => handleNavigate(mod)}
          />
        )}
      </Suspense>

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
