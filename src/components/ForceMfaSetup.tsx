/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { AuthUser } from '../types/itsm';
import { BraveLogo } from './BrandUI';

/**
 * Administration profiles must use a second factor. Until it is enrolled, the server answers
 * MFA_SETUP_REQUIRED to everything except enrolment, so this is the only screen available.
 */
export const ForceMfaSetup: React.FC<{ user: AuthUser; onDone: () => Promise<void>; onLogout: () => void }> = ({ user, onDone, onLogout }) => {
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ secret: string; qrDataUrl: string }>('/api/auth/mfa/setup', { method: 'POST', body: '{}' })
      .then(setSetup)
      .catch((e) => setError(e?.message || 'Não foi possível iniciar a configuração do MFA.'));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiFetch('/api/auth/mfa/confirm', { method: 'POST', body: JSON.stringify({ code: code.trim() }) });
      await onDone();
    } catch (err: any) {
      setError(err?.message || 'Código inválido.');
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
          <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-600" /> Active o segundo factor (MFA)
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Olá {user.fullName.split(' ')[0]}. O seu perfil ({user.roleName}) tem poderes de administração, por isso o acesso exige um código do autenticador além da palavra-passe.
          </p>
        </div>
        <ol className="text-xs text-slate-700 space-y-1 list-decimal pl-4">
          <li>Abra o Microsoft Authenticator, Google Authenticator ou outra aplicação compatível.</li>
          <li>Leia o código QR ou introduza a chave manualmente.</li>
          <li>Escreva o código de 6 dígitos que a aplicação mostra.</li>
        </ol>
        {setup ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 p-3">
            <img src={setup.qrDataUrl} alt="Código QR para o autenticador" width={180} height={180} />
            <p className="text-[11px] text-slate-500">Chave manual</p>
            <code className="font-mono text-xs tracking-wider break-all text-center select-all">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
          </div>
        ) : (
          !error && <p className="text-xs text-slate-500">A preparar o código…</p>
        )}
        {error && <p className="text-xs p-3 rounded-xl bg-red-50 text-red-700">{error}</p>}
        <label className="block text-xs font-semibold text-slate-700">
          Código de 6 dígitos
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-200 text-lg tracking-[0.4em] text-center font-mono"
          />
        </label>
        <button type="submit" disabled={busy || code.length !== 6 || !setup} className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-50">
          {busy ? 'A verificar…' : 'Activar MFA e entrar'}
        </button>
        <p className="text-[11px] text-slate-500">Guarde o acesso ao autenticador: sem ele, só outro administrador pode repor o MFA.</p>
        <button type="button" onClick={onLogout} className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-slate-600 hover:text-slate-900">
          <LogOut className="w-3.5 h-3.5" /> Terminar sessão
        </button>
      </form>
    </div>
  );
};
