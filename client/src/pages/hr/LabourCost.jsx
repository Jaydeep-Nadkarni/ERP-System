import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { toast } from 'sonner';
import { AlertTriangle, Briefcase, Download, FileText, IndianRupee, Pencil, Plus, Printer, Save, Users } from 'lucide-react';
import { api, get, post, put, errorMessage } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, exportUrl } from '../../hooks/useApi';
import { Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Field, Input, Select, Checkbox, ReadValue } from '../../components/ui/Field';
import { SearchSelect } from '../../components/ui/SearchSelect';
import { Modal } from '../../components/ui/Modal';
import { ErrorState, LoadingBlock, EmptyState } from '../../components/ui/Feedback';
import { TrendChart, Donut } from '../../components/charts/Charts';
import { num, inr, date, todayIso } from '../../utils/format';

const thisMonth = () => dayjs().format('YYYY-MM');
const MonthPicker = ({ value, onChange }) => <Input type="month" className="h-8 w-40" value={value} max={thisMonth()} onChange={(e) => e.target.value && onChange(e.target.value)} />;
const CAT_TONE = { OFFICE_STAFF: 'violet', WORKER: 'info', CONTRACT: 'warning' };

/* ───────────────────────── office staff ───────────────────────── */
const blankStaff = () => ({ name: '', employeeCode: '', designation: '', departmentId: null, status: 'ACTIVE', joiningDate: todayIso(), phone: '', pfApplicable: true, esiApplicable: false, basic: '', hra: '', conveyance: '', otherAllowance: '', effectiveFrom: todayIso(), remarks: '' });

function StaffForm({ open, onClose, row, canSalary }) {
  const [f, setF] = useState(blankStaff());
  useEffect(() => {
    if (!open) return;
    if (row) {
      setF({
        name: row.name, employeeCode: row.employeeCode, designation: row.designation || '', departmentId: row.departmentId, status: row.status, joiningDate: row.joiningDate?.slice(0, 10) || '',
        phone: row.phone || '', pfApplicable: row.pfApplicable, esiApplicable: row.esiApplicable, remarks: row.remarks || '',
        basic: row.salary?.basic ?? '', hra: row.salary?.hra ?? '', conveyance: row.salary?.conveyance ?? '', otherAllowance: row.salary?.otherAllowance ?? '', effectiveFrom: dayjs().startOf('month').format('YYYY-MM-DD'),
      });
    } else setF(blankStaff());
  }, [open, row]);
  const n = (v) => Number(v) || 0;
  const gross = n(f.basic) + n(f.hra) + n(f.conveyance) + n(f.otherAllowance);
  const save = useMut((b) => (row ? put(`/hr/staff/${row.id}`, b) : post('/hr/staff', b)), { success: row ? 'Office staff updated' : 'Office staff added', invalidate: [['hr'], ['analytics']], onSuccess: onClose });
  const body = () => {
    const b = { ...f };
    if (!canSalary) ['basic', 'hra', 'conveyance', 'otherAllowance', 'effectiveFrom'].forEach((k) => delete b[k]);
    return b;
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title={row ? `Edit ${row.name}` : 'Add office staff'} subtitle="White-collar staff on a fixed monthly salary. A pay change is saved as a new salary structure from the effective date, so history is kept."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.name.trim()} onClick={() => save.mutate(body())}>Save</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Code" hint="Blank = automatic"><Input value={f.employeeCode} onChange={(e) => setF({ ...f, employeeCode: e.target.value })} /></Field>
          <Field label="Designation"><Input value={f.designation} list="staff-desig" onChange={(e) => setF({ ...f, designation: e.target.value })} placeholder="Accountant, Supervisor…" />
            <datalist id="staff-desig">{['Accountant', 'Office assistant', 'Supervisor', 'Manager', 'Purchase officer', 'Store keeper', 'Quality engineer', 'Dispatch clerk', 'HR executive', 'Director'].map((d) => <option key={d} value={d} />)}</datalist>
          </Field>
          <Field label="Department"><SearchSelect source="departments" value={f.departmentId} onChange={(v) => setF({ ...f, departmentId: v })} /></Field>
          <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED']} /></Field>
          <Field label="Joining date"><Input type="date" value={f.joiningDate} onChange={(e) => setF({ ...f, joiningDate: e.target.value })} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <div className="flex items-end gap-4 pb-2"><Checkbox label="PF" checked={f.pfApplicable} onChange={(e) => setF({ ...f, pfApplicable: e.target.checked })} /><Checkbox label="ESI" checked={f.esiApplicable} onChange={(e) => setF({ ...f, esiApplicable: e.target.checked })} /></div>
        </div>
        {canSalary ? (
          <div className="rounded-xl border border-dashed border-brand-200 p-3 dark:border-brand-900">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">Monthly salary (₹)</p>
            <div className="grid gap-3 sm:grid-cols-5">
              <Field label="Basic"><Input inputMode="decimal" value={f.basic} onChange={(e) => setF({ ...f, basic: e.target.value })} /></Field>
              <Field label="HRA"><Input inputMode="decimal" value={f.hra} onChange={(e) => setF({ ...f, hra: e.target.value })} /></Field>
              <Field label="Conveyance"><Input inputMode="decimal" value={f.conveyance} onChange={(e) => setF({ ...f, conveyance: e.target.value })} /></Field>
              <Field label="Other allowance"><Input inputMode="decimal" value={f.otherAllowance} onChange={(e) => setF({ ...f, otherAllowance: e.target.value })} /></Field>
              <Field label="Effective from"><Input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field>
            </div>
            <div className="mt-2 flex gap-6"><ReadValue label="Monthly gross" value={inr(gross)} mono /><ReadValue label="Annual gross" value={inr(gross * 12)} mono /></div>
          </div>
        ) : <p className="text-xs text-slate-500">Salary fields need the hr.salary.view / hr.salary.manage permissions.</p>}
      </div>
    </Modal>
  );
}

