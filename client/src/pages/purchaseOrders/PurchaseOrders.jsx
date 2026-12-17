import { useMemo, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import clsx from 'clsx';
import { BookOpen, CheckCircle2, Lock, PauseCircle, Pencil, Plus, ScrollText, Trash2, Truck, Unlock, XCircle } from 'lucide-react';
import { get, post, patch } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, exportUrl } from '../../hooks/useApi';
import { PageHeader, NavTabs, Segmented, Grid } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge, Progress, Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Select, Textarea, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { num, kg, date, todayIso, inr } from '../../utils/format';

export default function PurchaseOrders() {
  return (
    <>
      <PageHeader title="Customer purchase orders" subtitle="Order book (legacy po2). Produced, dispatched and pending quantities are calculated from approved production and dispatch batches." icon={ScrollText} />
      <NavTabs items={[{ to: '/purchase-orders', label: 'Purchase orders', icon: ScrollText, end: true }, { to: 'book', label: 'PO book (line view)', icon: BookOpen }]} />
      <Routes>
        <Route index element={<PoList />} />
        <Route path="book" element={<PoBook />} />
        <Route path="new" element={<PoForm />} />
        <Route path=":id" element={<PoDetail />} />
      </Routes>
    </>
  );
}

const STATUS_OPTIONS = [
  { value: '', label: 'All' }, { value: 'OPEN,PARTIALLY_PRODUCED,PRODUCTION_COMPLETED,PARTIALLY_DISPATCHED', label: 'In progress' },
  { value: 'FULLY_DISPATCHED', label: 'Awaiting closure' }, { value: 'CLOSED', label: 'Closed' }, { value: 'ON_HOLD,CANCELLED', label: 'Hold / cancelled' },
];

