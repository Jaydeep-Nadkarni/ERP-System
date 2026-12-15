import { lazy, Suspense, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { ArrowLeftRight, BarChart3, Boxes, ClipboardList, FileSpreadsheet, PackageCheck, Plus, Scale, SlidersHorizontal, Warehouse } from 'lucide-react';
import { get, post } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, exportUrl } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge, Progress } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Textarea, Checkbox, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList, Donut } from '../../components/charts/Charts';
import { num, inr, date, compact, todayIso, qty as fq, titleCase } from '../../utils/format';

const ClosingStock = lazy(() => import('./ClosingStock'));

export default function Inventory() {
  return (
    <>
      <PageHeader title="Inventory" subtitle="Book stock is calculated from the transaction ledger: opening + inward − consumption ± approved adjustments" icon={Boxes} />
      <NavTabs items={[
        { to: '/inventory', label: 'Stock', icon: Boxes, end: true }, { to: 'statement', label: 'Stock statement', icon: FileSpreadsheet },
        { to: 'verification', label: 'Physical verification', icon: Scale }, { to: 'adjustments', label: 'Adjustments', icon: SlidersHorizontal },
        { to: 'transfers', label: 'Transfers', icon: ArrowLeftRight }, { to: 'finished-goods', label: 'Finished goods', icon: PackageCheck }, { to: 'closing-stock', label: 'Closing stock', icon: ClipboardList },
        { to: 'analytics', label: 'Analytics', icon: BarChart3 },
      ]} />
      <Routes>
        <Route index element={<StockList />} />
        <Route path="statement" element={<Statement />} />
        <Route path="materials/:id" element={<MaterialDetail />} />
        <Route path="verification/*" element={<Verifications />} />
        <Route path="adjustments" element={<Adjustments />} />
        <Route path="transfers" element={<Transfers />} />
        <Route path="finished-goods" element={<FinishedGoods />} />
        <Route path="closing-stock/*" element={<Suspense fallback={<LoadingBlock />}><ClosingStock /></Suspense>} />
        <Route path="analytics" element={<InventoryDashboard />} />
        <Route path="*" element={<Navigate to="/inventory" replace />} />
      </Routes>
    </>
  );
}

const STATUS_FILTERS = [{ value: '', label: 'All' }, { value: 'OUT_OF_STOCK,LOW', label: 'Low / out' }, { value: 'MODERATE', label: 'Moderate' }, { value: 'OK', label: 'OK' }];

export function StockColumns() {
  return [
    { key: 'name', header: 'Material', cell: (r) => <Link to={`/inventory/materials/${r.id}`} className="font-medium text-slate-900 hover:underline dark:text-white" onClick={(e) => e.stopPropagation()}>{r.name}</Link> },
    { key: 'category', header: 'Category', cell: (r) => titleCase(r.category) },
    { key: 'bookQty', header: 'Book stock', align: 'right', cell: (r) => <span className={r.bookQty < 0 ? 'font-semibold text-rose-600' : 'font-semibold'}>{num(r.bookQty, 2)}</span> },
    { key: 'uom', header: 'Unit' },
    { key: 'minStock', header: 'Min stock', align: 'right', cell: (r) => num(r.minStock, 0) },
    { key: 'level', header: 'Level', sortable: false, cell: (r) => (r.minStock ? <div className="w-28"><Progress value={Math.max(0, r.bookQty)} max={r.moderateLevel * 1.4} tone={r.status === 'OK' ? 'success' : r.status === 'MODERATE' ? 'warning' : 'danger'} /></div> : null) },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'deficit', header: 'Deficit', align: 'right', cell: (r) => (r.deficit ? <span className="text-rose-600">{num(r.deficit, 1)}</span> : '—') },
    { key: 'suggestedReorder', header: 'Suggested reorder', align: 'right', cell: (r) => num(r.suggestedReorder, 0) },
    { key: 'valuationRate', header: 'Rate (₹)', align: 'right', cell: (r) => num(r.valuationRate, 2) },
    { key: 'value', header: 'Value (₹)', align: 'right', cell: (r) => (r.value === null ? <span className="text-slate-400" title="No recorded purchase price">unvalued</span> : num(r.value, 0)), footer: (rows) => inr(rows.reduce((a, r) => a + (r.value || 0), 0)) },
    { key: 'coverageDays', header: 'Coverage', align: 'right', cell: (r) => (r.coverageDays === null ? '—' : `${num(r.coverageDays, 0)} d`) },
    { key: 'movement', header: 'Movement', cell: (r) => <StatusBadge status={r.movement} /> },
    { key: 'lastInwardDate', header: 'Last inward', cell: (r) => date(r.lastInwardDate), hidden: true },
  ];
}