export function OfficeStaff() {
  const canSalary = useCan('hr.salary.view');
  const canEdit = useCan('hr.manage');
  const [edit, setEdit] = useState(undefined); // undefined closed · null new · row
  const q = useQuery({ queryKey: ['hr', 'staff'], queryFn: () => get('/hr/staff') });
  const rows = q.data || [];
  const active = rows.filter((r) => r.status === 'ACTIVE');
  const sum = (k) => active.reduce((a, r) => a + (r.salary?.[k] || 0), 0);
  return (
    <div className="space-y-4">
      <Grid cols={4}>
        <StatCard label="Office staff" value={active.length} sub={`${rows.length - active.length} inactive`} loading={q.isLoading} accent />
        {canSalary && <StatCard label="Monthly gross" value={inr(sum('gross'))} loading={q.isLoading} />}
        {canSalary && <StatCard label="Monthly cost to company" value={inr(sum('ctc'))} loading={q.isLoading} sub="incl. employer PF / ESI" />}
        {canSalary && <StatCard label="Annual cost" value={inr(sum('annualCtc'))} loading={q.isLoading} />}
      </Grid>
      <Card noPad title="Office staff (white collar)" subtitle="Fixed monthly salary — included in Labour cost every month"
        actions={canEdit && <Button size="sm" variant="primary" icon={Plus} onClick={() => setEdit(null)}>Add office staff</Button>}>
        <DataTable data={rows} loading={q.isLoading} error={q.error} footer emptyTitle="No office staff yet" emptyMessage="Add white-collar staff with their monthly salary." onRowClick={canEdit ? setEdit : undefined}
          columns={[
            { key: 'employeeCode', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'designation', header: 'Designation' }, { key: 'department', header: 'Department', accessor: (r) => r.department?.name },
            { key: 'joiningDate', header: 'Joined', cell: (r) => date(r.joiningDate) }, { key: 'status', header: 'Status', cell: (r) => <Badge tone={r.status === 'ACTIVE' ? 'success' : 'neutral'}>{r.status}</Badge> },
            ...(canSalary ? [
              ...[['basic', 'Basic'], ['hra', 'HRA'], ['conveyance', 'Conveyance'], ['otherAllowance', 'Other'], ['gross', 'Gross / month'], ['employerPf', 'Employer PF'], ['employerEsi', 'Employer ESI'], ['ctc', 'CTC / month']].map(([k, h]) => ({
                key: k, header: h, align: 'right', accessor: (r) => r.salary?.[k] ?? null, cell: (r) => (r.salary ? (k === 'ctc' ? <b>{num(r.salary[k], 0)}</b> : num(r.salary[k], 0)) : '—'),
                footer: (x) => num(x.filter((r) => r.status === 'ACTIVE').reduce((a, r) => a + (r.salary?.[k] || 0), 0), 0),
              })),
              { key: 'effectiveFrom', header: 'Pay from', accessor: (r) => r.salary?.effectiveFrom, cell: (r) => date(r.salary?.effectiveFrom) },
            ] : []),
            { key: 'act', header: '', sortable: false, cell: () => canEdit && <Pencil className="size-3.5 text-slate-400" /> },
          ]} />
      </Card>
      <StaffForm open={edit !== undefined} row={edit} onClose={() => setEdit(undefined)} canSalary={canSalary} />
    </div>
  );
}

