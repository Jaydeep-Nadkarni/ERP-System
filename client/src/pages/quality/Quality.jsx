import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, ClipboardCheck, Plus, Trash2, Undo2, ListChecks } from 'lucide-react';
import { get, post } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, usePagedList } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, MissingData } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList, Donut } from '../../components/charts/Charts';
import { num, kg, date, todayIso, pct, inr } from '../../utils/format';

export default function Quality() {
  return (
    <>
      <PageHeader title="Quality" subtitle="Inspections, rejections by defect and root cause. Rejected castings are removed from finished-goods stock automatically." icon={ClipboardCheck} />
      <NavTabs items={[{ to: 'inspections', label: 'Inspections', icon: ListChecks }, { to: 'analytics', label: 'Analytics', icon: BarChart3 }]} />
      <Routes>
        <Route index element={<Navigate to="inspections" replace />} />
        <Route path="inspections" element={<Inspections />} />
        <Route path="analytics" element={<QualityDashboard />} />
      </Routes>
    </>
  );
}

function InspectionForm({ open, onClose }) {
  const empty = { inspectionDate: todayIso(), productionEntryId: null, itemId: null, stage: 'FINAL', inspectedQty: '', materialQuality: 'OK', inspectorName: '', remarks: '' };
  const [f, setF] = useState(empty);
  const [rej, setRej] = useState([]);
  const entries = useQuery({ queryKey: ['production', 'entries', 'uninspected'], queryFn: () => get('/production/entries', { pageSize: 200, status: 'APPROVED', recordStatus: 'ACTIVE' }), enabled: open });
  const options = (entries.data?.data || []).filter((e) => e.uninspectedQty > 0).map((e) => ({ value: e.id, label: `${e.entryNo} · ${e.item.name}`, sub: `${date(e.entryDate)} · heat ${e.heat?.heatNo || '—'} · ${num(e.uninspectedQty, 0)} not inspected`, entry: e }));
  const entry = options.find((o) => o.value === f.productionEntryId)?.entry;
  const rejected = rej.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const inspected = Number(f.inspectedQty) || 0;
  const save = useMut((b) => post('/production/inspections', b), { success: (r) => `Inspection ${r.inspectionNo} saved — ${num(r.rejectedQty, 0)} rejected`, invalidate: [['quality'], ['production'], ['po'], ['inventory', 'fg']], onSuccess: () => { setF(empty); setRej([]); onClose(); } });
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Record inspection" subtitle="Accepted = inspected − rejected (calculated). Rejections are recorded per defect."
      footer={<><span className="mr-auto text-xs text-slate-500">Accepted <b className="tabular">{num(Math.max(0, inspected - rejected), 0)}</b> · Rejected <b className="tabular text-rose-600">{num(rejected, 0)}</b>{inspected ? ` (${((rejected / inspected) * 100).toFixed(2)}%)` : ''}</span><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!(f.productionEntryId || f.itemId) || !inspected || rejected > inspected || rej.some((r) => !r.defectId || !r.qty)} onClick={() => save.mutate({ ...f, rejections: rej })}>Save inspection</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date" required><Input type="date" value={f.inspectionDate} max={todayIso()} onChange={(e) => setF({ ...f, inspectionDate: e.target.value })} /></Field>
          <Field label="Stage"><Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })} options={['FINAL', 'FETTLING', 'MACHINING', 'CUSTOMER_RETURN']} /></Field>
          <Field label="Inspector"><Input value={f.inspectorName} onChange={(e) => setF({ ...f, inspectorName: e.target.value })} placeholder="Defaults to you" /></Field>
          <Field label="Production entry" className="sm:col-span-2" hint="Approved entries with castings not yet inspected">
            <SearchSelect options={options} value={f.productionEntryId} onChange={(v) => { const e = options.find((o) => o.value === v)?.entry; setF({ ...f, productionEntryId: v, itemId: null, inspectedQty: e ? String(e.uninspectedQty) : f.inspectedQty }); }} placeholder="Select production entry" />
          </Field>
          {!f.productionEntryId && <Field label="…or item only"><SearchSelect source="items" value={f.itemId} onChange={(v) => setF({ ...f, itemId: v })} /></Field>}
        </div>
        {entry && (
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/40 p-3 sm:grid-cols-6 dark:border-brand-900 dark:bg-brand-950/20">
            <ReadValue label="Item" value={entry.item.name} /><ReadValue label="Customer" value={entry.item.customer?.name} /><ReadValue label="Heat" value={entry.heat?.heatNo} />
            <ReadValue label="Produced" value={num(entry.qty, 0)} mono /><ReadValue label="Unit weight" value={kg(entry.unitWeight, 3)} mono /><ReadValue label="PO" value={entry.poLine?.po.poNumber || '—'} />
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Inspected qty" required><Input inputMode="numeric" value={f.inspectedQty} onChange={(e) => setF({ ...f, inspectedQty: e.target.value })} /></Field>
          <Field label="Material quality"><Select value={f.materialQuality} onChange={(e) => setF({ ...f, materialQuality: e.target.value })} options={['OK', 'DEVIATION', 'NOT_OK']} /></Field>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between"><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Rejections by defect</h4><Button size="xs" icon={Plus} onClick={() => setRej([...rej, { defectId: null, qty: '', reason: '', rootCause: '', correctiveAction: '' }])}>Add defect</Button></div>
          {rej.length === 0 && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">No rejections — all inspected castings accepted.</p>}
          <div className="space-y-2">
            {rej.map((r, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                <Field label="Defect" className="col-span-5"><SearchSelect source="defects" value={r.defectId} onChange={(v) => setRej(rej.map((x, j) => (j === i ? { ...x, defectId: v } : x)))} /></Field>
                <Field label="Qty" className="col-span-2"><Input inputMode="numeric" value={r.qty} onChange={(e) => setRej(rej.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></Field>
                <Field label="Reason" className="col-span-4"><Input value={r.reason} onChange={(e) => setRej(rej.map((x, j) => (j === i ? { ...x, reason: e.target.value } : x)))} /></Field>
                <button type="button" className="col-span-1 self-end pb-2 text-slate-400 hover:text-rose-600" onClick={() => setRej(rej.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                <Field label="Root cause" className="col-span-6"><Input value={r.rootCause} onChange={(e) => setRej(rej.map((x, j) => (j === i ? { ...x, rootCause: e.target.value } : x)))} /></Field>
                <Field label="Corrective action" className="col-span-6"><Input value={r.correctiveAction} onChange={(e) => setRej(rej.map((x, j) => (j === i ? { ...x, correctiveAction: e.target.value } : x)))} /></Field>
              </div>
            ))}
          </div>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function Inspections() {
  const canCreate = useCan('quality.inspection.create');
  const canReverse = useCan('quality.reverse');
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(null);
  const list = usePagedList(['quality', 'inspections'], '/production/inspections', { pageSize: 50 });
  const reverse = useMut(({ id, reason }) => post(`/production/inspections/${id}/reverse`, { reason }), { success: 'Inspection reversed', invalidate: [['quality'], ['production'], ['po']], onSuccess: () => setRev(null) });
  return (
    <Card noPad title="Quality inspections" actions={canCreate && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>Record inspection</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} dense
        rowClassName={(r) => (r.recordStatus === 'REVERSED' ? 'opacity-50 line-through' : '')}
        columns={[
          { key: 'inspectionNo', header: 'Inspection' }, { key: 'inspectionDate', header: 'Date', cell: (r) => date(r.inspectionDate) }, { key: 'item', header: 'Item', accessor: (r) => r.item.name },
          { key: 'customer', header: 'Customer', accessor: (r) => r.item.customer?.name }, { key: 'heat', header: 'Heat', accessor: (r) => r.heat?.heatNo }, { key: 'stage', header: 'Stage' },
          { key: 'inspectedQty', header: 'Inspected', align: 'right', cell: (r) => num(r.inspectedQty, 0) }, { key: 'acceptedQty', header: 'Accepted', align: 'right', cell: (r) => num(r.acceptedQty, 0) },
          { key: 'rejectedQty', header: 'Rejected', align: 'right', cell: (r) => (r.rejectedQty ? <span className="font-semibold text-rose-600">{num(r.rejectedQty, 0)}</span> : '0') },
          { key: 'rejectionPct', header: 'Rej %', align: 'right', cell: (r) => pct(r.rejectionPct, 2) }, { key: 'rejectedWeight', header: 'Rej wt', align: 'right', cell: (r) => kg(r.rejectedWeight, 1) },
          { key: 'defects', header: 'Defects', nowrap: false, accessor: (r) => r.rejections.map((x) => `${x.defect.name} (${num(x.qty, 0)})`).join(', ') },
          { key: 'act', header: '', sortable: false, cell: (r) => r.recordStatus === 'ACTIVE' && canReverse && <Button size="xs" variant="danger-ghost" className="opacity-0 group-hover:opacity-100" icon={Undo2} onClick={() => setRev(r)} /> },
        ]} />
      <InspectionForm open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog open={!!rev} onClose={() => setRev(null)} danger requireReason title={`Reverse ${rev?.inspectionNo}?`} message="Rejected castings are returned to finished-goods stock and PO produced quantity is recalculated." confirmLabel="Reverse" loading={reverse.isPending} onConfirm={(reason) => reverse.mutate({ id: rev.id, reason })} />
    </Card>
  );
}

export function QualityDashboard() {
  const { range, setRange, params } = useDateRange('thisMonth');
  const q = useQuery({ queryKey: ['analytics', 'quality', params], queryFn: () => get('/analytics/quality', params) });
  const d = q.data;
  const k = d?.kpis;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      {d && <MissingData items={d.missing} />}
      <Grid cols={4}>
        <StatCard label="Rejection %" value={k && pct(k.rejectionPct.value, 2)} change={k?.rejectionPct.changePct} goodWhen="down" loading={!k} sub={k && `${num(k.inspections, 0)} inspections`} accent />
        <StatCard label="Rejected quantity" value={k && num(k.rejectedQty.value, 0)} unit="pcs" change={k?.rejectedQty.changePct} goodWhen="down" loading={!k} sub={k && `of ${num(k.inspectedQty.value, 0)} inspected`} />
        <StatCard label="Rejected weight" value={k && num(k.rejectedWeight.value, 0)} unit="kg" change={k?.rejectedWeight.changePct} goodWhen="down" loading={!k} />
        <StatCard label="Rejection cost" value={k?.rejectionCost !== null && k ? inr(k.rejectionCost) : '—'} loading={!k} sub={k?.costPerKg ? `at ₹${k.costPerKg}/kg (setting)` : 'Set a costing rate'} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Rejection % trend">{!d ? <LoadingBlock /> : <TrendChart data={d.trend} granularity={d.granularity} series={[{ key: 'rejectionPct', name: 'Rejection %', type: 'line' }]} unit="%" dp={2} />}</Card>
        <Card title="Defect mix">{!d ? <LoadingBlock /> : <Donut data={d.topDefects.slice(0, 6)} nameKey="defect" valueKey="qty" unit="pcs" dp={0} />}</Card>
        <Card title="Most rejected items" subtitle="pcs">{!d ? <LoadingBlock /> : <BarList data={d.topItems} labelKey="item" valueKey="rejected" unit="pcs" dp={0} />}</Card>
        <Card title="Most common defects" subtitle="pcs">{!d ? <LoadingBlock /> : <BarList data={d.topDefects} labelKey="defect" valueKey="qty" unit="pcs" dp={0} />}</Card>
        <Card title="Root causes" subtitle="pcs">{!d ? <LoadingBlock /> : <BarList data={d.rootCauses} labelKey="rootCause" valueKey="qty" unit="pcs" dp={0} />}</Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card noPad title="Rejection % by item">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.topItems} columns={[{ key: 'item', header: 'Item' }, { key: 'inspected', header: 'Inspected', align: 'right', cell: (r) => num(r.inspected, 0) }, { key: 'rejected', header: 'Rejected', align: 'right', cell: (r) => num(r.rejected, 0) }, { key: 'rejectionPct', header: 'Rej %', align: 'right', cell: (r) => <b className={r.rejectionPct > 5 ? 'text-rose-600' : ''}>{pct(r.rejectionPct, 2)}</b> }, { key: 'rejectedWeight', header: 'Rej wt', align: 'right', cell: (r) => kg(r.rejectedWeight, 1) }]} />}</Card>
        <Card noPad title="Customer-wise quality">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.byCustomer} columns={[{ key: 'customer', header: 'Customer' }, { key: 'inspected', header: 'Inspected', align: 'right', cell: (r) => num(r.inspected, 0) }, { key: 'rejected', header: 'Rejected', align: 'right', cell: (r) => num(r.rejected, 0) }, { key: 'rejectionPct', header: 'Rej %', align: 'right', cell: (r) => pct(r.rejectionPct, 2) }, { key: 'rejectedWeight', header: 'Rej wt', align: 'right', cell: (r) => kg(r.rejectedWeight, 1) }]} />}</Card>
      </div>
      <Card noPad title="Heat-wise rejection">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.byHeat} emptyTitle="No rejections" columns={[{ key: 'heatNo', header: 'Heat' }, { key: 'inspected', header: 'Inspected', align: 'right', cell: (r) => num(r.inspected, 0) }, { key: 'rejected', header: 'Rejected', align: 'right', cell: (r) => num(r.rejected, 0) }, { key: 'rejectionPct', header: 'Rej %', align: 'right', cell: (r) => pct(r.rejectionPct, 2) }]} />}</Card>
    </div>
  );
}