function StockList() {
  const [status, setStatus] = useState('');
  const [asOf, setAsOf] = useState('');
  const navigate = useNavigate();
  const params = { status: status || undefined, asOf: asOf || undefined };
  const q = useQuery({ queryKey: ['inventory', 'stock', params], queryFn: () => get('/inventory/stock', params) });
  const rows = q.data?.rows || [];
  return (
    <div className="space-y-4">
      <Grid cols={4}>
        <StatCard label="Materials tracked" value={rows.length} icon={Boxes} loading={q.isLoading} />
        <StatCard label="Low / out of stock" value={rows.filter((r) => ['LOW', 'OUT_OF_STOCK'].includes(r.status)).length} tone="danger" loading={q.isLoading} onClick={() => setStatus('OUT_OF_STOCK,LOW')} />
        <StatCard label="Moderate" value={rows.filter((r) => r.status === 'MODERATE').length} tone="warning" loading={q.isLoading} onClick={() => setStatus('MODERATE')} />
        <StatCard label="Stock value" value={compact(rows.reduce((a, r) => a + (r.value || 0), 0), '₹')} sub={q.data && `${q.data.valuationMethod === 'LATEST' ? 'Latest' : 'Weighted-average'} purchase rate`} loading={q.isLoading} />
      </Grid>
      <div className="card overflow-hidden">
        <DataTable columns={StockColumns()} data={rows} loading={q.isLoading} error={q.error} onRetry={q.refetch} pageSize={50} footer
          onRowClick={(r) => navigate(`/inventory/materials/${r.id}`)}
          rowClassName={(r) => (r.status === 'OUT_OF_STOCK' || r.bookQty < 0 ? 'bg-rose-50/40 dark:bg-rose-950/10' : '')}
          toolbar={<><Segmented value={status} onChange={setStatus} options={STATUS_FILTERS} /><span className="text-xs text-slate-500">As of</span><input type="date" className="input h-8 w-36 text-[13px]" value={asOf} max={todayIso()} onChange={(e) => setAsOf(e.target.value)} /></>}
          onExport={(f) => exportUrl('/inventory/stock', params, f)} />
      </div>
      <p className="text-xs text-slate-500">Status rule: <b>Low</b> when book stock &lt; minimum; <b>Moderate</b> when below minimum × moderate factor (default 1.5); <b>Out of stock</b> at or below zero. Coverage uses the last {q.data?.windowDays || 30} days of consumption.</p>
    </div>
  );
}