/* ───────────────────────── monthly muster ───────────────────────── */
export function Muster() {
  const [month, setMonth] = useState(thisMonth());
  const [group, setGroup] = useState('');
  const q = useQuery({ queryKey: ['hr', 'muster', month], queryFn: () => get('/hr/muster', { month }) });
  const [rows, setRows] = useState([]);
  useEffect(() => { if (q.data) setRows(q.data.rows.map((r) => ({ ...r, daysWorked: r.daysWorked ?? '', otHours: r.otHours ?? '', outputQty: r.outputQty ?? '', incentive: r.incentive ?? '' }))); }, [q.data]);
  const save = useMut((b) => post('/hr/muster', b), { success: 'Muster saved — labour cost updated', invalidate: [['hr']] });
  const setRow = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch, _dirty: true } : r)));
  const dirty = rows.filter((r) => r._dirty).length;
  const fillFromAttendance = () => setRows(rows.map((r) => (r.attendance && r.daysWorked === '' ? { ...r, daysWorked: r.attendance.present, otHours: r.attendance.ot || r.otHours, outputQty: r.attendance.output || r.outputQty, _dirty: true } : r)));
  const fillStandard = () => setRows(rows.map((r) => (r.category !== 'CONTRACT' && r.daysWorked === '' ? { ...r, daysWorked: r.category === 'OFFICE_STAFF' ? q.data.daysInMonth : q.data.standardDays, _dirty: true } : r)));
  const inputCls = 'input h-7 w-24 text-right';
  return (
    <Card noPad title="Monthly muster" subtitle="Days worked, overtime and output per person for the month. This drives the labour cost (no pay amounts here)."
      actions={<>
        <Segmented value={group} onChange={setGroup} options={[{ value: '', label: 'Everyone' }, { value: 'labour', label: 'Labour' }, { value: 'staff', label: 'Office staff' }]} />
        <MonthPicker value={month} onChange={setMonth} />
        <Button size="sm" onClick={fillStandard}>Fill standard days</Button>
        <Button size="sm" onClick={fillFromAttendance}>Fill from attendance</Button>
        <Button size="sm" variant="primary" icon={Save} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate({ month, rows: rows.filter((r) => r._dirty).map(({ employeeId, daysWorked, otHours, outputQty, incentive, remarks }) => ({ employeeId, daysWorked, otHours, outputQty, incentive, remarks })) })}>Save{dirty ? ` (${dirty})` : ''}</Button>
      </>}>
      {q.isLoading ? <LoadingBlock /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="table-head"><th className="px-3 py-2">Employee</th><th className="px-2">Designation</th><th className="px-2">Category</th><th className="px-2 text-right">Days worked</th><th className="px-2 text-right">OT hrs</th><th className="px-2 text-right">Output (kg/pcs)</th><th className="px-2 text-right">Incentive ₹</th><th className="px-2">Remarks</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (group === 'staff' && r.category !== 'OFFICE_STAFF') || (group === 'labour' && r.category === 'OFFICE_STAFF') ? null : (
                <tr key={r.employeeId} className={`border-b border-slate-100 dark:border-slate-800 ${r._dirty ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}`}>
                  <td className="px-3 py-1.5"><div className="font-medium">{r.name}</div><div className="text-[11px] text-slate-400">{r.employeeCode}{r.attendance ? ` · attendance ${r.attendance.present} d` : ''}</div></td>
                  <td className="px-2">{r.designation}</td>
                  <td className="px-2"><Badge tone={CAT_TONE[r.category]}>{r.category === 'OFFICE_STAFF' ? 'Office staff' : r.category === 'CONTRACT' ? 'Contract' : 'Worker'}</Badge></td>
                  <td className="px-2 py-1 text-right"><input className={inputCls} value={r.daysWorked} placeholder={r.category === 'OFFICE_STAFF' ? 'full month' : ''} onChange={(e) => setRow(i, { daysWorked: e.target.value })} /></td>
                  <td className="px-2 py-1 text-right"><input className={inputCls} value={r.otHours} onChange={(e) => setRow(i, { otHours: e.target.value })} /></td>
                  <td className="px-2 py-1 text-right"><input className={inputCls} disabled={r.category !== 'CONTRACT'} value={r.outputQty} onChange={(e) => setRow(i, { outputQty: e.target.value })} /></td>
                  <td className="px-2 py-1 text-right"><input className={inputCls} value={r.incentive} onChange={(e) => setRow(i, { incentive: e.target.value })} /></td>
                  <td className="px-2 py-1"><input className="input h-7" value={r.remarks} onChange={(e) => setRow(i, { remarks: e.target.value })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState title="No employees on the rolls this month" />}
        </div>
      )}
    </Card>
  );
}

