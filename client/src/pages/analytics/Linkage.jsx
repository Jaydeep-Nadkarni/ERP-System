import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Flame, Search, Share2 } from 'lucide-react';
import { get, errorMessage } from '../../services/api';
import { Card, StatCard } from '../../components/ui/Card';
import { Grid } from '../../components/ui/Layout';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Field';
import { LoadingBlock, ErrorState, EmptyState } from '../../components/ui/Feedback';
import { DataTable } from '../../components/data/DataTable';
import { num, kg, date } from '../../utils/format';

const LANES = ['Purchase & raw material', 'Melting & stock', 'Customers & orders', 'Production', 'Quality', 'Dispatch'];
const NW = 176; const NH = 62; const LW = 214; const RH = 92; const TOP = 34;

/** Entity map — hover a box to see what it connects to; click it to open that module. */
function EntityMap({ data }) {
  const nav = useNavigate();
  const [hover, setHover] = useState(null);
  const pos = useMemo(() => {
    const byLane = {};
    const p = {};
    data.nodes.forEach((n) => { byLane[n.lane] = (byLane[n.lane] || 0) + 1; p[n.id] = { x: 12 + n.lane * LW, y: TOP + (byLane[n.lane] - 1) * RH, n }; });
    return p;
  }, [data]);
  const rows = Math.max(...Object.values(data.nodes.reduce((a, n) => ({ ...a, [n.lane]: (a[n.lane] || 0) + 1 }), {})));
  const W = 12 + LANES.length * LW; const H = TOP + rows * RH;
  const linked = hover ? new Set([hover, ...data.edges.filter((e) => e.from === hover || e.to === hover).flatMap((e) => [e.from, e.to])]) : null;
  const path = (a, b) => {
    if (a.x === b.x) { // same lane: loop out on the right
      const x = a.x + NW; const y1 = a.y + NH / 2; const y2 = b.y + NH / 2;
      return `M${x},${y1} C${x + 28},${y1} ${x + 28},${y2} ${x},${y2}`;
    }
    const [l, r] = a.x < b.x ? [a, b] : [b, a];
    const x1 = l.x + NW; const y1 = l.y + NH / 2; const x2 = r.x; const y2 = r.y + NH / 2; const mx = (x1 + x2) / 2;
    return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
  };
  const mid = (a, b) => (a.x === b.x ? { x: a.x + NW + 22, y: (a.y + b.y) / 2 + NH / 2 } : { x: (Math.min(a.x, b.x) + NW + Math.max(a.x, b.x)) / 2, y: (a.y + b.y) / 2 + NH / 2 });
  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[980px]" style={{ width: '100%', height: 'auto' }} onMouseLeave={() => setHover(null)}>
        <defs>
          <marker id="lk-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--chart-axis)" /></marker>
          <marker id="lk-arrow-hi" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--color-brand-600)" /></marker>
        </defs>
        {LANES.map((l, i) => (
          <g key={l}>
            <rect x={6 + i * LW} y={4} width={LW - 14} height={H - 8} rx={12} className="fill-slate-50 dark:fill-slate-800/40" />
            <text x={6 + i * LW + (LW - 14) / 2} y={22} textAnchor="middle" className="fill-slate-500 text-[11px] font-semibold uppercase tracking-wide">{l}</text>
          </g>
        ))}
        {data.edges.map((e) => {
          const a = pos[e.from]; const b = pos[e.to];
          if (!a || !b) return null;
          const hi = hover && (e.from === hover || e.to === hover);
          const m = mid(a, b);
          return (
            <g key={`${e.from}-${e.to}`} opacity={hover && !hi ? 0.12 : 1}>
              <path d={path(a, b)} fill="none" stroke={hi ? 'var(--color-brand-600)' : 'var(--chart-axis)'} strokeOpacity={hi ? 1 : 0.45} strokeWidth={hi ? 2 : 1.2} markerEnd={hi ? 'url(#lk-arrow-hi)' : 'url(#lk-arrow)'} />
              {hi && <text x={m.x} y={m.y - 4} textAnchor="middle" className="fill-brand-700 stroke-white text-[10px] font-semibold dark:fill-brand-300 dark:stroke-slate-900" paintOrder="stroke" strokeWidth={3}>{e.label}</text>}
            </g>
          );
        })}
        {Object.values(pos).map(({ x, y, n }) => {
          const dim = linked && !linked.has(n.id);
          const active = hover === n.id;
          return (
            <g key={n.id} transform={`translate(${x},${y})`} opacity={dim ? 0.3 : n.allowed ? 1 : 0.55} style={{ cursor: n.to ? 'pointer' : 'default' }}
              onMouseEnter={() => setHover(n.id)} onClick={() => n.to && nav(n.to)}>
              <title>{`${n.label} — ${n.desc}${n.to ? '\nClick to open' : '\nNo access for your role'}`}</title>
              <rect width={NW} height={NH} rx={10} className={active ? 'fill-brand-50 stroke-brand-500 dark:fill-brand-950' : 'fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700'} strokeWidth={active ? 2 : 1} />
              <rect width={4} height={NH - 16} x={0} y={8} rx={2} className="fill-brand-500" />
              <text x={14} y={22} className="fill-slate-800 text-[12.5px] font-semibold dark:fill-slate-100">{n.label}</text>
              <text x={14} y={38} className="fill-slate-500 text-[10px]">{n.desc.length > 30 ? `${n.desc.slice(0, 29)}…` : n.desc}</text>
              <text x={14} y={53} className="fill-brand-700 text-[11px] font-semibold tabular-nums dark:fill-brand-300">{n.count === null ? (n.allowed ? '—' : 'restricted') : `${num(n.count, 0)} records`}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function HeatTrace() {
  const nav = useNavigate();
  const [input, setInput] = useState('');
  const [heatNo, setHeatNo] = useState('');
  const q = useQuery({ queryKey: ['analytics', 'linkage', 'heat', heatNo], queryFn: () => get('/analytics/linkage/heat', { heatNo }), enabled: !!heatNo, retry: false });
  const t = q.data;
  const Step = ({ n, title, children, count }) => (
    <div className="relative pl-9">
      <span className="absolute left-0 top-0 grid size-6 place-items-center rounded-full bg-brand-600 text-[11px] font-bold text-white">{n}</span>
      <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">{title}{count !== undefined && <Badge tone="neutral">{count}</Badge>}</h4>
      {children}
    </div>
  );
  return (
    <Card title="Trace a heat" subtitle="Follow one heat number through every department: raw material charged → castings poured → quality → PO → dispatch" icon={Flame}>
      <form className="mb-4 flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); setHeatNo(input.trim().toUpperCase()); }}>
        <Input value={input} onChange={(e) => setInput(e.target.value.toUpperCase())} placeholder="Heat number, e.g. 11L26-09" />
        <Button type="submit" variant="primary" icon={Search}>Trace</Button>
      </form>
      {!heatNo ? <EmptyState title="Enter a heat number" message="Every record linked to that heat is shown here, and each one opens its own module." className="py-6" />
        : q.isLoading ? <LoadingBlock />
          : q.isError ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{errorMessage(q.error)}</p>
            : t && (
              <div className="space-y-5">
                <Grid cols={4}>
                  <StatCard label={`Heat ${t.heat.heatNo}`} value={date(t.heat.date)} sub={t.heat.grade ? `Grade ${t.heat.grade}` : 'Heat date'} accent />
                  <StatCard label="Raw material charged" value={num(t.summary.charged, 0)} unit="kg" sub={`${t.summary.materials} material lines`} />
                  <StatCard label="Castings produced" value={num(t.summary.castings, 0)} sub={`${t.summary.items} item(s) · ${t.summary.entries} entries`} />
                  <StatCard label="Rejected" value={num(t.summary.rejected, 0)} sub={`${t.summary.inspections} inspections`} tone={t.summary.rejected ? 'warning' : undefined} />
                </Grid>
                {t.hidden.length > 0 && <p className="text-xs text-slate-500">Hidden for your role: {t.hidden.join(', ')}.</p>}
                <div className="space-y-6">
                  <Step n={1} title="Raw material charged into the heat" count={t.consumption.length}>
                    {t.consumption.length ? <div className="flex flex-wrap gap-2">{t.consumption.map((c) => <span key={c.id} className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700"><b>{c.material}</b> · {num(c.qty, 2)} {c.uom || 'kg'}</span>)}</div>
                      : <p className="text-xs text-slate-500">No RM USED lines recorded against this heat.</p>}
                  </Step>
                  <Step n={2} title="Castings poured (production)" count={t.production.length}>
                    <DataTable dense searchable={false} data={t.production} onRowClick={() => nav('/production/entries')} emptyTitle="No production entries" columns={[
                      { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'item', header: 'Item' }, { key: 'customer', header: 'Customer' },
                      { key: 'po', header: 'PO', cell: (r) => r.po || '—' }, { key: 'poured', header: 'Qty poured', align: 'right', cell: (r) => (r.poured ?? '—') },
                      { key: 'qty', header: 'Castings', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 1) },
                      { key: 'mouldingType', header: 'MM/HM' }, { key: 'entryNo', header: 'Entry' },
                    ]} />
                  </Step>
                  <Step n={3} title="Quality — inspections and rejections" count={t.inspections.length}>
                    <DataTable dense searchable={false} data={t.inspections} onRowClick={() => nav('/quality/inspections')} emptyTitle="Not inspected yet" columns={[
                      { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'item', header: 'Item' }, { key: 'stage', header: 'Stage', cell: (r) => <Badge tone={r.stage === 'CUSTOMER_END' ? 'danger' : 'info'}>{r.stage}</Badge> },
                      { key: 'inspected', header: 'Inspected', align: 'right', cell: (r) => num(r.inspected, 0) }, { key: 'rejected', header: 'Rejected', align: 'right', cell: (r) => (r.rejected ? <b className="text-rose-600">{num(r.rejected, 0)}</b> : '0') },
                      { key: 'defects', header: 'Defect → root cause → action', nowrap: false, accessor: (r) => r.defects.map((d) => `${d.defect} (${num(d.qty, 0)})${d.rootCause ? ` → ${d.rootCause}` : ''}${d.action ? ` → ${d.action}` : ''}`).join('; ') },
                      { key: 'inspectionNo', header: 'Inspection' },
                    ]} />
                  </Step>
                  <Step n={4} title="Dispatched against the same PO lines" count={t.dispatches.length}>
                    <DataTable dense searchable={false} data={t.dispatches} onRowClick={() => nav('/dispatch')} emptyTitle="No dispatch yet against these PO lines (or the castings were made for stock)" columns={[
                      { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'dispatchNo', header: 'Dispatch' }, { key: 'invoiceNo', header: 'Bill' }, { key: 'customer', header: 'Customer' },
                      { key: 'item', header: 'Item' }, { key: 'po', header: 'PO' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 1) },
                    ]} />
                  </Step>
                </div>
              </div>
            )}
    </Card>
  );
}

export default function Linkage() {
  const q = useQuery({ queryKey: ['analytics', 'linkage', 'map'], queryFn: () => get('/analytics/linkage/map') });
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <Card title="How everything is linked" icon={Share2}
        subtitle="Each box is a kind of record in the ERP, with its live count. Arrows show which record feeds which. Hover a box to highlight its links; click it to open the module. HR and salary data are intentionally not part of this map.">
        {!q.data ? <LoadingBlock /> : <EntityMap data={q.data} />}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">Customer <ArrowRight className="size-3" /> Item <ArrowRight className="size-3" /> PO line <ArrowRight className="size-3" /> Production (heat) <ArrowRight className="size-3" /> Quality <ArrowRight className="size-3" /> Dispatch</span>
          <span>Every production, rejection and dispatch moves the finished-goods ledger; the analytics filters follow these same links.</span>
        </div>
      </Card>
      <HeatTrace />
    </div>
  );
}
