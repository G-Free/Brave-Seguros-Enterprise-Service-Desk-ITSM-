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

export const BraveSegurosLogo: React.FC<{ size?: number; inverted?: boolean }> = ({
  size = 36,
  inverted = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="Brave Seguros"
    className="shrink-0"
  >
    <rect
      x="2"
      y="2"
      width="36"
      height="36"
      rx="9"
      fill={inverted ? '#1E293B' : '#0F172A'}
      stroke={inverted ? '#334155' : '#1E293B'}
      strokeWidth="1.5"
    />
    <path
      d="M20 7.5L30 11.5V20.2C30 26.2 25.7 31.1 20 33C14.3 31.1 10 26.2 10 20.2V11.5L20 7.5Z"
      stroke="#F59E0B"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
    <path
      d="M15.5 20L18.7 23.2L25 16.5"
      stroke="#FFFFFF"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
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
