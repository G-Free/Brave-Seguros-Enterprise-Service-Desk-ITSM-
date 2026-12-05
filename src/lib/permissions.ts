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
