/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import type { DocumentExportPayload } from '../lib/exportDocs';
import { can } from '../lib/permissions';
import { AuthUser, LookupsData } from '../types/itsm';
import { AssetManagementModule, CmdbModule } from './AssetsAndServicesModules';
import { InventorySection } from './InventorySection';
import { LicensesSection } from './LicensesSection';
import { useVendorsContracts } from './SuiteWrappers';

type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;

/** Activos & Configuração: asset inventory and CMDB in one module, linked both ways. */
export const AssetsConfigModule: React.FC<{
  user: AuthUser;
  lookups: LookupsData;
  highlightRef?: string;
  initialSection?: 'assets' | 'cmdb' | 'software' | 'licenses';
  onNotify: NotifyFn;
  onOpenExport: (p: DocumentExportPayload) => void;
}> = ({ user, lookups, highlightRef, initialSection = 'assets', onNotify, onOpenExport }) => {
  const canAssets = can(user, 'asset-management', 'view');
  const canCmdb = can(user, 'cmdb', 'view');
  const canLicenses = canAssets || can(user, 'contracts-vendors', 'view');
  const vc = useVendorsContracts();
  const fallback = canAssets ? 'assets' : canCmdb ? 'cmdb' : 'licenses';
  const [section, setSection] = useState<'assets' | 'cmdb' | 'software' | 'licenses'>(initialSection === 'cmdb' && canCmdb ? 'cmdb' : fallback);
  const [focus, setFocus] = useState<{ assetId?: number; ciId?: number; n: number }>({ n: 0 });

  useEffect(() => {
    setSection(initialSection === 'cmdb' && canCmdb ? 'cmdb' : fallback);
  }, [initialSection]);

  const options = [
    ...(canAssets ? [{ value: 'assets', label: 'Activos' }] : []),
    ...(canCmdb ? [{ value: 'cmdb', label: 'Configuração (CMDB)' }] : []),
    ...(canAssets ? [{ value: 'software', label: 'Software instalado' }] : []),
    ...(canLicenses ? [{ value: 'licenses', label: 'Licenças de software' }] : []),
  ];
  const sections = { value: section, options, onChange: (v: string) => setSection(v as 'assets' | 'cmdb' | 'software' | 'licenses') };

  if (section === 'licenses') {
    return <LicensesSection user={user} lookups={lookups} vendors={vc.vendors} contracts={vc.contracts} onNotify={onNotify} sections={sections} />;
  }

  if (section === 'software') {
    return <InventorySection user={user} onNotify={onNotify} sections={sections} onOpenAsset={(assetId) => { setFocus({ assetId, n: focus.n + 1 }); setSection('assets'); }} />;
  }

  return section === 'assets' ? (
    <AssetManagementModule
      key={`a${focus.n}`}
      user={user}
      lookups={lookups}
      highlightRef={highlightRef}
      onNotify={onNotify}
      onOpenExport={onOpenExport}
      sections={sections}
      focusAssetId={focus.assetId}
      onOpenCi={canCmdb ? (ciId) => { setFocus({ ciId, n: focus.n + 1 }); setSection('cmdb'); } : undefined}
    />
  ) : (
    <CmdbModule
      key={`c${focus.n}`}
      user={user}
      onNotify={onNotify}
      onOpenExport={onOpenExport}
      sections={sections}
      focusCiId={focus.ciId}
      onOpenAsset={canAssets ? (assetId) => { setFocus({ assetId, n: focus.n + 1 }); setSection('assets'); } : undefined}
    />
  );
};
