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
import { LicensesSection } from './LicensesSection';
import { BudgetSection, CostAnalysisSection, InvestmentsSection, PurchaseOrdersSection } from './FinanceSections';
import { ProjectWorkspaceSection } from './ProjectWorkspace';
import { EventsSection } from './EventsSection';

type Common = { user: AuthUser; onNotify: NotifyFn; onOpenExport: (p: DocumentExportPayload) => void };

function useSection<T extends string>(initial: T, options: Array<{ value: T; label: string }>) {
  const [value, setValue] = useState<T>(initial);
  return { value, sections: { value, options, onChange: (v: string) => setValue(v as T) } };
}

/** Vendors and contracts, used to fill selectors (empty when the profile cannot see them). */
function useVendorsContracts() {
  const [data, setData] = useState<{ vendors: any[]; contracts: any[] }>({ vendors: [], contracts: [] });
  useEffect(() => {
    apiFetch<any>('/api/contracts-vendors')
      .then((d) => setData({ vendors: d.vendors || [], contracts: d.contracts || [] }))
      .catch(() => undefined);
  }, []);
  return data;
}

export const ContractsSuite: React.FC<Common & { lookups?: LookupsData }> = ({ user, lookups, onNotify, onOpenExport }) => {
  const s = useSection<'contracts' | 'licenses'>('contracts', [
    { value: 'contracts', label: 'Contratos & Fornecedores' },
    { value: 'licenses', label: 'Licenças de software' },
  ]);
  const vc = useVendorsContracts();
  return s.value === 'contracts' ? (
    <ContractsVendorsModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={s.sections} />
  ) : (
    <LicensesSection user={user} lookups={lookups} vendors={vc.vendors} contracts={vc.contracts} onNotify={onNotify} sections={s.sections} />
  );
};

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
    <ProjectsTasksModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={s.sections} />
  ) : (
    <ProjectWorkspaceSection user={user} onNotify={onNotify} sections={s.sections} />
  );
};

export const OperationsSuite: React.FC<Common> = ({ user, onNotify, onOpenExport }) => {
  const s = useSection<'monitoring' | 'events'>('monitoring', [
    { value: 'monitoring', label: 'Monitorização' },
    { value: 'events', label: 'Eventos & alertas' },
  ]);
  return s.value === 'monitoring' ? (
    <ItOperationsModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={s.sections} />
  ) : (
    <EventsSection user={user} onNotify={onNotify} sections={s.sections} />
  );
};
