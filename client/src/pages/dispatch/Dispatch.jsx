import { useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueries } from '@tanstack/react-query';
import { BarChart3, FileUp, List, Paperclip, Plus, Trash2, Truck, Undo2 } from 'lucide-react';
import { get, post, patch, upload, api } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, usePagedList } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge, Progress } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { ConfirmDialog } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList } from '../../components/charts/Charts';
import { num, kg, date, todayIso, pct, bytes } from '../../utils/format';
import { toast } from 'sonner';

export default function Dispatch() {
  const canCreate = useCan('dispatch.create');
  return (
    <>
      <PageHeader title="Dispatch" subtitle="Every dispatch is a batch linked to customer PO lines — partial dispatches close a PO step by step" icon={Truck} />
      <NavTabs items={[
        ...(canCreate ? [{ to: 'new', label: 'New dispatch', icon: Plus }] : []),
        { to: 'list', label: 'Dispatch register', icon: List }, { to: 'analytics', label: 'Analytics', icon: BarChart3 },
      ]} />
      <Routes>
        <Route index element={<Navigate to={canCreate ? 'new' : 'list'} replace />} />
        <Route path="new" element={<NewDispatch />} />
        <Route path="list" element={<DispatchList />} />
        <Route path="analytics" element={<DispatchDashboard />} />
        <Route path=":id" element={<DispatchDetail />} />
      </Routes>
    </>
  );
}

