import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
  Server,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiFetch, setAuthToken } from '../lib/api';
import { BraveSegurosLogo } from './BrandUI';

interface DemoProfile {
  id: number;
  email: string;
  fullName: string;
  roleName: string;
  roleCode: string;
}

interface AuthStatusResponse {
  environment: 'Desenvolvimento' | 'Produção';
  hasPasswordConfigured: boolean;
  demoProfilesAllowed: boolean;
  demoProfiles: DemoProfile[];
}

export const AuthScreen: React.FC<{
  onAuthenticated: () => Promise<void>;
}> = ({ onAuthenticated }) => {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [mode, setMode] = useState<'login' | 'recover' | 'bootstrap'>('login');
  const [setupToken, setSetupToken] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<AuthStatusResponse>('/api/auth/status')
      .then((res) => setStatus(res))
      .catch(() => {
        setStatus({
          environment: 'Desenvolvimento',
          hasPasswordConfigured: false,
          demoProfilesAllowed: false,
          demoProfiles: [],
        });
      });
  }, []);

  const handleGoogleLogin = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      setAuthToken(idToken);
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Não foi possível concluir o acesso SSO Google.');
      setAuthToken(null);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError('Introduza o email institucional e a palavra-passe.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        token?: string;
        mfaRequired?: boolean;
        message?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          remember,
          mfaCode: mfaRequired ? mfaCode : undefined,
        }),
      });

      if (res.mfaRequired) {
        setMfaRequired(true);
        setInfo(res.message || 'Introduza o código MFA de 6 dígitos.');
        setLoading(false);
        return;
      }

      if (res.ok || res.token) {
        setAuthToken(res.token); // no-op for local sessions (HttpOnly cookie)
        await onAuthenticated();
      }
    } catch (err: any) {
      setError(err?.message || 'Falha na autenticação.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || password.length < 10) {
      setError('Indique o email institucional e uma palavra-passe com pelo menos 10 caracteres.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password, setupToken }),
      });
      setAuthToken(res.token);
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Erro ao configurar administrador inicial.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !email.includes('@')) {
      setError('Introduza um email institucional válido.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/recover-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setInfo(res.message);
    } catch (err: any) {
      setError(err?.message || 'Erro ao solicitar recuperação.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoProfileLogin = async (userId: number) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setAuthToken(res.token);
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Erro ao iniciar perfil de demonstração.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col lg:flex-row">
      {/* Left Column: Institutional Identity (Slate 900 + Amber 400/500) */}
      <div className="lg:w-[54%] bg-slate-900 text-white p-8 sm:p-12 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div
          className="pointer-events-none absolute -right-24 -bottom-24 w-96 h-96 rounded-full bg-amber-500/5 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative z-10 max-w-xl">
          <div className="flex items-center gap-3.5">
            <BraveSegurosLogo size={44} inverted />
            <div>
              <p className="text-xs font-medium tracking-wide text-amber-400">
                BRAVE SEGUROS, S.A.
              </p>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Enterprise Service Desk (ITSM)
              </h1>
            </div>
          </div>

          <div className="mt-6 inline-flex items-center gap-2 px-3 py-1 rounded-md bg-slate-800 border border-slate-700 text-xs font-medium text-amber-300">
            <Lock className="w-3.5 h-3.5" />
            <span>Acesso Corporativo Restrito · Utilizadores Autorizados</span>
          </div>

          <h2 className="mt-8 text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight [text-wrap:balance]">
            Centro Integrado de Gestão Operacional e Governação de TI
          </h2>

          <p className="mt-4 text-slate-300 text-base leading-relaxed">
            Plataforma unificada de suporte técnico, Helpdesk, incidentes, problemas,
            mudanças, activos tecnológicos, contratos, níveis de serviço e conformidade
            alinhada com ITIL 4, COBIT e ISO/IEC 20000.
          </p>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-slate-800/80 border border-slate-700/80 rounded-xl p-5">
              <div className="flex items-center gap-2.5 text-amber-400 font-semibold text-sm">
                <Shield className="w-4 h-4 shrink-0" />
                <span>Governação de TI & ITIL 4</span>
              </div>
              <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                Rastreabilidade integral de tickets, aprovações CAB, SLAs contratuais e
                cadeia de dependências CMDB com auditoria contínua.
              </p>
            </div>

            <div className="bg-slate-800/80 border border-slate-700/80 rounded-xl p-5">
              <div className="flex items-center gap-2.5 text-amber-400 font-semibold text-sm">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Segurança & Protecção de Dados</span>
              </div>
              <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                Controlo de acesso baseado em funções (RBAC), autenticação multifactor
                (MFA), bloqueio contra tentativas indevidas e trilha imutável.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 mt-10 pt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-emerald-400" />
            <span>
              Estado dos Serviços: <strong className="text-emerald-300">Operacional</strong> ·
              Base PostgreSQL Cloud SQL
            </span>
          </div>
          <span className="font-mono text-slate-400">
            Ambiente: {status?.environment || 'A verificar...'}
          </span>
        </div>
      </div>

      {/* Right Column: Corporate Authentication */}
      <div className="lg:w-[46%] p-6 sm:p-10 lg:p-14 flex flex-col justify-center bg-white">
        <div className="max-w-md w-full mx-auto">
          <div className="mb-7">
            <h2 className="text-2xl font-bold text-slate-900">
              {mode === 'login'
                ? 'Iniciar Sessão Corporativa'
                : mode === 'bootstrap'
                ? 'Configuração Inicial de Administrador'
                : 'Recuperação de Palavra-Passe'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {mode === 'login'
                ? 'Autentique-se com a sua conta institucional Brave Seguros.'
                : mode === 'bootstrap'
                ? 'Defina a palavra-passe local inicial para a conta de administração.'
                : 'Solicite o restabelecimento seguro das suas credenciais de acesso.'}
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="mb-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{info}</span>
            </div>
          )}

          {mode === 'login' && (
            <>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold transition-colors shadow-xs disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Entrar com SSO Corporativo Google</span>
              </button>

              <div className="my-6 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-xs font-medium text-slate-400">
                  ou credenciais institucionais
                </span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email Institucional
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome.apelido@braveseguros.co.ao"
                      required
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-slate-900 focus:outline-none text-sm text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Palavra-Passe
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      required
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-slate-900 focus:outline-none text-sm text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mfaRequired && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                    <label className="block text-xs font-semibold text-amber-900 mb-1.5">
                      Código MFA (6 dígitos)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="000000"
                      className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white font-mono text-center tracking-widest text-base text-slate-900 focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                    />
                    <span>Lembrar sessão (72h)</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfo('');
                      setMode('recover');
                    }}
                    className="font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2"
                  >
                    Recuperar palavra-passe
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {loading ? 'A validar...' : mfaRequired ? 'Confirmar MFA e Entrar' : 'Aceder à Plataforma'}
                </button>
              </form>

              {status && !status.hasPasswordConfigured && (
                <div className="mt-4 pt-4 border-t border-slate-200 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('bootstrap');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:text-amber-800"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Primeira execução: definir palavra-passe inicial do Administrador</span>
                  </button>
                </div>
              )}
            </>
          )}

          {mode === 'bootstrap' && (
            <form onSubmit={handleBootstrapAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email do Administrador Principal
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Definir Palavra-Passe (mín. 10 caracteres, 3 tipos de carácter)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Código de Instalação (BOOTSTRAP_TOKEN do servidor)
                </label>
                <input
                  type="password"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  autoComplete="off"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
                >
                  {loading ? 'A guardar...' : 'Activar Conta e Entrar'}
                </button>
              </div>
            </form>
          )}

          {mode === 'recover' && (
            <form onSubmit={handleRecoverPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Institucional
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nome.apelido@braveseguros.co.ao"
                  required
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setMode('login');
                  }}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
                >
                  {loading ? 'A enviar...' : 'Solicitar Recuperação'}
                </button>
              </div>
            </form>
          )}

          {/* Demo profile quick-switcher: strictly rendered ONLY in Development environment */}
          {status?.demoProfilesAllowed && status.demoProfiles.length > 0 && mode === 'login' && (
            <div className="mt-7 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-bold text-slate-800">
                  Ambiente de Desenvolvimento · Perfis RBAC de Teste
                </span>
                <span className="text-[11px] font-mono text-amber-700 bg-amber-100 px-2 py-0.5 rounded">
                  DEV ONLY
                </span>
              </div>
              <p className="text-xs text-slate-500 mb-3">
                Desactivado automaticamente em Produção. Seleccione um perfil para validar permissões e fluxos:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
                {status.demoProfiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoProfileLogin(p.id)}
                    className="text-left px-2.5 py-2 rounded-lg border border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50/40 transition-colors"
                  >
                    <p className="text-xs font-semibold text-slate-900 truncate">{p.fullName}</p>
                    <p className="text-[11px] text-slate-500 truncate">{p.roleName}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
