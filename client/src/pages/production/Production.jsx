import { useState } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BarChart3, CalendarRange, ClipboardList, Factory, HardHat, Hourglass, Pencil, Plus, Target, Trash2, Undo2 } from 'lucide-react';
import { get, post, put, del } from '../../services/api';
import { useAuth, useCan } from '../../context/AuthContext';
import { useMut, usePagedList, exportUrl } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { ResourcePage } from '../../components/data/ResourcePage';
import { StatusBadge, Progress } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { HeatInput, heatNo as buildHeatNo, fifoSplit } from '../../components/ui/HeatInput';
import { Modal, ConfirmDialog } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, EmptyState, MissingData } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList, Donut } from '../../components/charts/Charts';
import { num, kg, date, todayIso, pct } from '../../utils/format';
import dayjs from 'dayjs';

const sheetNum = (v, dp, strong) => (v === null || v === undefined ? <span className="text-slate-300">—</span> : Number(v) === 0 && dp > 0 ? <span className="text-slate-400">-</span> : <span className={strong ? 'font-semibold' : undefined}>{num(v, dp)}</span>);

export default function Production() {
  return (
    <>
      <PageHeader title="Production" subtitle="Daily production against heats and customer PO lines; production weight counts good castings only (castings − rejection) × unit weight" icon={Factory} />
      <NavTabs items={[
        { to: 'entries', label: 'Production entries', icon: ClipboardList }, { to: 'plans', label: 'Monthly plan (AMS)', icon: CalendarRange },
        { to: 'pending', label: 'Pending production', icon: Hourglass }, { to: 'targets', label: 'Targets', icon: Target },
        { to: 'safety', label: 'Safety log', icon: HardHat }, { to: 'analytics', label: 'Analytics', icon: BarChart3 },
      ]} />
      <Routes>
        <Route index element={<Navigate to="entries" replace />} />
        <Route path="entries" element={<Entries />} />
        <Route path="plans" element={<Plans />} />
        <Route path="plans/:id" element={<PlanDetail />} />
        <Route path="pending" element={<Pending />} />
        <Route path="targets" element={<Targets />} />
        <Route path="safety" element={<ResourcePage resource="safety-incidents" rowLabel="incident" newRowDefaults={{ incidentDate: todayIso(), type: 'NEAR_MISS', severity: 'LOW' }} columns={[
          { key: 'incidentDate', header: 'Date', type: 'date', required: true, width: 120 },
          { key: 'type', header: 'Type', type: 'select', required: true, width: 120, options: [{ value: 'ACCIDENT', label: 'Accident' }, { value: 'INCIDENT', label: 'Incident' }, { value: 'NEAR_MISS', label: 'Near miss' }] },
          { key: 'severity', header: 'Severity', type: 'select', width: 110, options: ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((v) => ({ value: v, label: v })) },
          { key: 'location', header: 'Location', width: 140 }, { key: 'description', header: 'Description', required: true, width: 320 },
          { key: 'actionTaken', header: 'Action taken', width: 240 }, { key: 'reportedBy', header: 'Reported by', width: 140 },
        ]} />} />
        <Route path="analytics" element={<ProductionDashboard />} />
      </Routes>
    </>
  );
}