function PoList() {
  const navigate = useNavigate();
  const canManage = useCan('po.manage');
  const [sp] = useSearchParams();
  const [status, setStatus] = useState(sp.get('status') || 'OPEN,PARTIALLY_PRODUCED,PRODUCTION_COMPLETED,PARTIALLY_DISPATCHED');
  const [overdue, setOverdue] = useState(sp.get('overdue') === 'true');
  const [customerId, setCustomerId] = useState(null);
  const params = { status: status || undefined, customerId: customerId || undefined };
  const q = useQuery({ queryKey: ['po', 'list', params], queryFn: () => get('/customer-pos', params) });
  const rows = useMemo(() => (q.data || []).filter((r) => !overdue || r.maxOverdue > 0), [q.data, overdue]);
  return (
    <div className="space-y-4">
      <Grid cols={4}>
        <StatCard label="POs in view" value={rows.length} loading={q.isLoading} />
        <StatCard label="Pending dispatch" value={num(rows.reduce((a, r) => a + r.pendingCustomerQty, 0), 0)} unit="pcs" sub={kg(rows.reduce((a, r) => a + r.pendingCustomerWeight, 0), 0)} loading={q.isLoading} />
        <StatCard label="Pending production" value={num(rows.reduce((a, r) => a + r.pendingProductionQty, 0), 0)} unit="pcs" loading={q.isLoading} />
        <StatCard label="Overdue POs" value={(q.data || []).filter((r) => r.maxOverdue > 0).length} tone="warning" loading={q.isLoading} onClick={() => setOverdue(true)} />
      </Grid>
      <div className="card overflow-hidden">
        <DataTable data={rows} loading={q.isLoading} error={q.error} pageSize={50} onRowClick={(r) => navigate(`/purchase-orders/${r.id}`)}
          onExport={(f) => exportUrl('/customer-pos', params, f)}
          toolbar={<>
            <Segmented value={status} onChange={setStatus} options={STATUS_OPTIONS} />
            <div className="w-56"><SearchSelect source="customers" value={customerId} onChange={setCustomerId} placeholder="All customers" className="h-8" /></div>
            <Checkbox label="Overdue only" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
          </>}
          toolbarRight={canManage && <Button size="sm" variant="primary" icon={Plus} onClick={() => navigate('/purchase-orders/new')}>New PO</Button>}
          columns={[
            { key: 'poNumber', header: 'PO number', cell: (r) => <span className="font-medium text-slate-900 dark:text-white">{r.poNumber}{r.referencePending && <Badge tone="warning" className="ml-1.5">ref. pending</Badge>}</span> },
            { key: 'customerName', header: 'Customer' }, { key: 'poDate', header: 'PO date', cell: (r) => date(r.poDate) },
            { key: 'lines', header: 'Lines', align: 'right' },
            { key: 'orderQty', header: 'Ordered', align: 'right', cell: (r) => num(r.orderQty, 0) },
            { key: 'producedQty', header: 'Produced', align: 'right', cell: (r) => num(r.producedQty, 0) },
            { key: 'producedQtyPct', header: 'Production %', sortable: true, accessor: (r) => (r.orderQty ? (r.producedQty / r.orderQty) * 100 : 0), cell: (r) => <div className="flex w-36 items-center gap-2"><Progress value={r.producedQty} max={r.orderQty} tone={r.producedQty >= r.orderQty ? 'success' : 'violet'} /><span className="tabular w-10 text-right text-[11px] text-slate-500">{r.orderQty ? Math.round((r.producedQty / r.orderQty) * 100) : 0}%</span></div> },
            { key: 'dispatchedQty', header: 'Dispatched', align: 'right', cell: (r) => num(r.dispatchedQty, 0) },
            { key: 'dispatchedQtyPct', header: 'Dispatch %', sortable: true, accessor: (r) => (r.orderQty ? (r.dispatchedQty / r.orderQty) * 100 : 0), cell: (r) => <div className="flex w-36 items-center gap-2"><Progress value={r.dispatchedQty} max={r.orderQty} tone={r.dispatchedQty >= r.orderQty ? 'success' : 'brand'} /><span className="tabular w-10 text-right text-[11px] text-slate-500">{r.orderQty ? Math.round((r.dispatchedQty / r.orderQty) * 100) : 0}%</span></div> },
            { key: 'pendingCustomerQty', header: 'Pending', align: 'right', cell: (r) => num(r.pendingCustomerQty, 0) },
            { key: 'totalWeight', header: 'Total wt', align: 'right', cell: (r) => kg(r.totalWeight, 0) },
            { key: 'earliestCommitted', header: 'Committed', cell: (r) => date(r.earliestCommitted) },
            { key: 'maxOverdue', header: 'Overdue', align: 'right', cell: (r) => (r.maxOverdue > 0 ? <span className="font-semibold text-rose-600">{r.maxOverdue} d</span> : '—') },
            { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
          ]} />
      </div>
    </div>
  );
}

const PctCell = ({ v, of, tone }) => {
  const p = of ? Math.round((v / of) * 100) : 0;
  return <div className="ml-auto flex w-28 items-center gap-1.5"><Progress value={v} max={of} tone={v >= of ? 'success' : tone} /><span className="tabular w-9 text-right text-[11px] font-semibold text-slate-600 dark:text-slate-300">{p}%</span></div>;
};

function PoBook() {
  const navigate = useNavigate();
  const [open, setOpen] = useState('true');
  const [mt, setMt] = useState('');
  const params = { open: open === 'true' ? 'true' : undefined, mouldingType: mt || undefined };
  const q = useQuery({ queryKey: ['po', 'lines', params], queryFn: () => get('/customer-pos/lines', params) });
  return (
    <div className="card overflow-hidden">
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} pageSize={100} dense stickyFirst footer onRowClick={(r) => navigate(`/purchase-orders/${r.poId}`)}
        onExport={(f) => exportUrl('/customer-pos/lines', params, f)}
        toolbar={<><Segmented value={open} onChange={setOpen} options={[{ value: 'true', label: 'Open lines' }, { value: 'all', label: 'All lines' }]} /><Segmented value={mt} onChange={setMt} options={[{ value: '', label: 'HM + MM' }, { value: 'HM', label: 'HM' }, { value: 'MM', label: 'MM' }]} /></>}
        columns={[
          { key: 'poNumber', header: 'PO_NUMBER' }, { key: 'itemName', header: 'ITEM' }, { key: 'status', header: 'STATUS', cell: (r) => <StatusBadge status={r.status} /> },
          { key: 'customerName', header: 'CUSTOMER' }, { key: 'unitWeight', header: 'UNIT WEIGHT', align: 'right', cell: (r) => num(r.unitWeight, 3) },
          { key: 'itemCoreType', header: 'CORE' }, { key: 'poDate', header: 'PO_DATE', cell: (r) => date(r.poDate) }, { key: 'committedDate', header: 'COMMITED_DATE', cell: (r) => date(r.committedDate) },
          { key: 'lastDispatchDate', header: 'LAST DISPATCH', cell: (r) => date(r.lastDispatchDate) },
          { key: 'delayLabel', header: 'DELAY/EARLY BY', cell: (r) => <span className={clsx(/Delayed|Overdue/.test(r.delayLabel) ? 'text-rose-600' : /Early|On time/.test(r.delayLabel) ? 'text-emerald-600' : '')}>{r.delayLabel || '—'}</span> },
          { key: 'poPrice', header: 'PO_PRICE', align: 'right', cell: (r) => num(r.poPrice, 2) },
          { key: 'orderQty', header: 'ORDER_QTY', align: 'right', cell: (r) => num(r.orderQty, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.orderQty, 0), 0) },
          { key: 'producedQty', header: 'PRODUCED', align: 'right', cell: (r) => num(r.producedQty, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.producedQty, 0), 0) },
          { key: 'productionPct', header: 'PRODUCTION %', align: 'right', accessor: (r) => (r.orderQty ? (r.producedQty / r.orderQty) * 100 : 0), cell: (r) => <PctCell v={r.producedQty} of={r.orderQty} tone="violet" />, footer: (rows) => { const o = rows.reduce((a, r) => a + r.orderQty, 0); return o ? `${Math.round((rows.reduce((a, r) => a + Math.min(r.producedQty, r.orderQty), 0) / o) * 100)}%` : '—'; } },
          { key: 'dispatchedQty', header: 'DISPATCHED', align: 'right', cell: (r) => num(r.dispatchedQty, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.dispatchedQty, 0), 0) },
          { key: 'dispatchPct', header: 'DISPATCH %', align: 'right', accessor: (r) => (r.orderQty ? (r.dispatchedQty / r.orderQty) * 100 : 0), cell: (r) => <PctCell v={r.dispatchedQty} of={r.orderQty} tone="brand" />, footer: (rows) => { const o = rows.reduce((a, r) => a + r.orderQty, 0); return o ? `${Math.round((rows.reduce((a, r) => a + Math.min(r.dispatchedQty, r.orderQty), 0) / o) * 100)}%` : '—'; } },
          { key: 'pendingCustomerQty', header: 'PENDING QTY (CUSTOMER)', align: 'right', cell: (r) => num(r.pendingCustomerQty, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.pendingCustomerQty, 0), 0) },
          { key: 'pendingProductionQty', header: 'PENDING QTY (PRODUCTION)', align: 'right', cell: (r) => num(r.pendingProductionQty, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.pendingProductionQty, 0), 0) },
          { key: 'pendingProductionWeight', header: 'PENDING WT (PRODUCTION)', align: 'right', cell: (r) => num(r.pendingProductionWeight, 1), footer: (rows) => num(rows.reduce((a, r) => a + r.pendingProductionWeight, 0), 0) },
          { key: 'fgAllocated', header: 'STOCK', align: 'right', cell: (r) => num(r.fgAllocated, 0) },
          { key: 'pendingCustomerWeight', header: 'PENDING WT (CUSTOMER)', align: 'right', cell: (r) => num(r.pendingCustomerWeight, 1), footer: (rows) => num(rows.reduce((a, r) => a + r.pendingCustomerWeight, 0), 0) },
          { key: 'mouldingType', header: 'HM/MM', cell: (r) => <StatusBadge status={r.mouldingType} /> },
          { key: 'totalWeight', header: 'TOTAL WT', align: 'right', cell: (r) => num(r.totalWeight, 1), footer: (rows) => num(rows.reduce((a, r) => a + r.totalWeight, 0), 0) },
          { key: 'overProductionQty', header: 'Over-production', align: 'right', cell: (r) => (r.overProductionQty ? <span className="text-amber-600">{num(r.overProductionQty, 0)}</span> : '—'), hidden: true },
        ]} />
      <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500 dark:border-slate-800">STOCK = finished goods allocated FIFO to the oldest open PO line of the item (reconstruction of the workbook's STOCK column). All quantity columns are calculated — corrections go through controlled PO adjustments.</p>
    </div>
  );
}

