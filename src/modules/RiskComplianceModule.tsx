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
import { AuthUser, LookupsData } from '../types/itsm';
import { RiskRegisterModule } from './GovernanceAndBiModules';
import { PoliciesSection } from './PoliciesSection';
import { ControlsSection, ObligationsSection, ResidualRiskSection } from './GrcSections';
import { DrSection, FindingsSection, KriSection, MonitoringSection, ReclassificationSection, ThirdPartySection } from './GrcMonitoringSections';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
type Section = 'monitoring' | 'risks' | 'controls' | 'residual' | 'findings' | 'reclass' | 'kri' | 'thirdparty' | 'dr' | 'obligations' | 'policies';

/** IT Risk & Compliance: monitoring, risk register, control matrix, residual risk, findings & 5W2H, reclassification, KRIs, third parties, DR, obligations and governance documents. */
export const RiskComplianceModule: React.FC<{
  user: AuthUser;
  lookups?: LookupsData;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, lookups, onNotify, onOpenExport }) => {
  const [section, setSection] = useState<Section>('risks');
  const [risks, setRisks] = useState<any[]>([]);

  useEffect(() => {
    apiFetch<any[]>('/api/risks').then(setRisks).catch(() => undefined);
  }, []);

  const sections = {
    value: section,
    options: [
      { value: 'monitoring', label: 'Monitorização de conformidade' },
      { value: 'risks', label: 'Riscos' },
      { value: 'controls', label: 'Matriz de controlos' },
      { value: 'residual', label: 'Risco residual' },
      { value: 'findings', label: 'Constatações & planos' },
      { value: 'reclass', label: 'Reclassificação' },
      { value: 'kri', label: 'KRIs' },
      { value: 'thirdparty', label: 'Terceiros' },
      { value: 'dr', label: 'Recuperação (DR)' },
      { value: 'obligations', label: 'Obrigações' },
      { value: 'policies', label: 'Políticas & Normativos' },
    ],
    onChange: (v: string) => setSection(v as Section),
  };

  switch (section) {
    case 'monitoring':
      return <MonitoringSection user={user} lookups={lookups} onNotify={onNotify} sections={sections} />;
    case 'findings':
      return <FindingsSection user={user} risks={risks} lookups={lookups} onNotify={onNotify} sections={sections} />;
    case 'reclass':
      return <ReclassificationSection user={user} risks={risks} onNotify={onNotify} sections={sections} />;
    case 'kri':
      return <KriSection user={user} risks={risks} onNotify={onNotify} sections={sections} />;
    case 'thirdparty':
      return <ThirdPartySection user={user} onNotify={onNotify} sections={sections} />;
    case 'dr':
      return <DrSection user={user} onNotify={onNotify} sections={sections} />;
    case 'controls':
      return <ControlsSection user={user} risks={risks} onNotify={onNotify} sections={sections} />;
    case 'residual':
      return <ResidualRiskSection user={user} onNotify={onNotify} sections={sections} />;
    case 'obligations':
      return <ObligationsSection user={user} onNotify={onNotify} sections={sections} />;
    case 'policies':
      return <PoliciesSection user={user} lookups={lookups} risks={risks} onNotify={onNotify} onOpenExport={onOpenExport} sections={sections} />;
    default:
      return <RiskRegisterModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={sections} onRisksLoaded={setRisks} />;
  }
};
