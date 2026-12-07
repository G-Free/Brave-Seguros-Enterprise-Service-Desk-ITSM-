/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { DocumentExportPayload } from '../lib/exportDocs';
import type { AuthUser, LookupsData } from '../types/itsm';
import type { NotifyFn } from '../components/SuiteKit';
import { ContractsVendorsModule } from './ContractsVendorsModule';
import { ItFinancialModule } from './ItFinancialModule';
import { ProjectsTasksModule } from './GovernanceAndBiModules';
import { ItOperationsModule } from './InfraAndVendorsModules';
import { BudgetSection, CostAnalysisSection, InvestmentsSection, PurchaseOrdersSection } from './FinanceSections';
import { ProjectWorkspaceSection } from './ProjectWorkspace';
import { EventsSection } from './EventsSection';
import { ServiceRequestModule, SlaManagementModule } from './ItsmCoreModules';
import { ServiceCatalogModule } from './AssetsAndServicesModules';
import { can } from '../lib/permissions';

type Common = { user: AuthUser; onNotify: NotifyFn; onOpenExport: (p: DocumentExportPayload) => void };

function useSection<T extends string>(initial: T, options: Array<{ value: T; label: string }>) {
  const [value, setValue] = useState<T>(initial);
  return { value, sections: { value, options, onChange: (v: string) => setValue(v as T) } };
}

/** Vendors and contracts, used to fill selectors (empty when the profile cannot see them). */
export function useVendorsContracts() {
  const [data, setData] = useState<{ vendors: any[]; contracts: any[] }>({ vendors: [], contracts: [] });
  useEffect(() => {
    apiFetch<any>('/api/contracts-vendors')
      .then((d) => setData({ vendors: d.vendors || [], contracts: d.contracts || [] }))
      .catch(() => undefined);
  }, []);
  return data;
}

export const ContractsSuite: React.FC<Common & { lookups?: LookupsData }> = ({ user, onNotify, onOpenExport }) => (
  // Software licences moved to Activos & Configuração → Software (catalogue, installs and licences together).
  <ContractsVendorsModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} />
);

export const FinancialSuite: React.FC<Common & { lookups: LookupsData }> = ({ user, lookups, onNotify, onOpenExport }) => {
  const s = useSection<'records' | 'budget' | 'po' | 'investments' | 'costs'>('records', [
    { value: 'records', label: 'Despesas' },
    { value: 'budget', label: 'Orçamento' },
    { value: 'po', label: 'Ordens de compra' },
    { value: 'investments', label: 'Investimentos' },
    { value: 'costs', label: 'Custos por serviço' },
  ]);
  const vc = useVendorsContracts();
  switch (s.value) {
    case 'budget':
      return <BudgetSection user={user} lookups={lookups} onNotify={onNotify} sections={s.sections} />;
    case 'po':
      return <PurchaseOrdersSection user={user} lookups={lookups} vendors={vc.vendors} onNotify={onNotify} sections={s.sections} />;
    case 'investments':
      return <InvestmentsSection user={user} lookups={lookups} onNotify={onNotify} sections={s.sections} />;
    case 'costs':
      return <CostAnalysisSection onNotify={onNotify} sections={s.sections} />;
    default:
      return <ItFinancialModule user={user} lookups={lookups} onNotify={onNotify} onOpenExport={onOpenExport} sections={s.sections} />;
  }
};

export const ProjectsSuite: React.FC<Common> = ({ user, onNotify, onOpenExport }) => {
  const s = useSection<'portfolio' | 'workspace'>('portfolio', [
    { value: 'portfolio', label: 'Portefólio' },
    { value: 'workspace', label: 'Planeamento & controlo' },
  ]);
  return s.value === 'portfolio' ? (
    <ProjectsTasksModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={s.sections} onOpenPlan={() => s.sections.onChange('workspace')} />
  ) : (
    <ProjectWorkspaceSection user={user} onNotify={onNotify} sections={s.sections} />
  );
};

export const OperationsSuite: React.FC<Common> = ({ user, onNotify, onOpenExport }) => {
  const s = useSection<'monitoring' | 'events'>('monitoring', [
    { value: 'monitoring', label: 'Monitorização de infra-estrutura' },
    { value: 'events', label: 'Eventos & alertas' },
  ]);
  return s.value === 'monitoring' ? (
    <ItOperationsModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={s.sections} />
  ) : (
    <EventsSection user={user} onNotify={onNotify} sections={s.sections} />
  );
};

export type CatalogSection = 'requests' | 'catalog' | 'sla';

/** Catálogo & Pedidos: service requests, the service catalogue that feeds them, and SLA policies. */
export const CatalogRequestsSuite: React.FC<
  Common & { lookups: LookupsData; initialSection?: CatalogSection; preselectedService?: string; highlightRef?: string; onRefreshMetrics: () => void }
> = ({ user, lookups, initialSection = 'requests', preselectedService, highlightRef, onRefreshMetrics, onNotify, onOpenExport }) => {
  const allowed: Record<CatalogSection, boolean> = {
    requests: can(user, 'service-requests', 'view'),
    catalog: can(user, 'service-catalog', 'view'),
    sla: can(user, 'sla-management', 'view'),
  };
  const options = ([
    { value: 'requests', label: 'Pedidos' },
    { value: 'catalog', label: 'Catálogo de serviços' },
    { value: 'sla', label: 'SLA' },
  ] as Array<{ value: CatalogSection; label: string }>).filter((o) => allowed[o.value]);
  const pick = (v: CatalogSection) => (allowed[v] ? v : options[0]?.value || 'requests');
  const [value, setValue] = useState<CatalogSection>(pick(initialSection));
  const [requested, setRequested] = useState<{ name?: string; n: number }>({ name: preselectedService, n: 0 });
  useEffect(() => setValue(pick(initialSection)), [initialSection]);
  useEffect(() => {
    if (preselectedService) {
      setRequested((r) => ({ name: preselectedService, n: r.n + 1 }));
      setValue(pick('requests'));
    }
  }, [preselectedService]);
  const sections = { value, options, onChange: (v: string) => setValue(v as CatalogSection) };
  if (value === 'catalog')
    return (
      <ServiceCatalogModule
        user={user}
        onNotify={onNotify}
        onOpenExport={onOpenExport}
        sections={sections}
        onRequestService={(name) => {
          setRequested((r) => ({ name, n: r.n + 1 }));
          setValue(pick('requests'));
        }}
      />
    );
  if (value === 'sla') return <SlaManagementModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={sections} />;
  return (
    <ServiceRequestModule
      key={requested.n}
      user={user}
      lookups={lookups}
      preselectedService={requested.name}
      onNotify={onNotify}
      onOpenExport={onOpenExport}
      onRefreshMetrics={onRefreshMetrics}
      highlightRef={highlightRef}
      sections={sections}
    />
  );
};
