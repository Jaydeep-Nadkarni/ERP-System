import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { BarChart3, CandlestickChart, ClipboardList, FileText, Plus, ShoppingCart, Trash2, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { get, post } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, usePagedList, exportUrl } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge, Progress } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList, Sparkline, SERIES } from '../../components/charts/Charts';
import { PriceChart } from '../../components/charts/PriceChart';
import { num, inr, date, compact, todayIso, pct } from '../../utils/format';

export default function Purchase() {
  const canView = useCan('purchase.view');
  return (
    <>
      <PageHeader title="Purchase" subtitle="Purchase requests, vendor purchase orders and recorded material price intelligence" icon={ShoppingCart} />
      <NavTabs items={[
        ...(canView ? [{ to: 'orders', label: 'Purchase orders', icon: FileText }, { to: 'requests', label: 'Requests', icon: ClipboardList }] : []),
        { to: 'prices', label: 'Material prices', icon: CandlestickChart },
        ...(canView ? [{ to: 'analytics', label: 'Analytics', icon: BarChart3 }] : []),
      ]} />
      <Routes>
        <Route index element={<Navigate to={canView ? 'orders' : 'prices'} replace />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/:id" element={<OrderDetail />} />
        <Route path="requests" element={<Requests />} />
        <Route path="prices" element={<Prices />} />
        <Route path="analytics" element={<PurchaseDashboard />} />
      </Routes>
    </>
  );
}

function LineEditor({ lines, setLines, withRate }) {
  const update = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <div className="space-y-2">
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-12 items-end gap-2">
          <Field label={i === 0 ? 'Material' : undefined} className="col-span-5"><SearchSelect source="materials" value={l.materialId} onChange={(v) => update(i, 'materialId', v)} /></Field>
          <Field label={i === 0 ? 'Qty' : undefined} className="col-span-2"><Input inputMode="decimal" value={l.qty} onChange={(e) => update(i, 'qty', e.target.value)} /></Field>
          {withRate ? (<>
            <Field label={i === 0 ? 'Rate ₹' : undefined} className="col-span-2"><Input inputMode="decimal" value={l.unitRate} onChange={(e) => update(i, 'unitRate', e.target.value)} /></Field>
            <Field label={i === 0 ? 'GST %' : undefined} className="col-span-2"><Input inputMode="decimal" value={l.gstPct} onChange={(e) => update(i, 'gstPct', e.target.value)} placeholder="18" /></Field>
          </>) : (
            <Field label={i === 0 ? 'Required by' : undefined} className="col-span-4"><Input type="date" value={l.requiredBy} onChange={(e) => update(i, 'requiredBy', e.target.value)} /></Field>
          )}
          <button type="button" className="col-span-1 mb-1.5 justify-self-center rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length === 1}><Trash2 className="size-4" /></button>
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} onClick={() => setLines([...lines, { materialId: null, qty: '', unitRate: '', gstPct: '', requiredBy: '' }])}>Add line</Button>
    </div>
  );
}

