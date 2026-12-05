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

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

/** IT Risk & Compliance: risk register + governance documents (policies, memos, standards…). */
export const RiskComplianceModule: React.FC<{
  user: AuthUser;
  lookups?: LookupsData;
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, lookups, onNotify, onOpenExport }) => {
  const [section, setSection] = useState<'risks' | 'policies'>('risks');
  const [risks, setRisks] = useState<any[]>([]);

  useEffect(() => {
    apiFetch<any[]>('/api/risks').then(setRisks).catch(() => undefined);
  }, []);

  const sections = {
    value: section,
    options: [
      { value: 'risks', label: 'Riscos & Controlos' },
      { value: 'policies', label: 'Políticas & Normativos' },
    ],
    onChange: (v: string) => setSection(v as 'risks' | 'policies'),
  };

  return section === 'risks' ? (
    <RiskRegisterModule user={user} onNotify={onNotify} onOpenExport={onOpenExport} sections={sections} onRisksLoaded={setRisks} />
  ) : (
    <PoliciesSection user={user} lookups={lookups} risks={risks} onNotify={onNotify} onOpenExport={onOpenExport} sections={sections} />
  );
};
