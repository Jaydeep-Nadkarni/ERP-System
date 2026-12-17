import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { BarChart3, Briefcase, CalendarCheck, ClipboardList, FileText, HardHat, IndianRupee, Lock, Save, Users, Wallet } from 'lucide-react';
import { OfficeStaff, Muster, LabourCost, SalarySlips } from './LabourCost';
import { get, post } from '../../services/api';
import { useCan } from '../../context/AuthContext';
import { useMut, exportUrl } from '../../hooks/useApi';
import { PageHeader, NavTabs, Grid, Segmented } from '../../components/ui/Layout';
import { Card, StatCard } from '../../components/ui/Card';
import { DataTable } from '../../components/data/DataTable';
import { ResourcePage } from '../../components/data/ResourcePage';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Field';
import { ErrorState, LoadingBlock, EmptyState, MissingData } from '../../components/ui/Feedback';
import { DateRangePicker, useDateRange } from '../../components/ui/DateRange';
import { TrendChart, BarList, Donut } from '../../components/charts/Charts';
import { num, inr, todayIso, pct } from '../../utils/format';

const EMPLOYEE_COLUMNS = [
  { key: 'employeeCode', header: 'Code', width: 100 }, { key: 'name', header: 'EMPLOYEE NAME', required: true, width: 200 },
  { key: 'designation', header: 'DESIGNATION', type: 'select', width: 150, options: ['Helper', 'Sand mixing', 'Molder', 'Machine Molder', 'Core man', 'Furnace operator', 'Fettler', 'Supervisor', 'Office staff'].map((v) => ({ value: v, label: v })) },
  { key: 'departmentId', header: 'Department', type: 'lookup', source: 'departments', display: (r) => r.department?.name, width: 140 },
  { key: 'reportType', header: 'REPORT TYPE', type: 'select', width: 130, options: ['daily wage', 'contract', 'contract MM', 'staff'].map((v) => ({ value: v, label: v })) },
  { key: 'salaryType', header: 'SALARY TYPE', type: 'select', width: 120, options: ['WEEKLY', 'MONTHLY'].map((v) => ({ value: v, label: v })) },
  { key: 'pfApplicable', header: 'PF', type: 'bool', width: 60 }, { key: 'esiApplicable', header: 'ESI', type: 'bool', width: 60 },
  { key: 'status', header: 'STATUS', type: 'select', width: 120, options: ['ACTIVE', 'RESIGNED', 'TERMINATED', 'ON_LEAVE'].map((v) => ({ value: v, label: v })) },
  { key: 'joiningDate', header: 'Joined', type: 'date', width: 120 }, { key: 'leavingDate', header: 'Left', type: 'date', width: 120 },
  { key: 'phone', header: 'Phone', width: 130 },
];
const SALARY_COLUMNS = [
  { key: 'employeeId', header: 'Employee', type: 'lookup', source: 'employees', display: (r) => r.employee?.name, required: true, width: 200 },
  { key: 'effectiveFrom', header: 'Effective from', type: 'date', required: true, width: 130 },
  { key: 'salaryRate', header: 'SALARY RATE', type: 'number', required: true, width: 120 },
  { key: 'rateUnit', header: 'Rate unit', type: 'select', width: 120, options: [{ value: 'PER_DAY', label: 'per day' }, { value: 'PER_MONTH', label: 'per month' }, { value: 'PER_KG', label: 'per kg' }, { value: 'PER_PIECE', label: 'per piece' }] },
  { key: 'workingHours', header: 'WORKING HRS', type: 'number', width: 110 },
  { key: 'otType', header: 'OT TYPE', type: 'select', width: 110, options: [{ value: 'fixed', label: 'fixed' }, { value: 'per hour', label: 'per hour' }] },
  { key: 'otRate', header: 'OT RATE', type: 'number', width: 100 }, { key: 'transportAllowance', header: 'TRANSPORT ALLOWANCE', type: 'number', width: 170 },
  { key: 'hra', header: 'HRA (staff / month)', type: 'number', width: 150 }, { key: 'conveyance', header: 'Conveyance (month)', type: 'number', width: 150 }, { key: 'otherAllowance', header: 'Other allowance (month)', type: 'number', width: 170 },
  { key: 'remarks', header: 'Remarks', width: 200 },
];