/* ───────────────────────── labour cost ───────────────────────── */
export function LabourCost() {
  const [month, setMonth] = useState(thisMonth());
  const q = useQuery({ queryKey: ['hr', 'labour-cost', month], queryFn: () => get('/hr/labour-cost', { month }) });
  const t = useQuery({ queryKey: ['hr', 'labour-trend', month.slice(0, 4)], queryFn: () => get('/hr/labour-cost/trend', { year: month.slice(0, 4) }) });
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const cat = (k) => d?.byCategory.find((c) => c.category === k);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Total labour cost = office staff salaries + daily-wage workers + contract workers, with employer PF / ESI.</p>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      {d?.notes?.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><b>Estimate:</b> {d.notes.join(' ')}</div>}
      <Grid cols={4}>
        <StatCard label={`Total labour cost · ${d?.label || ''}`} value={d && inr(d.totals.cost)} loading={!d} sub={d && `${d.totals.headcount} people · PF ${inr(d.totals.employerPf)} · ESI ${inr(d.totals.employerEsi)}`} accent />
        <StatCard label="Office staff (white collar)" value={d && inr(cat('OFFICE_STAFF')?.cost || 0)} loading={!d} sub={d && `${cat('OFFICE_STAFF')?.headcount || 0} people`} icon={Briefcase} />
        <StatCard label="Workers + contract" value={d && inr((cat('WORKER')?.cost || 0) + (cat('CONTRACT')?.cost || 0))} loading={!d} sub={d && `${(cat('WORKER')?.headcount || 0) + (cat('CONTRACT')?.headcount || 0)} people`} icon={Users} />
        <StatCard label="Labour cost per kg" value={d?.totals.costPerKg !== null && d ? `₹${num(d.totals.costPerKg, 2)}` : '—'} loading={!d} sub={d && `${num(d.totals.goodKg, 0)} kg good castings`} icon={IndianRupee} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Labour cost by month" subtitle={`₹ — ${month.slice(0, 4)}`}>
          {!t.data ? <LoadingBlock /> : <TrendChart data={t.data.map((x) => ({ date: `${x.month}-01`, ...x }))} granularity="month" stacked unit="₹" dp={0}
            series={[{ key: 'OFFICE_STAFF', name: 'Office staff', type: 'bar' }, { key: 'WORKER', name: 'Workers', type: 'bar' }, { key: 'CONTRACT', name: 'Contract', type: 'bar' }]} />}
        </Card>
        <Card title="Split">{!d ? <LoadingBlock /> : <Donut data={d.byCategory.filter((c) => c.cost > 0)} nameKey="label" valueKey="cost" unit="₹" dp={0} />}</Card>
      </div>
      <Card noPad title="Per person" subtitle="Drag across a column to add up any rows">
        <DataTable data={d?.rows || []} loading={!d} footer dense onExport={(f) => exportUrl('/hr/labour-cost', { month }, f)} columns={[
          { key: 'employeeCode', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'designation', header: 'Designation' },
          { key: 'categoryLabel', header: 'Category', cell: (r) => <Badge tone={CAT_TONE[r.category]}>{r.categoryLabel}</Badge> },
          { key: 'rate', header: 'Rate', align: 'right', cell: (r) => (r.rateUnit ? `${num(r.rate, 2)} ${r.rateUnit.replace('PER_', '/').toLowerCase()}` : '—') },
          { key: 'days', header: 'Days', align: 'right' }, { key: 'otHours', header: 'OT h', align: 'right' }, { key: 'output', header: 'Output', align: 'right' },
          ...[['basic', 'Basic / wages'], ['allowances', 'Allowances'], ['overtime', 'OT'], ['transport', 'Transport'], ['incentive', 'Incentive'], ['gross', 'Gross'], ['employerPf', 'Empr PF'], ['employerEsi', 'Empr ESI'], ['cost', 'Cost to company']].map(([k, h]) => ({
            key: k, header: h, align: 'right', cell: (r) => (k === 'cost' ? <b>{num(r[k], 0)}</b> : num(r[k], 0)), footer: (x) => num(x.reduce((a, r) => a + r[k], 0), 0),
          })),
          { key: 'basis', header: 'Basis', cell: (r) => (r.flag ? <Badge tone="warning">{r.flag}</Badge> : <span className="text-xs text-slate-500">{r.basis}</span>) },
        ]} />
      </Card>
    </div>
  );
}

