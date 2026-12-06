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
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileBarChart2 } from 'lucide-react';

/** Brand palette: slate (primary), amber (accent) and distinguishable companions. */
export const CHART_COLORS = ['#0f172a', '#f59e0b', '#6366f1', '#10b981', '#ef4444', '#0ea5e9', '#a855f7', '#64748b'];

/** Semantic colours for common status words, so the same state reads the same everywhere. */
const STATUS_COLORS: Array<[RegExp, string]> = [
  // GRC compliance scale (checked first: "Não conformidade" must not read as "conforme")
  [/n[aã]o conform|ineficaz|proibid/i, '#ef4444'],
  [/n[aã]o avaliad|informa[cç][aã]o insuf|sem medi[cç]|por avaliar|por classificar/i, '#94a3b8'],
  [/conformidade parcial|^em avalia|^alerta|reincid/i, '#f59e0b'],
  [/^conforme$|^conformidade$|^eficaz$|autorizad|^normal$|encerrad/i, '#10b981'],
  [/cr[ií]tic|expirad|falh|bloquead|rejeit|cancel|faltou|desist|n[aã]o seleccion/i, '#ef4444'],
  [/alt[oa]|a vencer|degrad|pendente|em risco|atenç|aten[cç][aã]o|propost/i, '#f59e0b'],
  [/m[eé]di[oa]|em curso|em avalia|em execu|manuten|inscri|em revis|em mitiga/i, '#6366f1'],
  [/baix[oa]|vigente|operacional|activ|conclu|resolvid|aprovad|pag|publicad|presente|dispon|sucesso|criado|cumprido|com mfa/i, '#10b981'],
];

export function colorFor(label: string, index: number) {
  for (const [re, c] of STATUS_COLORS) if (re.test(label)) return c;
  return CHART_COLORS[index % CHART_COLORS.length];
}

/** Semantic colours for a series, keeping every slice distinguishable (no repeated colour). */
export function colorsFor(labels: string[]): string[] {
  const used = new Set<string>();
  return labels.map((l, i) => {
    let c = colorFor(l, i);
    if (used.has(c)) c = CHART_COLORS.find((x) => !used.has(x)) || c;
    used.add(c);
    return c;
  });
}

export type Datum = { name: string; value: number };

/** Count rows by a key (or a function), sorted by frequency. */
export function countBy<T>(rows: T[], key: keyof T | ((r: T) => string | null | undefined), limit = 8): Datum[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const raw = typeof key === 'function' ? key(r) : (r[key] as unknown);
    const k = raw === null || raw === undefined || raw === '' ? 'Não definido' : String(raw);
    map.set(k, (map.get(k) || 0) + 1);
  }
  return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, limit);
}

/** Sum a numeric field by a key. */
export function sumBy<T>(rows: T[], key: (r: T) => string, value: (r: T) => number, limit = 8): Datum[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const k = key(r) || 'Não definido';
    map.set(k, (map.get(k) || 0) + (Number(value(r)) || 0));
  }
  return [...map.entries()].map(([name, v]) => ({ name, value: Math.round(v * 100) / 100 })).sort((a, b) => b.value - a.value).slice(0, limit);
}

/** Records per month (last N months), from a date field. */
export function perMonth<T>(rows: T[], date: (r: T) => string | Date | null | undefined, months = 6): Datum[] {
  const now = new Date();
  const buckets: Datum[] = [];
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    buckets.push({ name: d.toLocaleDateString('pt-PT', { month: 'short' }).replace('.', ''), value: 0 });
  }
  for (const r of rows) {
    const v = date(r);
    if (!v) continue;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) continue;
    const idx = keys.indexOf(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    if (idx >= 0) buckets[idx].value += 1;
  }
  return buckets;
}

const compact = (n: number) =>
  Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n);

const tooltipStyle = { fontSize: 11, borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(15,23,42,.08)' };

export const ChartCard: React.FC<{ title: string; subtitle?: string; className?: string; children: React.ReactNode; empty?: boolean }> = ({
  title,
  subtitle,
  className = '',
  children,
  empty,
}) => (
  <div className={`bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col ${className}`}>
    <div className="mb-3">
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
    <div className="flex-1 min-h-[220px]">
      {empty ? <div className="h-full min-h-[220px] flex items-center justify-center text-xs text-slate-400">Sem dados para apresentar.</div> : children}
    </div>
  </div>
);

export const DonutChartBlock: React.FC<{ data: Datum[]; height?: number; semantic?: boolean }> = ({ data, height = 230, semantic = true }) => {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="relative" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="80%" paddingAngle={2} stroke="none">
            {(semantic ? colorsFor(data.map((d) => d.name)) : data.map((_, i) => CHART_COLORS[i % CHART_COLORS.length])).map((c, i) => (
              <Cell key={data[i].name} fill={c} />
            ))}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [v, '']} />
          <Legend verticalAlign="bottom" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-center" style={{ height: height - 36 }}>
        <div className="text-center">
          <p className="text-xl font-extrabold text-slate-900 tabular-nums">{compact(total)}</p>
          <p className="text-[10px] text-slate-500">total</p>
        </div>
      </div>
    </div>
  );
};