function EntryForm({ open, onClose }) {
  // Operators enter only what the company PRODUCTION sheet asks them for; everything else is calculated.
  const empty = { itemId: null, entryDate: todayIso(), heatSeq: '', qtyPoured: '' };
  const [f, setF] = useState(empty);
  const [tried, setTried] = useState(false);
  const item = useQuery({ queryKey: ['lookup', 'item', f.itemId], queryFn: () => get(`/lookups/items/${f.itemId}`), enabled: !!f.itemId });
  const i = item.data;
  const poured = Number(f.qtyPoured) || 0;
  const c = i ? (() => {
    const uw = Number(i.unitWeight) || 0; const boxQty = Number(i.qtyPerBox) || 1; const rr = i.rrWeight !== null && i.rrWeight !== undefined ? Number(i.rrWeight) : null;
    const castings = poured * boxQty; const boxWeight = uw * boxQty; const boxWeight2 = boxWeight + (rr || 0);
    const inHouseRej = 0; // filled in by Quality — inspections of this heat update the row automatically
    return { uw, boxQty, rr, castings, boxWeight, totalRr: rr !== null ? rr * poured : null, boxWeight2, totalWeight: boxWeight2 * poured, inHouseRej, rejWeight: inHouseRej * uw, okQty: castings - inHouseRej, goodWeight: (castings - inHouseRej) * uw };
  })() : null;
  const split = i ? fifoSplit(i.openPoLines, c?.castings) : null;
  const invalid = !f.itemId || !f.entryDate || !f.heatSeq || !(poured > 0);
  const save = useMut((b) => post('/production/entries', b), {
    success: (r) => `Production ${r.entryNo} recorded — ${num(r.qty, 0)} castings${r.status === 'PENDING' ? ' (awaiting approval)' : ''}`,
    invalidate: [['production'], ['po'], ['inventory', 'fg'], ['dashboard'], ['lookup'], ['analytics']],
    onSuccess: () => { setF({ ...empty, entryDate: f.entryDate, heatSeq: f.heatSeq }); setTried(false); },
  });
  const submit = () => { setTried(true); if (!invalid) save.mutate({ itemId: f.itemId, entryDate: f.entryDate, heatSeq: f.heatSeq, qtyPoured: f.qtyPoured }); };
  const Calc = ({ label, value, dp = 2, unit, strong }) => (
    <div className="min-w-0">
      <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`tabular truncate text-sm ${strong ? 'font-bold text-brand-700 dark:text-brand-300' : 'font-semibold text-slate-800 dark:text-slate-100'}`}>{value === null || value === undefined ? '—' : typeof value === 'number' ? `${num(value, dp)}${unit ? ` ${unit}` : ''}` : value}</p>
    </div>
  );
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Record production" subtitle="Enter the item, date, heat number and quantity poured. Everything else is calculated from the item master, and rejections come from Quality."
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" loading={save.isPending} onClick={submit}>Save & next</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Item" required className="sm:col-span-2" error={tried && !f.itemId ? 'Select the item' : undefined}><SearchSelect source="items" value={f.itemId} onChange={(v) => setF({ ...f, itemId: v })} invalid={tried && !f.itemId} /></Field>
          <Field label="Date" required><Input type="date" value={f.entryDate} max={todayIso()} onChange={(e) => setF({ ...f, entryDate: e.target.value })} /></Field>
          <Field label="Heat No" required error={tried && !f.heatSeq ? 'Type the heat number of the day, e.g. 01' : undefined}><HeatInput date={f.entryDate} value={f.heatSeq} invalid={tried && !f.heatSeq} onChange={(v) => setF({ ...f, heatSeq: v })} /></Field>
          <Field label="Quantity poured (boxes)" required className="sm:col-span-2" error={tried && !(poured > 0) ? 'Enter the quantity poured' : undefined}
            hint={i ? `${i.qtyPerBox || 1} casting(s) per box from the item master` : undefined}>
            <Input inputMode="decimal" value={f.qtyPoured} invalid={tried && !(poured > 0)} onChange={(e) => setF({ ...f, qtyPoured: e.target.value })} />
          </Field>
        </div>
        <div className="rounded-xl border border-dashed border-brand-200 bg-brand-50/40 p-3 dark:border-brand-900 dark:bg-brand-950/20">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">Calculated automatically</p>
          {!i ? <p className="text-sm text-slate-500">Select an item to see the calculated values.</p> : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              <Calc label="Customer name" value={i.customer?.name || '—'} />
              <Calc label="Unit weight" value={c.uw} dp={3} unit="kg" />
              <Calc label="Box quantity" value={c.boxQty} dp={0} />
              <Calc label="Box weight" value={c.boxWeight} unit="kg" />
              <Calc label="No. of castings" value={c.castings} dp={0} strong />
              <Calc label="RR weight" value={c.rr} unit="kg" />
              <Calc label="Total RR weight" value={c.totalRr} unit="kg" />
              <Calc label="Box weight incl. RR" value={c.boxWeight2} unit="kg" />
              <Calc label="Total weight" value={c.totalWeight} unit="kg" strong />
              <Calc label="In-house rejected weight" value={c.rejWeight} unit="kg" />
              <Calc label="In-house OK quantity" value={c.okQty} dp={0} />
              <Calc label="Good casting weight" value={c.goodWeight} unit="kg" strong />
              <Calc label="MM/HM" value={i.mouldingType} />
              <Calc label="Heat number" value={buildHeatNo(f.entryDate, f.heatSeq) || '—'} />
              <Calc label="FG stock now" value={Number(i.fgStock)} dp={0} />
              <Calc label="Month" value={dayjs(f.entryDate).format('MMM-YYYY')} />
            </div>
          )}
          {i && (
            <div className="mt-3 rounded-lg bg-white/70 p-2.5 text-xs dark:bg-black/20">
              <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">Counts against customer POs — oldest PO first (FIFO)</p>
              {!split.parts.length && !split.stock ? <p className="text-slate-500">Enter the quantity poured to see the PO split.</p> : null}
              {!(i.openPoLines || []).length && <p className="text-slate-500">No open PO for this item — the castings go to stock.</p>}
              <div className="flex flex-wrap gap-1.5">
                {split.parts.map((p) => <span key={p.poNumber} className="chip bg-brand-100 text-brand-800 dark:bg-brand-900 dark:text-brand-200">{p.poNumber}: <b className="tabular">{num(p.qty, 0)}</b>{p.qty >= p.pending ? ' ✓ completes it' : ` of ${num(p.pending, 0)} pending`}</span>)}
                {split.stock > 0 && (i.openPoLines || []).length > 0 && <span className="chip bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{num(split.stock, 0)} beyond open POs → stock</span>}
              </div>
            </div>
          )}
          {i && <p className="mt-3 text-xs text-slate-500">In-house rejection is 0 until Quality inspects this heat; the rejected weight, OK quantity and good casting weight then update on the production row by themselves.</p>}
        </div>
      </div>
    </Modal>
  );
}

