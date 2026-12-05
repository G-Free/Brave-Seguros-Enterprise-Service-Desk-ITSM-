/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect, useRef, useState } from 'react';
import { BraveLogo } from './BrandUI';

/**
 * Circular progress ring around the BRAVE mark. While loading it fills towards
 * ~90%; when `done` it completes the circle. Respects reduced motion.
 */
export const BrandLoader: React.FC<{
  label?: string;
  sublabel?: string;
  done?: boolean;
  size?: number;
  tone?: 'light' | 'dark';
}> = ({ label, sublabel, done = false, size = 112, tone = 'light' }) => {
  const stroke = Math.max(4, Math.round(size / 22));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dark = tone === 'dark';
  return (
    <div className="flex flex-col items-center text-center" role="status" aria-live="polite">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={dark ? '#1e293b' : '#e2e8f0'} strokeWidth={stroke} />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            className={done ? 'brand-ring brand-ring-done' : 'brand-ring brand-ring-run'}
            style={{ ['--ring-c' as string]: `${c}px` }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <BraveLogo size={Math.round(size * 0.48)} inverted={dark} />
        </div>
      </div>
      {label && <p className={`mt-5 text-sm font-semibold ${dark ? 'text-white' : 'text-slate-900'}`}>{label}</p>}
      {sublabel && <p className={`mt-1 text-xs ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{sublabel}</p>}
      <span className="sr-only">{done ? 'Concluído' : 'A carregar'}</span>
    </div>
  );
};

/**
 * Shows the BRAVE loader over a module each time a module opens. The module
 * mounts underneath straight away (so its data loads in parallel); the overlay
 * stays at least `minMs`, completes the ring and fades out.
 */
export const ModuleOpening: React.FC<{ moduleKey: string; label: string; minMs?: number; children: React.ReactNode }> = ({
  moduleKey,
  label,
  minMs = 750,
  children,
}) => {
  const [phase, setPhase] = useState<'loading' | 'done' | 'hidden'>('loading');
  const timers = useRef<number[]>([]);

  useEffect(() => {
    timers.current.forEach(clearTimeout);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setPhase('loading');
    timers.current = [
      window.setTimeout(() => setPhase('done'), reduce ? 150 : minMs),
      window.setTimeout(() => setPhase('hidden'), reduce ? 200 : minMs + 450),
    ];
    return () => timers.current.forEach(clearTimeout);
  }, [moduleKey]);

  return (
    <div className="relative">
      <div aria-hidden={phase !== 'hidden'}>{children}</div>
      {phase !== 'hidden' && (
        <div
          className={`fixed inset-x-0 bottom-0 top-16 z-30 flex items-center justify-center bg-slate-50 transition-opacity duration-300 ${
            phase === 'done' ? 'opacity-0 delay-200' : 'opacity-100'
          }`}
        >
          <BrandLoader label={label} sublabel="A preparar a área de trabalho" done={phase === 'done'} />
        </div>
      )}
    </div>
  );
};