export const BarChartBlock: React.FC<{
  data: Array<Record<string, any>>;
  bars?: Array<{ key: string; label: string; color?: string }>;
  height?: number;
  horizontal?: boolean;
  semantic?: boolean;
  valueFormatter?: (v: number) => string;
}> = ({ data, bars = [{ key: 'value', label: 'Total' }], height = 240, horizontal, semantic, valueFormatter }) => {
  const fmt = (v: number) => compact(v);
  const single = bars.length === 1;
  const semanticColors = single && semantic ? colorsFor(data.map((d) => String(d.name))) : [];
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 4, right: 12, left: horizontal ? 8 : 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={!horizontal} vertical={!!horizontal} />
          {horizontal ? (
            <>
              <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={fmt} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 10, fill: '#334155' }} axisLine={false} tickLine={false} />
            </>
          ) : (
            <>
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} axisLine={false} tickLine={false} interval={0} />
              <YAxis width={48} tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={fmt} axisLine={false} tickLine={false} allowDecimals={false} />
            </>
          )}
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: '#f8fafc' }} formatter={(v: any, n: any) => [valueFormatter ? valueFormatter(Number(v)) : v, n]} />
          {!single && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />}
          {bars.map((b, bi) => (
            <Bar key={b.key} dataKey={b.key} name={b.label} fill={b.color || CHART_COLORS[bi % CHART_COLORS.length]} radius={horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0]} maxBarSize={36}>
              {single && semantic && data.map((_, i) => <Cell key={i} fill={semanticColors[i]} />)}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

export const TrendChartBlock: React.FC<{ data: Datum[]; height?: number; color?: string; label?: string }> = ({ data, height = 230, color = '#f59e0b', label = 'Registos' }) => (
  <div style={{ height }}>
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id={`trend-${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.35} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#334155' }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [v, label]} />
        <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill={`url(#trend-${color.slice(1)})`} />
      </AreaChart>
    </ResponsiveContainer>
  </div>
);

/** Small ranked list with proportional bars (top-N tables inside an overview). */
export const RankList: React.FC<{ data: Datum[]; format?: (v: number) => string }> = ({ data, format = (v) => String(v) }) => {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ul className="space-y-2.5">
      {data.map((d, i) => (
        <li key={d.name} className="text-xs">
          <div className="flex justify-between gap-2">
            <span className="truncate text-slate-700">{d.name}</span>
            <span className="font-mono font-semibold text-slate-900 shrink-0">{format(d.value)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${(d.value / max) * 100}%`, background: CHART_COLORS[i % CHART_COLORS.length] }} />
          </div>
        </li>
      ))}
      {data.length === 0 && <li className="text-xs text-slate-400">Sem dados.</li>}
    </ul>
  );
};

export const OverviewGrid: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">{children}</div>
);

/** Standard "Relatórios" tab: what the report contains + one-click preview/export. */
export const ReportsPanel: React.FC<{
  title: string;
  description: string;
  highlights?: Array<{ label: string; value: string | number }>;
  onPreview: () => void;
  extra?: React.ReactNode;
}> = ({ title, description, highlights = [], onPreview, extra }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
    <div className="flex items-start gap-3">
      <div className="w-10 h-10 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
        <FileBarChart2 className="w-5 h-5" />
      </div>
      <div>
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-600 mt-0.5">{description}</p>
      </div>
    </div>
    {highlights.length > 0 && (
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {highlights.map((h) => (
          <div key={h.label} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-[11px] text-slate-500">{h.label}</p>
            <p className="text-sm font-bold text-slate-900 mt-0.5 font-mono">{h.value}</p>
          </div>
        ))}
      </div>
    )}
    {extra}
    <button type="button" onClick={onPreview} className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold">
      Pré-visualizar e exportar (PDF, Excel, CSV)
    </button>
  </div>
);