function Statement() {
  const [from, setFrom] = useState(dayjs().startOf('month').format('YYYY-MM-DD'));
  const [to, setTo] = useState(todayIso());
  const q = useQuery({ queryKey: ['inventory', 'statement', from, to], queryFn: () => get('/inventory/statement', { from, to }), enabled: !!from && !!to });
  return (
    <Card noPad title="Stock statement" subtitle="Equivalent of the RM STOCK sheet — opening book stock + inward − used ± adjustments = closing" actions={<div className="flex items-center gap-2"><input type="date" className="input h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} /><span className="text-xs text-slate-400">to</span><input type="date" className="input h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} /></div>}>
      <DataTable data={q.data?.rows || []} loading={q.isLoading} error={q.error} pageSize={100} footer onExport={(f) => exportUrl('/inventory/statement', { from, to }, f)}
        columns={[
          { key: 'name', header: 'MATERIAL', cell: (r) => <Link to={`/inventory/materials/${r.id}`} className="font-medium hover:underline">{r.name}</Link> },
          { key: 'uom', header: 'Unit' },
          { key: 'opening', header: `OPENING (${from})`, align: 'right', cell: (r) => num(r.opening, 2) },
          { key: 'inward', header: 'INWARD', align: 'right', cell: (r) => num(r.inward, 2) },
          { key: 'used', header: 'USED', align: 'right', cell: (r) => num(r.used, 2) },
          { key: 'adjustments', header: 'ADJ. / REV.', align: 'right', cell: (r) => num(r.adjustments, 2) },
          { key: 'closing', header: 'STOCK', align: 'right', cell: (r) => <b className={r.closing < 0 ? 'text-rose-600' : ''}>{num(r.closing, 2)}</b> },
          { key: 'minStock', header: 'MINIMUM STOCK', align: 'right', cell: (r) => num(r.minStock, 0) },
          { key: 'status', header: 'STATUS', cell: (r) => <StatusBadge status={r.status} /> },
        ]} />
    </Card>
  );
}

function MaterialDetail() {
  const { id } = useParams();
  const { range, setRange } = useDateRange('last30');
  const ctx = useQuery({ queryKey: ['inventory', 'ctx', id], queryFn: () => get(`/inventory/materials/${id}/context`) });
  const lp = range.preset === 'custom' ? { from: range.from, to: range.to } : { from: dayjs().subtract({ today: 0, yesterday: 1, thisWeek: 7, thisMonth: dayjs().date() - 1, prevMonth: 62, last30: 29, thisQuarter: 92, thisYear: 365 }[range.preset] ?? 29, 'day').format('YYYY-MM-DD') };
  const ledger = useQuery({ queryKey: ['inventory', 'ledger', id, lp], queryFn: () => get(`/inventory/ledger/${id}`, lp) });
  const canPrices = useCan('prices.view');
  const m = ctx.data;
  return (
    <div className="space-y-4">
      <Link to="/inventory" className="text-xs text-brand-700 hover:underline dark:text-brand-300">← All stock</Link>
      {ctx.isError ? <ErrorState error={ctx.error} /> : !m ? <LoadingBlock rows={3} /> : (
        <div className="card grid grid-cols-2 gap-4 p-4 md:grid-cols-4 xl:grid-cols-8">
          <div className="col-span-2"><div className="text-lg font-semibold">{m.name}</div><div className="text-xs text-slate-500">{m.code} · {titleCase(m.category)}</div><div className="mt-2"><StatusBadge status={m.status} /></div></div>
          <ReadValue label="Book stock" value={fq(m.bookQty, m.uom, 2)} mono />
          <ReadValue label="Minimum stock" value={fq(m.minStock, m.uom, 0)} mono />
          <ReadValue label="Reorder target" value={fq(m.reorderTarget, m.uom, 0)} mono />
          <ReadValue label="Last rate" value={m.lastRate ? `${inr(m.lastRate, 2)} / ${m.uom}` : '—'} mono />
          <ReadValue label="Weighted avg rate" value={m.avgRate ? inr(m.avgRate, 2) : '—'} mono />
          <ReadValue label="Last vendor" value={m.lastVendor?.name} />
        </div>
      )}
      <Card noPad title="Stock ledger" subtitle={ledger.data ? `Opening ${num(ledger.data.opening, 2)} → closing ${num(ledger.data.closing, 2)} ${m?.uom || ''}` : ''} actions={<>{canPrices && <Link to={`/purchase/prices?material=${id}`}><Button size="sm" variant="ghost">Price history</Button></Link>}<DateRangePicker range={range} onChange={setRange} /></>}>
        <DataTable data={ledger.data?.rows || []} loading={ledger.isLoading} error={ledger.error} pageSize={50} dense onExport={(f) => exportUrl(`/inventory/ledger/${id}`, lp, f)}
          columns={[
            { key: 'txnDate', header: 'Date', cell: (r) => date(r.txnDate) }, { key: 'type', header: 'Type', cell: (r) => <StatusBadge status={r.type === 'INWARD' || r.type === 'OPENING' ? 'RECEIVED' : r.type === 'CONSUMPTION' ? 'DISPATCHED' : r.type === 'REVERSAL' ? 'REVERSED' : 'PENDING'} /> },
            { key: 'typeLabel', header: 'Movement', accessor: (r) => titleCase(r.type) },
            { key: 'qty', header: 'Qty', align: 'right', cell: (r) => <span className={r.qty < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}>{r.qty > 0 ? '+' : ''}{num(r.qty, 3)}</span> },
            { key: 'balance', header: 'Balance', align: 'right', cell: (r) => <b>{num(r.balance, 3)}</b> },
            { key: 'unitRate', header: 'Rate', align: 'right', cell: (r) => num(r.unitRate, 2) },
            { key: 'heatNo', header: 'Heat' }, { key: 'location', header: 'Location' }, { key: 'refType', header: 'Source' }, { key: 'remarks', header: 'Remarks', nowrap: false },
          ]} />
      </Card>
    </div>
  );
}

