import { useState } from 'react';
import { Area, Bar, Brush, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Segmented } from '../ui/Layout';
import { EmptyState } from '../ui/Feedback';
import { num } from '../../utils/format';

export const PRICE_RANGES = ['7D', '30D', '3M', '6M', '1Y', 'ALL'];
const UP = '#059669';
const DOWN = '#e11d48';
const axis = { stroke: 'var(--chart-axis)', fontSize: 11, tickLine: false, axisLine: false };

function PriceTooltip({ active, payload, unit }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="min-w-44 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1 font-semibold text-slate-800 dark:text-slate-100">{dayjs(d.date || d.period).format('ddd, DD MMM YYYY')}{d.period ? ' (period)' : ''}</div>
      {d.open !== undefined && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-300">
          <span>Open</span><span className="tabular text-right font-medium">₹{num(d.open, 2)}</span>
          <span>High</span><span className="tabular text-right font-medium">₹{num(d.high, 2)}</span>
          <span>Low</span><span className="tabular text-right font-medium">₹{num(d.low, 2)}</span>
          <span>Close</span><span className="tabular text-right font-medium">₹{num(d.close, 2)}</span>
        </div>
      )}
      {d.rate !== undefined && <div className="mt-1 flex justify-between gap-3"><span className="text-slate-500">Weighted rate</span><span className="tabular font-semibold">₹{num(d.rate, 2)} / {unit}</span></div>}
      {d.sma3 && <div className="flex justify-between gap-3 text-slate-500"><span>SMA 3</span><span className="tabular">₹{num(d.sma3, 2)}</span></div>}
      {d.sma5 && <div className="flex justify-between gap-3 text-slate-500"><span>SMA 5</span><span className="tabular">₹{num(d.sma5, 2)}</span></div>}
      <div className="flex justify-between gap-3 text-slate-500"><span>Qty bought</span><span className="tabular">{num(d.qty, 0)} {unit}</span></div>
    </div>
  );
}

/** Candlestick body + wick drawn from a floating [low, high] bar. */
function Candle(props) {
  const { x, y, width, height, payload } = props;
  if (!payload || y === undefined) return null;
  const up = payload.close >= payload.open;
  const color = up ? UP : DOWN;
  const cx = x + width / 2;
  const span = payload.high - payload.low;
  // floating [low, high] bar: y = high, y + height = low → map open/close linearly
  const at = (v) => (span > 0 ? y + ((payload.high - v) / span) * height : y + height / 2);
  const yOpen = at(payload.open);
  const yClose = at(payload.close);
  const top = Math.min(yOpen, yClose);
  const h = Math.max(2, Math.abs(yClose - yOpen));
  const bw = Math.max(3, Math.min(14, width * 0.7));
  return (
    <g>
      <line x1={cx} x2={cx} y1={y} y2={y + Math.max(height, 1)} stroke={color} strokeWidth={1.5} />
      <rect x={cx - bw / 2} y={top} width={bw} height={h} rx={1.5} fill={color} stroke={color} />
    </g>
  );
}

/**
 * Market-style chart for recorded purchase prices.
 * data = analytics priceSeries result: { daily, weekly, monthly, stats, material }
 */