function Orders() {
  const canManage = useCan('purchase.order.manage');
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const list = usePagedList(['purchase', 'orders'], '/purchase/orders', { pageSize: 50, filters: { status: status || undefined } });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ vendorId: null, poDate: todayIso(), expectedDate: '', remarks: '' });
  const [lines, setLines] = useState([{ materialId: null, qty: '', unitRate: '', gstPct: '' }]);
  const create = useMut((b) => post('/purchase/orders', b), { success: (r) => `Purchase order ${r.poNo} created as draft`, invalidate: [['purchase']], onSuccess: (r) => { setOpen(false); navigate(`/purchase/orders/${r.id}`); } });
  return (
    <Card noPad title="Purchase orders to vendors" actions={canManage && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen(true)}>New purchase order</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} onRowClick={(r) => navigate(`/purchase/orders/${r.id}`)}
        toolbar={<Select className="h-8 w-48 text-[13px]" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED']} />}
        columns={[
          { key: 'poNo', header: 'PO no.' }, { key: 'poDate', header: 'Date', cell: (r) => date(r.poDate) }, { key: 'vendor', header: 'Vendor', accessor: (r) => r.vendor.name },
          { key: 'materials', header: 'Materials', accessor: (r) => r.lines.map((l) => l.material.name).join(', '), nowrap: false },
          { key: 'totalAmount', header: 'Total (₹)', align: 'right', cell: (r) => num(r.totalAmount, 0) },
          { key: 'expectedDate', header: 'Expected', cell: (r) => <span className={r.delayedDays ? 'font-semibold text-rose-600' : ''}>{date(r.expectedDate)}{r.delayedDays ? ` (+${r.delayedDays}d)` : ''}</span> },
          { key: 'received', header: 'Received', sortable: false, cell: (r) => { const t = r.lines.reduce((a, l) => a + Number(l.qty), 0); const rc = r.lines.reduce((a, l) => a + Number(l.receivedQty), 0); return <div className="w-24"><Progress value={rc} max={t} tone={rc >= t ? 'success' : 'brand'} /></div>; } },
          { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }, { key: 'paymentStatus', header: 'Payment', cell: (r) => <StatusBadge status={r.paymentStatus} /> },
        ]} />
      <Modal open={open} onClose={() => setOpen(false)} size="lg" title="New purchase order" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!f.vendorId || lines.some((l) => !l.materialId || !l.qty || l.unitRate === '')} onClick={() => create.mutate({ ...f, expectedDate: f.expectedDate || null, lines: lines.map((l) => ({ ...l, gstPct: l.gstPct || null })) })}>Create draft</Button></>}>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Vendor" required className="sm:col-span-3"><SearchSelect source="vendors" value={f.vendorId} onChange={(v) => setF({ ...f, vendorId: v })} /></Field>
            <Field label="PO date" required><Input type="date" value={f.poDate} onChange={(e) => setF({ ...f, poDate: e.target.value })} /></Field>
            <Field label="Expected delivery"><Input type="date" value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value })} /></Field>
          </div>
          <LineEditor lines={lines} setLines={setLines} withRate />
          <Field label="Remarks"><Textarea rows={2} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
        </div>
      </Modal>
    </Card>
  );
}

function OrderDetail() {
  const { id } = useParams();
  const canApprove = useCan('purchase.order.approve');
  const canManage = useCan('purchase.order.manage');
  const q = useQuery({ queryKey: ['purchase', 'order', id], queryFn: () => get(`/purchase/orders/${id}`) });
  const [confirm, setConfirm] = useState(null);
  const act = useMut(({ action, note }) => (action === 'APPROVED' ? post(`/purchase/orders/${id}/approve`, { note }) : post(`/purchase/orders/${id}/status`, { status: action, note })), { success: 'Status updated', invalidate: [['purchase']], onSuccess: () => setConfirm(null) });
  const pay = useMut((paymentStatus) => post(`/purchase/orders/${id}/payment`, { paymentStatus }), { success: 'Payment status updated', invalidate: [['purchase']] });
  const o = q.data;
  if (q.isError) return <ErrorState error={q.error} />;
  if (!o) return <LoadingBlock />;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        <div className="mr-auto"><div className="text-lg font-semibold">{o.poNo}</div><div className="text-sm text-slate-500">{o.vendor.name} · {date(o.poDate)} · expected {date(o.expectedDate)}</div></div>
        <StatusBadge status={o.status} /><StatusBadge status={o.paymentStatus} />
        <div className="tabular text-right"><div className="text-xs text-slate-500">Total incl. GST</div><div className="text-lg font-semibold">{inr(o.totalAmount, 2)}</div></div>
        {o.status === 'DRAFT' && canApprove && <Button variant="primary" onClick={() => setConfirm('APPROVED')}>Approve</Button>}
        {['DRAFT', 'APPROVED'].includes(o.status) && canManage && <Button variant="danger-ghost" onClick={() => setConfirm('CANCELLED')}>Cancel</Button>}
        {['APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(o.status) && canManage && <Button onClick={() => setConfirm('CLOSED')}>Close</Button>}
        {canManage && <Select className="h-9 w-36" value={o.paymentStatus} onChange={(e) => pay.mutate(e.target.value)} options={['UNPAID', 'PARTIAL', 'PAID']} />}
      </div>
      {o.delayedDays > 0 && <div className="rounded-lg bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">Inward is delayed by {o.delayedDays} day(s).</div>}
      <Card noPad title="Lines" subtitle="Received quantities come from Store → inward entries linked to this PO">
        <DataTable searchable={false} data={o.lines} columns={[
          { key: 'material', header: 'Material', accessor: (r) => r.material.name }, { key: 'qty', header: 'Ordered', align: 'right', cell: (r) => `${num(r.qty, 2)} ${r.material.uom.code}` },
          { key: 'unitRate', header: 'Rate', align: 'right', cell: (r) => inr(r.unitRate, 2) }, { key: 'taxable', header: 'Taxable', align: 'right', cell: (r) => num(r.taxable, 2) },
          { key: 'gstAmount', header: 'GST', align: 'right', cell: (r) => num(r.gstAmount, 2) }, { key: 'total', header: 'Total', align: 'right', cell: (r) => num(r.total, 2) },
          { key: 'receivedQty', header: 'Received', align: 'right', cell: (r) => num(r.receivedQty, 2) }, { key: 'pendingQty', header: 'Pending', align: 'right', cell: (r) => <b>{num(r.pendingQty, 2)}</b> },
          { key: 'inwards', header: 'Receipts', accessor: (r) => r.inwards.filter((i) => i.status === 'ACTIVE').map((i) => i.inwardNo).join(', ') },
        ]} />
      </Card>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} title={`${confirm === 'APPROVED' ? 'Approve' : confirm === 'CANCELLED' ? 'Cancel' : 'Close'} purchase order?`} danger={confirm === 'CANCELLED'} requireReason={confirm !== 'APPROVED'} loading={act.isPending} onConfirm={(note) => act.mutate({ action: confirm, note })} />
    </div>
  );
}

