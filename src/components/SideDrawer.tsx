/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * Right-hand detail panel. Rendered above the top navigation bar (z-[60]) and scrolls
 * on its own, so every field stays reachable regardless of the page height.
 */
export const SideDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  eyebrow?: string;
  title: string;
  subtitle?: React.ReactNode;
  width?: 'md' | 'lg' | 'xl';
  children: React.ReactNode;
  footer?: React.ReactNode;
}> = ({ open, onClose, eyebrow, title, subtitle, width = 'lg', children, footer }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  const max = width === 'md' ? 'max-w-lg' : width === 'xl' ? 'max-w-3xl' : 'max-w-2xl';
  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-slate-900/40" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${max} h-dvh max-h-dvh bg-white shadow-2xl flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="shrink-0 bg-slate-900 text-white px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {eyebrow && <p className="text-[11px] font-mono text-amber-400">{eyebrow}</p>}
            <h3 className="text-base font-bold truncate">{title}</h3>
            {subtitle && <div className="mt-1 text-xs text-slate-300">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Fechar">
            <X className="w-5 h-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">{children}</div>
        {footer && <footer className="shrink-0 border-t border-slate-200 bg-slate-50 px-5 py-3">{footer}</footer>}
      </aside>
    </div>
  );
};

export const Field: React.FC<{ label: string; children: React.ReactNode; className?: string }> = ({ label, children, className = '' }) => (
  <div className={`p-3 rounded-xl bg-slate-50 border border-slate-200 ${className}`}>
    <p className="text-[11px] text-slate-500">{label}</p>
    <div className="text-xs font-semibold text-slate-900 mt-0.5 break-words">{children || '—'}</div>
  </div>
);

export const inputCls = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-amber-400/50';
export const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';