function ItemLineFields({ line, onChange, customerId, poDate }) {
  const item = useQuery({ queryKey: ['lookup', 'item', line.itemId], queryFn: () => get(`/lookups/items/${line.itemId}`), enabled: !!line.itemId });
  const i = item.data;
  const defaultCommitted = poDate ? dayjs(poDate).add(15, 'day').format('YYYY-MM-DD') : '';
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="grid grid-cols-12 gap-2">
        <Field label="Item" required className="col-span-12 md:col-span-5"><SearchSelect source="items" params={customerId && !line.anyCustomer ? { customerId } : undefined} value={line.itemId} onChange={(v) => onChange({ ...line, itemId: v })} /></Field>
        <Field label="Order qty (pcs)" required className="col-span-4 md:col-span-2"><Input inputMode="numeric" value={line.orderQty} onChange={(e) => onChange({ ...line, orderQty: e.target.value })} /></Field>
        <Field label="PO price (₹/pc)" className="col-span-4 md:col-span-2"><Input inputMode="decimal" value={line.poPrice} onChange={(e) => onChange({ ...line, poPrice: e.target.value })} /></Field>
        <Field label="Committed date" hint={!line.committedDate && defaultCommitted ? `Default ${date(defaultCommitted)}` : undefined} className="col-span-4 md:col-span-3"><Input type="date" value={line.committedDate} onChange={(e) => onChange({ ...line, committedDate: e.target.value })} /></Field>
      </div>
      {i && (
        <div className="mt-3 grid grid-cols-3 gap-3 rounded-lg bg-brand-50/50 p-2.5 sm:grid-cols-6 dark:bg-brand-950/20">
          <ReadValue label="Customer" value={i.customer?.name} />
          <ReadValue label="Unit weight" value={kg(i.unitWeight, 3)} mono />
          <ReadValue label="Qty / box" value={i.qtyPerBox} mono />
          <ReadValue label="Core" value={i.coreRequired ? `${i.coreType || 'Yes'} · ${kg(i.coreWeightTotal, 2)}` : 'No'} />
          <ReadValue label="Mold / HM-MM" value={`${i.moldType || '—'} · ${i.mouldingType}`} />
          <ReadValue label="Total weight" value={line.orderQty ? kg(Number(line.orderQty) * Number(i.unitWeight), 1) : '—'} mono />
        </div>
      )}
    </div>
  );
}