// ───────────── Physical verification (BR-22) ─────────────
function Verifications() {
  const canCreate = useCan('inventory.verify.create');
  const canApprove = useCan('inventory.verify.approve');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);
  const list = useQuery({ queryKey: ['inventory', 'verifications'], queryFn: () => get('/inventory/verifications') });
  return (
    <div className="space-y-4">
      <Card noPad title="Stock verifications" subtitle="Physical count is compared with the calculated book stock; approval can post the variance as an adjustment" actions={canCreate && <Button variant="primary" size="sm" icon={Plus} onClick={() => setCreating(true)}>New physical count</Button>}>
        <DataTable data={list.data || []} loading={list.isLoading} error={list.error} searchable={false} onRowClick={(r) => setOpenId(r.id)}
          columns={[{ key: 'verificationNo', header: 'No.' }, { key: 'verificationDate', header: 'Count date', cell: (r) => date(r.verificationDate) }, { key: 'lines', header: 'Materials', align: 'right', accessor: (r) => r._count.lines }, { key: 'postAdjustments', header: 'Post variance', cell: (r) => (r.postAdjustments ? 'Yes' : 'No') }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }, { key: 'remarks', header: 'Remarks' }]} />
      </Card>
      <VerificationForm open={creating} onClose={() => setCreating(false)} />
      <VerificationDetail id={openId} onClose={() => setOpenId(null)} canApprove={canApprove} />
    </div>
  );
}