function Entries() {
  const canCreate = useCan('production.entry.create');
  const canApprove = useCan('production.entry.approve');
  const canReverse = useCan('production.reverse');
  const canEditAll = useCan('production.entry.edit');
  const me = useAuth().user;
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(null);
  const [rev, setRev] = useState(null);
  const [status, setStatus] = useState('');
  const [rs, setRs] = useState('ACTIVE');
  const list = usePagedList(['production', 'entries'], '/production/entries', { pageSize: 50, filters: { status: status || undefined, recordStatus: rs } });
  const decide = useMut(({ id, approve }) => post(`/production/entries/${id}/decision`, { approve }), { success: 'Decision recorded', invalidate: [['production'], ['po']] });
  const reverse = useMut(({ id, reason }) => del(`/production/entries/${id}`, { reason }), { success: 'Entry deleted — stock, PO and quality figures recalculated', invalidate: [['production'], ['po'], ['inventory', 'fg'], ['quality'], ['analytics'], ['dashboard']], onSuccess: () => setRev(null) });
  return (
    <Card noPad title="Production entries" actions={canCreate && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>Record production</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} dense
        toolbar={<div className="flex flex-wrap gap-2">
          <Segmented value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'PENDING', label: 'Awaiting approval' }, { value: 'APPROVED', label: 'Approved' }]} />
          <Segmented value={rs} onChange={setRs} options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'REVERSED', label: 'Deleted' }]} />
        </div>}
        rowClassName={(r) => (r.recordStatus === 'REVERSED' ? 'opacity-50 line-through' : '')}
        columns={[
          // same columns, order and formulas as the company PRODUCTION sheet
          { key: 'entryDate', header: 'DATE', cell: (r) => date(r.entryDate) },
          { key: 'item', header: 'ITEM', accessor: (r) => r.item.name, sortable: false },
          { key: 'heat', header: 'HEAT NUMBER', accessor: (r) => r.sheet.heat, sortable: false },
          { key: 'po', header: 'PO NUMBER', accessor: (r) => r.sheet.poNumber, sortable: false, cell: (r) => r.sheet.poNumber || <span className="text-slate-300">—</span> },
          ...[
            ['qtyPoured', 'QTY POURED', 0], ['inHouseRej', 'IN HOUSE REJ', 0], ['customerEndRej', 'CUSTOMER END REJ', 0], ['totalRej', 'TOTAL REJ', 0],
          ].map(([k, h, dp]) => ({ key: k, header: h, align: 'right', sortable: false, accessor: (r) => r.sheet[k], cell: (r) => sheetNum(r.sheet[k], dp, k.includes('Rej') && r.sheet[k] > 0) })),
          { key: 'customer', header: 'CUSTOMER', accessor: (r) => r.item.customer?.name, sortable: false },
          ...[
            ['unitWeight', 'UNIT_WEIGHT', 2], ['boxQty', 'BOX QUANTITY', 2], ['boxWeight', 'BOX WEIGHT', 2], ['castings', 'NO. OF CASTING', 0],
            ['rrWeight', 'RR WEIGHT', 2], ['totalRrWeight', 'TOTAL RR WEIGHT', 2], ['boxWeight2', 'BOX WEIGHT2', 2], ['totalWeight', 'TOTAL WEIGHT', 2],
            ['inHouseRejWeight', 'INHOUSE_REJECTED_WEIGHT_(KG)', 2], ['qcOk', 'INHOUSE_QC_OK', 2], ['goodCastingWeight', 'GOOD CASTING WT', 2],
            ['rejectionPct', 'REJECTION %', 2], ['vendorRej', 'VENDOR REJECTION', 0],
          ].map(([k, h, dp]) => ({ key: k, header: h, align: 'right', sortable: false, accessor: (r) => r.sheet[k], cell: (r) => sheetNum(r.sheet[k], dp, k === 'goodCastingWeight') })),
          { key: 'mouldingType', header: 'MM/HM', cell: (r) => <StatusBadge status={r.mouldingType} /> },
          { key: 'month', header: 'MONTH', accessor: (r) => r.sheet.month, sortable: false },
          { key: 'entryNo', header: 'Entry no.', hidden: true },
          { key: 'shift', header: 'Shift', hidden: true },
          { key: 'status', header: 'Approval', hidden: true, cell: (r) => <StatusBadge status={r.recordStatus === 'REVERSED' ? 'REVERSED' : r.status} /> },
          { key: 'act', header: '', sortable: false, cell: (r) => r.recordStatus === 'ACTIVE' && (
            <div className="flex justify-end gap-1">
              {r.status === 'PENDING' && canApprove && <><Button size="xs" variant="ghost" onClick={() => decide.mutate({ id: r.id, approve: false })}>Reject</Button><Button size="xs" variant="primary" onClick={() => decide.mutate({ id: r.id, approve: true })}>Approve</Button></>}
              {(canEditAll || (r.createdById === me?.id && r.status === 'PENDING')) && <Button size="xs" variant="ghost" icon={Pencil} onClick={() => setEdit(r)} title="Correct this entry">Edit</Button>}
              {canReverse && <Button size="xs" variant="danger-ghost" icon={Trash2} onClick={() => setRev(r)} title="Delete entry">Delete</Button>}
            </div>
          ) },
        ]} />
      <EntryForm open={open} onClose={() => setOpen(false)} />
      {edit && <EditEntry entry={edit} onClose={() => setEdit(null)} />}
      <ConfirmDialog open={!!rev} onClose={() => setRev(null)} danger requireReason title={`Delete ${rev?.entryNo}?`} message={`${rev?.item?.name || ''} · heat ${rev?.sheet?.heat || '—'} · ${num(rev?.qty, 0)} castings. The entry and its quality inspections are removed from lists and reports; finished-goods stock and PO produced quantity are corrected. It stays in the audit trail and under 'Deleted'.`} confirmLabel="Delete" loading={reverse.isPending} onConfirm={(reason) => reverse.mutate({ id: rev.id, reason })} />
    </Card>
  );
}