function PoForm() {
  const navigate = useNavigate();
  const [h, setH] = useState({ poNumber: '', customerId: null, poDate: todayIso(), remarks: '', referencePending: false, allowOtherCustomerItems: false });
  const [lines, setLines] = useState([{ itemId: null, orderQty: '', poPrice: '', committedDate: '' }]);
  const save = useMut((b) => post('/customer-pos', b), { success: (r) => `PO ${r.poNumber} created`, invalidate: [['po'], ['dashboard']], onSuccess: (r) => navigate(`/purchase-orders/${r.id}`) });
  const ok = h.poNumber && h.customerId && lines.every((l) => l.itemId && Number(l.orderQty) > 0);
  return (
    <Card title="New customer purchase order" subtitle="One PO can contain several items. Item details are looked up from the item master and stored on the line.">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="PO number" required><Input value={h.poNumber} onChange={(e) => setH({ ...h, poNumber: e.target.value })} placeholder="Customer's PO reference" /></Field>
          <Field label="Customer" required className="sm:col-span-2"><SearchSelect source="customers" value={h.customerId} onChange={(v) => setH({ ...h, customerId: v })} /></Field>
          <Field label="PO date" required><Input type="date" value={h.poDate} onChange={(e) => setH({ ...h, poDate: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap gap-4">
          <Checkbox label="PO reference pending (verbal / planned order)" checked={h.referencePending} onChange={(e) => setH({ ...h, referencePending: e.target.checked })} />
          <Checkbox label="Allow items of other customers" checked={h.allowOtherCustomerItems} onChange={(e) => setH({ ...h, allowOtherCustomerItems: e.target.checked })} />
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="relative">
              <ItemLineFields line={{ ...l, anyCustomer: h.allowOtherCustomerItems }} customerId={h.customerId} poDate={h.poDate} onChange={(nl) => setLines(lines.map((x, j) => (j === i ? nl : x)))} />
              {lines.length > 1 && <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="absolute right-2 top-2 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="size-4" /></button>}
            </div>
          ))}
          <Button size="sm" variant="ghost" icon={Plus} onClick={() => setLines([...lines, { itemId: null, orderQty: '', poPrice: '', committedDate: '' }])}>Add item line</Button>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} /></Field>
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => navigate(-1)}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!ok} onClick={() => save.mutate({ ...h, lines: lines.map((l) => ({ itemId: l.itemId, orderQty: l.orderQty, poPrice: l.poPrice || null, committedDate: l.committedDate || null })) })}>Create PO</Button></div>
      </div>
    </Card>
  );
}

function PoDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const canManage = useCan('po.manage');
  const canClose = useCan('po.close');
  const canAdjust = useCan('po.adjust');
  const canApproveAdj = useCan('po.adjust.approve');
  const canDispatch = useCan('dispatch.create');
  const q = useQuery({ queryKey: ['po', 'detail', id], queryFn: () => get(`/customer-pos/${id}`) });
  const [dialog, setDialog] = useState(null);
  const [editLine, setEditLine] = useState(null);
  const [addLine, setAddLine] = useState(null);
  const [adj, setAdj] = useState(null);
  const inv = [['po'], ['dashboard'], ['analytics']];
  const close = useMut((b) => post(`/customer-pos/${id}/close`, b), { success: 'PO closed', invalidate: inv, onSuccess: () => setDialog(null) });
  const reopen = useMut((reason) => post(`/customer-pos/${id}/reopen`, { reason }), { success: 'PO reopened', invalidate: inv, onSuccess: () => setDialog(null) });
  const state = useMut((b) => post(`/customer-pos/${id}/state`, b), { success: 'Status updated', invalidate: inv, onSuccess: () => setDialog(null) });
  const upLine = useMut(({ lineId, ...b }) => patch(`/customer-pos/lines/${lineId}`, b), { success: 'Line updated', invalidate: inv, onSuccess: () => setEditLine(null) });
  const newLine = useMut((b) => post(`/customer-pos/${id}/lines`, b), { success: 'Line added', invalidate: inv, onSuccess: () => setAddLine(null) });
  const reqAdj = useMut(({ lineId, ...b }) => post(`/customer-pos/lines/${lineId}/adjustments`, b), { success: 'Adjustment requested — needs approval by another user', invalidate: inv, onSuccess: () => setAdj(null) });
  const decideAdj = useMut(({ adjId, approve }) => post(`/customer-pos/adjustments/${adjId}/decision`, { approve }), { success: 'Adjustment decided', invalidate: inv });
  const po = q.data;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  if (!po) return <LoadingBlock rows={8} />;
  const s = po.summary;
  const active = po.state === 'ACTIVE';
  const pending = po.lines.some((l) => l.progress.pendingCustomerQty > 0 && l.state !== 'CANCELLED');
  return (
    <div className="space-y-4">
      <Link to="/purchase-orders" className="text-xs text-brand-700 hover:underline dark:text-brand-300">← All purchase orders</Link>
      <div className="card p-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="mr-auto">
            <div className="flex items-center gap-2"><h2 className="text-xl font-semibold tracking-tight">{po.poNumber}</h2><StatusBadge status={s?.status || po.state} />{po.referencePending && <Badge tone="warning">reference pending</Badge>}{po.shortClosed && <Badge tone="neutral">short-closed</Badge>}</div>
            <div className="mt-1 text-sm text-slate-500">{po.customer.name} · PO date {date(po.poDate)}{po.closedAt ? ` · closed ${date(po.closedAt)}` : ''}</div>
            {po.closeReason && <div className="mt-1 text-xs italic text-slate-500">“{po.closeReason}”</div>}
          </div>
          <div className="flex flex-wrap gap-2">
            {active && canDispatch && pending && <Button variant="primary" icon={Truck} onClick={() => navigate(`/dispatch/new?poId=${po.id}`)}>Dispatch batch</Button>}
            {active && canClose && <Button icon={Lock} onClick={() => setDialog(pending ? 'shortclose' : 'close')}>{pending ? 'Short-close' : 'Close PO'}</Button>}
            {po.state === 'CLOSED' && canClose && <Button icon={Unlock} onClick={() => setDialog('reopen')}>Reopen</Button>}
            {active && canManage && <Button variant="ghost" icon={PauseCircle} onClick={() => setDialog('hold')}>Hold</Button>}
            {po.state === 'ON_HOLD' && canManage && <Button variant="ghost" icon={CheckCircle2} onClick={() => state.mutate({ state: 'ACTIVE' })}>Resume</Button>}
            {active && canManage && <Button variant="danger-ghost" icon={XCircle} onClick={() => setDialog('cancel')}>Cancel</Button>}
          </div>
        </div>
        {s && (
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4 lg:grid-cols-7 dark:border-slate-800">
            <ReadValue label="Ordered" value={`${num(s.orderQty, 0)} pcs`} mono /><ReadValue label="Produced" value={`${num(s.producedQty, 0)} pcs`} mono />
            <ReadValue label="Dispatched" value={`${num(s.dispatchedQty, 0)} pcs`} mono /><ReadValue label="Pending (customer)" value={`${num(s.pendingCustomerQty, 0)} pcs`} mono />
            <ReadValue label="Pending (production)" value={`${num(s.pendingProductionQty, 0)} pcs`} mono /><ReadValue label="Total weight" value={kg(s.totalWeight, 1)} mono />
            <ReadValue label="Order value" value={s.orderValue ? inr(s.orderValue) : '—'} mono />
          </div>
        )}
        {active && !pending && <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">All lines are fully dispatched. An authorised user should close this PO.</div>}
      </div>

      {po.lines.map((l) => {
        const p = l.progress;
        return (
          <Card key={l.id} title={<span className="flex items-center gap-2">Line {l.lineNo} · {l.item.name} <StatusBadge status={p.status} /></span>}
            subtitle={`${num(l.unitWeight, 3)} kg/pc · ${l.mouldingType} · ${l.coreType || 'no core'} · committed ${date(l.committedDate)}${p.delayLabel ? ` · ${p.delayLabel}` : ''}`}
            actions={<>
              {active && canManage && l.state !== 'CLOSED' && l.state !== 'CANCELLED' && <Button size="xs" variant="ghost" icon={Pencil} onClick={() => setEditLine({ lineId: l.id, orderQty: l.orderQty, committedDate: l.committedDate?.slice(0, 10) || '', poPrice: l.poPrice ?? '', priority: l.priority || '' })}>Edit</Button>}
              {active && canManage && l.state === 'ACTIVE' && <Button size="xs" variant="ghost" onClick={() => setDialog({ type: 'lineHold', lineId: l.id })}>Hold line</Button>}
              {active && canManage && l.state === 'ON_HOLD' && <Button size="xs" variant="ghost" onClick={() => state.mutate({ state: 'ACTIVE', lineId: l.id })}>Resume line</Button>}
              {active && canAdjust && <Button size="xs" variant="ghost" onClick={() => setAdj({ lineId: l.id, field: 'PRODUCED', qty: '', reason: '' })}>Adjust qty</Button>}
            </>}>
            <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
              <div className="space-y-3">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Produced (good)</span><span className="tabular">{num(p.producedQty, 0)} / {num(p.orderQty, 0)}{p.overProductionQty ? ` (+${num(p.overProductionQty, 0)} over)` : ''}</span></div>
                  <Progress value={p.producedQty} max={p.orderQty} tone="violet" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Dispatched in {p.dispatchBatches} batch(es)</span><span className="tabular">{num(p.dispatchedQty, 0)} / {num(p.orderQty, 0)}</span></div>
                  <Progress value={p.dispatchedQty} max={p.orderQty} tone={p.dispatchedQty >= p.orderQty ? 'success' : 'brand'} />
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1 text-sm sm:grid-cols-3">
                  <ReadValue label="Pending customer" value={`${num(p.pendingCustomerQty, 0)} pcs · ${kg(p.pendingCustomerWeight, 0)}`} mono />
                  <ReadValue label="Pending production" value={`${num(p.pendingProductionQty, 0)} pcs · ${kg(p.pendingProductionWeight, 0)}`} mono />
                  <ReadValue label="FG stock / allocated" value={`${num(l.fgStock, 0)} / ${num(l.fgAllocated, 0)}`} mono />
                  <ReadValue label="Rejected" value={num(p.rejectedQty, 0)} mono />
                  <ReadValue label="PO price" value={l.poPrice ? inr(l.poPrice, 2) : '—'} mono />
                  <ReadValue label="Core weight" value={kg(l.coreWeightTotal, 2)} mono />
                </div>
                {l.adjustments.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-2 text-xs dark:border-amber-900 dark:bg-amber-950/20">
                    <div className="mb-1 font-semibold text-amber-800 dark:text-amber-300">Quantity adjustments</div>
                    {l.adjustments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-2 py-0.5">
                        <span>{a.field} {a.qty > 0 ? '+' : ''}{num(a.qty, 0)} — {a.reason}</span>
                        <span className="flex items-center gap-1"><StatusBadge status={a.status} />{a.status === 'PENDING' && canApproveAdj && <><Button size="xs" variant="ghost" onClick={() => decideAdj.mutate({ adjId: a.id, approve: false })}>Reject</Button><Button size="xs" variant="primary" onClick={() => decideAdj.mutate({ adjId: a.id, approve: true })}>Approve</Button></>}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Dispatch batches</div>
                {l.batches.length === 0 ? <EmptyState title="No dispatches yet" className="py-6" /> : (
                  <table className="w-full text-[12px]">
                    <thead><tr className="text-left text-[10px] uppercase tracking-wide text-slate-500"><th className="py-1">#</th><th>Batch</th><th>Date</th><th className="text-right">Qty</th><th className="text-right">Cumulative</th><th className="text-right">Remaining</th><th>Vehicle</th><th>Delivery</th></tr></thead>
                    <tbody>
                      {l.batches.map((b, i) => (
                        <tr key={b.id} className={clsx('border-t border-slate-100 dark:border-slate-800', b.status === 'REVERSED' && 'line-through opacity-50')}>
                          <td className="py-1.5 font-semibold">{i + 1}</td>
                          <td><Link to={`/dispatch/${b.dispatchId}`} className="text-brand-700 hover:underline dark:text-brand-300">{b.dispatchNo}</Link></td>
                          <td>{date(b.dispatchDate)}</td>
                          <td className="tabular text-right font-semibold">{num(b.qty, 0)}</td>
                          <td className="tabular text-right">{num(b.cumulativeDispatched, 0)}</td>
                          <td className="tabular text-right">{num(b.remainingAfter, 0)}</td>
                          <td>{b.vehicleNo || '—'}</td>
                          <td><StatusBadge status={b.performance} />{b.delayDays ? <span className="ml-1 text-slate-500">{b.delayDays > 0 ? `+${b.delayDays}` : b.delayDays}d</span> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {l.production.length > 0 && <div className="mt-3 text-[11px] text-slate-500">Production: {l.production.filter((x) => x.recordStatus === 'ACTIVE').length} entries · heats {[...new Set(l.production.map((x) => x.heat?.heatNo).filter(Boolean))].slice(0, 8).join(', ')}{l.production.length > 8 ? '…' : ''}</div>}
              </div>
            </div>
          </Card>
        );
      })}
      {active && canManage && <Button icon={Plus} onClick={() => setAddLine({ itemId: null, orderQty: '', poPrice: '', committedDate: '' })}>Add item line</Button>}

      <ConfirmDialog open={dialog === 'close'} onClose={() => setDialog(null)} title="Close PO?" message="All lines are fully dispatched. Closing locks the PO; it can be reopened by an authorised user." confirmLabel="Close PO" loading={close.isPending} onConfirm={(reason) => close.mutate({ reason, shortClose: false })} />
      <ConfirmDialog open={dialog === 'shortclose'} onClose={() => setDialog(null)} danger requireReason title="Short-close this PO?" message="Some quantity is still pending. Short-closing ends the order with the pending quantity undelivered (for example, the customer cancelled the balance)." confirmLabel="Short-close" loading={close.isPending} onConfirm={(reason) => close.mutate({ reason, shortClose: true })} />
      <ConfirmDialog open={dialog === 'reopen'} onClose={() => setDialog(null)} requireReason title="Reopen PO?" confirmLabel="Reopen" loading={reopen.isPending} onConfirm={(reason) => reopen.mutate(reason)} />
      <ConfirmDialog open={dialog === 'hold'} onClose={() => setDialog(null)} requireReason title="Put PO on hold?" confirmLabel="Hold" loading={state.isPending} onConfirm={(reason) => state.mutate({ state: 'ON_HOLD', reason })} />
      <ConfirmDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} danger requireReason title="Cancel PO?" message="Only possible when nothing has been dispatched." confirmLabel="Cancel PO" loading={state.isPending} onConfirm={(reason) => state.mutate({ state: 'CANCELLED', reason })} />
      <ConfirmDialog open={dialog?.type === 'lineHold'} onClose={() => setDialog(null)} requireReason title="Hold this line?" confirmLabel="Hold line" loading={state.isPending} onConfirm={(reason) => state.mutate({ state: 'ON_HOLD', reason, lineId: dialog.lineId })} />

      <Modal open={!!editLine} onClose={() => setEditLine(null)} size="sm" title="Edit PO line" footer={<Button variant="primary" loading={upLine.isPending} onClick={() => upLine.mutate({ ...editLine, poPrice: editLine.poPrice === '' ? null : editLine.poPrice, committedDate: editLine.committedDate || null, priority: editLine.priority || null })}>Save</Button>}>
        {editLine && <div className="space-y-3">
          <Field label="Order qty" hint="Cannot be less than already dispatched"><Input inputMode="numeric" value={editLine.orderQty} onChange={(e) => setEditLine({ ...editLine, orderQty: e.target.value })} /></Field>
          <Field label="Committed date"><Input type="date" value={editLine.committedDate} onChange={(e) => setEditLine({ ...editLine, committedDate: e.target.value })} /></Field>
          <Field label="PO price (₹/pc)"><Input inputMode="decimal" value={editLine.poPrice} onChange={(e) => setEditLine({ ...editLine, poPrice: e.target.value })} /></Field>
          <Field label="Priority"><Select value={editLine.priority} onChange={(e) => setEditLine({ ...editLine, priority: e.target.value })} placeholder="—" options={['HIGH', 'MEDIUM', 'LOW']} /></Field>
          <Field label="Reason for change"><Input value={editLine.reason || ''} onChange={(e) => setEditLine({ ...editLine, reason: e.target.value })} /></Field>
        </div>}
      </Modal>
      <Modal open={!!addLine} onClose={() => setAddLine(null)} size="lg" title="Add item line" footer={<Button variant="primary" loading={newLine.isPending} disabled={!addLine?.itemId || !addLine?.orderQty} onClick={() => newLine.mutate({ itemId: addLine.itemId, orderQty: addLine.orderQty, poPrice: addLine.poPrice || null, committedDate: addLine.committedDate || null })}>Add line</Button>}>
        {addLine && <ItemLineFields line={addLine} customerId={po.customerId} poDate={po.poDate?.slice(0, 10)} onChange={setAddLine} />}
      </Modal>
      <Modal open={!!adj} onClose={() => setAdj(null)} size="sm" title="Controlled quantity adjustment" subtitle="Use only to correct historical data (e.g. production booked before the ERP). Needs approval by another user." footer={<Button variant="primary" loading={reqAdj.isPending} disabled={!adj?.qty || (adj?.reason || '').length < 5} onClick={() => reqAdj.mutate(adj)}>Request adjustment</Button>}>
        {adj && <div className="space-y-3">
          <Field label="Quantity to adjust"><Select value={adj.field} onChange={(e) => setAdj({ ...adj, field: e.target.value })} options={[{ value: 'PRODUCED', label: 'Produced' }, { value: 'DISPATCHED', label: 'Dispatched' }]} /></Field>
          <Field label="Adjustment (+/−)"><Input inputMode="numeric" value={adj.qty} onChange={(e) => setAdj({ ...adj, qty: e.target.value })} /></Field>
          <Field label="Detailed reason" required><Textarea value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} /></Field>
        </div>}
      </Modal>
    </div>
  );
}
