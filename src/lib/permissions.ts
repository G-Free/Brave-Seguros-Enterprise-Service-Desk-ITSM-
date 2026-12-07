/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import type { AuthUser } from '../types/itsm';

/** Client-side mirror of hasPermission() — only to hide controls; the API enforces it. */
export function can(user: AuthUser, moduleKey: string, operation: string): boolean {
  if (user.roleCode === 'super_admin') return true;
  const perms = user.permissions || {};
  const global = perms['*'];
  if (global && (global.includes('*') || global.includes(operation))) return true;
  const mod = perms[moduleKey];
  return !!mod && (mod.includes('*') || mod.includes(operation));
}

/** Permission areas folded into a navigation module (e.g. CMDB inside Activos & Configuração). */
const MERGED_AREAS: Record<string, string[]> = {
  'asset-management': ['cmdb'],
  'service-requests': ['service-catalog', 'sla-management'],
  'reports-bi': ['executive-dashboard'],
};

/** Areas that also open a module without being folded into it (licences: Contracts users manage them in Activos). */
const SHARED_AREAS: Record<string, string[]> = { 'asset-management': ['contracts-vendors'] };

/** Whether the user may open a navigation module (any of its permission areas grants view). */
export function canViewModule(user: AuthUser, moduleId: string): boolean {
  // The support portal is for anyone who may open tickets.
  if (moduleId === 'support-portal') return can(user, 'service-desk', 'create');
  return [moduleId, ...(MERGED_AREAS[moduleId] || []), ...(SHARED_AREAS[moduleId] || [])].some((m) => can(user, m, 'view'));
}

/** Navigation target for a module id, resolving merged areas (cmdb -> asset-management). */
export function navTarget(moduleId: string): string {
  for (const [host, areas] of Object.entries(MERGED_AREAS)) if (areas.includes(moduleId)) return host;
  return moduleId;
}
