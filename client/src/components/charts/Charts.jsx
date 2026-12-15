import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import dayjs from 'dayjs';
import { EmptyState } from '../ui/Feedback';
import { num } from '../../utils/format';

/** Categorical colours in fixed order (validated palette, light + dark). */
export const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', 'var(--chart-7)', 'var(--chart-8)'];
const axis = { stroke: 'var(--chart-axis)', fontSize: 11, tickLine: false, axisLine: false };

export const dateTick = (granularity) => (v) => {
  if (!v) return '';
  const d = dayjs(v);
  return granularity === 'month' ? d.format('MMM YY') : d.format('DD MMM');
};

export function ChartTooltip({ active, payload, label, unit, labelFormat, dp = 1 }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-40 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1 font-semibold text-slate-800 dark:text-slate-100">{labelFormat ? labelFormat(label) : label}</div>
      {payload.filter((p) => p.value !== null && p.value !== undefined).map((p) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><span className="size-2 rounded-sm" style={{ background: p.color || p.fill }} />{p.name}</span>
          <span className="tabular font-semibold text-slate-900 dark:text-white">{num(p.value, dp)}{unit ? ` ${unit}` : ''}</span>
        </div>
      ))}
    </div>
  );
}

const noData = (data, keys) => !data?.length || data.every((d) => keys.every((k) => !d[k]));

/**
 * Time series. series: [{ key, name, type: 'area'|'line'|'bar', color?, dashed? }] — single y-axis only.
 */
export function TrendChart({ data, series, height = 260, unit, granularity = 'day', stacked, dp = 1 }) {
  if (noData(data, series.map((s) => s.key))) return <EmptyState title="No data in this period" className="py-8" />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {series.map((s, i) => (
            <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color || SERIES[i]} stopOpacity={0.22} />
              <stop offset="100%" stopColor={s.color || SERIES[i]} stopOpacity={0.01} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="date" {...axis} tickFormatter={dateTick(granularity)} minTickGap={24} />
        <YAxis {...axis} width={56} tickFormatter={(v) => num(v, 0)} />
        <Tooltip content={<ChartTooltip unit={unit} dp={dp} labelFormat={(l) => dayjs(l).format(granularity === 'month' ? 'MMMM YYYY' : granularity === 'week' ? '[Week of] DD MMM YYYY' : 'ddd, DD MMM YYYY')} />} cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 6 }} />}
        {series.map((s, i) => {
          const color = s.color || SERIES[i];
          if (s.type === 'bar') return <Bar key={s.key} dataKey={s.key} name={s.name} fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} stackId={stacked ? 'a' : undefined} />;
          if (s.type === 'line') return <Line key={s.key} dataKey={s.key} name={s.name} stroke={color} strokeWidth={2} dot={false} strokeDasharray={s.dashed ? '5 4' : undefined} activeDot={{ r: 4, strokeWidth: 2, stroke: 'white' }} connectNulls />;
          return <Area key={s.key} dataKey={s.key} name={s.name} stroke={color} strokeWidth={2} fill={`url(#g-${s.key})`} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'white' }} stackId={stacked ? 'a' : undefined} />;
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** Horizontal ranked bars (top items, defects, vendors…). One measure, one colour. */
/** Stable colour per category, so the same item / defect keeps its colour across every cross-filtered visual. */
export function colorFor(key) {
  const s = String(key ?? '');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return SERIES[h % SERIES.length];
}

