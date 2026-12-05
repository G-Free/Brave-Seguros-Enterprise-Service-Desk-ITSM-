/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock3, Eye, EyeOff, FileClock, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { BraveLogo } from './BrandUI';
import { APP_BRAND, APP_TAGLINE } from '../lib/brand';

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
  const [serviceUp, setServiceUp] = useState<boolean | null>(null);

  useEffect(() => {
    apiFetch<AuthStatusResponse>('/api/auth/status')
      .then((res) => {
        setStatus(res);
        setServiceUp(true);
      })
      .catch(() => {
        setServiceUp(false);
        // Do not offer the first-run bootstrap when the server state is unknown.
        setStatus({
          environment: 'Produção',
          hasPasswordConfigured: true,
          demoProfilesAllowed: false,
          demoProfiles: [],
        });
        setError('Serviço temporariamente indisponível (sem ligação à base de dados). Contacte a equipa de TI.');
      });
  }, []);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!email.trim() || !password) {
      setError('Indique o seu email e a palavra-passe.');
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
      setError('Indique um email válido.');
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
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Erro ao iniciar perfil de demonstração.');
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    'w-full h-12 pl-11 pr-3 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-900 placeholder:text-slate-400 transition focus:outline-none focus:border-slate-900 focus:ring-4 focus:ring-amber-400/30';
  const plainInputCls =
    'w-full h-12 px-3.5 rounded-xl border border-slate-300 bg-white text-[15px] text-slate-900 transition focus:outline-none focus:border-slate-900 focus:ring-4 focus:ring-amber-400/30';
  const primaryBtn =
    'h-12 rounded-xl bg-slate-900 text-white text-[15px] font-semibold transition hover:bg-slate-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-amber-400/50 disabled:opacity-50';
  const secondaryBtn =
    'h-12 px-5 rounded-xl border border-slate-300 text-[15px] font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-slate-300';

  const titles = {
    login: { title: 'Entrar', sub: 'Use o email e a palavra-passe da sua conta BRAVE.' },
    recover: { title: 'Recuperar palavra-passe', sub: 'Indique o seu email. Se a conta existir, a equipa de TI recebe o pedido de reposição.' },
    bootstrap: { title: 'Configurar o administrador', sub: 'Primeira utilização: defina a palavra-passe da conta de administração.' },
  }[mode];

  return (
    <div className="min-h-screen bg-white flex flex-col lg:flex-row">
      {/* Brand side: what the platform does, shown as the path every request follows */}
      <section className="relative lg:w-[56%] bg-slate-900 text-white overflow-hidden flex flex-col px-7 py-8 sm:px-12 sm:py-10 lg:px-16 lg:py-12">
        <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]" aria-hidden="true">
          <defs>
            <pattern id="auth-grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M32 0H0V32" fill="none" stroke="white" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#auth-grid)" />
        </svg>

        <header className="relative flex items-center gap-3">
          <BraveLogo size={44} inverted />
          <div className="leading-tight">
            <p className="font-display text-xl font-extrabold tracking-[0.2em]">{APP_BRAND}</p>
            <p className="text-sm text-amber-400">{APP_TAGLINE}</p>
          </div>
        </header>

        <div className="relative flex-1 flex flex-col justify-center pt-8 pb-2 sm:py-10 lg:py-0 max-w-2xl">
          <h1 className="font-display text-[2.15rem] sm:text-5xl lg:text-[3.4rem] font-extrabold leading-[1.05] tracking-tight [text-wrap:balance]">
            Cada pedido, incidente e mudança num só lugar.
          </h1>
          <p className="mt-5 max-w-xl text-base sm:text-lg leading-relaxed text-slate-300">
            A central de serviços de TI da BRAVE: suporte, activos, contratos, risco e conformidade, com prazos e responsáveis sempre à vista.
          </p>

          <ServiceFlow />

          <ul className="mt-2 hidden sm:grid grid-cols-3 gap-6 max-w-xl text-sm text-slate-300">
            <li className="flex gap-2.5">
              <Clock3 className="w-5 h-5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Prazos de SLA acompanhados em tempo real</span>
            </li>
            <li className="flex gap-2.5">
              <ShieldCheck className="w-5 h-5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Acesso por perfil e verificação em dois passos</span>
            </li>
            <li className="flex gap-2.5">
              <FileClock className="w-5 h-5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>Cada acção fica registada para auditoria</span>
            </li>
          </ul>
        </div>

        <footer className="relative hidden lg:flex items-center gap-2 text-sm text-slate-400">
          <span
            className={`inline-block w-2 h-2 rounded-full ${serviceUp === false ? 'bg-red-400' : serviceUp ? 'bg-emerald-400' : 'bg-slate-500'}`}
            aria-hidden="true"
          />
          {serviceUp === false ? 'Serviço indisponível de momento' : serviceUp ? 'Todos os serviços operacionais' : 'A verificar o estado dos serviços'}
          {status && status.environment !== 'Produção' && (
            <span className="ml-3 px-2 py-0.5 rounded-md bg-amber-400/15 text-amber-300 text-xs font-semibold">Ambiente de {status.environment.toLowerCase()}</span>
          )}
        </footer>
      </section>

      {/* Sign-in side */}
      <main className="lg:w-[44%] flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-16 bg-white">
        <div className="w-full max-w-[400px] mx-auto">
          <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900">{titles.title}</h2>
          <p className="mt-2 text-[15px] text-slate-600 leading-relaxed">{titles.sub}</p>

          <div aria-live="polite">
            {error && (
              <div className="mt-6 p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
            {info && (
              <div className="mt-6 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-sm text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
                <span>{info}</span>
              </div>
            )}
          </div>

          {mode === 'login' && (
            <>
              <form onSubmit={handlePasswordLogin} className="mt-8 space-y-5">
                <div>
                  <label htmlFor="auth-email" className="block text-sm font-semibold text-slate-800 mb-2">Email</label>
                  <div className="relative">
                    <Mail className="w-[18px] h-[18px] text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome.apelido@brave.co.ao"
                      required
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between mb-2">
                    <label htmlFor="auth-password" className="block text-sm font-semibold text-slate-800">Palavra-passe</label>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setInfo('');
                        setMode('recover');
                      }}
                      className="text-sm font-medium text-slate-600 hover:text-slate-900 underline-offset-4 hover:underline focus:outline-none focus-visible:underline"
                    >
                      Esqueceu-se?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-[18px] h-[18px] text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className={`${inputCls} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-400 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                      aria-label={showPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                    >
                      {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                    </button>
                  </div>
                </div>

                {mfaRequired && (
                  <div>
                    <label htmlFor="auth-mfa" className="block text-sm font-semibold text-slate-800 mb-2">Código de verificação</label>
                    <input
                      id="auth-mfa"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      maxLength={6}
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className={`${plainInputCls} font-mono text-center text-xl tracking-[0.5em]`}
                    />
                    <p className="mt-2 text-sm text-slate-500">Abra a aplicação de autenticação e introduza os 6 dígitos.</p>
                  </div>
                )}

                <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-amber-400"
                  />
                  Manter sessão iniciada durante 3 dias
                </label>

                <button type="submit" disabled={loading} className={`w-full ${primaryBtn}`}>
                  {loading ? 'A entrar…' : mfaRequired ? 'Confirmar código' : 'Entrar'}
                </button>
              </form>

              {status && !status.hasPasswordConfigured && (
                <button
                  type="button"
                  onClick={() => setMode('bootstrap')}
                  className="mt-6 w-full inline-flex items-center justify-center gap-2 text-sm font-semibold text-amber-800 hover:text-amber-900"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  Primeira utilização: configurar o administrador
                </button>
              )}
            </>
          )}

          {mode === 'bootstrap' && (
            <form onSubmit={handleBootstrapAdmin} className="mt-8 space-y-5">
              <div>
                <label htmlFor="boot-email" className="block text-sm font-semibold text-slate-800 mb-2">Email do administrador</label>
                <input id="boot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={plainInputCls} />
              </div>
              <div>
                <label htmlFor="boot-pass" className="block text-sm font-semibold text-slate-800 mb-2">Palavra-passe</label>
                <input
                  id="boot-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  className={plainInputCls}
                />
                <p className="mt-2 text-sm text-slate-500">Pelo menos 10 caracteres, com letras, números ou símbolos.</p>
              </div>
              <div>
                <label htmlFor="boot-token" className="block text-sm font-semibold text-slate-800 mb-2">Código de instalação</label>
                <input
                  id="boot-token"
                  type="password"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  autoComplete="off"
                  className={`${plainInputCls} font-mono`}
                />
                <p className="mt-2 text-sm text-slate-500">Fornecido pela equipa que instalou a plataforma.</p>
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => setMode('login')} className={secondaryBtn}>Voltar</button>
                <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>
                  {loading ? 'A guardar…' : 'Activar e entrar'}
                </button>
              </div>
            </form>
          )}

          {mode === 'recover' && (
            <form onSubmit={handleRecoverPassword} className="mt-8 space-y-5">
              <div>
                <label htmlFor="rec-email" className="block text-sm font-semibold text-slate-800 mb-2">Email</label>
                <div className="relative">
                  <Mail className="w-[18px] h-[18px] text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="rec-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome.apelido@brave.co.ao"
                    required
                    className={inputCls}
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setInfo('');
                    setMode('login');
                  }}
                  className={secondaryBtn}
                >
                  Voltar
                </button>
                <button type="submit" disabled={loading} className={`flex-1 ${primaryBtn}`}>
                  {loading ? 'A enviar…' : 'Pedir reposição'}
                </button>
              </div>
            </form>
          )}

          {/* Demo profiles: only rendered when the server allows them (never in production) */}
          {status?.demoProfilesAllowed && status.demoProfiles.length > 0 && mode === 'login' && (
            <details className="mt-8 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-sm">
              <summary className="cursor-pointer font-semibold text-amber-900">Perfis de teste (ambiente de desenvolvimento)</summary>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-52 overflow-y-auto pr-1">
                {status.demoProfiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoProfileLogin(p.id)}
                    className="text-left px-3 py-2 rounded-lg border border-slate-200 bg-white hover:border-amber-400"
                  >
                    <span className="block text-xs font-semibold text-slate-900 truncate">{p.fullName}</span>
                    <span className="block text-[11px] text-slate-500 truncate">{p.roleName}</span>
                  </button>
                ))}
              </div>
            </details>
          )}

          <p className="mt-10 flex items-start gap-2 text-[13px] leading-relaxed text-slate-500">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            Acesso reservado a colaboradores e parceiros autorizados. As sessões e acções são registadas.
          </p>
        </div>
      </main>
    </div>
  );
};

/**
 * The path every request follows, drawn as a line with four stages and one
 * amber pulse travelling along it (static when the user prefers reduced motion).
 */
const ServiceFlow: React.FC = () => {
  const stages = [
    { x: 40, label: 'Pedido' },
    { x: 220, label: 'Triagem' },
    { x: 400, label: 'Resolução' },
    { x: 580, label: 'Encerrado' },
  ];
  return (
    <figure className="hidden sm:block my-10 max-w-xl" aria-label="Pedido, triagem, resolução e encerramento">
      <svg viewBox="0 0 620 96" className="w-full h-auto" role="img" aria-hidden="true">
        <line x1="40" y1="36" x2="580" y2="36" stroke="#334155" strokeWidth="2" />
        <line x1="40" y1="36" x2="580" y2="36" stroke="#fbbf24" strokeWidth="2" strokeDasharray="540" className="auth-flow-line" />
        {stages.map((s, i) => (
          <g key={s.label}>
            <circle cx={s.x} cy="36" r="13" fill="#0f172a" stroke={i === stages.length - 1 ? '#34d399' : '#fbbf24'} strokeWidth="2" />
            <circle cx={s.x} cy="36" r="4.5" fill={i === stages.length - 1 ? '#34d399' : '#fbbf24'} />
            <text x={s.x} y="82" textAnchor="middle" fill="#cbd5e1" fontSize="15" fontFamily="Public Sans, system-ui, sans-serif">
              {s.label}
            </text>
          </g>
        ))}
        <circle r="6" fill="#fde68a" className="auth-flow-pulse">
          <animateMotion dur="5s" repeatCount="indefinite" path="M40 36 H580" />
        </circle>
      </svg>
    </figure>
  );
};