/** Correct a production entry: every change needs a reason and is kept in the audit trail. Stock and PO quantities follow. */
function EditEntry({ entry, onClose }) {
  const heat = entry.heat?.heatNo || '';
  const [f, setF] = useState({
    itemId: entry.itemId, entryDate: String(entry.entryDate).slice(0, 10), heatSeq: heat.includes('-') ? heat.split('-').pop() : '',
    qtyPoured: entry.sheet?.qtyPoured ?? '', remarks: entry.remarks || '', reason: '',
  });
  const inspected = Number(entry.inspectedQty) || 0;
  const item = useQuery({ queryKey: ['lookup', 'item', f.itemId], queryFn: () => get(`/lookups/items/${f.itemId}`), enabled: !!f.itemId });
  const castings = (Number(f.qtyPoured) || 0) * (Number(item.data?.qtyPerBox) || 1);
  const save = useMut((b) => put(`/production/entries/${entry.id}`, b), {
    success: 'Entry corrected — stock, PO and quality figures updated',
    invalidate: [['production'], ['po'], ['inventory', 'fg'], ['quality'], ['analytics'], ['dashboard'], ['lookup']], onSuccess: onClose,
  });
  const problems = [
    !(Number(f.qtyPoured) > 0) && 'Enter the quantity poured',
    !f.heatSeq && 'Enter the heat number',
    castings < inspected && `${num(inspected, 0)} castings are already inspected — quantity cannot go below that`,
    f.reason.trim().length < 3 && 'Give a reason for the correction',
  ].filter(Boolean);
  return (
    <Modal open onClose={onClose} size="lg" title={`Correct ${entry.entryNo}`} subtitle="Changes are saved with your reason in the audit trail. Finished-goods stock, PO progress (oldest PO first) and quality figures update automatically."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={problems.length > 0} loading={save.isPending}
        onClick={() => save.mutate({ itemId: f.itemId, entryDate: f.entryDate, heatSeq: f.heatSeq, qtyPoured: f.qtyPoured, remarks: f.remarks, reason: f.reason.trim() })}>Save correction</Button></>}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Item" required className="sm:col-span-2" hint={entry.inspections?.length ? 'Item cannot change after quality inspection' : undefined}>
          {entry.inspections?.length ? <Input value={entry.item.name} readOnly /> : <SearchSelect source="items" value={f.itemId} onChange={(v) => setF({ ...f, itemId: v })} />}
        </Field>
        <Field label="Date" required><Input type="date" value={f.entryDate} max={todayIso()} onChange={(e) => setF({ ...f, entryDate: e.target.value })} /></Field>
        <Field label="Heat No" required><HeatInput date={f.entryDate} value={f.heatSeq} onChange={(v) => setF({ ...f, heatSeq: v })} /></Field>
        <Field label="Quantity poured (boxes)" required className="sm:col-span-2" hint={item.data ? `= ${num(castings, 0)} castings (was ${num(entry.qty, 0)})${inspected ? ` · ${num(inspected, 0)} already inspected` : ''}` : undefined}>
          <Input inputMode="decimal" value={f.qtyPoured} onChange={(e) => setF({ ...f, qtyPoured: e.target.value })} />
        </Field>
        <Field label="Remarks" className="sm:col-span-2"><Input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
        <Field label="Reason for correction" required className="sm:col-span-4"><Textarea rows={2} value={f.reason} placeholder="e.g. wrong heat number typed, 2 boxes not counted" onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </div>
      {problems.length > 0 && f.reason && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">{problems[0]}</p>}
    </Modal>
  );
}