/** One selected PO line — everything except qty/boxes comes from the system (critical requirement). */
function LineCard({ ctx, value, onChange, onRemove, canOverride }) {
  if (!ctx) return <LoadingBlock rows={2} />;
  const q = Number(value.qty) || 0;
  const over = q > ctx.pendingCustomerQty;
  const fgShort = q > ctx.fgStock;
  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-white">{ctx.poNumber} · line {ctx.lineNo} · {ctx.item.name}</div>
          <div className="text-xs text-slate-500">{ctx.customer.name} · PO date {date(ctx.poDate)} · committed <b className={ctx.overdueDays > 0 ? 'text-rose-600' : ''}>{date(ctx.committedDate)}</b>{ctx.overdueDays > 0 ? ` (overdue ${ctx.overdueDays} d)` : ''}</div>
        </div>
        <button type="button" onClick={onRemove} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="size-4" /></button>
      </div>
      <div className="grid grid-cols-3 gap-3 rounded-lg bg-brand-50/50 p-3 sm:grid-cols-6 dark:bg-brand-950/20">
        <ReadValue label="Ordered" value={num(ctx.orderQty, 0)} mono />
        <ReadValue label="Dispatched" value={`${num(ctx.dispatchedQty, 0)} (${ctx.dispatchBatches} b.)`} mono />
        <ReadValue label="Remaining" value={<b>{num(ctx.pendingCustomerQty, 0)}</b>} mono />
        <ReadValue label="Unit weight" value={kg(ctx.unitWeight, 3)} mono />
        <ReadValue label="FG stock" value={`${num(ctx.fgStock, 0)} (alloc. ${num(ctx.fgAllocated, 0)})`} mono />
        <ReadValue label="Qty / box" value={ctx.item.qtyPerBox} mono />
        <ReadValue label="Mould / HM-MM" value={`${ctx.item.moldType || '—'} · ${ctx.item.mouldingType}`} />
        <ReadValue label="Core" value={ctx.item.coreRequired ? `${ctx.item.coreType} · ${kg(ctx.item.coreWeightTotal, 2)}` : 'No'} />
        <ReadValue label="Produced" value={num(ctx.producedQty, 0)} mono />
        <ReadValue label="Status" value={<StatusBadge status={ctx.status} />} />
        <ReadValue label="PO price" value={ctx.poPrice ? `₹${num(ctx.poPrice, 2)}` : '—'} mono />
        <ReadValue label="Item code" value={ctx.item.code} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Dispatch qty (pcs)" required error={over && !canOverride ? `Only ${num(ctx.pendingCustomerQty, 0)} pending` : undefined}>
          <Input inputMode="numeric" autoFocus invalid={over} value={value.qty} onChange={(e) => onChange({ ...value, qty: e.target.value, boxes: ctx.item.qtyPerBox && e.target.value ? String(Math.ceil(Number(e.target.value) / ctx.item.qtyPerBox)) : value.boxes })} />
        </Field>
        <Field label="Boxes" hint={ctx.item.qtyPerBox > 1 ? `${ctx.item.qtyPerBox} per box` : undefined}><Input inputMode="numeric" value={value.boxes} onChange={(e) => onChange({ ...value, boxes: e.target.value })} /></Field>
        <ReadValue label="Batch weight" value={q ? kg(q * ctx.unitWeight, 1) : '—'} mono className="pt-1" />
        <ReadValue label="Remaining after batch" value={q ? `${num(ctx.pendingCustomerQty - q, 0)} pcs` : '—'} mono className="pt-1" />
      </div>
      {q > 0 && q < ctx.pendingCustomerQty && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">Partial dispatch — the PO stays open with {num(ctx.pendingCustomerQty - q, 0)} pcs pending.</p>}
      {q > 0 && q === ctx.pendingCustomerQty && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">This batch completes the line. The PO is closed separately by an authorised user.</p>}
      {fgShort && q > 0 && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Only {num(ctx.fgStock, 0)} pcs in finished-goods stock — check production / inspection entries.</p>}
      {over && canOverride && <Field label="Reason for dispatching more than pending" required className="mt-2"><Input value={value.overrideReason || ''} onChange={(e) => onChange({ ...value, overrideReason: e.target.value })} /></Field>}
    </div>
  );
}

function NewDispatch() {
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const canOverride = useCan('dispatch.override');
  const [customerId, setCustomerId] = useState(null);
  const [selected, setSelected] = useState([]); // [{ poLineId, qty, boxes, overrideReason }]
  const [h, setH] = useState({ dispatchDate: todayIso(), vehicleNo: '', driverName: '', driverPhone: '', transporter: '', lrNo: '', invoiceNo: '', challanNo: '', deliveryAddress: '', expectedDeliveryDate: '', remarks: '' });
  const poId = sp.get('poId');
  const presetPo = useQuery({ queryKey: ['po', 'detail', poId], queryFn: () => get(`/customer-pos/${poId}`), enabled: !!poId });
  const effectiveCustomer = customerId || presetPo.data?.customerId || null;
  const openLines = useQuery({ queryKey: ['lookup', 'po-lines', effectiveCustomer], queryFn: () => get('/lookups/po-lines', { customerId: effectiveCustomer }), enabled: !!effectiveCustomer });
  const ctxs = useQueries({ queries: selected.map((s) => ({ queryKey: ['lookup', 'po-line', s.poLineId], queryFn: () => get(`/lookups/po-lines/${s.poLineId}`) })) });
  const ctxById = Object.fromEntries(ctxs.filter((c) => c.data).map((c) => [c.data.poLineId, c.data]));
  const customer = Object.values(ctxById)[0]?.customer;
  const options = (openLines.data || []).filter((l) => !selected.some((s) => s.poLineId === l.id) && (!poId || !presetPo.data || l.label.startsWith(presetPo.data.poNumber)))
    .map((l) => ({ value: l.id, label: `${l.poNumber} · ${l.itemName}`, sub: `pending ${num(l.pendingCustomerQty, 0)} pcs · committed ${date(l.committedDate)} · ${l.status.replace(/_/g, ' ').toLowerCase()}` }));
  const allOptions = (openLines.data || []).filter((l) => !selected.some((s) => s.poLineId === l.id)).map((l) => ({ value: l.id, label: `${l.poNumber} · ${l.itemName}`, sub: `pending ${num(l.pendingCustomerQty, 0)} pcs · committed ${date(l.committedDate)}` }));
  const totals = selected.reduce((a, s) => { const c = ctxById[s.poLineId]; return c ? { qty: a.qty + (Number(s.qty) || 0), wt: a.wt + (Number(s.qty) || 0) * c.unitWeight } : a; }, { qty: 0, wt: 0 });
  const save = useMut((b) => post('/dispatches', b), {
    success: (r) => `Dispatch ${r.dispatchNo} saved${r.warnings?.length ? ` — ${r.warnings.length} warning(s)` : ''}`,
    invalidate: [['po'], ['dispatch'], ['lookup'], ['dashboard'], ['inventory', 'fg']],
    onSuccess: (r) => { r.warnings?.forEach((w) => toast.warning(w)); navigate(`/dispatch/${r.id}`); },
  });
  const valid = selected.length && selected.every((s) => Number(s.qty) > 0 && (!ctxById[s.poLineId] || Number(s.qty) <= ctxById[s.poLineId].pendingCustomerQty || (canOverride && (s.overrideReason || '').length >= 3)));
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <Card title="1 · Select PO lines" subtitle="Choose the customer, then the PO line(s) going on this vehicle. Customer, item, quantities, weights and dates are filled in automatically.">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer"><SearchSelect source="customers" value={effectiveCustomer} onChange={(v) => { setCustomerId(v); setSelected([]); }} disabled={selected.length > 0} placeholder="Select customer" /></Field>
            <Field label="Add PO line" hint={effectiveCustomer ? `${allOptions.length} open line(s) with pending quantity` : 'Select a customer first'}>
              <SearchSelect options={options.length ? options : allOptions} value={null} disabled={!effectiveCustomer} placeholder="Search PO number or item…" emptyText="No open lines with pending quantity"
                onChange={(v) => v && setSelected([...selected, { poLineId: v, qty: '', boxes: '', overrideReason: '' }])} />
            </Field>
          </div>
        </Card>
        {selected.length === 0 ? <div className="card"><EmptyState icon={Truck} title="No PO lines selected" message="A dispatch batch can include several lines of the same customer." /></div> : selected.map((s, i) => (
          <LineCard key={s.poLineId} ctx={ctxById[s.poLineId]} value={s} canOverride={canOverride} onChange={(v) => setSelected(selected.map((x, j) => (j === i ? v : x)))} onRemove={() => setSelected(selected.filter((_, j) => j !== i))} />
        ))}
      </div>
      <div className="space-y-4">
        <Card title="2 · Vehicle & documents">
          <div className="space-y-3">
            <Field label="Dispatch date" required><Input type="date" value={h.dispatchDate} max={todayIso()} onChange={(e) => setH({ ...h, dispatchDate: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Vehicle no."><Input value={h.vehicleNo} onChange={(e) => setH({ ...h, vehicleNo: e.target.value.toUpperCase() })} placeholder="MH09 AB 1234" /></Field>
              <Field label="Transporter"><Input value={h.transporter} onChange={(e) => setH({ ...h, transporter: e.target.value })} /></Field>
              <Field label="Driver"><Input value={h.driverName} onChange={(e) => setH({ ...h, driverName: e.target.value })} /></Field>
              <Field label="Driver phone"><Input value={h.driverPhone} onChange={(e) => setH({ ...h, driverPhone: e.target.value })} /></Field>
              <Field label="Invoice no."><Input value={h.invoiceNo} onChange={(e) => setH({ ...h, invoiceNo: e.target.value })} /></Field>
              <Field label="Challan no."><Input value={h.challanNo} onChange={(e) => setH({ ...h, challanNo: e.target.value })} /></Field>
              <Field label="LR no."><Input value={h.lrNo} onChange={(e) => setH({ ...h, lrNo: e.target.value })} /></Field>
              <Field label="Expected delivery"><Input type="date" value={h.expectedDeliveryDate} onChange={(e) => setH({ ...h, expectedDeliveryDate: e.target.value })} /></Field>
            </div>
            <Field label="Delivery address" hint={customer?.address || customer?.city ? `Customer: ${[customer.address, customer.city].filter(Boolean).join(', ')}` : undefined}><Textarea rows={2} value={h.deliveryAddress} onChange={(e) => setH({ ...h, deliveryAddress: e.target.value })} /></Field>
            <Field label="Remarks"><Input value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} /></Field>
          </div>
        </Card>
        <div className="card sticky top-4 p-4">
          <div className="flex justify-between text-sm"><span className="text-slate-500">Lines</span><b>{selected.length}</b></div>
          <div className="flex justify-between text-sm"><span className="text-slate-500">Total qty</span><b className="tabular">{num(totals.qty, 0)} pcs</b></div>
          <div className="flex justify-between text-sm"><span className="text-slate-500">Total weight</span><b className="tabular">{kg(totals.wt, 1)}</b></div>
          <Button variant="primary" size="lg" className="mt-4 w-full" icon={Truck} disabled={!valid} loading={save.isPending}
            onClick={() => save.mutate({ ...h, expectedDeliveryDate: h.expectedDeliveryDate || null, lines: selected.map((s) => ({ poLineId: s.poLineId, qty: s.qty, boxes: s.boxes === '' ? null : Number(s.boxes), overrideReason: s.overrideReason || null })) })}>Save dispatch batch</Button>
          <p className="mt-2 text-[11px] text-slate-500">Quantities are re-checked on the server against pending quantities at the moment of saving.</p>
        </div>
      </div>
    </div>
  );
}

function DispatchList() {
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const list = usePagedList(['dispatch', 'list'], '/dispatches', { pageSize: 50, filters: { status: status || undefined } });
  return (
    <div className="card overflow-hidden">
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} onRowClick={(r) => navigate(`/dispatch/${r.id}`)}
        toolbar={<Select className="h-8 w-40 text-[13px]" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All" options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'REVERSED', label: 'Reversed' }]} />}
        rowClassName={(r) => (r.status === 'REVERSED' ? 'opacity-50' : '')}
        columns={[
          { key: 'dispatchNo', header: 'Batch' }, { key: 'dispatchDate', header: 'Date', cell: (r) => date(r.dispatchDate) }, { key: 'customer', header: 'Customer', accessor: (r) => r.customer.name },
          { key: 'pos', header: 'PO / items', nowrap: false, accessor: (r) => r.lines.map((l) => `${l.poLine?.po.poNumber || 'No PO'} · ${l.item?.name || l.poLine?.item.name} (${num(l.qty, 0)})`).join('; ') },
          { key: 'totalQty', header: 'Qty', align: 'right', cell: (r) => num(r.totalQty, 0) }, { key: 'totalWeight', header: 'Weight', align: 'right', cell: (r) => kg(r.totalWeight, 1) },
          { key: 'vehicleNo', header: 'Vehicle' }, { key: 'invoiceNo', header: 'Invoice' },
          { key: 'perf', header: 'Delivery', accessor: (r) => (r.lines.some((l) => l.performance === 'DELAYED') ? 'DELAYED' : r.lines.every((l) => l.performance === 'NO_COMMITMENT') ? 'NO_COMMITMENT' : 'ON_TIME'), cell: (r) => <StatusBadge status={r.lines.some((l) => l.performance === 'DELAYED') ? 'DELAYED' : 'ON_TIME'} /> },
          { key: 'deliveryStatus', header: 'Status', cell: (r) => <StatusBadge status={r.status === 'REVERSED' ? 'REVERSED' : r.deliveryStatus} /> },
        ]} />
    </div>
  );
}

function DispatchDetail() {
  const { id } = useParams();
  const canCreate = useCan('dispatch.create');
  const canReverse = useCan('dispatch.reverse');
  const q = useQuery({ queryKey: ['dispatch', 'detail', id], queryFn: () => get(`/dispatches/${id}`) });
  const [rev, setRev] = useState(false);
  const [docType, setDocType] = useState('INVOICE');
  const reverse = useMut((reason) => post(`/dispatches/${id}/reverse`, { reason }), { success: 'Dispatch reversed — pending quantities restored', invalidate: [['dispatch'], ['po'], ['dashboard']], onSuccess: () => setRev(false) });
  const update = useMut((b) => patch(`/dispatches/${id}`, b), { success: 'Dispatch updated', invalidate: [['dispatch']] });
  const uploadDoc = useMut((file) => upload(`/dispatches/${id}/documents`, file, { docType }), { success: 'Document attached', invalidate: [['dispatch', 'detail', id]] });
  const openDoc = async (doc) => {
    const res = await api.get(`/dispatches/documents/${doc.id}`, { responseType: 'blob' });
    window.open(URL.createObjectURL(res.data), '_blank');
  };
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} />;
  if (!d) return <LoadingBlock rows={6} />;
  return (
    <div className="space-y-4">
      <Link to="/dispatch/list" className="text-xs text-brand-700 hover:underline dark:text-brand-300">← Dispatch register</Link>
      <div className="card flex flex-wrap items-start gap-4 p-4">
        <div className="mr-auto"><div className="flex items-center gap-2 text-xl font-semibold">{d.dispatchNo}<StatusBadge status={d.status === 'REVERSED' ? 'REVERSED' : d.deliveryStatus} /></div><div className="text-sm text-slate-500">{d.customer.name} · {date(d.dispatchDate)} · {kg(d.totalWeight, 1)} · {num(d.totalQty, 0)} pcs</div>{d.reversalReason && <div className="mt-1 text-xs italic text-rose-600">Reversed: {d.reversalReason}</div>}</div>
        {d.status === 'ACTIVE' && canCreate && <Select className="h-9 w-40" value={d.deliveryStatus} onChange={(e) => update.mutate({ deliveryStatus: e.target.value })} options={['DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'RETURNED']} />}
        {d.status === 'ACTIVE' && canReverse && <Button variant="danger-ghost" icon={Undo2} onClick={() => setRev(true)}>Reverse batch</Button>}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card noPad title="Lines">
          <DataTable searchable={false} data={d.lines} columns={[
            { key: 'po', header: 'PO', cell: (r) => (r.poLine ? <Link className="text-brand-700 hover:underline dark:text-brand-300" to={`/purchase-orders/${r.poLine.po.id}`}>{r.poLine.po.poNumber}</Link> : <span className="text-slate-400">No PO</span>) },
            { key: 'item', header: 'Item', accessor: (r) => r.item?.name || r.poLine?.item.name }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) },
            { key: 'boxes', header: 'Boxes', align: 'right' }, { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 1) },
            { key: 'committed', header: 'Committed', accessor: (r) => (r.poLine ? date(r.poLine.committedDate) : '—') },
            { key: 'delayDays', header: 'Delay', align: 'right', cell: (r) => (r.delayDays === null ? '—' : r.delayDays < 0 ? <span className="text-emerald-600">Early {-r.delayDays} d</span> : r.delayDays > 0 ? <span className="text-rose-600">Delayed {r.delayDays} d</span> : 'On time') },
            { key: 'overrideReason', header: 'Override', accessor: (r) => r.overrideReason || '' },
          ]} />
        </Card>
        <div className="space-y-4">
          <Card title="Vehicle & documents">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <ReadValue label="Vehicle" value={d.vehicleNo} /><ReadValue label="Transporter" value={d.transporter} /><ReadValue label="Driver" value={d.driverName} /><ReadValue label="Phone" value={d.driverPhone} />
              <ReadValue label="Invoice" value={d.invoiceNo} /><ReadValue label="Challan" value={d.challanNo} /><ReadValue label="LR no." value={d.lrNo} /><ReadValue label="Delivered" value={date(d.deliveredAt)} />
            </div>
          </Card>
          <Card title="Attachments" icon={Paperclip}>
            <ul className="mb-3 space-y-1.5 text-sm">
              {d.documents.length === 0 && <li className="text-slate-500">No documents attached.</li>}
              {d.documents.map((doc) => <li key={doc.id}><button type="button" onClick={() => openDoc(doc)} className="text-brand-700 hover:underline dark:text-brand-300">{doc.fileName}</button> <span className="text-xs text-slate-400">{doc.docType} · {bytes(doc.sizeBytes)}</span></li>)}
            </ul>
            {canCreate && <div className="flex gap-2"><Select className="h-8 w-32 text-[13px]" value={docType} onChange={(e) => setDocType(e.target.value)} options={['INVOICE', 'CHALLAN', 'LR', 'POD', 'OTHER']} />
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium ring-1 ring-slate-300 hover:bg-slate-50 dark:ring-slate-700"><FileUp className="size-4" />Upload<input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.docx" onChange={(e) => e.target.files[0] && uploadDoc.mutate(e.target.files[0])} /></label></div>}
          </Card>
        </div>
      </div>
      <ConfirmDialog open={rev} onClose={() => setRev(false)} danger requireReason title={`Reverse ${d.dispatchNo}?`} message="The batch is marked reversed, finished-goods stock is returned and the PO pending quantities are restored. The batch remains in history." confirmLabel="Reverse batch" loading={reverse.isPending} onConfirm={(r) => reverse.mutate(r)} />
    </div>
  );
}

export function DispatchDashboard() {
  const { range, setRange, params } = useDateRange('thisMonth');
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['analytics', 'dispatch', params], queryFn: () => get('/analytics/dispatch', params) });
  const d = q.data;
  const k = d?.kpis;
  const custRows = useMemo(() => d?.byCustomer || [], [d]);
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      <Grid cols={4}>
        <StatCard label="Dispatched weight" value={k && num(k.weight.value, 0)} unit="kg" change={k?.weight.changePct} loading={!k} sub={k && `${num(k.qty.value, 0)} pcs`} />
        <StatCard label="Batches" value={k?.batches.value} change={k?.batches.changePct} loading={!k} />
        <StatCard label="On-time delivery" value={k && pct(k.onTimePct.value)} change={k?.onTimePct.changePct} loading={!k} sub={k && `avg delay ${num(k.avgDelayDays, 1)} d`} />
        <StatCard label="Pending dispatch" value={k && num(k.pendingQty, 0)} unit="pcs" loading={!k} sub={k && `${kg(k.pendingWeight, 0)} · ${k.overdueLines} overdue lines`} tone={k?.overdueLines ? 'warning' : undefined} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Daily dispatch" subtitle="kg per period">{!d ? <LoadingBlock /> : <TrendChart data={d.trend} granularity={d.granularity} series={[{ key: 'weight', name: 'Weight dispatched', type: 'bar' }]} unit="kg" dp={0} />}</Card>
        <Card title="PO completion" subtitle="Lines committed in this period that are fully dispatched">
          {!d ? <LoadingBlock /> : <div className="py-4 text-center"><div className="tabular text-4xl font-semibold">{k.poCompletionPct === null ? '—' : pct(k.poCompletionPct)}</div><Progress className="mt-4" value={k.poCompletionPct || 0} max={100} tone="success" /></div>}
        </Card>
        <Card title="Customer-wise dispatch" subtitle="kg">{!d ? <LoadingBlock /> : <BarList data={custRows} labelKey="customer" valueKey="weight" unit="kg" dp={0} />}</Card>
        <Card title="Item-wise dispatch" subtitle="kg">{!d ? <LoadingBlock /> : <BarList data={d.byItem} labelKey="item" valueKey="weight" unit="kg" dp={0} />}</Card>
        <Card title="On-time trend" subtitle="% of batch lines dispatched on or before the committed date">{!d ? <LoadingBlock /> : <TrendChart data={d.trend.filter((t) => t.onTimePct !== null)} granularity={d.granularity} series={[{ key: 'onTimePct', name: 'On-time %', type: 'line' }]} unit="%" />}</Card>
      </div>
      <Card noPad title="Customer delivery performance">{!d ? <LoadingBlock /> : <DataTable searchable={false} data={custRows} columns={[{ key: 'customer', header: 'Customer' }, { key: 'batches', header: 'Batches', align: 'right' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 0) }, { key: 'onTimePct', header: 'On-time', align: 'right', cell: (r) => pct(r.onTimePct) }, { key: 'avgDelay', header: 'Avg delay', align: 'right', cell: (r) => (r.avgDelay === null ? '—' : `${num(r.avgDelay, 1)} d`) }]} />}</Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card noPad title="Delayed batch lines">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.delayed} onRowClick={(r) => navigate(`/dispatch/${r.dispatch_id}`)} emptyTitle="No delayed dispatches" columns={[{ key: 'dispatch_no', header: 'Batch' }, { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'customer', header: 'Customer' }, { key: 'po_number', header: 'PO' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'delayDays', header: 'Delay', align: 'right', cell: (r) => <span className="font-semibold text-rose-600">{r.delayDays} d</span> }]} />}</Card>
        <Card noPad title="Recent batches">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.batches} onRowClick={(r) => navigate(`/dispatch/${r.id}`)} columns={[{ key: 'dispatchNo', header: 'Batch' }, { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'customer', header: 'Customer' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'weight', header: 'kg', align: 'right', cell: (r) => num(r.weight, 0) }, { key: 'status', header: '', cell: (r) => <StatusBadge status={r.status} /> }]} />}</Card>
      </div>
    </div>
  );
}
