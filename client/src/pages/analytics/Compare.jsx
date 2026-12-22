import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { ArrowLeftRight, ArrowDownRight, ArrowUpRight, CheckCircle2, Info, Minus, Printer, XCircle } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, CartesianGrid, XAxis, YAxis, Tooltip, Legend, Line, Bar } from 'recharts';
import { get } from '../../services/api';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Field';
import { Segmented } from '../../components/ui/Layout';
import { DataTable } from '../../components/data/DataTable';
import { ErrorState, LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { SERIES } from '../../components/charts/Charts';
import { num } from '../../utils/format';

const iso = (d) => d.format('YYYY-MM-DD');
const now = () => dayjs();

/** Quick comparisons people ask for most often. */
const QUICK = [
  { id: 'mom', label: 'This month vs last month', make: () => { const b = now().startOf('month'); const a = b.subtract(1, 'month'); return { a: [a, a.endOf('month')], b: [b, now()], mode: 'month' }; } },
  { id: 'mtd', label: 'Month to date vs same days last month', make: () => { const b = now().startOf('month'); const a = b.subtract(1, 'month'); const len = now().diff(b, 'day'); return { a: [a, a.add(Math.min(len, a.daysInMonth() - 1), 'day')], b: [b, now()], mode: 'range' }; } },
  { id: 'yoym', label: 'This month vs same month last year', make: () => { const b = now().startOf('month'); const a = b.subtract(1, 'year'); return { a: [a, a.endOf('month')], b: [b, now()], mode: 'month' }; } },
  { id: 'wow', label: 'Last 7 days vs previous 7', make: () => { const b = now().subtract(6, 'day'); return { a: [b.subtract(7, 'day'), b.subtract(1, 'day')], b: [b, now()], mode: 'range' }; } },
  { id: 'dod', label: 'Today vs yesterday', make: () => ({ a: [now().subtract(1, 'day'), now().subtract(1, 'day')], b: [now(), now()], mode: 'day' }) },
  { id: 'fy', label: 'This FY vs last FY', make: () => { const fy = now().month() >= 3 ? now().year() : now().year() - 1; const b = dayjs(`${fy}-04-01`); const a = b.subtract(1, 'year'); return { a: [a, a.add(1, 'year').subtract(1, 'day')], b: [b, now()], mode: 'range' }; } },
  { id: 'yoy', label: 'This year vs last year', make: () => { const b = now().startOf('year'); const a = b.subtract(1, 'year'); return { a: [a, a.endOf('year')], b: [b, now()], mode: 'year' }; } },
];

function PeriodInput({ mode, value, onChange, tone }) {
  const [f, t] = value;
  const years = Array.from({ length: 8 }, (_, i) => String(now().year() - i));
  const ring = tone === 'a' ? 'ring-sky-300 dark:ring-sky-800' : 'ring-brand-300 dark:ring-brand-800';
  return (
    <div className={clsx('flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 ring-2', ring)}>
      <span className={clsx('rounded-md px-2 py-0.5 text-xs font-bold text-white', tone === 'a' ? 'bg-sky-600' : 'bg-brand-600')}>{tone === 'a' ? 'A' : 'B'}</span>
      {mode === 'day' && <Input type="date" className="h-8 w-40" value={iso(f)} onChange={(e) => e.target.value && onChange([dayjs(e.target.value), dayjs(e.target.value)])} />}
      {mode === 'month' && <Input type="month" className="h-8 w-40" value={f.format('YYYY-MM')} onChange={(e) => { if (!e.target.value) return; const m = dayjs(`${e.target.value}-01`); onChange([m, m.endOf('month')]); }} />}
      {mode === 'year' && <Select className="h-8 w-28" value={f.format('YYYY')} options={years} onChange={(e) => { const y = dayjs(`${e.target.value}-01-01`); onChange([y, y.endOf('year')]); }} />}
      {mode === 'fy' && <Select className="h-8 w-36" value={String(f.year())} options={years.map((y) => ({ value: y, label: `FY ${y}-${String(+y + 1).slice(2)}` }))} onChange={(e) => { const s = dayjs(`${e.target.value}-04-01`); onChange([s, s.add(1, 'year').subtract(1, 'day')]); }} />}
      {mode === 'range' && <>
        <Input type="date" className="h-8 w-38" value={iso(f)} onChange={(e) => e.target.value && onChange([dayjs(e.target.value), t])} />
        <span className="text-xs text-slate-400">to</span>
        <Input type="date" className="h-8 w-38" value={iso(t)} onChange={(e) => e.target.value && onChange([f, dayjs(e.target.value)])} />
      </>}
    </div>
  );
}

function fmt(v, unit, dp = 0) {
  if (v === null || v === undefined) return '—';
  if (unit === '₹') return `₹${num(v, dp)}`;
  if (unit === '%') return `${num(v, dp)}%`;
  return `${num(v, dp)}${unit ? ` ${unit}` : ''}`;
}

function Change({ pct, delta, goodWhen, unit, points }) {
  if ((pct === null || pct === undefined) && !points) return <span className="text-slate-400">—</span>;
  const v = points ? delta : pct;
  if (Math.abs(v) < 0.05) return <span className="inline-flex items-center gap-1 text-slate-500"><Minus className="size-3" />0</span>;
  const up = v > 0;
  const good = goodWhen === 'neutral' ? null : up === (goodWhen === 'up');
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={clsx('inline-flex items-center gap-0.5 font-semibold tabular', good === null ? 'text-slate-600 dark:text-slate-300' : good ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400')}>
      <Icon className="size-3.5" />{points ? `${Math.abs(v).toFixed(2)} pts` : `${Math.abs(v)}%`}
    </span>
  );
}

const OVERLAY = [
  { key: 'production', label: 'Production (kg)' },
  { key: 'dispatch', label: 'Dispatch (kg)' },
  { key: 'rejected', label: 'Rejected (pcs)' },
];

export default function Compare() {
  const init = QUICK[0].make();
  const [mode, setMode] = useState(init.mode);
  const [A, setA] = useState(init.a);
  const [B, setB] = useState(init.b);
  const [quick, setQuick] = useState('mom');
  const [ov, setOv] = useState('production');
  const [cumulative, setCumulative] = useState(true);
  const params = { aFrom: iso(A[0]), aTo: iso(A[1]), bFrom: iso(B[0]), bTo: iso(B[1]) };
  const q = useQuery({ queryKey: ['analytics', 'compare', params], queryFn: () => get('/analytics/compare', params), enabled: !A[1].isBefore(A[0]) && !B[1].isBefore(B[0]) });
  const d = q.data;

  const applyQuick = (id) => { const x = QUICK.find((k) => k.id === id).make(); setQuick(id); setMode(x.mode); setA(x.a); setB(x.b); };
  const changeMode = (m) => {
    setMode(m); setQuick('');
    const fix = (p) => (m === 'day' ? [p[0], p[0]] : m === 'month' ? [p[0].startOf('month'), p[0].endOf('month')] : m === 'year' ? [p[0].startOf('year'), p[0].endOf('year')]
      : m === 'fy' ? (() => { const y = p[0].month() >= 3 ? p[0].year() : p[0].year() - 1; const s = dayjs(`${y}-04-01`); return [s, s.add(1, 'year').subtract(1, 'day')]; })() : p);
    setA(fix(A)); setB(fix(B));
  };

  const groups = useMemo(() => {
    const g = new Map();
    (d?.metrics || []).forEach((m) => { if (!g.has(m.group)) g.set(m.group, []); g.get(m.group).push(m); });
    return [...g.entries()];
  }, [d]);

  const overlayData = useMemo(() => {
    if (!d?.overlay) return [];
    let ca = 0; let cb = 0;
    return d.overlay.rows.map((r) => {
      const va = r[`${ov}A`]; const vb = r[`${ov}B`];
      ca += va; cb += vb;
      return { label: r.label, labelA: r.labelA, labelB: r.labelB, a: r.labelA ? (cumulative ? +ca.toFixed(1) : va) : null, b: r.labelB ? (cumulative ? +cb.toFixed(1) : vb) : null };
    });
  }, [d, ov, cumulative]);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Quick</span>
            {QUICK.map((k) => (
              <button key={k.id} type="button" onClick={() => applyQuick(k.id)}
                className={clsx('rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition', quick === k.id ? 'bg-brand-600 text-white ring-brand-600' : 'text-slate-600 ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800')}>{k.label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented value={mode} onChange={changeMode} options={[{ value: 'day', label: 'Day' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }, { value: 'fy', label: 'Fin. year' }, { value: 'range', label: 'Date range' }]} />
            <PeriodInput mode={mode} value={A} onChange={(v) => { setA(v); setQuick(''); }} tone="a" />
            <button type="button" title="Swap A and B" onClick={() => { setA(B); setB(A); setQuick(''); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><ArrowLeftRight className="size-4" /></button>
            <PeriodInput mode={mode} value={B} onChange={(v) => { setB(v); setQuick(''); }} tone="b" />
            <Button size="sm" variant="ghost" icon={Printer} className="ml-auto print:hidden" onClick={() => window.print()}>Print</Button>
          </div>
        </div>
      </Card>

      {q.isError ? <ErrorState error={q.error} onRetry={q.refetch} /> : !d ? <LoadingBlock rows={6} /> : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {[['a', d.a, 'bg-sky-600'], ['b', d.b, 'bg-brand-600']].map(([k, p, c]) => (
              <div key={k} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                <span className={clsx('grid size-9 place-items-center rounded-xl text-sm font-bold text-white', c)}>{k.toUpperCase()}</span>
                <div><div className="text-lg font-semibold text-slate-900 dark:text-white">{p.label}</div><div className="text-xs text-slate-500">{dayjs(p.fromIso).format('D MMM YYYY')} – {dayjs(p.toIso).format('D MMM YYYY')} · {p.days} day{p.days > 1 ? 's' : ''}</div></div>
              </div>
            ))}
          </div>

          <Card title="What changed" subtitle="Worked out from the numbers below — green is better, red is worse">
            <ul className="grid gap-2 md:grid-cols-2">
              {d.findings.map((f) => {
                const Icon = f.tone === 'good' ? CheckCircle2 : f.tone === 'bad' ? XCircle : Info;
                return (
                  <li key={f.text} className="flex gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <Icon className={clsx('mt-0.5 size-4 shrink-0', f.tone === 'good' ? 'text-emerald-500' : f.tone === 'bad' ? 'text-rose-500' : 'text-sky-500')} />{f.text}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card noPad title="Side by side" subtitle={d.sameLength ? 'Both periods are the same length' : 'Periods differ in length — compare the per-day columns'}>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="table-head">
                    <th className="px-4 py-2">Measure</th>
                    <th className="px-3 text-right"><span className="text-sky-600">A</span> · {d.a.label}</th>
                    <th className="px-3 text-right"><span className="text-brand-600">B</span> · {d.b.label}</th>
                    <th className="px-3 text-right">Difference</th>
                    <th className="px-3 text-right">Change</th>
                    <th className="px-3 text-right">A per day</th>
                    <th className="px-3 text-right">B per day</th>
                    <th className="px-3 text-right">Per-day change</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([g, list]) => [
                    <tr key={g} className="bg-slate-50 dark:bg-slate-800/40"><td colSpan={8} className="px-4 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{g}</td></tr>,
                    ...list.map((m) => (
                      <tr key={g + m.key} className="border-b border-slate-100 dark:border-slate-800">
                        <td className="px-4 py-2 font-medium text-slate-700 dark:text-slate-200">{m.label}</td>
                        <td className="tabular px-3 text-right">{fmt(m.a, m.unit, m.dp)}</td>
                        <td className="tabular px-3 text-right font-semibold">{fmt(m.b, m.unit, m.dp)}</td>
                        <td className="tabular px-3 text-right text-slate-500">{m.delta > 0 ? '+' : ''}{m.unit === '%' ? `${num(m.delta, 2)} pts` : fmt(m.delta, m.unit, m.dp)}</td>
                        <td className="px-3 text-right"><Change pct={m.deltaPct} delta={m.delta} goodWhen={m.goodWhen} points={m.unit === '%'} /></td>
                        <td className="tabular px-3 text-right text-slate-500">{m.aPerDay !== undefined ? fmt(m.aPerDay, m.unit, m.unit === '₹' ? 0 : 1) : ''}</td>
                        <td className="tabular px-3 text-right text-slate-500">{m.bPerDay !== undefined ? fmt(m.bPerDay, m.unit, m.unit === '₹' ? 0 : 1) : ''}</td>
                        <td className="px-3 text-right">{m.perDayPct !== undefined ? <Change pct={m.perDayPct} goodWhen={m.goodWhen} /> : ''}</td>
                      </tr>
                    )),
                  ])}
                </tbody>
              </table>
              {!groups.length && <EmptyState title="Nothing to compare for your role" />}
            </div>
          </Card>

          {d.overlay && (
            <Card title="Overlay" subtitle={`${d.overlay.granularity === 'month' ? 'Month' : 'Day'} 1 of A against ${d.overlay.granularity === 'month' ? 'month' : 'day'} 1 of B`}
              actions={<>
                <Segmented size="sm" value={ov} onChange={setOv} options={OVERLAY.map((o) => ({ value: o.key, label: o.label }))} />
                <Segmented size="sm" value={cumulative ? 'cum' : 'each'} onChange={(v) => setCumulative(v === 'cum')} options={[{ value: 'cum', label: 'Running total' }, { value: 'each', label: d.overlay.granularity === 'month' ? 'Each month' : 'Each day' }]} />
              </>}>
              <ResponsiveContainer width="100%" height={280}>
                <ComposedChart data={overlayData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="label" stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} minTickGap={16} />
                  <YAxis stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} width={60} tickFormatter={(v) => num(v, 0)} />
                  <Tooltip content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const r = payload[0].payload;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
                        <div className="mb-1 font-semibold">{r.label}</div>
                        {r.labelA && <div className="flex justify-between gap-4"><span className="text-sky-600">A · {r.labelA}</span><b className="tabular">{num(r.a, 0)}</b></div>}
                        {r.labelB && <div className="flex justify-between gap-4"><span className="text-brand-600">B · {r.labelB}</span><b className="tabular">{num(r.b, 0)}</b></div>}
                      </div>
                    );
                  }} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                  {cumulative ? <>
                    <Line dataKey="a" name={`A · ${d.a.label}`} stroke="#0284c7" strokeWidth={2} dot={false} connectNulls={false} />
                    <Line dataKey="b" name={`B · ${d.b.label}`} stroke="var(--chart-1)" strokeWidth={2.5} dot={false} connectNulls={false} />
                  </> : <>
                    <Bar dataKey="a" name={`A · ${d.a.label}`} fill="#7dd3fc" radius={[3, 3, 0, 0]} maxBarSize={18} />
                    <Bar dataKey="b" name={`B · ${d.b.label}`} fill="var(--chart-1)" radius={[3, 3, 0, 0]} maxBarSize={18} />
                  </>}
                </ComposedChart>
              </ResponsiveContainer>
            </Card>
          )}

          <div className="grid gap-4 xl:grid-cols-2">
            {['productionByItem', 'rejectionByDefect', 'rejectionByItem', 'dispatchByCustomer', 'revenueByCustomer', 'purchaseByMaterial', 'consumptionByMaterial'].filter((k) => d.breakdowns[k]).map((k) => {
              const b = d.breakdowns[k];
              return (
                <Card key={k} noPad title={b.title} subtitle={`${b.unit || 'qty'} · biggest first · select cells to add them up`}>
                  <DataTable data={b.rows} searchable={false} dense footer columns={[
                    { key: 'label', header: 'Name' },
                    { key: 'a', header: 'A', align: 'right', cell: (r) => num(r.a, 0), footer: (x) => num(x.reduce((s, r) => s + r.a, 0), 0) },
                    { key: 'b', header: 'B', align: 'right', cell: (r) => <b>{num(r.b, 0)}</b>, footer: (x) => num(x.reduce((s, r) => s + r.b, 0), 0) },
                    { key: 'delta', header: 'Diff', align: 'right', cell: (r) => <span className={clsx(b.goodWhen !== 'neutral' && r.delta !== 0 && ((r.delta > 0) === (b.goodWhen === 'up') ? 'text-emerald-600' : 'text-rose-600'))}>{r.delta > 0 ? '+' : ''}{num(r.delta, 0)}</span>, footer: (x) => num(x.reduce((s, r) => s + r.delta, 0), 0) },
                    { key: 'deltaPct', header: 'Change', align: 'right', cell: (r) => (r.a ? <Change pct={r.deltaPct} goodWhen={b.goodWhen} /> : <span className="text-xs font-semibold text-sky-600">new</span>) },
                    { key: 'bar', header: '', sortable: false, cell: (r) => {
                      const max = Math.max(...b.rows.map((x) => Math.max(x.a, x.b)), 1);
                      return <div className="w-24 space-y-0.5"><div className="h-1.5 rounded-full bg-sky-400" style={{ width: `${(r.a / max) * 100}%` }} /><div className="h-1.5 rounded-full" style={{ width: `${(r.b / max) * 100}%`, background: SERIES[0] }} /></div>;
                    } },
                  ]} />
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