function PlanForm({ open, onClose, initial }) {
  const navigate = useNavigate();
  const [month, setMonth] = useState(initial?.month || dayjs().format('YYYY-MM'));
  const [name, setName] = useState(initial?.name || '');
  const [lines, setLines] = useState(initial?.lines?.map((l) => ({ itemId: l.itemId, plannedQty: String(l.plannedQty), priority: l.priority })) || [{ itemId: null, plannedQty: '', priority: 'MEDIUM' }]);
  const save = useMut((b) => post('/production/plans', b), { success: 'Plan saved', invalidate: [['production']], onSuccess: (p) => { onClose(); navigate(`/production/plans/${p.id}`); } });
  return (
    <Modal open={open} onClose={onClose} size="lg" title={initial ? 'Edit monthly plan' : 'New monthly plan'} subtitle="Unit weight, customer and HM/MM are taken from the item master"
      footer={<Button variant="primary" loading={save.isPending} disabled={lines.some((l) => !l.itemId || !l.plannedQty)} onClick={() => save.mutate({ id: initial?.id, month, name: name || null, lines })}>Save plan</Button>}>
      <div className="mb-4 grid grid-cols-2 gap-3"><Field label="Month" required><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field><Field label="Plan name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`AMS ${month}`} /></Field></div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-12 items-end gap-2">
            <Field label={i === 0 ? 'ITEM' : undefined} className="col-span-6"><SearchSelect source="items" value={l.itemId} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: v } : x)))} /></Field>
            <Field label={i === 0 ? 'QTY' : undefined} className="col-span-2"><Input inputMode="numeric" value={l.plannedQty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, plannedQty: e.target.value } : x)))} /></Field>
            <Field label={i === 0 ? 'PRIORITY' : undefined} className="col-span-3"><Select value={l.priority} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, priority: e.target.value } : x)))} options={['HIGH', 'MEDIUM', 'LOW']} /></Field>
            <button type="button" className="col-span-1 mb-1.5 justify-self-center text-slate-400 hover:text-rose-600" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
          </div>
        ))}
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => setLines([...lines, { itemId: null, plannedQty: '', priority: 'MEDIUM' }])}>Add line</Button>
      </div>
    </Modal>
  );
}

function Plans() {
  const canManage = useCan('production.plan.manage');
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['production', 'plans'], queryFn: () => get('/production/plans') });
  return (
    <Card noPad title="Monthly production plans" subtitle="Replaces the AMS / AMS SEPT sheets — plan vs actual is tracked automatically" actions={canManage && <Button size="sm" variant="primary" icon={Plus} onClick={() => setOpen(true)}>New plan</Button>}>
      <DataTable data={q.data || []} loading={q.isLoading} error={q.error} searchable={false} onRowClick={(r) => navigate(`/production/plans/${r.id}`)}
        columns={[{ key: 'month', header: 'Month' }, { key: 'name', header: 'Plan' }, { key: 'lines', header: 'Lines', align: 'right', accessor: (r) => r._count.lines }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }, { key: 'createdAt', header: 'Created', cell: (r) => date(r.createdAt) }]} />
      {open && <PlanForm open={open} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function PlanDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const canManage = useCan('production.plan.manage');
  const [edit, setEdit] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const q = useQuery({ queryKey: ['production', 'plan', id], queryFn: () => get(`/production/plans/${id}`) });
  const remove = useMut(() => del(`/production/plans/${id}`), { success: 'Plan deleted', invalidate: [['production']], onSuccess: () => navigate('/production/plans') });
  const p = q.data;
  if (q.isError) return <ErrorState error={q.error} />;
  if (!p) return <LoadingBlock />;
  return (
    <div className="space-y-4">
      <Grid cols={4}>
        <StatCard label="Planned weight" value={num(p.totals.plannedWeight, 0)} unit="kg" sub={`${num(p.totals.plannedQty, 0)} pcs`} />
        <StatCard label="Actual weight" value={num(p.totals.actualWeight, 0)} unit="kg" sub={`${num(p.totals.actualQty, 0)} pcs`} />
        <StatCard label="Achievement (weight)" value={p.totals.plannedWeight ? pct((p.totals.actualWeight / p.totals.plannedWeight) * 100) : '—'} />
        <StatCard label="Month" value={p.month} sub={p.name} />
      </Grid>
      <Card noPad title={p.name} subtitle="Actual = approved production of the item in the plan month" actions={<>{canManage && <Button size="sm" onClick={() => setEdit(true)}>Edit</Button>}{canManage && <Button size="sm" variant="danger-ghost" onClick={() => setDelOpen(true)}>Delete</Button>}<Button size="sm" variant="ghost" onClick={() => exportUrl(`/production/plans/${id}`, {})}>Export</Button></>}>
        <DataTable searchable={false} data={p.lines} pageSize={100} footer columns={[
          { key: 'item', header: 'ITEM', accessor: (r) => r.item.name }, { key: 'customer', header: 'CUSTOMER', accessor: (r) => r.customer?.name },
          { key: 'plannedQty', header: 'QTY', align: 'right', cell: (r) => num(r.plannedQty, 0), footer: () => num(p.totals.plannedQty, 0) }, { key: 'unitWeight', header: 'UNIT WT', align: 'right', cell: (r) => num(r.unitWeight, 2) },
          { key: 'plannedWeight', header: 'TOTAL WT', align: 'right', cell: (r) => num(r.plannedWeight, 1), footer: () => num(p.totals.plannedWeight, 0) },
          { key: 'priority', header: 'PRIORITY', cell: (r) => <StatusBadge status={r.priority} /> }, { key: 'mouldingType', header: 'MM/HM', cell: (r) => <StatusBadge status={r.mouldingType} /> },
          { key: 'actualQty', header: 'Actual qty', align: 'right', cell: (r) => num(r.actualQty, 0), footer: () => num(p.totals.actualQty, 0) },
          { key: 'progress', header: 'Achievement', sortable: false, cell: (r) => <div className="flex w-32 items-center gap-2"><Progress value={r.actualQty} max={r.plannedQty} tone={r.achievementPct >= 100 ? 'success' : 'brand'} /><span className="tabular text-[11px]">{pct(r.achievementPct, 0)}</span></div> },
          { key: 'balanceQty', header: 'Balance', align: 'right', cell: (r) => num(r.balanceQty, 0) },
        ]} />
      </Card>
      {edit && <PlanForm open={edit} onClose={() => setEdit(false)} initial={p} />}
      <ConfirmDialog open={delOpen} onClose={() => setDelOpen(false)} danger title="Delete this plan?" message="Production records are not affected." confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate()} />
    </div>
  );
}

