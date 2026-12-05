/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuthUser } from '../types/itsm';
import { BraveLogo } from './BrandUI';
import { APP_NAME, ORGANIZATION_NAME } from '../lib/brand';

/**
 * Shown when an administrator created or reset the account: the user must replace the
 * temporary password before any other part of the platform becomes available (enforced
 * server-side as well — every other endpoint answers PASSWORD_CHANGE_REQUIRED).
 */
export const ForcePasswordChange: React.FC<{ user: AuthUser; onDone: () => Promise<void>; onLogout: () => void }> = ({ user, onDone, onLogout }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const checks = [
    { ok: next.length >= 10, label: 'Pelo menos 10 caracteres' },
    { ok: [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(next)).length >= 3, label: '3 tipos: minúsculas, maiúsculas, números, símbolos' },
    { ok: next.length > 0 && next === confirm, label: 'Confirmação igual' },
    { ok: next.length > 0 && next !== current, label: 'Diferente da palavra-passe temporária' },
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!checks.every((c) => c.ok)) return setError('A nova palavra-passe não cumpre a política.');
    setBusy(true);
    try {
      await apiFetch('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify({ currentPassword: current, newPassword: next }) });
      await onDone();
    } catch (err: any) {
      setError(err?.message || 'Não foi possível alterar a palavra-passe.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-7 w-full max-w-md space-y-4">
        <div className="flex items-center gap-2.5">
          <BraveLogo size={36} />
          <div>
            <p className="text-sm font-extrabold tracking-[0.18em] text-slate-900 leading-none">BRAVE</p>
            <p className="text-[11px] text-amber-600 font-medium mt-1">Enterprise Service Desk (ITSM)</p>
          </div>
        </div>
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2"><KeyRound className="w-5 h-5 text-amber-600" /> Defina a sua palavra-passe</h1>
          <p className="text-xs text-slate-600 mt-1">
            Olá {user.fullName.split(' ')[0]}. A sua conta usa uma palavra-passe temporária atribuída pelo administrador. Para continuar, escolha uma palavra-passe pessoal que só você conhece.
          </p>
        </div>
        {error && <p className="text-xs p-3 rounded-xl bg-red-50 text-red-700">{error}</p>}
        <label className="block text-xs font-semibold text-slate-700">Palavra-passe temporária
          <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm" />
        </label>
        <label className="block text-xs font-semibold text-slate-700">Nova palavra-passe
          <input type="password" required autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm" />
        </label>
        <label className="block text-xs font-semibold text-slate-700">Confirmar nova palavra-passe
          <input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm" />
        </label>
        <ul className="text-[11px] space-y-0.5">
          {checks.map((c) => <li key={c.label} className={c.ok ? 'text-emerald-700' : 'text-slate-500'}>{c.ok ? '✓' : '•'} {c.label}</li>)}
        </ul>
        <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-50">
          {busy ? 'A guardar…' : 'Guardar e entrar'}
        </button>
        <button type="button" onClick={onLogout} className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-slate-600 hover:text-slate-900">
          <LogOut className="w-3.5 h-3.5" /> Terminar sessão
        </button>
      </form>
    </div>
  );
};
