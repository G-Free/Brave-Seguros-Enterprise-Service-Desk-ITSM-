/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  X,
  XCircle,
} from 'lucide-react';
import { ToastMessage } from '../types/itsm';
import { APP_BRAND, APP_NAME, APP_TAGLINE } from '../lib/brand';

/** BRAVE Enterprise Service Desk mark: bold "B" monogram (amber) on slate, with a service baseline. */
export const BraveLogo: React.FC<{ size?: number; inverted?: boolean }> = ({ size = 36, inverted = false }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label={APP_NAME}
    className="shrink-0"
  >
    <rect x="2" y="2" width="36" height="36" rx="9" fill={inverted ? '#1E293B' : '#0F172A'} stroke={inverted ? '#334155' : '#1E293B'} strokeWidth="1.5" />
    <path
      d="M13 10h9.2c4 0 6.6 2.1 6.6 5.3 0 2.1-1.1 3.6-2.9 4.3 2.4.6 3.9 2.4 3.9 4.9 0 3.6-2.8 5.5-7.1 5.5H13V10Zm5 3.9v4.6h3.4c1.6 0 2.5-.8 2.5-2.3s-.9-2.3-2.5-2.3H18Zm0 8.2v4.1h3.9c1.8 0 2.7-.7 2.7-2.1 0-1.3-.9-2-2.7-2H18Z"
      fill="#F59E0B"
    />
    <rect x="13" y="32" width="14" height="2" rx="1" fill="#FFFFFF" />
  </svg>
);

/** @deprecated use BraveLogo */

/** Logo + "BRAVE / Enterprise Service Desk (ITSM)" lockup. */
export const BraveWordmark: React.FC<{ size?: number; inverted?: boolean; compact?: boolean; className?: string }> = ({
  size = 36,
  inverted = true,
  compact = false,
  className = '',
}) => (
  <div className={`flex items-center gap-2.5 ${className}`}>
    <BraveLogo size={size} inverted={inverted} />
    <div className={compact ? 'hidden sm:block' : ''}>
      <p className={`font-extrabold tracking-[0.18em] leading-none ${inverted ? 'text-white' : 'text-slate-900'} ${size >= 44 ? 'text-xl' : 'text-sm'}`}>
        {APP_BRAND}
      </p>
      <p className={`font-medium whitespace-nowrap mt-1 ${inverted ? 'text-amber-400' : 'text-amber-600'} ${size >= 44 ? 'text-sm' : 'text-[11px]'}`}>
        {APP_TAGLINE}
      </p>
    </div>
  </div>
);

export const InstitutionalWatermark: React.FC = () => (
  <div
    className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden select-none"
    aria-hidden="true"
  >
    <svg
      width="560"
      height="560"
      viewBox="0 0 200 200"
      fill="none"
      className="opacity-[0.035] text-slate-900"
    >
      <path
        d="M100 14L170 42V104C170 145 140 177 100 189C60 177 30 145 30 104V42L100 14Z"
        stroke="currentColor"
        strokeWidth="6"
      />
      <path
        d="M100 34L152 55V102C152 133 130 158 100 168C70 158 48 133 48 102V55L100 34Z"
        stroke="currentColor"
        strokeWidth="3"
      />
      <path
        d="M72 102L91 121L130 80"
        stroke="currentColor"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

// Semantic status indicator (paired color + icon + clear label; avoids generic floating pill clutter)
export const StatusTag: React.FC<{ value: string }> = ({ value }) => {
  const v = (value || '').toLowerCase();
  let tone = 'text-slate-700 bg-slate-100 border-slate-200';
  let Icon = Clock;

  if (
    v.includes('resolv') ||
    v.includes('encerr') ||
    v.includes('conclu') ||
    v.includes('activo') ||
    v.includes('operacional') ||
    v.includes('aprovad') ||
    v.includes('publicad') ||
    v.includes('vigente') ||
    v.includes('eficaz') ||
    v.includes('controlado') ||
    v.includes('cumprido')
  ) {
    tone = 'text-emerald-800 bg-emerald-50 border-emerald-200';
    Icon = CheckCircle2;
  } else if (
    v.includes('crític') ||
    v.includes('incumpr') ||
    v.includes('falha') ||
    v.includes('bloquead') ||
    v.includes('rejeitad') ||
    v.includes('expirad') ||
    v.includes('escalado')
  ) {
    tone = 'text-red-800 bg-red-50 border-red-200';
    Icon = XCircle;
  } else if (
    v.includes('pendente') ||
    v.includes('risco') ||
    v.includes('vencer') ||
    v.includes('degrad') ||
    v.includes('alta') ||
    v.includes('aguarda') ||
    v.includes('avaliação') ||
    v.includes('revisão')
  ) {
    tone = 'text-amber-800 bg-amber-50 border-amber-200';
    Icon = AlertTriangle;
  } else if (
    v.includes('progresso') ||
    v.includes('curso') ||
    v.includes('análise') ||
    v.includes('atribu') ||
    v.includes('aberto') ||
    v.includes('novo') ||
    v.includes('agendad')
  ) {
    tone = 'text-indigo-800 bg-indigo-50 border-indigo-200';
    Icon = Info;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 ${tone}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{value}</span>
    </span>
  );
};

export const ToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
      {toasts.map((t) => {
        const colors =
          t.type === 'success'
            ? 'border-emerald-300 bg-white text-slate-900'
            : t.type === 'error'
            ? 'border-red-300 bg-white text-slate-900'
            : t.type === 'warning'
            ? 'border-amber-300 bg-white text-slate-900'
            : 'border-slate-300 bg-white text-slate-900';

        const Icon =
          t.type === 'success'
            ? CheckCircle2
            : t.type === 'error'
            ? XCircle
            : t.type === 'warning'
            ? AlertTriangle
            : Info;

        const iconColor =
          t.type === 'success'
            ? 'text-emerald-600'
            : t.type === 'error'
            ? 'text-red-600'
            : t.type === 'warning'
            ? 'text-amber-600'
            : 'text-indigo-600';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg transition-all ${colors}`}
          >
            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-900">{t.title}</p>
              {t.description && (
                <p className="text-xs text-slate-600 mt-0.5">{t.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-slate-400 hover:text-slate-700 p-1 rounded"
              aria-label="Fechar notificação"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
