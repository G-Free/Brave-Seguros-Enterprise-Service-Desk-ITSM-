/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FileSignature,
  Flame,
  FolderKanban,
  GraduationCap,
  LifeBuoy,
  GitPullRequest,
  Headset,
  Laptop,
  Layers,
  Network,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Timer,
  UserCheck,
  Wallet,
  Webhook,
} from 'lucide-react';
import { AuthUser, MODULES_CATALOG, ModuleCategory, ModuleId } from '../types/itsm';
import { canViewModule } from '../lib/permissions';
import { StatusTag } from './BrandUI';

const ICON_MAP: Record<string, React.FC<{ className?: string }>> = {
  Headset,
  Flame,
  SearchCheck: ShieldCheck,
  GitPullRequest,
  ClipboardCheck,
  Timer,
  Laptop,
  Network,
  BookOpen,
  Layers,
  UserCheck,
  Activity,
  FileSignature,
  Wallet,
  ShieldAlert,
  FolderKanban,
  LifeBuoy,
  GraduationCap,
  BarChart3,
  Settings2,
  Webhook,
};

export const HubCentral: React.FC<{
  user: AuthUser;
  moduleMetrics: Record<string, { count: number; alertCount: number; status: string }>;
  onNavigate: (mod: ModuleId) => void;
}> = ({ user, moduleMetrics, onNavigate }) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ModuleCategory>('Todos');

  const authorizedModules = MODULES_CATALOG.filter((m) => !m.mergedInto && canViewModule(user, m.id));
  const filteredModules = authorizedModules.filter((m) => {
    if (selectedCategory !== 'Todos' && m.category !== selectedCategory) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.title.toLowerCase().includes(q) ||
        m.shortTitle.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const categories: ModuleCategory[] = [
    'Todos',
    'Operação ITSM',
    'Serviços & Activos',
    'Infra & Fornecedores',
    'Governação & BI',
    'Administração',
  ];

  return (
    <div className="space-y-6">

      {/* Module Search & Category Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-xl border border-slate-200">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar módulos por nome, código ou processo ITIL..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-slate-900 focus:outline-none text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* 18 Modular Access Cards */}
      {filteredModules.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <p className="text-sm font-semibold text-slate-900">
            Nenhum módulo encontrado para o filtro aplicado.
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Ajuste os termos de pesquisa ou seleccione outra categoria.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredModules.map((mod) => {
            const Icon = ICON_MAP[mod.iconName] || Layers;
            const metrics = moduleMetrics[mod.id] || { count: 0, alertCount: 0, status: 'Operacional' };
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onNavigate(mod.id)}
                className="group text-left bg-white hover:border-slate-400 border border-slate-200 rounded-2xl p-5 transition-all duration-150 shadow-2xs hover:shadow-md flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0 group-hover:bg-amber-500 group-hover:text-slate-950 transition-colors">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-mono text-slate-500">
                          {mod.category}
                        </p>
                        <h2 className="text-sm font-bold text-slate-900 truncate mt-0.5">
                          {mod.title}
                        </h2>
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>

                  <p className="mt-3 text-xs text-slate-600 leading-relaxed line-clamp-2">
                    {mod.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
                    <span>
                      <strong className="text-slate-900">{metrics.count}</strong> registos
                    </span>
                    {metrics.alertCount > 0 && (
                      <span className="text-red-700 font-semibold">
                        {metrics.alertCount} em atenção
                      </span>
                    )}
                  </div>
                  <StatusTag value={metrics.status} />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