/* ───────────────────────── salary slips ───────────────────────── */
async function openSlipPdf(params, download) {
  const r = await api.get('/hr/salary-slips/pdf', { params, responseType: 'blob' });
  const url = URL.createObjectURL(new Blob([r.data], { type: 'application/pdf' }));
  if (download) {
    const a = document.createElement('a');
    a.href = url; a.download = params.employeeId ? `Salary slip ${params.employeeId} ${params.month}.pdf` : `Salary slips ${params.month}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
  } else window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function SalarySlips() {
  const [month, setMonth] = useState(dayjs().subtract(1, 'month').format('YYYY-MM'));
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(null);
  const q = useQuery({ queryKey: ['hr', 'slips', month, category], queryFn: () => get('/hr/salary-slips', { month, category: category || undefined }) });
  const slips = q.data?.slips || [];
  const drafts = slips.filter((s) => s.draft).length;
  const run = async (key, params, download) => {
    setBusy(key);
    try { await openSlipPdf({ month, ...params }, download); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <div className="space-y-4">
      <Grid cols={4}>
        <StatCard label="Slips" value={num(slips.length, 0)} icon={FileText} sub={q.data?.monthLabel} />
        <StatCard label="Total net pay" value={inr(slips.reduce((a, s) => a + s.net, 0))} icon={IndianRupee} />
        <StatCard label="Total gross" value={inr(slips.reduce((a, s) => a + s.gross, 0))} icon={IndianRupee} />
        <StatCard label="Drafts" value={num(drafts, 0)} icon={AlertTriangle} tone={drafts ? 'warning' : undefined} sub={drafts ? 'muster incomplete' : 'all ready'} />
      </Grid>
      <Card noPad title="Salary slips" subtitle="Standard slip with company logo for any month, one A4 page per person. Figures come from salary structures + monthly muster. Slips with missing days / output are marked DRAFT."
        actions={<>
          <Segmented value={category} onChange={setCategory} options={[{ value: '', label: 'Everyone' }, { value: 'OFFICE_STAFF', label: 'Office staff' }, { value: 'WORKER', label: 'Workers' }, { value: 'CONTRACT', label: 'Contract' }]} />
          <MonthPicker value={month} onChange={setMonth} />
          <Button size="sm" icon={Download} disabled={!slips.length} loading={busy === 'all-dl'} onClick={() => run('all-dl', { category: category || undefined }, true)}>Download all</Button>
          <Button size="sm" variant="primary" icon={Printer} disabled={!slips.length} loading={busy === 'all'} onClick={() => run('all', { category: category || undefined })}>Open all slips</Button>
        </>}>
        <DataTable data={slips} loading={q.isLoading} error={q.error} footer columns={[
          { key: 'employeeCode', header: 'Code' }, { key: 'name', header: 'Employee', cell: (r) => <span className="font-medium">{r.name}</span> },
          { key: 'designation', header: 'Designation' }, { key: 'category', header: 'Category' },
          { key: 'daysPaid', header: 'Days paid', align: 'right', cell: (r) => (r.daysPaid ?? '—') },
          { key: 'gross', header: 'Gross', align: 'right', cell: (r) => inr(r.gross, 2), footer: (x) => inr(x.reduce((a, r) => a + r.gross, 0)) },
          { key: 'totalDeductions', header: 'Deductions', align: 'right', cell: (r) => inr(r.totalDeductions, 2), footer: (x) => inr(x.reduce((a, r) => a + r.totalDeductions, 0)) },
          { key: 'net', header: 'Net pay', align: 'right', cell: (r) => <b>{inr(r.net, 2)}</b>, footer: (x) => inr(x.reduce((a, r) => a + r.net, 0)) },
          { key: 'draft', header: 'State', cell: (r) => (r.draft ? <Badge tone="warning" title={r.flag || ''}>Draft · {r.flag || 'muster missing'}</Badge> : <Badge tone="success">Ready</Badge>) },
          { key: 'act', header: '', sortable: false, cell: (r) => (
            <div className="flex justify-end gap-1">
              <Button size="xs" variant="ghost" icon={Printer} loading={busy === r.employeeId} onClick={() => run(r.employeeId, { employeeId: r.employeeId })}>Slip</Button>
              <Button size="xs" variant="ghost" icon={Download} onClick={() => run(`dl${r.employeeId}`, { employeeId: r.employeeId }, true)} title="Download PDF" />
            </div>
          ) },
        ]} />
      </Card>
    </div>
  );
}