export function BarList({ data, labelKey, valueKey, unit, height, color, onSelect, dp = 1, max = 12, idKey, activeId }) {
  const rows = (data || []).slice(0, max);
  const hasActive = activeId !== undefined && activeId !== null && activeId !== '';
  const isActive = (r) => hasActive && String(r[idKey || labelKey]) === String(activeId);
  if (!rows.length) return <EmptyState title="No data in this period" className="py-8" />;
  return (
    <ResponsiveContainer width="100%" height={height || Math.max(140, rows.length * 30 + 20)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey={labelKey} {...axis} width={150} tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} tickFormatter={(v) => (String(v).length > 22 ? `${String(v).slice(0, 21)}…` : v)} />
        <Tooltip content={<ChartTooltip unit={unit} dp={dp} />} cursor={{ fill: 'var(--chart-grid)', opacity: 0.5 }} />
        <Bar dataKey={valueKey} name={unit ? `Value (${unit})` : 'Value'} fill={color || SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={18}
          label={{ position: 'right', fontSize: 11, fill: 'var(--chart-axis)', formatter: (v) => num(v, dp) }}
          onClick={onSelect ? (d) => onSelect(d.payload || d) : undefined} cursor={onSelect ? 'pointer' : undefined}>
          {rows.map((r, i) => (
            <Cell key={i} fill={color || (idKey ? colorFor(r[labelKey]) : SERIES[i % SERIES.length])}
              fillOpacity={hasActive && !isActive(r) ? 0.25 : 1} stroke={isActive(r) ? 'var(--chart-axis)' : undefined} strokeWidth={isActive(r) ? 1.5 : 0} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Part-to-whole for ≤ 6 categories (HM/MM, status). Labelled legend always shown. */
export function Donut({ data, nameKey = 'name', valueKey = 'value', height = 200, unit, dp = 1, onSelect, idKey, activeId, labelFor }) {
  const hasActive = activeId !== undefined && activeId !== null && activeId !== '';
  const idOf = (d) => String(d[idKey || nameKey]);
  const dim = (d) => hasActive && idOf(d) !== String(activeId);
  const shown = (d) => (labelFor ? labelFor(d[nameKey]) : d[nameKey]);
  const rows = (data || []).filter((d) => Number(d[valueKey]) > 0);
  if (!rows.length) return <EmptyState title="No data" className="py-8" />;
  const total = rows.reduce((a, d) => a + Number(d[valueKey]), 0);
  return (
    <div className="flex items-center gap-4">
      <div style={{ width: height, height }} className="shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={rows} dataKey={valueKey} nameKey={nameKey} innerRadius="62%" outerRadius="95%" paddingAngle={2} stroke="none"
              onClick={onSelect ? (d) => onSelect(d.payload || d) : undefined} cursor={onSelect ? 'pointer' : undefined}>
              {rows.map((d, i) => <Cell key={i} fill={SERIES[i % SERIES.length]} fillOpacity={dim(d) ? 0.25 : 1} />)}
            </Pie>
            <Tooltip content={<ChartTooltip unit={unit} dp={dp} />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
        {rows.map((d, i) => (
          <li key={d[nameKey]} className={`flex items-center justify-between gap-2 ${onSelect ? 'cursor-pointer rounded px-1 hover:bg-slate-50 dark:hover:bg-slate-800' : ''} ${dim(d) ? 'opacity-40' : ''}`} onClick={onSelect ? () => onSelect(d) : undefined}>
            <span className="flex min-w-0 items-center gap-1.5 text-slate-600 dark:text-slate-300"><span className="size-2.5 shrink-0 rounded-sm" style={{ background: SERIES[i % SERIES.length] }} /><span className="truncate">{shown(d)}</span></span>
            <span className="tabular shrink-0 font-semibold text-slate-800 dark:text-slate-100">{num(d[valueKey], dp)}{unit ? ` ${unit}` : ''} <span className="font-normal text-slate-400">{((Number(d[valueKey]) / total) * 100).toFixed(0)}%</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small inline trend line for tables (no axes). */
export function Sparkline({ data, dataKey = 'v', up }) {
  if (!data?.length || data.length < 2) return <span className="text-xs text-slate-300">—</span>;
  const color = up === undefined ? SERIES[0] : up ? '#059669' : '#e11d48';
  return (
    <div className="h-7 w-24">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 2 }}>
          <Area dataKey={dataKey} stroke={color} strokeWidth={1.5} fill={color} fillOpacity={0.08} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