function Requests() {
  const canCreate = useCan('purchase.request.create');
  const canApprove = useCan('purchase.request.approve');
  const list = usePagedList(['purchase', 'requests'], '/purchase/requests', { pageSize: 50 });
  const [open, setOpen] = useState(false);
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState([{ materialId: null, qty: '', requiredBy: '' }]);
  const [decide, setDecide] = useState(null);
  const create = useMut((b) => post('/purchase/requests', b), { success: (r) => `Request ${r.prNo} submitted`, invalidate: [['purchase']], onSuccess: () => { setOpen(false); setLines([{ materialId: null, qty: '', requiredBy: '' }]); } });
  const decision = useMut(({ id, status, note }) => post(`/purchase/requests/${id}/decision`, { status, note }), { success: 'Updated', invalidate: [['purchase']], onSuccess: () => setDecide(null) });
  return (
    <Card noPad title="Purchase requests" subtitle="Raised by stores or departments; approved requests become purchase orders" actions={canCreate && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen(true)}>New request</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} columns={[
        { key: 'prNo', header: 'Request' }, { key: 'requestDate', header: 'Date', cell: (r) => date(r.requestDate) }, { key: 'department', header: 'Department', accessor: (r) => r.department?.name },
        { key: 'lines', header: 'Materials', nowrap: false, accessor: (r) => r.lines.map((l) => `${l.material.name} ${num(l.qty, 0)} ${l.material.uom.code}`).join(' · ') },
        { key: 'remarks', header: 'Remarks', nowrap: false }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        { key: 'act', header: '', sortable: false, cell: (r) => r.status === 'SUBMITTED' && canApprove && <div className="flex justify-end gap-1"><Button size="xs" variant="ghost" onClick={() => setDecide({ id: r.id, status: 'REJECTED' })}>Reject</Button><Button size="xs" variant="primary" onClick={() => setDecide({ id: r.id, status: 'APPROVED' })}>Approve</Button></div> },
      ]} />
      <Modal open={open} onClose={() => setOpen(false)} size="lg" title="New purchase request" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={lines.some((l) => !l.materialId || !l.qty)} onClick={() => create.mutate({ remarks, lines: lines.map((l) => ({ ...l, requiredBy: l.requiredBy || null })) })}>Submit</Button></>}>
        <LineEditor lines={lines} setLines={setLines} />
        <Field label="Remarks" className="mt-3"><Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      </Modal>
      <ConfirmDialog open={!!decide} onClose={() => setDecide(null)} title={decide?.status === 'APPROVED' ? 'Approve request?' : 'Reject request?'} requireReason={decide?.status === 'REJECTED'} danger={decide?.status === 'REJECTED'} loading={decision.isPending} onConfirm={(note) => decision.mutate({ ...decide, note })} />
    </Card>
  );
}