export function PriceChart({ data, range, onRange, height = 340 }) {
  const [mode, setMode] = useState('line');
  const [showSma, setShowSma] = useState(true);
  const unit = data?.material?.uom || '';
  const series = mode === 'line' ? data?.daily || [] : mode === 'weekly' ? data?.weekly || [] : data?.monthly || [];
  const st = data?.stats || {};
  const up = (st.periodChangePct ?? st.changePct ?? 0) >= 0;
  const color = up ? UP : DOWN;
  const values = series.flatMap((d) => (mode === 'line' ? [d.rate, d.sma3, d.sma5] : [d.high, d.low])).filter((v) => v !== null && v !== undefined);
  const lo = values.length ? Math.min(...values) : 0;
  const hi = values.length ? Math.max(...values) : 1;
  const pad = (hi - lo) * 0.12 || hi * 0.05 || 1;
  const domain = [Math.max(0, lo - pad), hi + pad];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div>
          <div className="text-xs font-medium text-slate-500">{data?.material?.name} · ₹ per {unit} (excl. GST)</div>
          <div className="mt-0.5 flex items-baseline gap-3">
            <span className="tabular text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">{st.latest !== null && st.latest !== undefined ? `₹${num(st.latest, 2)}` : '—'}</span>
            {st.changePct !== null && st.changePct !== undefined && (
              <span className={clsx('inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-sm font-semibold', st.changePct >= 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400')}>
                {st.changePct >= 0 ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}
                {st.change >= 0 ? '+' : ''}{num(st.change, 2)} ({st.changePct >= 0 ? '+' : ''}{num(st.changePct, 2)}%)
              </span>
            )}
            <span className="text-xs text-slate-500">vs previous purchase</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">{data?.label}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={mode} onChange={setMode} options={[{ value: 'line', label: 'Line' }, { value: 'weekly', label: 'Weekly candles' }, { value: 'monthly', label: 'Monthly candles' }]} />
          {mode === 'line' && <button type="button" onClick={() => setShowSma((s) => !s)} className={clsx('rounded-md px-2 py-1 text-xs font-medium ring-1 ring-inset', showSma ? 'bg-brand-50 text-brand-700 ring-brand-200 dark:bg-brand-950 dark:text-brand-300 dark:ring-brand-800' : 'text-slate-500 ring-slate-200 dark:ring-slate-700')}>SMA 3 / 5</button>}
          <Segmented value={range} onChange={onRange} options={PRICE_RANGES} />
        </div>
      </div>
      {!series.length ? <EmptyState title="No recorded purchases in this range" message="Prices appear once inward entries with a rate are recorded." /> : (
        <>
          <div className="px-2 pt-3">
            <ResponsiveContainer width="100%" height={height}>
              <ComposedChart data={series} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                <defs>
                  <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey={mode === 'line' ? 'date' : 'period'} {...axis} tickFormatter={(v) => dayjs(v).format(mode === 'monthly' ? 'MMM YY' : 'DD MMM')} minTickGap={28} />
                <YAxis {...axis} domain={domain} width={64} orientation="right" tickFormatter={(v) => `₹${num(v, v < 20 ? 2 : 0)}`} />
                <Tooltip content={<PriceTooltip unit={unit} />} cursor={{ stroke: 'var(--chart-axis)', strokeDasharray: '3 3' }} />
                {st.weightedAverage && <ReferenceLine y={st.weightedAverage} stroke="var(--chart-axis)" strokeDasharray="4 4" label={{ value: `Avg ₹${num(st.weightedAverage, 2)}`, position: 'insideTopLeft', fontSize: 10, fill: 'var(--chart-axis)' }} />}
                {mode === 'line' ? (
                  <>
                    <Area type="monotone" dataKey="rate" name="Rate" stroke={color} strokeWidth={2} fill="url(#priceFill)" dot={series.length < 40 ? { r: 2.5, fill: color, strokeWidth: 0 } : false} activeDot={{ r: 5, stroke: 'white', strokeWidth: 2 }} />
                    {showSma && <Line type="monotone" dataKey="sma3" name="SMA 3" stroke="var(--chart-1)" strokeWidth={1.5} dot={false} connectNulls />}
                    {showSma && <Line type="monotone" dataKey="sma5" name="SMA 5" stroke="var(--chart-4)" strokeWidth={1.5} dot={false} strokeDasharray="5 3" connectNulls />}
                  </>
                ) : (
                  <Bar dataKey={(d) => [d.low, d.high]} name="Range" isAnimationActive={false}
                    shape={(p) => <Candle {...p} />} />
                )}
                {series.length > 12 && <Brush dataKey={mode === 'line' ? 'date' : 'period'} height={22} stroke="var(--chart-axis)" travellerWidth={8} tickFormatter={(v) => dayjs(v).format('DD MMM')} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {/* Volume on its own chart — never a second y-axis on the price chart */}
          <div className="px-2 pb-2">
            <ResponsiveContainer width="100%" height={70}>
              <ComposedChart data={series} margin={{ top: 0, right: 12, left: 4, bottom: 0 }}>
                <XAxis dataKey={mode === 'line' ? 'date' : 'period'} hide />
                <YAxis {...axis} width={64} orientation="right" tickFormatter={(v) => num(v, 0)} tickCount={2} />
                <Tooltip content={<PriceTooltip unit={unit} />} cursor={{ fill: 'var(--chart-grid)' }} />
                <Bar dataKey="qty" name="Qty" fill="var(--chart-1)" fillOpacity={0.35} radius={[3, 3, 0, 0]} maxBarSize={14} />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="px-2 text-[10px] text-slate-400">Quantity purchased</div>
          </div>
        </>
      )}
    </div>
  );
}
