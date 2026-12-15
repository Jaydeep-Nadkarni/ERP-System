import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BarChart3, ClipboardCheck, Filter, ListChecks, Plus, Trash2, X } from 'lucide-react';
import { get, post, del } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, usePagedList } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, MissingData } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList, Donut } from '../../components/charts/Charts';
import { num, kg, date, todayIso, pct, inr } from '../../utils/format';

/** Inspection stages — in-house stages reduce finished-goods stock; customer end / vendor are castings already dispatched. */
export const STAGES = [
  { value: 'PRODUCTION', label: 'Production (in-house)' },
  { value: 'FETTLING', label: 'Fettling (in-house)' },
  { value: 'MACHINING', label: 'Machining (in-house)' },
  { value: 'FINAL', label: 'Final inspection (in-house)' },
  { value: 'CUSTOMER_END', label: 'Customer end (rejected by customer)' },
  { value: 'VENDOR', label: 'Vendor (rejected at vendor)' },
];
const STAGE_LABEL = { ...Object.fromEntries(STAGES.map((s) => [s.value, s.label.replace(/ \(.*\)$/, '')])), IN_HOUSE_UNLINKED: 'In-house (no production link)', FINAL: 'Final inspection' };
const OUTSIDE = ['CUSTOMER_END', 'VENDOR'];
const stageTone = (s) => (s === 'CUSTOMER_END' ? 'danger' : s === 'VENDOR' ? 'violet' : 'info');

export default function Quality() {
  return (
    <>
      <PageHeader title="Quality" subtitle="Inspections and rejections with root cause and corrective action. In-house rejections are removed from finished-goods stock automatically." icon={ClipboardCheck} />
      <NavTabs items={[{ to: 'inspections', label: 'Inspections', icon: ListChecks }, { to: 'analytics', label: 'Analytics', icon: BarChart3 }]} />
      <Routes>
        <Route index element={<Navigate to="inspections" replace />} />
        <Route path="inspections" element={<Inspections />} />
        <Route path="analytics" element={<QualityDashboard />} />
      </Routes>
    </>
  );
}

/* ───────────────────────── entry form ───────────────────────── */
const blankRej = () => ({ defectId: null, qty: '', reason: '', rootCause: '', correctiveAction: '' });