function Pending() {
  const navigate = useNavigate();
  const [mt, setMt] = useState('');
  const q = useQuery({ queryKey: ['po', 'lines', { open: 'true' }], queryFn: () => get('/customer-pos/lines', { open: 'true' }) });
  const rows = (q.data || []).filter((l) => l.pendingProductionQty > 0 && l.lineState === 'ACTIVE' && (!mt || l.mouldingType === mt));
  const by = (k) => Object.values(rows.reduce((a, r) => { a[r[k]] = a[r[k]] || { name: r[k], weight: 0 }; a[r[k]].weight += r.pendingProductionWeight; return a; }, {}));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <StatCard label="Pending production weight" value={num(rows.reduce((a, r) => a + r.pendingProductionWeight, 0), 0)} unit="kg" sub={`${rows.length} PO lines · ${num(rows.reduce((a, r) => a + r.pendingProductionQty, 0), 0)} pcs`} loading={q.isLoading} />
        <Card title="By HM / MM">{q.isLoading ? <LoadingBlock /> : <Donut data={by('mouldingType')} unit="kg" height={140} dp={0} />}</Card>
        <Card title="By customer">{q.isLoading ? <LoadingBlock /> : <BarList data={by('customerName').sort((a, b) => b.weight - a.weight)} labelKey="name" valueKey="weight" unit="kg" dp={0} max={6} />}</Card>
      </div>
      <Card noPad title="Pending production by PO line" subtitle="Equivalent of the production dept planning report (pivot on open POs)">
        <DataTable data={rows} loading={q.isLoading} error={q.error} pageSize={50} footer onRowClick={(r) => navigate(`/purchase-orders/${r.poId}`)}
          toolbar={<Segmented value={mt} onChange={setMt} options={[{ value: '', label: 'All' }, { value: 'HM', label: 'HM' }, { value: 'MM', label: 'MM' }]} />}
          onExport={(f) => exportUrl('/customer-pos/lines', { open: 'true' }, f)}
          columns={[
            { key: 'mouldingType', header: 'HM/MM', cell: (r) => <StatusBadge status={r.mouldingType} /> }, { key: 'customerName', header: 'Customer' }, { key: 'itemName', header: 'Item' },
            { key: 'poNumber', header: 'PO' }, { key: 'poDate', header: 'PO month', cell: (r) => dayjs(r.poDate).format('MMM YYYY') }, { key: 'committedDate', header: 'Committed', cell: (r) => date(r.committedDate) },
            { key: 'pendingProductionQty', header: 'To produce', align: 'right', cell: (r) => num(r.pendingProductionQty, 0), footer: (x) => num(x.reduce((a, r) => a + r.pendingProductionQty, 0), 0) },
            { key: 'pendingProductionWeight', header: 'Weight (kg)', align: 'right', cell: (r) => num(r.pendingProductionWeight, 1), footer: (x) => num(x.reduce((a, r) => a + r.pendingProductionWeight, 0), 0) },
            { key: 'fgStock', header: 'FG stock', align: 'right', cell: (r) => num(r.fgStock, 0) },
            { key: 'overdueDays', header: 'Overdue', align: 'right', cell: (r) => (r.overdueDays ? <span className="font-semibold text-rose-600">{r.overdueDays} d</span> : '—') },
          ]} />
      </Card>
    </div>
  );
}