function VerificationForm({ open, onClose }) {
  const stock = useQuery({ queryKey: ['inventory', 'stock', {}], queryFn: () => get('/inventory/stock'), enabled: open });
  const [counts, setCounts] = useState({});
  const [d, setD] = useState(todayIso());
  const [remarks, setRemarks] = useState('');
  const [postAdj, setPostAdj] = useState(true);
  const save = useMut((body) => post('/inventory/verifications', body), { success: 'Physical count saved — awaiting approval', invalidate: [['inventory']], onSuccess: () => { setCounts({}); onClose(); } });
  const lines = Object.entries(counts).filter(([, v]) => v !== '' && v !== undefined).map(([materialId, physicalQty]) => ({ materialId: Number(materialId), physicalQty }));
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Physical stock count" subtitle="Enter only the materials you counted. Book stock shown is as of now; the server recalculates it for the count date."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!lines.length} loading={save.isPending} onClick={() => save.mutate({ verificationDate: d, remarks, postAdjustments: postAdj, lines })}>Save count ({lines.length})</Button></>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="Count date" required><Input type="date" value={d} max={todayIso()} onChange={(e) => setD(e.target.value)} /></Field>
        <Field label="Remarks" className="sm:col-span-2"><Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Month-end count" /></Field>
        <Checkbox className="sm:col-span-3" label="On approval, post the variance as a stock adjustment" checked={postAdj} onChange={(e) => setPostAdj(e.target.checked)} />
      </div>
      {stock.isLoading ? <LoadingBlock /> : (
        <table className="w-full text-[13px]">
          <thead><tr className="table-head"><th className="px-2 py-2">Material</th><th className="px-2 text-right">Book stock</th><th className="w-40 px-2 text-right">Physical count</th><th className="px-2 text-right">Variance</th></tr></thead>
          <tbody>
            {(stock.data?.rows || []).map((m) => {
              const v = counts[m.id];
              const variance = v !== undefined && v !== '' ? Number(v) - m.bookQty : null;
              return (
                <tr key={m.id} className="border-b border-slate-100 dark:border-slate-800">
                  <td className="px-2 py-1.5">{m.name} <span className="text-xs text-slate-400">{m.uom}</span></td>
                  <td className="tabular px-2 text-right">{num(m.bookQty, 2)}</td>
                  <td className="px-2 py-1"><input className="input h-8 text-right" inputMode="decimal" value={v ?? ''} onChange={(e) => setCounts({ ...counts, [m.id]: e.target.value })} /></td>
                  <td className={`tabular px-2 text-right ${variance === null ? 'text-slate-300' : variance < 0 ? 'text-rose-600' : variance > 0 ? 'text-emerald-600' : ''}`}>{variance === null ? '—' : `${variance > 0 ? '+' : ''}${num(variance, 2)}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

function VerificationDetail({ id, onClose, canApprove }) {
  const q = useQuery({ queryKey: ['inventory', 'verification', id], queryFn: () => get(`/inventory/verifications/${id}`), enabled: !!id });
  const [confirm, setConfirm] = useState(null);
  const decide = useMut(({ approve, note }) => post(`/inventory/verifications/${id}/decision`, { approve, note }), { success: (_, v) => (v.approve ? 'Approved — variances posted to the ledger' : 'Rejected'), invalidate: [['inventory']], onSuccess: () => { setConfirm(null); onClose(); } });
  const v = q.data;
  return (
    <Modal open={!!id} onClose={onClose} size="lg" title={v ? `Verification ${v.verificationNo}` : 'Verification'} subtitle={v && `${date(v.verificationDate)} · ${v.status}`}
      footer={v?.status === 'PENDING' && canApprove && <><Button variant="danger-ghost" onClick={() => setConfirm('reject')}>Reject</Button><Button variant="primary" onClick={() => setConfirm('approve')}>Approve{v.postAdjustments ? ' & post variance' : ''}</Button></>}>
      {!v ? <LoadingBlock /> : (
        <DataTable searchable={false} data={v.lines} columns={[
          { key: 'material', header: 'Material', accessor: (r) => r.material.name }, { key: 'bookQty', header: 'Book (calculated)', align: 'right', cell: (r) => num(r.bookQty, 3) },
          { key: 'physicalQty', header: 'Physical count', align: 'right', cell: (r) => num(r.physicalQty, 3) },
          { key: 'variance', header: 'Variance', align: 'right', cell: (r) => <b className={r.variance < 0 ? 'text-rose-600' : r.variance > 0 ? 'text-emerald-600' : ''}>{num(r.variance, 3)}</b> },
          { key: 'pct', header: 'Variance %', align: 'right', accessor: (r) => (Number(r.bookQty) ? ((r.variance / Math.abs(r.bookQty)) * 100).toFixed(2) + '%' : '—') },
        ]} />
      )}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} danger={confirm === 'reject'} requireReason={confirm === 'reject'} title={confirm === 'approve' ? 'Approve stock verification?' : 'Reject verification?'}
        message={confirm === 'approve' && v?.postAdjustments ? 'Each non-zero variance will be posted as an ADJUSTMENT dated on the count date, making book stock equal to the physical count.' : undefined}
        confirmLabel={confirm === 'approve' ? 'Approve' : 'Reject'} loading={decide.isPending} onConfirm={(note) => decide.mutate({ approve: confirm === 'approve', note })} />
    </Modal>
  );
}

function Adjustments() {
  const canCreate = useCan('inventory.adjust.create');
  const canApprove = useCan('inventory.adjust.approve');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ adjustmentDate: todayIso(), materialId: null, qty: '', reason: '' });
  const [decision, setDecision] = useState(null);
  const q = useQuery({ queryKey: ['inventory', 'adjustments'], queryFn: () => get('/inventory/adjustments') });
  const create = useMut((b) => post('/inventory/adjustments', b), { success: 'Adjustment requested — a different user must approve it', invalidate: [['inventory']], onSuccess: () => { setOpen(false); setForm({ adjustmentDate: todayIso(), materialId: null, qty: '', reason: '' }); } });
  const decide = useMut(({ id, approve, note }) => post(`/inventory/adjustments/${id}/decision`, { approve, note }), { success: 'Decision recorded', invalidate: [['inventory']], onSuccess: () => setDecision(null) });
  return (
    <Card noPad title="Stock adjustments" subtitle="Controlled corrections. Only approved adjustments change book stock." actions={canCreate && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen(true)}>Request adjustment</Button>}>
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} columns={[
        { key: 'adjustmentDate', header: 'Date', cell: (r) => date(r.adjustmentDate) }, { key: 'material', header: 'Material', accessor: (r) => r.material.name },
        { key: 'qty', header: 'Qty (±)', align: 'right', cell: (r) => <span className={r.qty < 0 ? 'text-rose-600' : 'text-emerald-600'}>{r.qty > 0 ? '+' : ''}{num(r.qty, 3)} {r.material.uom.code}</span> },
        { key: 'reason', header: 'Reason', nowrap: false }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        { key: 'actions', header: '', sortable: false, cell: (r) => (r.status === 'PENDING' && canApprove ? <div className="flex justify-end gap-1"><Button size="xs" variant="ghost" onClick={() => setDecision({ id: r.id, approve: false })}>Reject</Button><Button size="xs" variant="primary" onClick={() => setDecision({ id: r.id, approve: true })}>Approve</Button></div> : null) },
      ]} />
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Request stock adjustment" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!form.materialId || !form.qty || form.reason.length < 3} onClick={() => create.mutate(form)}>Submit for approval</Button></>}>
        <div className="space-y-3">
          <Field label="Material" required><SearchSelect source="materials" value={form.materialId} onChange={(v) => setForm({ ...form, materialId: v })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" required><Input type="date" value={form.adjustmentDate} max={todayIso()} onChange={(e) => setForm({ ...form, adjustmentDate: e.target.value })} /></Field>
            <Field label="Quantity (+ add / − remove)" required><Input inputMode="decimal" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} placeholder="-25" /></Field>
          </div>
          <Field label="Reason" required><Textarea value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
        </div>
      </Modal>
      <ConfirmDialog open={!!decision} onClose={() => setDecision(null)} danger={decision && !decision.approve} requireReason={decision && !decision.approve} title={decision?.approve ? 'Approve adjustment?' : 'Reject adjustment?'} confirmLabel={decision?.approve ? 'Approve' : 'Reject'} loading={decide.isPending} onConfirm={(note) => decide.mutate({ ...decision, note })} />
    </Card>
  );
}

function Transfers() {
  const canCreate = useCan('inventory.transfer.create');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ transferDate: todayIso(), materialId: null, fromLocationId: null, toLocationId: null, qty: '', remarks: '' });
  const q = useQuery({ queryKey: ['inventory', 'transfers'], queryFn: () => get('/inventory/transfers') });
  const byLoc = useQuery({ queryKey: ['inventory', 'locations'], queryFn: () => get('/inventory/locations/stock') });
  const create = useMut((b) => post('/inventory/transfers', b), { success: 'Transfer recorded', invalidate: [['inventory']], onSuccess: () => setOpen(false) });
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card noPad className="xl:col-span-2" title="Stock transfers" actions={canCreate && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen(true)}>New transfer</Button>}>
        <DataTable data={q.data || []} loading={q.isLoading} error={q.error} columns={[
          { key: 'transferDate', header: 'Date', cell: (r) => date(r.transferDate) }, { key: 'material', header: 'Material', accessor: (r) => r.material.name },
          { key: 'from', header: 'From', accessor: (r) => r.fromLocation.name }, { key: 'to', header: 'To', accessor: (r) => r.toLocation.name },
          { key: 'qty', header: 'Qty', align: 'right', cell: (r) => `${num(r.qty, 3)} ${r.material.uom.code}` }, { key: 'remarks', header: 'Remarks' },
        ]} />
      </Card>
      <Card noPad title="Stock by location"><DataTable searchable={false} dense data={byLoc.data || []} loading={byLoc.isLoading} columns={[{ key: 'location', header: 'Location' }, { key: 'material', header: 'Material' }, { key: 'qty', header: 'Qty', align: 'right', cell: (r) => `${num(r.qty, 2)} ${r.uom}` }]} /></Card>
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Transfer stock between locations" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={create.isPending} disabled={!f.materialId || !f.fromLocationId || !f.toLocationId || !f.qty} onClick={() => create.mutate(f)}>Transfer</Button></>}>
        <div className="space-y-3">
          <Field label="Material" required><SearchSelect source="materials" value={f.materialId} onChange={(v) => setF({ ...f, materialId: v })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" required><SearchSelect source="stock-locations" value={f.fromLocationId} onChange={(v) => setF({ ...f, fromLocationId: v })} /></Field>
            <Field label="To" required><SearchSelect source="stock-locations" value={f.toLocationId} onChange={(v) => setF({ ...f, toLocationId: v })} /></Field>
            <Field label="Date" required><Input type="date" value={f.transferDate} onChange={(e) => setF({ ...f, transferDate: e.target.value })} /></Field>
            <Field label="Quantity" required><Input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          </div>
          <Field label="Remarks"><Input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

function FinishedGoods() {
  const q = useQuery({ queryKey: ['inventory', 'fg'], queryFn: () => get('/inventory/finished-goods') });
  return (
    <Card noPad title="Finished-goods stock" subtitle="Good castings available = produced − rejected − dispatched (FG ledger). Allocated FIFO to the oldest open PO.">
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} pageSize={50} footer onExport={(f) => exportUrl('/inventory/finished-goods', {}, f)} columns={[
        { key: 'name', header: 'Item' }, { key: 'customer', header: 'Customer' }, { key: 'moulding_type', header: 'HM/MM', cell: (r) => <StatusBadge status={r.moulding_type} /> },
        { key: 'produced', header: 'Produced', align: 'right', cell: (r) => num(r.produced, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.produced, 0), 0) },
        { key: 'rejected', header: 'Rejected', align: 'right', cell: (r) => num(r.rejected, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.rejected, 0), 0) },
        { key: 'dispatched', header: 'Dispatched', align: 'right', cell: (r) => num(r.dispatched, 0), footer: (rows) => num(rows.reduce((a, r) => a + r.dispatched, 0), 0) },
        { key: 'qty', header: 'In stock (pcs)', align: 'right', cell: (r) => <b className={r.qty < 0 ? 'text-rose-600' : ''}>{num(r.qty, 0)}</b>, footer: (rows) => num(rows.reduce((a, r) => a + r.qty, 0), 0) },
        { key: 'weight', header: 'Weight (kg)', align: 'right', cell: (r) => num(r.weight, 1), footer: (rows) => num(rows.reduce((a, r) => a + r.weight, 0), 0) },
      ]} />
    </Card>
  );
}

export function InventoryDashboard() {
  const { range, setRange, params } = useDateRange('last30');
  const q = useQuery({ queryKey: ['analytics', 'inventory', params], queryFn: () => get('/analytics/inventory', params) });
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      <Grid cols={4}>
        <StatCard label="Stock valuation" value={d && compact(d.kpis.totalValue, '₹')} loading={!d} sub={d && `${d.kpis.unvalued} unvalued · ${d.valuationMethod === 'LATEST' ? 'latest rate' : 'weighted avg'}`} icon={Warehouse} />
        <StatCard label="Replacement cost" value={d && compact(d.kpis.replacementCost, '₹')} loading={!d} sub="at latest recorded rate" />
        <StatCard label="Low / out of stock" value={d && `${d.kpis.low + d.kpis.outOfStock}`} loading={!d} tone={d?.kpis.outOfStock ? 'danger' : undefined} sub={d && `${d.kpis.moderate} moderate`} />
        <StatCard label="Slow-moving" value={d?.kpis.slowMoving} loading={!d} sub={d && `${d.kpis.fastMoving} fast-moving`} icon={ClipboardList} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Inward vs consumption" subtitle="All units summed per period (mostly kg)">{!d ? <LoadingBlock /> : <TrendChart data={d.movement} granularity={d.granularity} series={[{ key: 'inward', name: 'Inward', type: 'bar' }, { key: 'consumption', name: 'Consumption', type: 'bar' }]} dp={0} />}</Card>
        <Card title="Stock aging" subtitle="FIFO assumption">{!d ? <LoadingBlock /> : <Donut data={d.aging.buckets} nameKey="bucket" valueKey="qty" />}</Card>
        <Card title="Top consumption" subtitle={d?.range.label}>{!d ? <LoadingBlock /> : <BarList data={d.topConsumption} labelKey="material" valueKey="qty" dp={0} />}</Card>
        <Card title="Valuation trend" subtitle="Daily snapshots">{!d ? <LoadingBlock /> : d.valueTrend.length < 2 ? <EmptyState title="Builds up from daily snapshots" className="py-8" /> : <TrendChart data={d.valueTrend} series={[{ key: 'value', name: 'Value (₹)', type: 'area' }]} unit="₹" dp={0} />}</Card>
        <Card noPad title="Reorder requirements">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.reorder} columns={[{ key: 'name', header: 'Material' }, { key: 'bookQty', header: 'Stock', align: 'right', cell: (r) => num(r.bookQty, 1) }, { key: 'requirement', header: 'Need', align: 'right', cell: (r) => `${num(r.requirement, 0)} ${r.uom}` }, { key: 'status', header: '', cell: (r) => <StatusBadge status={r.status} /> }]} emptyTitle="Nothing to reorder" />}</Card>
      </div>
      <Card noPad title="Verification variances" subtitle="Physical count − book stock">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.variance} emptyTitle="No verifications in this period" columns={[{ key: 'verification_no', header: 'Count' }, { key: 'verification_date', header: 'Date', cell: (r) => date(r.verification_date) }, { key: 'name', header: 'Material' }, { key: 'bookQty', header: 'Book', align: 'right', cell: (r) => num(r.bookQty, 2) }, { key: 'physicalQty', header: 'Physical', align: 'right', cell: (r) => num(r.physicalQty, 2) }, { key: 'variance', header: 'Variance', align: 'right', cell: (r) => <b className={r.variance < 0 ? 'text-rose-600' : ''}>{num(r.variance, 2)}</b> }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]} />}</Card>
      {d?.notes && <ul className="list-disc pl-5 text-xs text-slate-500">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </div>
  );
}
