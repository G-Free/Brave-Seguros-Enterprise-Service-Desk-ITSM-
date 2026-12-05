/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React from 'react';
import { AlertTriangle, Download, Plus } from 'lucide-react';

export type ModuleSubTab =
  | 'overview'
  | 'records'
  | 'create'
  | 'approvals'
  | 'history'
  | 'reports'
  | 'settings';

export interface KpiMetric {
  label: string;
  value: string | number;
  tone?: 'default' | 'emerald' | 'amber' | 'red' | 'indigo';
}

export const ModuleFrame: React.FC<{
  moduleNumber?: string;
  eyebrow?: string;
  title: string;
  description: string;
  alerts?: Array<{ label: string; severity: 'critical' | 'warning' }>;
  kpis: KpiMetric[];
  activeTab: ModuleSubTab;
  onTabChange: (tab: ModuleSubTab) => void;
  availableTabs?: ModuleSubTab[];
  canCreate?: boolean;
  createLabel?: string;
  onCreateClick?: () => void;
  onExportClick?: () => void;
  /** Section switcher for modules made of several areas (e.g. Riscos | Normativos). */
  sections?: { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };
  /** Optional custom labels for the sub-tabs. */
  tabLabelOverrides?: Partial<Record<ModuleSubTab, string>>;
  children: React.ReactNode;
}> = ({
  eyebrow,
  title,
  description,
  alerts = [],
  kpis,
  activeTab,
  onTabChange,
  availableTabs = ['overview', 'records', 'create', 'approvals', 'history', 'reports', 'settings'],
  canCreate = true,
  createLabel = 'Criar Novo Registo',
  onCreateClick,
  onExportClick,
  sections,
  tabLabelOverrides,
  children,
}) => {
  const tabLabels: Record<ModuleSubTab, string> = {
    overview: 'Visão Geral',
    records: 'Registos',
    create: 'Criar Novo',
    approvals: 'Aprovações',
    history: 'Histórico',
    reports: 'Relatórios',
    settings: 'Configurações',
    ...tabLabelOverrides,
  };

  return (
    <div className="space-y-5">
      {/* Module Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          {sections && sections.options.length > 1 && (
            <div role="tablist" aria-label="Áreas do módulo" className="inline-flex flex-wrap gap-1 p-1 mb-3 rounded-xl bg-slate-100">
              {sections.options.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="tab"
                  aria-selected={sections.value === o.value}
                  onClick={() => sections.onChange(o.value)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                    sections.value === o.value ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {eyebrow && (
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">{eyebrow}</p>
          )}
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-0.5">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">{description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 no-print">
          {onExportClick && (
            <button
              type="button"
              onClick={onExportClick}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Exportar Documento</span>
            </button>
          )}
          {canCreate && onCreateClick && (
            <button
              type="button"
              onClick={onCreateClick}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-amber-400" />
              <span>{createLabel}</span>
            </button>
          )}
        </div>
      </div>

      {/* Contextual Alerts */}
      {alerts.length > 0 && (
        <div className="flex flex-wrap gap-2.5 no-print">
          {alerts.map((a, i) => (
            <div
              key={i}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-medium ${
                a.severity === 'critical'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{a.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Uniform 6-metric KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpis.map((kpi) => {
          const valColor =
            kpi.tone === 'emerald'
              ? 'text-emerald-700'
              : kpi.tone === 'amber'
              ? 'text-amber-700'
              : kpi.tone === 'red'
              ? 'text-red-700'
              : kpi.tone === 'indigo'
              ? 'text-indigo-700'
              : 'text-slate-900';
          return (
            <div
              key={kpi.label}
              className="bg-white rounded-xl border border-slate-200 px-4 py-3"
            >
              <p className="text-[11px] font-medium text-slate-500 truncate">{kpi.label}</p>
              <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${valColor}`}>
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Sub-navigation Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-1.5 flex flex-wrap items-center gap-1 no-print">
        {availableTabs.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onTabChange(t)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              activeTab === t
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            {tabLabels[t]}
          </button>
        ))}
      </div>

      {/* Operational Workspace */}
      <div>{children}</div>
    </div>
  );
};