export function ProductionDashboard() {
  const { range, setRange, params } = useDateRange('thisMonth');
  const [sel, setSel] = useState({}); // Power BI-style cross filter: { itemId|customerId|hmMm: { id, label } }
  const selParams = Object.fromEntries(Object.entries(sel).map(([key, v]) => [key, v.id]));
  const q = useQuery({ queryKey: ['analytics', 'production', params, selParams], queryFn: () => get('/analytics/production', { ...params, ...selParams }), placeholderData: keepPreviousData });
  const d = q.data;
  const k = d?.kpis;
  const tp = k?.targetProgress;
  const toggle = (dim, id, label) => setSel((s0) => { const n = { ...s0 }; if (n[dim] && String(n[dim].id) === String(id)) delete n[dim]; else n[dim] = { id, label }; return n; });
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {Object.entries(sel).map(([dim, v]) => (
          <button key={dim} type="button" onClick={() => toggle(dim, v.id)} className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2.5 py-1 text-xs font-medium text-brand-800 hover:bg-brand-200 dark:bg-brand-950 dark:text-brand-200">
            {{ itemId: 'Item', customerId: 'Customer', hmMm: 'HM/MM' }[dim]}: <b>{v.label}</b> ✕
          </button>
        ))}
        {Object.keys(sel).length > 0 && <Button size="xs" variant="ghost" onClick={() => setSel({})}>Clear filters</Button>}
        {Object.keys(sel).length === 0 && <span className="mr-auto text-xs text-slate-500">Tip: click any item, customer or HM/MM slice to filter every chart.</span>}
        <DateRangePicker range={range} onChange={setRange} />
      </div>
      {d && <MissingData items={d.missing} />}
      <Grid cols={4}>
        <StatCard label="Production weight" value={k && num(k.weight.value, 0)} unit="kg" change={k?.weight.changePct} loading={!k} sub={k && `${num(k.qty.value, 0)} castings · ${k.heats.value} heats`} accent />
        <StatCard label={tp ? `Monthly target · ${tp.label}` : 'Monthly target'} value={tp?.achievementPct !== null && tp?.achievementPct !== undefined ? pct(tp.achievementPct) : '—'} loading={!k}
          tone={tp?.achievementPct !== null && tp?.achievementPct !== undefined && tp.achievementPct < tp.expectedPct * 0.9 ? 'warning' : undefined}
          sub={tp?.target ? `${num(tp.actual, 0)} of ${num(tp.target, 0)} kg · ${pct(tp.expectedPct, 0)} of month gone` : 'Set it in Production → Targets'} />
        <StatCard label="Efficiency (good / gross)" value={k?.efficiencyPct !== null && k ? pct(k.efficiencyPct) : '—'} loading={!k} sub={k && `${num(k.goodWeight.value, 0)} kg good`} />
        <StatCard label="Pending production" value={k && num(k.pendingProductionWeight, 0)} unit="kg" loading={!k} sub={k && `${num(k.pendingProductionQty, 0)} pcs on open POs`} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Production trend" subtitle="kg — HM and MM stacked">{!d ? <LoadingBlock /> : <TrendChart data={d.trend} granularity={d.granularity} stacked series={[{ key: 'hm', name: 'HM', type: 'bar' }, { key: 'mm', name: 'MM', type: 'bar' }]} unit="kg" dp={0} />}</Card>
        <Card title="HM / MM split">{!d ? <LoadingBlock /> : <Donut data={d.byHmMm} nameKey="type" valueKey="weight" unit="kg" dp={0} activeId={sel.hmMm?.id} onSelect={(r) => toggle('hmMm', r.type, r.type)} />}</Card>
        <Card title="Target vs actual" subtitle="Monthly, kg">{!d ? <LoadingBlock /> : <TrendChart data={d.targetVsActual.map((t) => ({ date: t.month, actual: t.actual, target: t.target }))} granularity="month" series={[{ key: 'actual', name: 'Actual', type: 'bar' }, { key: 'target', name: 'Target', type: 'line', dashed: true }]} unit="kg" dp={0} />}</Card>
        <Card title="Item-wise production" subtitle="good casting kg — click to filter">{!d ? <LoadingBlock /> : <BarList data={d.byItem} labelKey="item" idKey="itemId" valueKey="weight" unit="kg" dp={0} activeId={sel.itemId?.id} onSelect={(r) => toggle('itemId', r.itemId, r.item)} />}</Card>
        <Card title="Customer-wise production" subtitle="good casting kg — click to filter">{!d ? <LoadingBlock /> : <BarList data={d.byCustomer} labelKey="customer" idKey="customerId" valueKey="weight" unit="kg" dp={0} activeId={sel.customerId?.id} onSelect={(r) => r.customerId && toggle('customerId', r.customerId, r.customer)} />}</Card>
      </div>
      <Grid cols={2}>
        <StatCard label="Capacity utilisation" value={k?.utilisationPct !== null && k ? pct(k.utilisationPct) : '—'} loading={!k} sub={k?.capacityKg ? `of ${num(k.capacityKg, 0)} kg furnace capacity` : 'Set machine capacity to enable'} />
        <StatCard label="Planned (AMS) weight" value={k?.plannedWeight !== null && k ? num(k.plannedWeight, 0) : '—'} unit={k?.plannedWeight ? 'kg' : undefined} loading={!k} sub="Monthly plans overlapping this period" />
      </Grid>
      <Card noPad title="Heat-wise production" subtitle="Latest heats in the period">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.byHeat} emptyTitle="No heats" columns={[{ key: 'heatNo', header: 'Heat' }, { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'items', header: 'Items', align: 'right' }, { key: 'qty', header: 'Castings', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 1) }, { key: 'goodWeight', header: 'Good weight', align: 'right', cell: (r) => kg(r.goodWeight, 1) }, { key: 'yield', header: 'Good %', align: 'right', accessor: (r) => (r.weight ? `${((r.goodWeight / r.weight) * 100).toFixed(1)}%` : '—') }]} />}</Card>
    </div>
  );
}

