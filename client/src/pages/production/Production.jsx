import { useState } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, CalendarRange, ClipboardList, Factory, HardHat, Hourglass, Plus, Target, Trash2, Undo2 } from 'lucide-react';
import { get, post, del } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, usePagedList, exportUrl } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { ResourcePage } from '../../components/data/ResourcePage';
import { StatusBadge, Progress } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Textarea, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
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
        <Route path="targets" element={<ResourcePage resource="production-targets" rowLabel="target" newRowDefaults={{ periodType: 'MONTH', periodStart: dayjs().startOf('month').format('YYYY-MM-DD') }} columns={[
          { key: 'periodType', header: 'Period', type: 'select', options: [{ value: 'MONTH', label: 'Month' }, { value: 'DAY', label: 'Day' }], required: true, width: 100 },
          { key: 'periodStart', header: 'Period start', type: 'date', required: true, width: 130 },
          { key: 'mouldingType', header: 'HM/MM (blank = all)', type: 'select', options: [{ value: 'HM', label: 'HM' }, { value: 'MM', label: 'MM' }], width: 150 },
          { key: 'targetWeight', header: 'Target weight (kg)', type: 'number', width: 150 }, { key: 'targetQty', header: 'Target qty (pcs)', type: 'number', width: 140 }, { key: 'remarks', header: 'Remarks', width: 240 },
        ]} />} />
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
  const empty = { entryDate: todayIso(), shift: 'A', heatNo: '', itemId: null, poLineId: null, machineId: null, qty: '', boxes: '', remarks: '' };
  const [f, setF] = useState(empty);
  const item = useQuery({ queryKey: ['lookup', 'item', f.itemId], queryFn: () => get(`/lookups/items/${f.itemId}`), enabled: !!f.itemId });
  const line = useQuery({ queryKey: ['lookup', 'po-line', f.poLineId], queryFn: () => get(`/lookups/po-lines/${f.poLineId}`), enabled: !!f.poLineId });
  const i = item.data;
  const uw = line.data?.unitWeight ?? i?.unitWeight;
  const save = useMut((b) => post('/production/entries', b), { success: (r) => `Production ${r.entryNo} recorded — ${kg(r.weight, 1)}${r.status === 'PENDING' ? ' (awaiting approval)' : ''}`, invalidate: [['production'], ['po'], ['inventory', 'fg'], ['dashboard'], ['lookup']], onSuccess: () => { setF({ ...empty, entryDate: f.entryDate, shift: f.shift, heatNo: f.heatNo }); } });
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Record production" subtitle="Select the item (or a PO line). Customer, unit weight, core, mould and HM/MM come from the item master; weight is calculated on save."
      footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button variant="primary" loading={save.isPending} disabled={!f.itemId || !f.qty} onClick={() => save.mutate({ ...f, boxes: f.boxes === '' ? null : Number(f.boxes), heatNo: f.heatNo || null })}>Save & next</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Date" required><Input type="date" value={f.entryDate} max={todayIso()} onChange={(e) => setF({ ...f, entryDate: e.target.value })} /></Field>
          <Field label="Shift"><Select value={f.shift} onChange={(e) => setF({ ...f, shift: e.target.value })} options={['A', 'B', 'C', 'G']} /></Field>
          <Field label="Heat number" hint="Existing or new"><Input value={f.heatNo} onChange={(e) => setF({ ...f, heatNo: e.target.value.toUpperCase() })} /></Field>
          <Field label="Furnace / machine"><SearchSelect source="machines" value={f.machineId} onChange={(v) => setF({ ...f, machineId: v })} /></Field>
          <Field label="Item" required className="sm:col-span-2"><SearchSelect source="items" value={f.itemId} onChange={(v) => setF({ ...f, itemId: v, poLineId: null })} /></Field>
          <Field label="Against PO line" className="sm:col-span-2" hint={i ? `${i.openPoLines.length} open line(s) with pending production` : 'Select an item'}>
            <SearchSelect value={f.poLineId} disabled={!i} placeholder="Not linked (stock production)" onChange={(v) => setF({ ...f, poLineId: v })}
              options={(i?.openPoLines || []).map((l) => ({ value: l.id, label: l.poNumber, sub: `to produce ${num(l.pendingProductionQty, 0)} · committed ${date(l.committedDate)}` }))} />
          </Field>
        </div>
        {i && (
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/40 p-3 sm:grid-cols-6 dark:border-brand-900 dark:bg-brand-950/20">
            <ReadValue label="Customer" value={i.customer?.name} /><ReadValue label="Unit weight" value={kg(uw, 3)} mono /><ReadValue label="HM/MM" value={i.mouldingType} />
            <ReadValue label="Mould" value={i.moldType} /><ReadValue label="Core" value={i.coreRequired ? `${i.coreType} · ${kg(i.coreWeightTotal, 2)}` : 'No'} /><ReadValue label="FG stock" value={num(i.fgStock, 0)} mono />
            {line.data && <><ReadValue label="PO pending prod." value={num(line.data.pendingProductionQty, 0)} mono /><ReadValue label="PO committed" value={date(line.data.committedDate)} /></>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Quantity produced (pcs)" required><Input inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value, boxes: i?.qtyPerBox > 1 && e.target.value ? String(Math.ceil(Number(e.target.value) / i.qtyPerBox)) : f.boxes })} /></Field>
          <Field label="Boxes"><Input inputMode="numeric" value={f.boxes} onChange={(e) => setF({ ...f, boxes: e.target.value })} /></Field>
          <ReadValue label="Production weight" value={uw && f.qty ? kg(Number(f.qty) * Number(uw), 1) : '—'} mono className="pt-1" />
          <ReadValue label="Pouring weight (incl. RR)" value={i?.pouringWeight && f.qty ? kg(Number(f.qty) * Number(i.pouringWeight), 1) : '—'} mono className="pt-1" />
        </div>
        <Field label="Remarks"><Textarea rows={2} value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function Entries() {
  const canCreate = useCan('production.entry.create');
  const canApprove = useCan('production.entry.approve');
  const canReverse = useCan('production.reverse');
  const [open, setOpen] = useState(false);
  const [rev, setRev] = useState(null);
  const [status, setStatus] = useState('');
  const list = usePagedList(['production', 'entries'], '/production/entries', { pageSize: 50, filters: { status: status || undefined } });
  const decide = useMut(({ id, approve }) => post(`/production/entries/${id}/decision`, { approve }), { success: 'Decision recorded', invalidate: [['production'], ['po']] });
  const reverse = useMut(({ id, reason }) => post(`/production/entries/${id}/reverse`, { reason }), { success: 'Entry reversed', invalidate: [['production'], ['po'], ['inventory', 'fg']], onSuccess: () => setRev(null) });
  return (
    <Card noPad title="Production entries" actions={canCreate && <Button variant="primary" size="sm" icon={Plus} onClick={() => setOpen(true)}>Record production</Button>}>
      <DataTable server={list.server} data={list.rows} loading={list.query.isLoading} error={list.query.error} onExport={list.exportFile} dense
        toolbar={<Segmented value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'PENDING', label: 'Awaiting approval' }, { value: 'APPROVED', label: 'Approved' }]} />}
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
              {canReverse && <Button size="xs" variant="danger-ghost" className="opacity-0 group-hover:opacity-100" icon={Undo2} onClick={() => setRev(r)} />}
            </div>
          ) },
        ]} />
      <EntryForm open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog open={!!rev} onClose={() => setRev(null)} danger requireReason title={`Reverse ${rev?.entryNo}?`} message="Finished-goods stock and PO produced quantity are corrected. Inspections of this entry must be reversed first." confirmLabel="Reverse" loading={reverse.isPending} onConfirm={(reason) => reverse.mutate({ id: rev.id, reason })} />
    </Card>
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
  const q = useQuery({ queryKey: ['analytics', 'production', params], queryFn: () => get('/analytics/production', params) });
  const d = q.data;
  const k = d?.kpis;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      {d && <MissingData items={d.missing} />}
      <Grid cols={4}>
        <StatCard label="Production weight" value={k && num(k.weight.value, 0)} unit="kg" change={k?.weight.changePct} loading={!k} sub={k && `${num(k.qty.value, 0)} castings · ${k.heats.value} heats`} accent />
        <StatCard label="Target achievement" value={k?.achievementPct !== null && k?.achievementPct !== undefined ? pct(k.achievementPct) : '—'} loading={!k} sub={k?.target ? `of ${num(k.target, 0)} kg` : 'No target'} />
        <StatCard label="Efficiency (good / gross)" value={k?.efficiencyPct !== null && k ? pct(k.efficiencyPct) : '—'} loading={!k} sub={k && `${num(k.goodWeight.value, 0)} kg good`} />
        <StatCard label="Pending production" value={k && num(k.pendingProductionWeight, 0)} unit="kg" loading={!k} sub={k && `${num(k.pendingProductionQty, 0)} pcs on open POs`} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Production trend" subtitle="kg — HM and MM stacked">{!d ? <LoadingBlock /> : <TrendChart data={d.trend} granularity={d.granularity} stacked series={[{ key: 'hm', name: 'HM', type: 'bar' }, { key: 'mm', name: 'MM', type: 'bar' }]} unit="kg" dp={0} />}</Card>
        <Card title="HM / MM split">{!d ? <LoadingBlock /> : <Donut data={d.byHmMm} nameKey="type" valueKey="weight" unit="kg" dp={0} />}</Card>
        <Card title="Target vs actual" subtitle="Monthly, kg">{!d ? <LoadingBlock /> : <TrendChart data={d.targetVsActual.map((t) => ({ date: t.month, actual: t.actual, target: t.target }))} granularity="month" series={[{ key: 'actual', name: 'Actual', type: 'bar' }, { key: 'target', name: 'Target', type: 'line', dashed: true }]} unit="kg" dp={0} />}</Card>
        <Card title="Item-wise production" subtitle="kg">{!d ? <LoadingBlock /> : <BarList data={d.byItem} labelKey="item" valueKey="weight" unit="kg" dp={0} />}</Card>
        <Card title="Customer-wise production" subtitle="kg">{!d ? <LoadingBlock /> : <BarList data={d.byCustomer} labelKey="customer" valueKey="weight" unit="kg" dp={0} />}</Card>
      </div>
      <Grid cols={2}>
        <StatCard label="Capacity utilisation" value={k?.utilisationPct !== null && k ? pct(k.utilisationPct) : '—'} loading={!k} sub={k?.capacityKg ? `of ${num(k.capacityKg, 0)} kg furnace capacity` : 'Set machine capacity to enable'} />
        <StatCard label="Planned (AMS) weight" value={k?.plannedWeight !== null && k ? num(k.plannedWeight, 0) : '—'} unit={k?.plannedWeight ? 'kg' : undefined} loading={!k} sub="Monthly plans overlapping this period" />
      </Grid>
      <Card noPad title="Heat-wise production" subtitle="Latest heats in the period">{!d ? <LoadingBlock /> : <DataTable searchable={false} dense data={d.byHeat} emptyTitle="No heats" columns={[{ key: 'heatNo', header: 'Heat' }, { key: 'date', header: 'Date', cell: (r) => date(r.date) }, { key: 'items', header: 'Items', align: 'right' }, { key: 'qty', header: 'Castings', align: 'right', cell: (r) => num(r.qty, 0) }, { key: 'weight', header: 'Weight', align: 'right', cell: (r) => kg(r.weight, 1) }, { key: 'goodWeight', header: 'Good weight', align: 'right', cell: (r) => kg(r.goodWeight, 1) }, { key: 'yield', header: 'Good %', align: 'right', accessor: (r) => (r.weight ? `${((r.goodWeight / r.weight) * 100).toFixed(1)}%` : '—') }]} />}</Card>
    </div>
  );
}