// ───────────── Material price intelligence ─────────────
function Prices() {
  const [params, setParams] = useSearchParams();
  const overview = useQuery({ queryKey: ['purchase', 'prices'], queryFn: () => get('/purchase/prices') });
  const materialId = params.get('material') || overview.data?.find((m) => m.purchases > 0)?.materialId;
  const [range, setRange] = useState('6M');
  const series = useQuery({ queryKey: ['purchase', 'price', materialId, range], queryFn: () => get(`/purchase/prices/${materialId}`, { range }), enabled: !!materialId });
  useEffect(() => { if (!params.get('material') && materialId) setParams({ material: String(materialId) }, { replace: true }); }, [materialId]); // eslint-disable-line
  const d = series.data;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card noPad title="Watch-list" subtitle="Latest recorded purchase rate" className="xl:max-h-[78vh]">
          {overview.isLoading ? <LoadingBlock /> : (
            <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {(overview.data || []).map((m) => (
                <li key={m.materialId}>
                  <button type="button" onClick={() => setParams({ material: String(m.materialId) })} className={clsx('flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50', String(materialId) === String(m.materialId) && 'bg-brand-50/70 dark:bg-brand-950/40')}>
                    <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-100">{m.material}</div><div className="text-[11px] text-slate-500">{m.purchases ? `${m.purchases} purchases · ₹/${m.uom}` : 'no priced purchases'}</div></div>
                    <Sparkline data={m.spark} up={m.change30Pct === null ? undefined : m.change30Pct >= 0} />
                    <div className="w-20 text-right">
                      <div className="tabular text-[13px] font-semibold">{m.latest !== null ? num(m.latest, m.latest < 20 ? 2 : 1) : '—'}</div>
                      {m.changePct !== null && <div className={clsx('tabular inline-flex items-center text-[11px] font-semibold', m.changePct >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{m.changePct >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{Math.abs(m.changePct).toFixed(2)}%</div>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <div className="card">{series.isLoading || !d ? <LoadingBlock rows={8} /> : series.isError ? <ErrorState error={series.error} /> : <PriceChart data={d} range={range} onRange={setRange} />}</div>
          {d && (
            <Grid cols={6}>
              <StatCard label="Period high" value={d.stats.high !== null ? inr(d.stats.high, 2) : '—'} />
              <StatCard label="Period low" value={d.stats.low !== null ? inr(d.stats.low, 2) : '—'} />
              <StatCard label="Weighted average" value={d.stats.weightedAverage !== null ? inr(d.stats.weightedAverage, 2) : '—'} />
              <StatCard label="Period change" value={d.stats.periodChangePct !== null ? pct(d.stats.periodChangePct, 2) : '—'} goodWhen="down" change={d.stats.periodChangePct} />
              <StatCard label="All-time high / low" value={d.stats.allTimeHigh !== null ? `${num(d.stats.allTimeHigh, 1)} / ${num(d.stats.allTimeLow, 1)}` : '—'} />
              <StatCard label="Purchases in range" value={d.stats.purchases} sub={`${num(d.stats.totalQty, 0)} ${d.material.uom}`} />
            </Grid>
          )}
        </div>
      </div>
      {d && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="Vendor comparison" subtitle="Weighted-average recorded rate per vendor in this range" noPad>
            <DataTable searchable={false} data={d.vendors} columns={[
              { key: 'vendor', header: 'Vendor', cell: (r) => <span className="flex items-center gap-2"><span className="size-2 rounded-sm" style={{ background: SERIES[d.vendors.indexOf(r) % SERIES.length] }} />{r.vendor}</span> },
              { key: 'avgRate', header: 'Avg rate', align: 'right', cell: (r) => inr(r.avgRate, 2) }, { key: 'low', header: 'Low', align: 'right', cell: (r) => num(r.low, 2) },
              { key: 'high', header: 'High', align: 'right', cell: (r) => num(r.high, 2) }, { key: 'lastRate', header: 'Last', align: 'right', cell: (r) => num(r.lastRate, 2) },
              { key: 'purchases', header: 'Buys', align: 'right' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) },
            ]} emptyTitle="No vendor-linked purchases" />
          </Card>
          <Card noPad title="Price history" subtitle="Each recorded purchase (excl. GST)" actions={<Button size="sm" variant="ghost" onClick={() => exportUrl(`/purchase/prices/${materialId}`, { range })}>Export</Button>}>
            <DataTable searchable={false} dense pageSize={10} data={d.transactions} columns={[
              { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'vendor', header: 'Vendor' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) },
              { key: 'rate', header: 'Rate', align: 'right', cell: (r) => <b>{num(r.rate, 2)}</b> },
              { key: 'changePct', header: 'Change', align: 'right', cell: (r) => (r.changePct === null ? '—' : <span className={r.changePct > 0 ? 'text-rose-600' : 'text-emerald-600'}>{r.changePct > 0 ? '+' : ''}{num(r.changePct, 2)}%</span>) },
              { key: 'invoiceNo', header: 'Invoice' },
            ]} />
          </Card>
        </div>
      )}
      <p className="text-xs text-slate-500">All prices are <b>recorded internal purchase prices</b> taken from inward entries — not live commodity market prices. Colours follow market convention: green = the rate rose, red = the rate fell. For a buyer, green therefore means a cost increase.</p>
    </div>
  );
}

export function PurchaseDashboard() {
  const { range, setRange, params } = useDateRange('thisQuarter');
  const q = useQuery({ queryKey: ['analytics', 'purchase', params], queryFn: () => get('/analytics/purchase', params) });
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      <Grid cols={4}>
        <StatCard label="Purchase value (incl. GST)" value={d && compact(d.kpis.value.value, '₹')} change={d?.kpis.value.changePct} goodWhen="neutral" loading={!d} />
        <StatCard label="Taxable value" value={d && compact(d.kpis.taxable.value, '₹')} loading={!d} />
        <StatCard label="Receipts" value={d?.kpis.receipts.value} change={d?.kpis.receipts.changePct} goodWhen="neutral" loading={!d} sub={d?.kpis.unpriced ? `${d.kpis.unpriced} without price` : undefined} />
        <StatCard label="Pending inward lines" value={d?.kpis.pendingInwardLines} loading={!d} tone={d?.kpis.delayedInwardLines ? 'warning' : undefined} sub={d && `${d.kpis.delayedInwardLines} delayed`} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Purchase value trend" subtitle="₹ incl. GST">{!d ? <LoadingBlock /> : <TrendChart data={d.trend} granularity={d.granularity} series={[{ key: 'value', name: 'Purchase value', type: 'bar' }]} unit="₹" dp={0} />}</Card>
        <Card title="Material-wise purchase" subtitle="₹ incl. GST">{!d ? <LoadingBlock /> : <BarList data={d.byMaterial} labelKey="material" valueKey="value" unit="₹" dp={0} />}</Card>
      </div>
      <Card noPad title="Vendor performance" subtitle="Value, on-time receipt against PO expected date, QC rejection and price index">
        {!d ? <LoadingBlock /> : <DataTable searchable={false} data={d.byVendor} columns={[
          { key: 'vendor', header: 'Vendor' }, { key: 'value', header: 'Value (₹)', align: 'right', cell: (r) => num(r.value, 0) }, { key: 'receipts', header: 'Receipts', align: 'right' },
          { key: 'onTimePct', header: 'On-time vs PO', align: 'right', cell: (r) => pct(r.onTimePct) }, { key: 'qcRejectPct', header: 'QC rejection', align: 'right', cell: (r) => pct(r.qcRejectPct) },
          { key: 'priceIndex', header: 'Price index', align: 'right', cell: (r) => (r.priceIndex === null ? '—' : <span className={r.priceIndex > 100 ? 'text-rose-600' : 'text-emerald-600'}>{num(r.priceIndex, 1)}</span>) },
        ]} />}
      </Card>
      <Card noPad title="Pending inward" subtitle="Approved purchase-order quantities not yet received">
        {!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.pendingInward} emptyTitle="Nothing pending" columns={[{ key: 'poNo', header: 'PO' }, { key: 'vendor', header: 'Vendor' }, { key: 'material', header: 'Material' }, { key: 'pendingQty', header: 'Pending', align: 'right', cell: (r) => `${num(r.pendingQty, 2)} ${r.uom}` }, { key: 'expectedDate', header: 'Expected', cell: (r) => date(r.expectedDate) }, { key: 'delayedDays', header: 'Delay', align: 'right', cell: (r) => (r.delayedDays ? <span className="font-semibold text-rose-600">{r.delayedDays} d</span> : '—') }]} />}
      </Card>
      {d?.notes && <p className="text-xs text-slate-500">{d.notes.join(' ')}</p>}
    </div>
  );
}