/** Fixed monthly production target — one figure per month; achievement = good casting weight produced in that month. */
function Targets() {
  const canEdit = useCan('production.plan.manage');
  const [year, setYear] = useState(dayjs().year());
  const [edit, setEdit] = useState({}); // month -> { targetWeight, targetQty, remarks }
  const q = useQuery({ queryKey: ['production', 'targets', year], queryFn: () => get('/production/targets', { year }) });
  const save = useMut(({ month, body }) => put(`/production/targets/${month}`, body), {
    success: 'Monthly target saved', invalidate: [['production'], ['analytics'], ['dashboard']],
    onSuccess: (_r, v) => setEdit((e) => { const n = { ...e }; delete n[v.month]; return n; }),
  });
  const d = q.data;
  const toneOf = (m) => (m.achievementPct === null ? 'brand' : m.state === 'CLOSED' ? (m.achievementPct >= 100 ? 'success' : m.achievementPct >= 90 ? 'warning' : 'danger') : (m.achievementPct >= m.expectedPct ? 'success' : m.achievementPct >= m.expectedPct * 0.9 ? 'warning' : 'danger'));
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <Card noPad title="Monthly production targets" subtitle="One fixed target per month. Every dashboard (Today, This week, This month) shows how much of the month's target is complete — good casting weight from the 1st of the month."
      actions={<div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => setYear(year - 1)}>‹ {year - 1}</Button>
        <span className="px-2 text-sm font-semibold">{year}</span>
        <Button size="sm" variant="ghost" onClick={() => setYear(year + 1)}>{year + 1} ›</Button>
      </div>}>
      {!d ? <LoadingBlock /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-700">
              <th className="px-4 py-2">Month</th><th className="px-3 py-2 text-right">Target (kg)</th><th className="px-3 py-2 text-right">Target (pcs)</th>
              <th className="px-3 py-2 text-right">Good weight produced</th><th className="px-3 py-2 text-right">Castings</th><th className="w-64 px-3 py-2">Completion</th><th className="px-3 py-2">Remarks</th><th className="px-3 py-2" />
            </tr></thead>
            <tbody>
              {d.months.map((m) => {
                const e = edit[m.month];
                return (
                  <tr key={m.month} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="px-4 py-2 font-medium">{m.label}{m.state === 'RUNNING' && <span className="ml-2 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-950 dark:text-brand-300">CURRENT</span>}</td>
                    <td className="px-3 py-1.5 text-right">{e ? <Input className="h-8 w-28 text-right" inputMode="decimal" autoFocus value={e.targetWeight} onChange={(ev) => setEdit({ ...edit, [m.month]: { ...e, targetWeight: ev.target.value } })} /> : <span className="tabular">{m.target ? num(m.target, 0) : <span className="text-slate-300">not set</span>}</span>}</td>
                    <td className="px-3 py-1.5 text-right">{e ? <Input className="h-8 w-24 text-right" inputMode="numeric" value={e.targetQty} onChange={(ev) => setEdit({ ...edit, [m.month]: { ...e, targetQty: ev.target.value } })} /> : <span className="tabular">{m.targetQty ? num(m.targetQty, 0) : '—'}</span>}</td>
                    <td className="tabular px-3 py-2 text-right font-semibold">{m.state === 'FUTURE' ? '—' : kg(m.actual, 0)}</td>
                    <td className="tabular px-3 py-2 text-right">{m.state === 'FUTURE' ? '—' : num(m.qty, 0)}</td>
                    <td className="px-3 py-2">{m.target && m.state !== 'FUTURE' ? (
                      <div>
                        <Progress value={m.actual} max={m.target} tone={toneOf(m)} />
                        <p className="mt-0.5 text-[11px] text-slate-500"><b className="text-slate-700 dark:text-slate-200">{pct(m.achievementPct)}</b> complete{m.state === 'RUNNING' ? ` · ${pct(m.expectedPct, 0)} of month gone · ${kg(Math.max(0, m.target - m.actual), 0)} to go` : ''}</p>
                      </div>) : <span className="text-xs text-slate-400">{m.state === 'FUTURE' ? 'Not started' : 'Set a target'}</span>}</td>
                    <td className="px-3 py-1.5">{e ? <Input className="h-8" value={e.remarks} onChange={(ev) => setEdit({ ...edit, [m.month]: { ...e, remarks: ev.target.value } })} /> : <span className="text-xs text-slate-500">{m.remarks}</span>}</td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap">{canEdit && (e
                      ? <><Button size="xs" variant="ghost" onClick={() => setEdit((x) => { const n = { ...x }; delete n[m.month]; return n; })}>Cancel</Button><Button size="xs" variant="primary" loading={save.isPending} onClick={() => save.mutate({ month: m.month, body: e })}>Save</Button></>
                      : <Button size="xs" variant="ghost" onClick={() => setEdit({ ...edit, [m.month]: { targetWeight: m.target ?? '', targetQty: m.targetQty ?? '', remarks: m.remarks } })}>{m.target ? 'Edit' : 'Set target'}</Button>)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="font-semibold"><td className="px-4 py-2">Year {d.year}</td><td className="tabular px-3 py-2 text-right">{num(d.totals.target, 0)}</td><td /><td className="tabular px-3 py-2 text-right">{kg(d.totals.actual, 0)}</td><td colSpan={4} /></tr></tfoot>
          </table>
        </div>
      )}
    </Card>
  );
}