function InspectionForm({ open, onClose }) {
  const empty = { inspectionDate: todayIso(), itemId: null, heatNo: '', stage: 'FINAL', inspectedQty: '', materialQuality: 'OK', inspectorName: '', remarks: '' };
  const [f, setF] = useState(empty);
  const [rej, setRej] = useState([]);
  const [tried, setTried] = useState(false);
  const outside = OUTSIDE.includes(f.stage);
  // Production of the selected item: heats to pick from; the server links the inspection to that production automatically
  const prodQ = useQuery({ queryKey: ['production', 'entries', 'for-item', f.itemId], queryFn: () => get('/production/entries', { itemId: f.itemId, status: 'APPROVED', pageSize: 200 }), enabled: open && !!f.itemId });
  const heats = Object.values((prodQ.data?.data || []).filter((e) => e.heat?.heatNo).reduce((acc, e) => {
    const k = e.heat.heatNo;
    acc[k] = acc[k] || { heatNo: k, date: e.entryDate, produced: 0, open: 0, unitWeight: e.unitWeight };
    acc[k].produced += Number(e.qty); acc[k].open += Number(e.uninspectedQty);
    return acc;
  }, {}));
  const match = heats.find((h) => h.heatNo === f.heatNo.trim().toUpperCase());
  const itemQ = useQuery({ queryKey: ['lookup', 'item', f.itemId], queryFn: () => get(`/lookups/items/${f.itemId}`), enabled: !!f.itemId });
  const item = itemQ.data;
  const uw = Number(match?.unitWeight ?? item?.unitWeight) || 0;
  const heat = f.heatNo;
  const rejected = rej.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const inspected = Number(f.inspectedQty) || 0;
  const rcaMissing = (r) => !r.rootCause.trim() || !r.correctiveAction.trim();
  const invalid = !f.itemId || !inspected || rejected > inspected || rej.some((r) => !r.defectId || !r.qty || rcaMissing(r)) || (outside && !rej.length);
  const reset = () => { setF(empty); setRej([]); setTried(false); };
  const save = useMut((b) => post('/production/inspections', b), {
    success: (r) => `Inspection ${r.inspectionNo} saved — ${num(r.rejectedQty, 0)} rejected`, invalidate: [['quality'], ['production'], ['po'], ['inventory', 'fg'], ['analytics']],
    onSuccess: () => { reset(); onClose(); },
  });
  const submit = () => {
    setTried(true);
    if (invalid) return;
    save.mutate({
      inspectionDate: f.inspectionDate, stage: f.stage, itemId: f.itemId, heatNo: f.heatNo.trim() || null,
      inspectedQty: f.inspectedQty, materialQuality: f.materialQuality, inspectorName: f.inspectorName, remarks: f.remarks, rejections: rej,
    });
  };
  const setStage = (stage) => {
    const out = OUTSIDE.includes(stage);
    setF({ ...f, stage });
    if (out && !rej.length) setRej([blankRej()]);
  };
  const setR = (i, patch) => setRej(rej.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <Modal open={open} onClose={onClose} size="xl" title="Record inspection"
      subtitle={outside ? 'Castings rejected after dispatch. Enter the item, heat number and the rejected quantity per defect.' : 'Accepted = inspected − rejected. Every rejection needs a root cause and a corrective action.'}
      footer={<>
        <span className="mr-auto text-xs text-slate-500">Accepted <b className="tabular">{num(Math.max(0, inspected - rejected), 0)}</b> · Rejected <b className="tabular text-rose-600">{num(rejected, 0)}</b>
          {inspected ? ` (${((rejected / inspected) * 100).toFixed(2)}%)` : ''} · Rejected weight <b className="tabular">{kg(rejected * uw, 2)}</b></span>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={save.isPending} onClick={submit}>Save inspection</Button>
      </>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Date" required><Input type="date" value={f.inspectionDate} max={todayIso()} onChange={(e) => setF({ ...f, inspectionDate: e.target.value })} /></Field>
          <Field label="Stage" required className="sm:col-span-2"><Select value={f.stage} onChange={(e) => setStage(e.target.value)} options={STAGES} /></Field>
          <Field label="Inspector"><Input value={f.inspectorName} onChange={(e) => setF({ ...f, inspectorName: e.target.value })} placeholder="Defaults to you" /></Field>
          <Field label="Item" required className="sm:col-span-2" error={tried && !f.itemId ? 'Select the item' : undefined}>
            <SearchSelect source="items" value={f.itemId} invalid={tried && !f.itemId} onChange={(v) => setF({ ...f, itemId: v, heatNo: '' })} />
          </Field>
          <Field label="Heat number" className="sm:col-span-2" hint={match ? `Produced ${num(match.produced, 0)} on ${date(match.date)} · ${num(match.open, 0)} not inspected yet` : f.itemId && !outside ? `${heats.filter((h) => h.open > 0).length} heat(s) of this item awaiting inspection` : 'As stamped on the casting'}>
            <Input value={f.heatNo} list="qc-heats" placeholder="e.g. 24L26-01" onChange={(e) => {
              const v = e.target.value.toUpperCase();
              const m = heats.find((h) => h.heatNo === v);
              setF({ ...f, heatNo: v, inspectedQty: m && !outside && !f.inspectedQty ? String(m.open) : f.inspectedQty });
            }} />
            <datalist id="qc-heats">{heats.filter((h) => outside || h.open > 0).map((h) => <option key={h.heatNo} value={h.heatNo}>{`${date(h.date)} · ${num(h.open, 0)} to inspect`}</option>)}</datalist>
          </Field>
        </div>

        {item && (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/40 p-3 sm:grid-cols-6 dark:border-brand-900 dark:bg-brand-950/20">
            <ReadValue label="Item" value={item.name} /><ReadValue label="Customer" value={item.customer?.name} />
            <ReadValue label="Heat number" value={heat || '—'} mono /><ReadValue label="Unit weight" value={kg(uw, 3)} mono />
            {match && !outside ? <><ReadValue label="Produced (this heat)" value={num(match.produced, 0)} mono /><ReadValue label="Not inspected yet" value={num(match.open, 0)} mono /></>
              : <><ReadValue label="Stage" value={STAGE_LABEL[f.stage]} /><ReadValue label="Rejected weight" value={kg(rejected * uw, 2)} mono /></>}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={outside ? 'Quantity checked / returned' : 'Inspected qty'} required invalid={tried && !inspected}><Input inputMode="numeric" value={f.inspectedQty} onChange={(e) => setF({ ...f, inspectedQty: e.target.value })} /></Field>
          <ReadValue label="Unit weight (kg)" value={uw ? num(uw, 3) : '—'} mono className="pt-1" />
          <ReadValue label="Rejected weight" value={kg(rejected * uw, 2)} mono className="pt-1" />
          <Field label="Material quality"><Select value={f.materialQuality} onChange={(e) => setF({ ...f, materialQuality: e.target.value })} options={['OK', 'DEVIATION', 'NOT_OK']} /></Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Rejections by defect</h4>
            <Button size="xs" icon={Plus} onClick={() => setRej([...rej, blankRej()])}>Add defect</Button>
          </div>
          {rej.length === 0 && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">No rejections — all inspected castings accepted.</p>}
          <div className="space-y-2">
            {rej.map((r, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                <Field label="Defect" required className="col-span-12 sm:col-span-4" invalid={tried && !r.defectId}><SearchSelect source="defects" value={r.defectId} onChange={(v) => setR(i, { defectId: v })} /></Field>
                <Field label="Qty" required className="col-span-4 sm:col-span-2" invalid={tried && !r.qty}><Input inputMode="numeric" value={r.qty} onChange={(e) => setR(i, { qty: e.target.value })} /></Field>
                <ReadValue label="Weight" value={kg((Number(r.qty) || 0) * uw, 2)} mono className="col-span-4 pt-1 sm:col-span-2" />
                <Field label="Reason / remarks" className="col-span-11 sm:col-span-3"><Input value={r.reason} onChange={(e) => setR(i, { reason: e.target.value })} /></Field>
                <button type="button" className="col-span-1 self-end pb-2 text-slate-400 hover:text-rose-600" onClick={() => setRej(rej.filter((_, j) => j !== i))} title="Remove"><Trash2 className="size-4" /></button>
                <Field label="Root cause" required className="col-span-12 sm:col-span-6" invalid={tried && !r.rootCause.trim()} error={tried && !r.rootCause.trim() ? 'Root cause is required' : undefined}>
                  <Input value={r.rootCause} onChange={(e) => setR(i, { rootCause: e.target.value })} placeholder="Why did it happen?" />
                </Field>
                <Field label="Corrective action" required className="col-span-12 sm:col-span-6" invalid={tried && !r.correctiveAction.trim()} error={tried && !r.correctiveAction.trim() ? 'Corrective action is required' : undefined}>
                  <Input value={r.correctiveAction} onChange={(e) => setR(i, { correctiveAction: e.target.value })} placeholder="What will be done to prevent it?" />
                </Field>
              </div>
            ))}
          </div>
          {tried && invalid && <p className="mt-2 text-sm text-rose-600">{rejected > inspected ? 'Rejected quantity cannot exceed the inspected quantity.' : outside && !rej.length ? 'Add at least one defect for a customer-end / vendor rejection.' : 'Fill the highlighted fields — root cause and corrective action are compulsory for every rejection.'}</p>}
        </div>
        <Field label="Remarks"><Textarea rows={2} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

/* ───────────────────────── list ───────────────────────── */
function Inspections() {
  const canCreate = useCan('quality.inspection.create');
  const canDelete = useCan('quality.reverse');
  const [open, setOpen] = useState(false);
  const [delRow, setDelRow] = useState(null);
  const [stage, setStage] = useState('');
  const [showDeleted, setShowDeleted] = useState('ACTIVE');
  const list = usePagedList(['quality', 'inspections'], '/production/inspections', { pageSize: 50, filters: { stage: stage || undefined, recordStatus: showDeleted } });
  const remove = useMut(({ id, reason }) => del(`/production/inspections/${id}`, { reason }), { success: 'Inspection deleted — stock and PO quantities restored', invalidate: [['quality'], ['production'], ['po'], ['inventory', 'fg'], ['analytics']], onSuccess: () => setDelRow(null) });
  return (
    <Card noPad title="Quality inspections" actions={canCreate && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>Record inspection</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} dense
        toolbar={<div className="flex flex-wrap gap-2">
          <Segmented value={stage} onChange={setStage} options={[{ value: '', label: 'All stages' }, { value: 'PRODUCTION', label: 'Production' }, { value: 'FINAL', label: 'Final' }, { value: 'CUSTOMER_END', label: 'Customer end' }, { value: 'VENDOR', label: 'Vendor' }]} />
          <Segmented value={showDeleted} onChange={setShowDeleted} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'REVERSED', label: 'Deleted' }]} />
        </div>}
        rowClassName={(r) => (r.recordStatus === 'REVERSED' ? 'opacity-50 line-through' : '')}
        columns={[
          { key: 'inspectionNo', header: 'Inspection' }, { key: 'inspectionDate', header: 'Date', cell: (r) => date(r.inspectionDate) },
          { key: 'item', header: 'Item', accessor: (r) => r.item.name }, { key: 'customer', header: 'Customer', accessor: (r) => r.item.customer?.name },
          { key: 'heat', header: 'Heat number', accessor: (r) => r.heat?.heatNo },
          { key: 'stage', header: 'Stage', cell: (r) => <Badge tone={stageTone(r.stage)}>{STAGE_LABEL[r.stage] || r.stage}</Badge> },
          { key: 'unitWeight', header: 'Unit wt', align: 'right', cell: (r) => kg(r.unitWeight, 2) },
          { key: 'inspectedQty', header: 'Inspected', align: 'right', cell: (r) => num(r.inspectedQty, 0) }, { key: 'acceptedQty', header: 'Accepted', align: 'right', cell: (r) => num(r.acceptedQty, 0) },
          { key: 'rejectedQty', header: 'Rejected', align: 'right', cell: (r) => (Number(r.rejectedQty) ? <span className="font-semibold text-rose-600">{num(r.rejectedQty, 0)}</span> : '0') },
          { key: 'rejectionPct', header: 'Rej %', align: 'right', cell: (r) => pct(r.rejectionPct, 2) }, { key: 'rejectedWeight', header: 'Rej wt', align: 'right', cell: (r) => kg(r.rejectedWeight, 1) },
          { key: 'defects', header: 'Defects', nowrap: false, accessor: (r) => r.rejections.map((x) => `${x.defect.name} (${num(x.qty, 0)})`).join(', ') },
          { key: 'rca', header: 'Root cause → action', nowrap: false, accessor: (r) => r.rejections.filter((x) => x.rootCause).map((x) => `${x.rootCause}${x.correctiveAction ? ` → ${x.correctiveAction}` : ''}`).join('; ') },
          { key: 'act', header: '', sortable: false, cell: (r) => r.recordStatus === 'ACTIVE' && canDelete && <Button size="xs" variant="danger-ghost" icon={Trash2} onClick={() => setDelRow(r)}>Delete</Button> },
        ]} />
      <InspectionForm open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog open={!!delRow} onClose={() => setDelRow(null)} danger requireReason title={`Delete ${delRow?.inspectionNo}?`}
        message="The inspection is removed from the lists and reports. Rejected castings go back to finished-goods stock and PO quantities are recalculated. The deletion is kept in the audit trail (view it under 'Deleted')."
        confirmLabel="Delete" loading={remove.isPending} onConfirm={(reason) => remove.mutate({ id: delRow.id, reason })} />
    </Card>
  );
}

/* ───────────────────────── analytics (cross-filtered, Power BI style) ───────────────────────── */
const DIMS = [
  { key: 'defectId', label: 'Defect' }, { key: 'itemId', label: 'Item' }, { key: 'rootCause', label: 'Root cause' },
  { key: 'customerId', label: 'Customer' }, { key: 'heatNo', label: 'Heat' }, { key: 'stage', label: 'Stage' },
];

export function QualityDashboard() {
  const { range, setRange, params } = useDateRange('thisMonth');
  const [sel, setSel] = useState({}); // { defectId: {id, label}, … }
  const selParams = Object.fromEntries(Object.entries(sel).map(([k, v]) => [k, v.id]));
  const q = useQuery({ queryKey: ['analytics', 'quality', params], queryFn: () => get('/analytics/quality', params) });
  const x = useQuery({ queryKey: ['analytics', 'quality-explore', params, selParams], queryFn: () => get('/analytics/quality-explore', { ...params, ...selParams }), placeholderData: keepPreviousData });
  const d = q.data;
  const k = d?.kpis;
  const e = x.data;
  const toggle = (dim, row) => setSel((s) => {
    const n = { ...s };
    if (n[dim] && String(n[dim].id) === String(row.id)) delete n[dim]; else n[dim] = { id: row.id, label: dim === 'stage' ? STAGE_LABEL[row.label] || row.label : row.label };
    return n;
  });
  const active = (dim) => sel[dim]?.id;
  const name = (dim) => sel[dim]?.label;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      {d && <MissingData items={d.missing} />}
      <Grid cols={4}>
        <StatCard label="In-house rejection %" value={k && pct(k.rejectionPct.value, 2)} change={k?.rejectionPct.changePct} goodWhen="down" loading={!k} sub={k && `${num(k.inspections, 0)} inspections`} accent />
        <StatCard label="Rejected quantity" value={k && num(k.rejectedQty.value, 0)} unit="pcs" change={k?.rejectedQty.changePct} goodWhen="down" loading={!k} sub={k && `of ${num(k.inspectedQty.value, 0)} inspected`} />
        <StatCard label="Rejected weight" value={k && num(k.rejectedWeight.value, 0)} unit="kg" change={k?.rejectedWeight.changePct} goodWhen="down" loading={!k} />
        <StatCard label="Rejection cost" value={k?.rejectionCost !== null && k ? inr(k.rejectionCost) : '—'} loading={!k} sub={k?.costPerKg ? `at ₹${k.costPerKg}/kg (setting)` : 'Set a costing rate'} />
      </Grid>
      <Card title="Rejection % trend">{!d ? <LoadingBlock /> : <TrendChart data={d.trend} granularity={d.granularity} series={[{ key: 'rejectionPct', name: 'Rejection %', type: 'line' }]} unit="%" dp={2} />}</Card>

      {/* selection bar */}
      <div className="card sticky top-0 z-10 flex flex-wrap items-center gap-2 px-4 py-2.5">
        <Filter className="size-4 text-brand-600" />
        <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Rejection explorer</span>
        <span className="text-xs text-slate-500">Click any bar or slice to filter every other chart — click it again to clear.</span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {Object.keys(sel).length === 0 && <span className="text-xs text-slate-400">No filter</span>}
          {DIMS.filter((dm) => sel[dm.key]).map((dm) => (
            <button key={dm.key} type="button" onClick={() => setSel((s) => { const n = { ...s }; delete n[dm.key]; return n; })}
              className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-200 dark:bg-brand-950 dark:text-brand-200">
              {dm.label}: <b>{sel[dm.key].label}</b><X className="size-3" />
            </button>
          ))}
          {Object.keys(sel).length > 0 && <Button size="xs" variant="ghost" onClick={() => setSel({})}>Clear all</Button>}
        </div>
      </div>

      {e && (
        <Grid cols={4}>
          <StatCard label="Rejected (selection)" value={num(e.totals.qty, 0)} unit="pcs" sub={`${num(e.totals.weight, 0)} kg · ${e.totals.records} records`} accent={Object.keys(sel).length > 0} />
          <StatCard label="Items involved" value={num(e.totals.items, 0)} sub={name('defectId') ? `with ${name('defectId')}` : 'in the selection'} />
          <StatCard label="Defect types" value={num(e.totals.defects, 0)} sub={name('itemId') ? `on ${name('itemId')}` : 'in the selection'} />
          <StatCard label="Top root cause" value={e.rootCauses[0]?.label || '—'} sub={e.rootCauses[0] ? `${num(e.rootCauses[0].qty, 0)} pcs` : ''} />
        </Grid>
      )}

      <div className={`grid gap-4 xl:grid-cols-3 ${x.isFetching ? 'opacity-70 transition-opacity' : ''}`}>
        <Card title={name('itemId') ? `Why ${name('itemId')} was rejected` : 'Defects'} subtitle="pcs — click a defect to see the items involved">
          {!e ? <LoadingBlock /> : <BarList data={e.defects} labelKey="label" idKey="id" valueKey="qty" unit="pcs" dp={0} max={15} activeId={active('defectId')} onSelect={(r) => toggle('defectId', r)} />}
        </Card>
        <Card title={name('defectId') ? `Items involved in ${name('defectId')}` : 'Items'} subtitle="pcs — click an item to see why it was rejected">
          {!e ? <LoadingBlock /> : <BarList data={e.items} labelKey="label" idKey="id" valueKey="qty" unit="pcs" dp={0} max={15} activeId={active('itemId')} onSelect={(r) => toggle('itemId', r)} />}
        </Card>
        <Card title="Root causes" subtitle="pcs">
          {!e ? <LoadingBlock /> : <BarList data={e.rootCauses} labelKey="label" idKey="id" valueKey="qty" unit="pcs" dp={0} max={12} activeId={active('rootCause')} onSelect={(r) => toggle('rootCause', r)} />}
        </Card>
        <Card title="Where it was rejected" subtitle="Stage">
          {!e ? <LoadingBlock /> : <Donut data={e.stages} nameKey="label" idKey="id" valueKey="qty" unit="pcs" dp={0} activeId={active('stage')} onSelect={(r) => toggle('stage', r)} labelFor={(v) => STAGE_LABEL[v] || v} />}
        </Card>
        <Card title="Customers" subtitle="pcs">
          {!e ? <LoadingBlock /> : <BarList data={e.customers} labelKey="label" idKey="id" valueKey="qty" unit="pcs" dp={0} max={10} activeId={active('customerId')} onSelect={(r) => toggle('customerId', r)} />}
        </Card>
        <Card title="Heats" subtitle="pcs">
          {!e ? <LoadingBlock /> : <BarList data={e.heats} labelKey="label" idKey="id" valueKey="qty" unit="pcs" dp={0} max={10} activeId={active('heatNo')} onSelect={(r) => toggle('heatNo', r)} />}
        </Card>
      </div>

      <Card noPad title="Rejection details" subtitle={Object.keys(sel).length ? `Filtered by ${DIMS.filter((dm) => sel[dm.key]).map((dm) => `${dm.label.toLowerCase()} ${sel[dm.key].label}`).join(', ')}` : 'All rejections in the period — click a row value to filter'}>
        <DataTable dense data={e?.records || []} loading={!e} pageSize={25} columns={[
          { key: 'date', header: 'Date', cell: (r) => date(r.date) },
          { key: 'item', header: 'Item', cell: (r) => <button type="button" className="text-left text-brand-700 hover:underline dark:text-brand-300" onClick={() => toggle('itemId', { id: r.itemId, label: r.item })}>{r.item}</button> },
          { key: 'customer', header: 'Customer' },
          { key: 'heatNo', header: 'Heat', cell: (r) => r.heatNo && <button type="button" className="font-mono text-xs hover:underline" onClick={() => toggle('heatNo', { id: r.heatNo, label: r.heatNo })}>{r.heatNo}</button> },
          { key: 'stage', header: 'Stage', cell: (r) => <Badge tone={stageTone(r.stage)}>{STAGE_LABEL[r.stage] || r.stage}</Badge> },
          { key: 'defect', header: 'Defect', cell: (r) => <button type="button" className="text-left font-medium text-rose-700 hover:underline dark:text-rose-300" onClick={() => toggle('defectId', { id: r.defectId, label: r.defect })}>{r.defect}</button> },
          { key: 'qty', header: 'Qty', align: 'right', cell: (r) => num(r.qty, 0) },
          { key: 'unitWeight', header: 'Unit wt', align: 'right', cell: (r) => num(r.unitWeight, 2) },
          { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 1) },
          { key: 'rootCause', header: 'Root cause', nowrap: false },
          { key: 'correctiveAction', header: 'Corrective action', nowrap: false },
          { key: 'reason', header: 'Remarks', nowrap: false },
          { key: 'inspectionNo', header: 'Inspection' },
        ]} />
      </Card>
    </div>
  );
}
