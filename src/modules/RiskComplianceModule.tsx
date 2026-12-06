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

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
type Section = 'risks' | 'controls' | 'residual' | 'obligations' | 'policies';

/** IT Risk & Compliance: risk register, control library, residual risk, obligations and governance documents. */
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
      { value: 'risks', label: 'Riscos' },
      { value: 'controls', label: 'Controlos' },
      { value: 'residual', label: 'Risco residual' },
      { value: 'obligations', label: 'Obrigações' },
      { value: 'policies', label: 'Políticas & Normativos' },
    ],
    onChange: (v: string) => setSection(v as Section),
  };

  switch (section) {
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
