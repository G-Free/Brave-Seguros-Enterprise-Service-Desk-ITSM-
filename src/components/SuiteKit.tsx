/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export type NotifyFn = (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
export type Sections = { value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void };

/** Loads JSON from the API and exposes a reload; errors go to the toast. */
export function useApi<T>(path: string | null, onNotify: NotifyFn, fallback: T) {
  const [data, setData] = useState<T>(fallback);
  const [loading, setLoading] = useState(Boolean(path));
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await apiFetch<T>(path));
    } catch (e: any) {
      onNotify('error', 'Erro ao carregar dados', e.message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, setData, loading, reload };
}

/** POST/PATCH helper with success/error toasts. Returns the response or null. */
export async function send<T = any>(onNotify: NotifyFn, path: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body: unknown, ok?: string): Promise<T | null> {
  try {
    const r = await apiFetch<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    if (ok) onNotify('success', ok);
    return r;
  } catch (e: any) {
    onNotify('error', 'Não foi possível concluir', e.message);
    return null;
  }
}

export const kz = (v: unknown, currency = 'AOA') => {
  const x = Number(v) || 0;
  return `${x.toLocaleString('pt-PT', { maximumFractionDigits: 0 })} ${currency === 'AOA' ? 'Kz' : currency}`;
};

export const Panel: React.FC<{ title: string; icon?: React.ReactNode; actions?: React.ReactNode; className?: string; children: React.ReactNode; tone?: 'default' | 'amber' | 'red' | 'emerald' }> = ({
  title,
  icon,
  actions,
  className = '',
  children,
  tone = 'default',
}) => {
  const border = tone === 'amber' ? 'border-amber-300 bg-amber-50/40' : tone === 'red' ? 'border-red-300 bg-red-50/40' : tone === 'emerald' ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-white';
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${border} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          {icon}
          {title}
        </h3>
        {actions}
      </div>
      {children}
    </section>
  );
};

export const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'success' }> = ({ variant = 'primary', className = '', ...p }) => {
  const v =
    variant === 'ghost'
      ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
      : variant === 'danger'
      ? 'bg-red-600 text-white hover:bg-red-700'
      : variant === 'success'
      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
      : 'bg-slate-900 text-white hover:bg-slate-800';
  return <button type="button" {...p} className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${v} ${className}`} />;
};

export const Pill: React.FC<{ tone?: 'slate' | 'amber' | 'red' | 'emerald' | 'indigo'; children: React.ReactNode }> = ({ tone = 'slate', children }) => {
  const t = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  }[tone];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${t}`}>{children}</span>;
};

/** Plain table for small inline lists. */
export function MiniTable<T>({ rows, cols, empty, onRow }: { rows: T[]; cols: Array<{ label: string; render: (r: T) => React.ReactNode; right?: boolean }>; empty: string; onRow?: (r: T) => void }) {
  if (!rows.length) return <p className="text-xs text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[11px] text-slate-500 border-b border-slate-200">
            {cols.map((c) => (
              <th key={c.label} className={`px-2 py-2 font-semibold ${c.right ? 'text-right' : ''}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} onClick={onRow ? () => onRow(r) : undefined} className={`border-b border-slate-100 last:border-0 ${onRow ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
              {cols.map((c) => (
                <td key={c.label} className={`px-2 py-2 align-top ${c.right ? 'text-right tabular-nums' : ''}`}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Meter: React.FC<{ pct: number; tone?: 'auto' | 'slate' }> = ({ pct, tone = 'auto' }) => {
  const p = Math.max(0, Math.min(100, pct));
  const color = tone === 'slate' ? 'bg-slate-700' : pct >= 100 ? 'bg-red-600' : pct >= 85 ? 'bg-amber-500' : 'bg-emerald-600';
  return (
    <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full ${color}`} style={{ width: `${p}%` }} />
    </div>
  );
};