export default function Hr() {
  const canSalary = useCan('hr.salary.view');
  const canAtt = useCan('hr.attendance.manage');
  return (
    <>
      <PageHeader title="HR" subtitle="Employee master, attendance and overtime. Pay data is visible only to authorised HR users." icon={Users} />
      <NavTabs items={[
        { to: 'employees', label: 'Workers', icon: Users }, { to: 'staff', label: 'Office staff', icon: Briefcase },
        ...(canAtt ? [{ to: 'attendance', label: 'Attendance', icon: CalendarCheck }, { to: 'muster', label: 'Monthly muster', icon: ClipboardList }] : []),
        ...(canSalary ? [{ to: 'labour-cost', label: 'Labour cost', icon: IndianRupee }, { to: 'slips', label: 'Salary slips', icon: FileText }, { to: 'salary', label: 'Salary structures', icon: Wallet }, { to: 'wages', label: 'Wage estimate', icon: IndianRupee }] : []),
        { to: 'analytics', label: 'Analytics', icon: BarChart3 },
      ]} />
      <Routes>
        <Route index element={<Navigate to="employees" replace />} />
        <Route path="employees" element={<ResourcePage resource="employees" rowLabel="employee" columns={EMPLOYEE_COLUMNS} newRowDefaults={{ status: 'ACTIVE', reportType: 'daily wage', salaryType: 'WEEKLY' }} />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="staff" element={<OfficeStaff />} />
        <Route path="muster" element={canAtt || canSalary ? <Muster /> : <Restricted />} />
        <Route path="labour-cost" element={canSalary ? <LabourCost /> : <Restricted />} />
        <Route path="slips" element={canSalary ? <SalarySlips /> : <Restricted />} />
        <Route path="salary" element={canSalary ? <ResourcePage resource="salary-structures" rowLabel="salary structure" columns={SALARY_COLUMNS} newRowDefaults={{ rateUnit: 'PER_DAY', effectiveFrom: todayIso() }} /> : <Restricted />} />
        <Route path="wages" element={canSalary ? <Wages /> : <Restricted />} />
        <Route path="analytics" element={<HrDashboard />} />
      </Routes>
    </>
  );
}

const Restricted = () => <EmptyState icon={Lock} title="Restricted" message="Salary information requires the hr.salary.view permission." />;
const ATT = ['PRESENT', 'HALF_DAY', 'ABSENT', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF'];

function Attendance() {
  const [d, setD] = useState(todayIso());
  const [group, setGroup] = useState('labour');
  const q = useQuery({ queryKey: ['hr', 'attendance', d, group], queryFn: () => get('/hr/attendance/sheet', { date: d, group }) });
  const std = Number(q.data?.standardHours) || 10;
  const [rows, setRows] = useState([]);
  useEffect(() => { if (q.data) setRows(q.data.rows.map((r) => ({ ...r, hoursWorked: r.hoursWorked ?? '', otHours: r.otHours ?? '', outputQty: r.outputQty ?? '' }))); }, [q.data]);
  const save = useMut((b) => post('/hr/attendance', b), { success: (r) => `Attendance saved for ${r.saved} employee(s)`, invalidate: [['hr']] });
  const setRow = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch, _dirty: true } : r)));
  const dirty = rows.filter((r) => r._dirty).length;
  const hoursFor = (s) => (s === 'PRESENT' ? std : s === 'HALF_DAY' ? std / 2 : 0);
  const staff = group === 'staff';
  const marked = rows.filter((r) => r.status).length;
  return (
    <Card noPad title={staff ? 'Office staff attendance' : 'Labour attendance'} subtitle={`${staff ? 'White-collar staff' : 'Workers and contract labour'} · normal shift ${std} h (Present = ${std} h, Half day = ${std / 2} h) · ${marked}/${rows.length} marked`}
      actions={<>
        <Segmented value={group} onChange={(g) => { if (dirty && !window.confirm('Unsaved attendance changes will be lost. Switch sheet?')) return; setGroup(g); }}
          options={[{ value: 'labour', label: <span className="inline-flex items-center gap-1"><HardHat className="size-3.5" />Labour</span> }, { value: 'staff', label: <span className="inline-flex items-center gap-1"><Briefcase className="size-3.5" />Office staff</span> }]} />
        <Input type="date" className="h-8 w-44" value={d} max={todayIso()} onChange={(e) => setD(e.target.value)} />
        <Button size="sm" onClick={() => setRows(rows.map((r) => (r.status ? r : { ...r, status: 'PRESENT', hoursWorked: std, _dirty: true })))}>Mark unmarked present</Button>
        <Button size="sm" variant="primary" icon={Save} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate({ date: d, rows: rows.filter((r) => r.status).map((r) => ({ employeeId: r.employeeId, status: r.status, hoursWorked: r.hoursWorked, otHours: r.otHours, outputQty: r.outputQty, remarks: r.remarks })) })}>Save ({dirty})</Button>
      </>}>
      {q.isLoading ? <LoadingBlock /> : q.isError ? <ErrorState error={q.error} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead><tr className="table-head"><th className="px-3 py-2">Employee</th><th className="px-2">Designation</th>{!staff && <th className="px-2">Type</th>}<th className="px-2">Status</th><th className="w-24 px-2 text-right">Hours</th><th className="w-24 px-2 text-right">OT hrs</th>{!staff && <th className="w-28 px-2 text-right">Output (kg/pcs)</th>}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.employeeId} className={`border-b border-slate-100 dark:border-slate-800 ${r._dirty ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}`}>
                  <td className="px-3 py-1.5"><div className="font-medium">{r.name}</div><div className="text-[11px] text-slate-400">{r.employeeCode}</div></td>
                  <td className="px-2">{r.designation}</td>{!staff && <td className="px-2 text-slate-500">{r.reportType}</td>}
                  <td className="px-2 py-1">
                    <div className="flex flex-wrap gap-1">
                      {ATT.slice(0, 4).map((s) => <button key={s} type="button" onClick={() => setRow(i, { status: s, hoursWorked: hoursFor(s) })} className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${r.status === s ? 'bg-brand-700 text-white ring-brand-700' : 'text-slate-600 ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700'}`}>{s.replace('_', ' ')}</button>)}
                    </div>
                  </td>
                  <td className="px-2 py-1"><input className="input h-7 text-right" placeholder={r.status ? '' : String(std)} value={r.hoursWorked} onChange={(e) => setRow(i, { hoursWorked: e.target.value })} /></td>
                  <td className="px-2 py-1"><input className="input h-7 text-right" value={r.otHours} onChange={(e) => setRow(i, { otHours: e.target.value })} /></td>
                  {!staff && <td className="px-2 py-1"><input className="input h-7 text-right" disabled={!String(r.reportType || '').startsWith('contract')} value={r.outputQty} onChange={(e) => setRow(i, { outputQty: e.target.value })} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <EmptyState title={staff ? 'No active office staff' : 'No active workers'} message={staff ? 'Add white-collar staff under HR → Office staff.' : undefined} />}
        </div>
      )}
    </Card>
  );
}

function Wages() {
  const [from, setFrom] = useState(dayjs().startOf('month').format('YYYY-MM-DD'));
  const [to, setTo] = useState(todayIso());
  const q = useQuery({ queryKey: ['hr', 'wages', from, to], queryFn: () => get('/hr/wages', { from, to }) });
  return (
    <Card noPad title="Wage estimate" subtitle="Estimate from attendance × salary structure (daily wage: days × rate + OT; contract: output × rate). Not a payroll calculation."
      actions={<><Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} /><Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} /></>}>
      <DataTable data={q.data?.rows || []} loading={q.isLoading} error={q.error} footer onExport={(f) => exportUrl('/hr/wages', { from, to }, f)} columns={[
        { key: 'employeeCode', header: 'Code' }, { key: 'name', header: 'Employee' }, { key: 'designation', header: 'Designation' }, { key: 'reportType', header: 'Type' },
        { key: 'rate', header: 'Rate', align: 'right', cell: (r) => `${num(r.rate, 2)} ${r.rateUnit?.replace('PER_', '/').toLowerCase() || ''}` },
        { key: 'presentDays', header: 'Days', align: 'right', cell: (r) => r.presentDays + r.halfDays * 0.5 }, { key: 'otHours', header: 'OT hrs', align: 'right' },
        { key: 'outputQty', header: 'Output', align: 'right', cell: (r) => num(r.outputQty, 0) },
        { key: 'basic', header: 'Basic', align: 'right', cell: (r) => num(r.basic, 0), footer: (x) => num(x.reduce((a, r) => a + r.basic, 0), 0) },
        { key: 'overtime', header: 'OT', align: 'right', cell: (r) => num(r.overtime, 0), footer: (x) => num(x.reduce((a, r) => a + r.overtime, 0), 0) },
        { key: 'total', header: 'Total (₹)', align: 'right', cell: (r) => <b>{num(r.total, 0)}</b>, footer: (x) => inr(x.reduce((a, r) => a + r.total, 0)) },
      ]} />
    </Card>
  );
}

function HrDashboard() {
  const { range, setRange, params } = useDateRange('last30');
  const q = useQuery({ queryKey: ['analytics', 'hr', params], queryFn: () => get('/analytics/hr', params) });
  const d = q.data;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><DateRangePicker range={range} onChange={setRange} /></div>
      {d && <MissingData items={d.missing} />}
      <Grid cols={4}>
        <StatCard label="Active employees" value={d?.kpis.active} loading={!d} sub={d && `${d.kpis.total} total · ${d.kpis.resigned} resigned`} />
        <StatCard label="Attendance" value={d?.kpis.attendancePct !== null && d ? pct(d.kpis.attendancePct) : '—'} loading={!d} />
        <StatCard label="Overtime" value={d && num(d.kpis.otHours, 0)} unit="h" loading={!d} />
        <StatCard label="Joined / left" value={d && `${d.kpis.joined} / ${d.kpis.left}`} loading={!d} />
      </Grid>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Daily attendance">{!d ? <LoadingBlock /> : <TrendChart data={d.attendance} stacked series={[{ key: 'present', name: 'Present', type: 'bar' }, { key: 'halfDay', name: 'Half day', type: 'bar' }, { key: 'absent', name: 'Absent / leave', type: 'bar' }]} dp={0} />}</Card>
        <Card title="By designation">{!d ? <LoadingBlock /> : <BarList data={d.byDesignation} labelKey="designation" valueKey="count" dp={0} />}</Card>
        <Card title="By department">{!d ? <LoadingBlock /> : <Donut data={d.byDepartment} nameKey="department" valueKey="count" dp={0} />}</Card>
        <Card title="By report type">{!d ? <LoadingBlock /> : <Donut data={d.byReportType} nameKey="report_type" valueKey="count" dp={0} />}</Card>
        <Card title="Salary summary" subtitle={d?.salary ? 'Estimate for the period' : 'Restricted'}>
          {!d ? <LoadingBlock /> : !d.salary ? <EmptyState icon={Lock} title="Restricted" className="py-6" /> : (
            <div><div className="tabular text-3xl font-semibold">{inr(d.salary.estimatedTotal)}</div><div className="text-xs text-slate-500">{d.salary.employeesPaid} employees</div>
              <ul className="mt-3 space-y-1 text-sm">{d.salary.byReportType.map((r) => <li key={r.reportType} className="flex justify-between"><span>{r.reportType}</span><span className="tabular">{inr(r.total)}</span></li>)}</ul></div>
          )}
        </Card>
      </div>
    </div>
  );
}
