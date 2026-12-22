'use strict';
/** HR (BR-80..BR-83). Pay data lives in salary_structures and is only returned with hr.salary.view. */
const { prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const settings = require('./settingsService');
const { D, num, round } = require('../utils/decimal');
const { toDate, ymd, dayjs } = require('../utils/dates');
const { badRequest, notFound } = require('../utils/errors');

/** Bulk attendance for one date (upsert per employee). */
async function saveAttendance(ctx, { date, rows }) {
  const d = toDate(date);
  if (!d) throw badRequest('Date is required');
  if (!rows?.length) throw badRequest('No attendance rows');
  const res = await prisma.$transaction(async (tx) => {
    let n = 0;
    for (const r of rows) {
      if (!r.status) continue;
      const data = {
        status: r.status, hoursWorked: r.hoursWorked !== undefined && r.hoursWorked !== null && r.hoursWorked !== '' ? D(r.hoursWorked) : null,
        otHours: r.otHours ? D(r.otHours) : null, outputQty: r.outputQty ? D(r.outputQty) : null, remarks: r.remarks || null,
      };
      await tx.attendance.upsert({
        where: { employeeId_date: { employeeId: Number(r.employeeId), date: d } },
        create: { employeeId: Number(r.employeeId), date: d, createdById: ctx.user.id, ...data },
        update: data,
      });
      n++;
    }
    await audit(tx, ctx, { action: 'ATTENDANCE_SAVE', entity: 'attendance', entityId: ymd(d), module: 'hr', after: { date: ymd(d), rows: n } });
    return n;
  });
  return { saved: res };
}

async function attendanceSheet(date, departmentId, group) {
  const d = toDate(date);
  // Office staff = report type "staff"; everyone else (workers, contract) is labour
  const groupWhere = group === 'staff' ? { reportType: 'staff' } : group === 'labour' ? { OR: [{ reportType: null }, { reportType: { not: 'staff' } }] } : {};
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, status: 'ACTIVE', ...(departmentId ? { departmentId: Number(departmentId) } : {}), ...groupWhere },
    select: { id: true, employeeCode: true, name: true, designation: true, reportType: true, attendance: { where: { date: d } } },
    orderBy: { name: 'asc' },
  });
  const rows = employees.map((e) => ({ employeeId: e.id, employeeCode: e.employeeCode, name: e.name, designation: e.designation, reportType: e.reportType, ...(e.attendance[0] || {}), id: e.attendance[0]?.id }));
  if (!group) return rows; // older clients
  return { date: ymd(d), group, standardHours: Number(await settings.get('hr.standardShiftHours')) || 10, rows };
}

/** Employees with their current salary structure — only for hr.salary.view (route enforces). */
async function payroll() {
  const rows = await prisma.employee.findMany({
    where: { deletedAt: null },
    include: { department: { select: { name: true } }, salaryStructures: { orderBy: { effectiveFrom: 'desc' }, take: 1 } },
    orderBy: { name: 'asc' },
  });
  return rows.map(({ salaryStructures, ...e }) => ({ ...e, salary: salaryStructures[0] || null }));
}

/**
 * BR-81 wage estimate for a period: daily wage = present days × rate (+½ for half day) + OT;
 * contract = output qty × rate. Labelled as an estimate — not a payroll calculation.
 */
async function wageEstimate({ from, to }) {
  const f = toDate(from);
  const t = toDate(to);
  const contractUnit = await settings.get('hr.contractRateUnit');
  const emps = await prisma.employee.findMany({
    where: { deletedAt: null },
    include: { salaryStructures: { orderBy: { effectiveFrom: 'desc' } }, attendance: { where: { date: { gte: f, lte: t } } } },
  });
  const rows = emps.map((e) => {
    const s = e.salaryStructures.find((x) => x.effectiveFrom <= t) || e.salaryStructures[e.salaryStructures.length - 1];
    const present = e.attendance.filter((a) => a.status === 'PRESENT').length;
    const half = e.attendance.filter((a) => a.status === 'HALF_DAY').length;
    const ot = e.attendance.reduce((acc, a) => acc.plus(a.otHours || 0), D(0));
    const output = e.attendance.reduce((acc, a) => acc.plus(a.outputQty || 0), D(0));
    let base = D(0);
    let otAmt = D(0);
    if (s) {
      const unit = s.rateUnit;
      if (unit === 'PER_DAY') base = D(s.salaryRate).times(present + half * 0.5);
      else if (unit === 'PER_MONTH') base = D(s.salaryRate).times(dayjs.utc(t).diff(dayjs.utc(f), 'day') + 1).div(30);
      else base = D(s.salaryRate).times(output);
      if (s.otType === 'per hour' && s.workingHours && D(s.workingHours).gt(0)) otAmt = D(s.salaryRate).div(s.workingHours).times(ot);
      else if (s.otRate) otAmt = D(s.otRate).times(ot);
    }
    const days = present + half;
    const transport = s?.transportAllowance ? D(s.transportAllowance).times(days) : D(0);
    return {
      employeeId: e.id, employeeCode: e.employeeCode, name: e.name, designation: e.designation, reportType: e.reportType,
      rateUnit: s?.rateUnit || null, rate: s ? num(s.salaryRate, 2) : null, presentDays: present, halfDays: half, otHours: num(ot, 2), outputQty: num(output),
      basic: num(round(base, 2), 2), overtime: num(round(otAmt, 2), 2), transport: num(transport, 2), total: num(round(base.plus(otAmt).plus(transport), 2), 2),
    };
  }).filter((r) => r.presentDays || r.halfDays || r.outputQty);
  return { from: ymd(f), to: ymd(t), contractRateUnit: contractUnit, estimate: true, rows, total: rows.reduce((a, r) => a + r.total, 0) };
}

async function employeeDetail(id, canSeeSalary) {
  const e = await prisma.employee.findUnique({
    where: { id: Number(id) },
    include: { department: true, attendance: { orderBy: { date: 'desc' }, take: 60 }, ...(canSeeSalary ? { salaryStructures: { orderBy: { effectiveFrom: 'desc' } } } : {}) },
  });
  if (!e) throw notFound('Employee');
  return e;
}

module.exports = { saveAttendance, attendanceSheet, payroll, wageEstimate, employeeDetail };

// ───────────────────────────── labour cost (workers + office staff) ─────────────────────────────

const monthStart = (m) => {
  if (!/^\d{4}-\d{2}$/.test(String(m || ''))) throw badRequest('Month must be YYYY-MM');
  return dayjs.utc(`${m}-01`);
};
const isStaff = (e) => String(e.reportType || '').toLowerCase() === 'staff';
const categoryOf = (e, s) => (isStaff(e) ? 'OFFICE_STAFF' : s && ['PER_KG', 'PER_PIECE'].includes(s.rateUnit) ? 'CONTRACT' : 'WORKER');
const CATEGORY_LABEL = { OFFICE_STAFF: 'Office staff (white collar)', WORKER: 'Workers (daily wage)', CONTRACT: 'Contract (per kg / piece)' };

/** Employees on the rolls for at least one day of the month. */
async function employeesForMonth(start, end, include = {}) {
  const emps = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      OR: [{ joiningDate: null }, { joiningDate: { lte: end.toDate() } }],
      AND: [{ OR: [{ leavingDate: null }, { leavingDate: { gte: start.toDate() } }] }],
    },
    include: { department: { select: { id: true, name: true } }, salaryStructures: { orderBy: { effectiveFrom: 'desc' } }, ...include },
    orderBy: [{ reportType: 'asc' }, { name: 'asc' }],
  });
  // RESIGNED / TERMINATED without a leaving date are treated as gone
  return emps.filter((e) => !(['RESIGNED', 'TERMINATED'].includes(e.status) && !e.leavingDate));
}

/** Monthly muster sheet: one row per employee with what was worked (no pay data). */
async function musterSheet(month) {
  const start = monthStart(month); const end = start.endOf('month').startOf('day');
  const emps = await employeesForMonth(start, end, { musters: { where: { month: start.toDate() } } });
  const att = await prisma.attendance.groupBy({ by: ['employeeId', 'status'], where: { date: { gte: start.toDate(), lte: end.toDate() } }, _count: true, _sum: { otHours: true, outputQty: true } });
  const attBy = new Map();
  att.forEach((a) => {
    const x = attBy.get(a.employeeId) || { present: 0, ot: 0, output: 0 };
    if (a.status === 'PRESENT') x.present += a._count; if (a.status === 'HALF_DAY') x.present += a._count * 0.5;
    x.ot += num(a._sum.otHours || 0); x.output += num(a._sum.outputQty || 0);
    attBy.set(a.employeeId, x);
  });
  return {
    month: start.format('YYYY-MM'), daysInMonth: start.daysInMonth(), standardDays: Number(await settings.get('hr.standardWorkingDays')) || 26,
    rows: emps.map((e) => {
      const m = e.musters[0];
      const s = e.salaryStructures.find((x) => x.effectiveFrom <= end.toDate()) || e.salaryStructures[e.salaryStructures.length - 1];
      return {
        employeeId: e.id, employeeCode: e.employeeCode, name: e.name, designation: e.designation, department: e.department?.name, reportType: e.reportType,
        category: categoryOf(e, s), rateUnit: s?.rateUnit || null,
        daysWorked: m?.daysWorked !== null && m?.daysWorked !== undefined ? num(m.daysWorked) : null, otHours: m?.otHours !== null && m?.otHours !== undefined ? num(m.otHours) : null,
        outputQty: m?.outputQty !== null && m?.outputQty !== undefined ? num(m.outputQty) : null, incentive: m?.incentive !== null && m?.incentive !== undefined ? num(m.incentive) : null,
        remarks: m?.remarks || '', attendance: attBy.get(e.id) || null,
      };
    }),
  };
}

async function saveMuster(ctx, { month, rows }) {
  const start = monthStart(month);
  const nz = (v) => (v === null || v === undefined || v === '' ? null : D(v));
  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      const data = { daysWorked: nz(r.daysWorked), otHours: nz(r.otHours), outputQty: nz(r.outputQty), incentive: nz(r.incentive), remarks: r.remarks || null, updatedById: ctx.user.id };
      const empty = Object.entries(data).every(([k, v]) => k === 'updatedById' || v === null);
      const key = { employeeId_month: { employeeId: Number(r.employeeId), month: start.toDate() } };
      if (empty) await tx.monthlyMuster.deleteMany({ where: { employeeId: Number(r.employeeId), month: start.toDate() } });
      else await tx.monthlyMuster.upsert({ where: key, create: { employeeId: Number(r.employeeId), month: start.toDate(), ...data }, update: data });
    }
    await audit(tx, ctx, { action: 'UPDATE', entity: 'monthlyMuster', entityId: null, module: 'hr', after: { month: start.format('YYYY-MM'), rows: rows.length } });
  });
  return musterSheet(start.format('YYYY-MM'));
}

/**
 * Labour cost of a month = what the company pays for people:
 *  office staff  : (basic + HRA + conveyance + other) × paid days / days in month
 *  daily wage    : rate × days worked (+ OT, transport per day)
 *  contract      : rate × output (kg / pcs)
 *  + incentive, + employer PF (% of basic up to the ceiling) and ESI (% of gross when gross ≤ limit).
 * Days / OT / output come from the monthly muster, else daily attendance, else standard working days (flagged).
 */
async function labourCost(month) {
  const start = monthStart(month); const end = start.endOf('month').startOf('day');
  const dim = start.daysInMonth();
  const [stdDays, pfPct, pfCeil, esiPct, esiLimit] = await Promise.all(['hr.standardWorkingDays', 'hr.pfEmployerPct', 'hr.pfWageCeiling', 'hr.esiEmployerPct', 'hr.esiGrossLimit'].map((k) => settings.get(k).then(Number)));
  const emps = await employeesForMonth(start, end, {
    musters: { where: { month: start.toDate() } },
    attendance: { where: { date: { gte: start.toDate(), lte: end.toDate() } } },
  });
  const notes = new Set();
  const rows = emps.map((e) => {
    const s = e.salaryStructures.find((x) => x.effectiveFrom <= end.toDate()) || e.salaryStructures[e.salaryStructures.length - 1];
    const cat = categoryOf(e, s);
    const m = e.musters[0];
    const from = e.joiningDate && dayjs.utc(e.joiningDate).isAfter(start) ? dayjs.utc(e.joiningDate) : start;
    const to = e.leavingDate && dayjs.utc(e.leavingDate).isBefore(end) ? dayjs.utc(e.leavingDate) : end;
    const employedDays = Math.max(0, to.diff(from, 'day') + 1);
    const att = e.attendance;
    const attDays = att.filter((a) => a.status === 'PRESENT').length + att.filter((a) => a.status === 'HALF_DAY').length * 0.5;
    const attOt = att.reduce((a, x) => a + num(x.otHours || 0), 0);
    const attOut = att.reduce((a, x) => a + num(x.outputQty || 0), 0);
    let basis = 'muster';
    let days = m?.daysWorked !== null && m?.daysWorked !== undefined ? num(m.daysWorked) : null;
    if (days === null && att.length) { days = attDays; basis = 'attendance'; }
    const ot = m?.otHours !== null && m?.otHours !== undefined ? num(m.otHours) : attOt;
    let output = m?.outputQty !== null && m?.outputQty !== undefined ? num(m.outputQty) : null;
    if (output === null && attOut) { output = attOut; basis = 'attendance'; }
    const rate = s ? num(s.salaryRate, 4) : 0;
    let basic = 0; let allowances = 0; let otAmt = 0; let transport = 0; let flag = null; let parts = { hra: 0, conveyance: 0, otherAllowance: 0 };
    if (!s) { flag = 'No salary structure'; notes.add('Some employees have no salary structure (HR → Salary structures).'); }
    else if (s.rateUnit === 'PER_MONTH') {
      if (days === null) { days = employedDays; basis = employedDays < dim ? 'part month' : 'full month'; }
      const f = dim ? days / dim : 0;
      basic = rate * f;
      parts = { hra: num(s.hra || 0) * f, conveyance: num(s.conveyance || 0) * f, otherAllowance: num(s.otherAllowance || 0) * f };
      allowances = parts.hra + parts.conveyance + parts.otherAllowance;
      if (s.otRate) otAmt = num(s.otRate) * ot;
    } else if (s.rateUnit === 'PER_DAY') {
      if (days === null) { days = +(stdDays * (employedDays / dim)).toFixed(2); basis = 'assumed'; flag = `Assumed ${days} days`; notes.add(`Daily-wage days are assumed (${stdDays}/month) where no muster or attendance is entered — enter the monthly muster for exact cost.`); }
      basic = rate * days;
      if (s.otType === 'per hour' && s.workingHours && num(s.workingHours) > 0) otAmt = (rate / num(s.workingHours)) * ot;
      else if (s.otRate) otAmt = num(s.otRate) * ot;
      transport = num(s.transportAllowance || 0) * days;
    } else {
      if (output === null) { output = 0; basis = 'missing'; flag = 'Output not entered'; notes.add('Contract (per kg / piece) workers need their monthly output in the muster.'); }
      basic = rate * output;
      if (s.otRate) otAmt = num(s.otRate) * ot;
    }
    const incentive = num(m?.incentive || 0);
    const gross = basic + allowances + otAmt + transport + incentive;
    const pf = e.pfApplicable ? (Math.min(basic, pfCeil) * pfPct) / 100 : 0;
    const esi = e.esiApplicable && gross <= esiLimit ? (gross * esiPct) / 100 : 0;
    const r2 = (v) => +v.toFixed(2);
    return {
      employeeId: e.id, employeeCode: e.employeeCode, name: e.name, designation: e.designation, department: e.department?.name, category: cat, categoryLabel: CATEGORY_LABEL[cat],
      rateUnit: s?.rateUnit || null, rate, days, otHours: ot, output, basis, flag,
      basic: r2(basic), allowances: r2(allowances), hra: r2(parts.hra), conveyance: r2(parts.conveyance), otherAllowance: r2(parts.otherAllowance), overtime: r2(otAmt), transport: r2(transport), incentive: r2(incentive), gross: r2(gross),
      employerPf: r2(pf), employerEsi: r2(esi), cost: r2(gross + pf + esi),
    };
  });
  const byCat = Object.keys(CATEGORY_LABEL).map((k) => {
    const list = rows.filter((r) => r.category === k);
    return { category: k, label: CATEGORY_LABEL[k], headcount: list.length, cost: +list.reduce((a, r) => a + r.cost, 0).toFixed(2), gross: +list.reduce((a, r) => a + r.gross, 0).toFixed(2) };
  });
  const total = +rows.reduce((a, r) => a + r.cost, 0).toFixed(2);
  const [prod] = await prisma.$queryRaw`SELECT COALESCE(SUM(weight), 0) AS weight FROM reporting.fact_production WHERE date BETWEEN ${start.toDate()} AND ${end.toDate()}`;
  const goodKg = num(prod.weight, 2);
  return {
    month: start.format('YYYY-MM'), label: start.format('MMM YYYY'), estimate: rows.some((r) => r.basis === 'assumed' || r.flag), rows, byCategory: byCat,
    totals: {
      cost: total, gross: +rows.reduce((a, r) => a + r.gross, 0).toFixed(2), employerPf: +rows.reduce((a, r) => a + r.employerPf, 0).toFixed(2), employerEsi: +rows.reduce((a, r) => a + r.employerEsi, 0).toFixed(2),
      headcount: rows.length, goodKg, costPerKg: goodKg ? +(total / goodKg).toFixed(2) : null,
    },
    notes: [...notes],
  };
}

/** Labour cost of any date range: each month's cost × the share of its days inside the range. */
async function labourCostRange(from, to) {
  let m = dayjs.utc(from).startOf('month');
  const last = dayjs.utc(to).startOf('month');
  let total = 0;
  const months = [];
  while (!m.isAfter(last)) {
    const lc = await labourCost(m.format('YYYY-MM'));
    const s = m.isBefore(dayjs.utc(from)) ? dayjs.utc(from) : m;
    const eom = m.endOf('month').startOf('day');
    const e = eom.isAfter(dayjs.utc(to)) ? dayjs.utc(to) : eom;
    const share = (e.diff(s, 'day') + 1) / m.daysInMonth();
    total += lc.totals.cost * share;
    months.push({ month: lc.month, cost: lc.totals.cost, share: +share.toFixed(3), estimate: lc.estimate });
    m = m.add(1, 'month');
  }
  return { total: +total.toFixed(2), months, estimate: months.some((x) => x.estimate) };
}

async function labourTrend(year) {
  const y = Number(year) || dayjs.utc().year();
  const out = [];
  for (let i = 0; i < 12; i += 1) {
    const m = dayjs.utc(Date.UTC(y, i, 1));
    if (m.isAfter(dayjs.utc())) break;
    const lc = await labourCost(m.format('YYYY-MM'));
    out.push({ month: lc.month, label: lc.label, ...Object.fromEntries(lc.byCategory.map((c) => [c.category, c.cost])), total: lc.totals.cost, costPerKg: lc.totals.costPerKg, estimate: lc.estimate });
  }
  return out;
}

// ───────────────────────────── office staff (white collar) ─────────────────────────────

async function staffList(canSeeSalary) {
  const rows = await prisma.employee.findMany({
    where: { deletedAt: null, reportType: { equals: 'staff', mode: 'insensitive' } },
    include: { department: { select: { id: true, name: true } }, salaryStructures: { orderBy: { effectiveFrom: 'desc' }, take: 1 } },
    orderBy: { name: 'asc' },
  });
  const [pfPct, pfCeil, esiPct, esiLimit] = await Promise.all(['hr.pfEmployerPct', 'hr.pfWageCeiling', 'hr.esiEmployerPct', 'hr.esiGrossLimit'].map((k) => settings.get(k).then(Number)));
  return rows.map(({ salaryStructures, ...e }) => {
    const s = salaryStructures[0];
    if (!canSeeSalary || !s) return { ...e, salary: null };
    const basic = num(s.salaryRate, 2); const hra = num(s.hra || 0, 2); const conv = num(s.conveyance || 0, 2); const other = num(s.otherAllowance || 0, 2);
    const gross = basic + hra + conv + other;
    const pf = e.pfApplicable ? (Math.min(basic, pfCeil) * pfPct) / 100 : 0;
    const esi = e.esiApplicable && gross <= esiLimit ? (gross * esiPct) / 100 : 0;
    return { ...e, salary: { id: s.id, effectiveFrom: s.effectiveFrom, basic, hra, conveyance: conv, otherAllowance: other, gross: +gross.toFixed(2), employerPf: +pf.toFixed(2), employerEsi: +esi.toFixed(2), ctc: +(gross + pf + esi).toFixed(2), annualCtc: +((gross + pf + esi) * 12).toFixed(2) } };
  });
}

/** Create or update an office-staff member and (if pay changed) add a new salary structure effective from the given date. */
async function saveStaff(ctx, body, id) {
  const resources = require('./resourceService');
  const emp = {
    name: body.name, designation: body.designation || 'Office staff', departmentId: body.departmentId || null, reportType: 'staff', salaryType: 'MONTHLY',
    status: body.status || 'ACTIVE', joiningDate: body.joiningDate || null, leavingDate: body.leavingDate || null, phone: body.phone || null,
    pfApplicable: !!body.pfApplicable, esiApplicable: !!body.esiApplicable, remarks: body.remarks || null, ...(body.employeeCode ? { employeeCode: body.employeeCode } : {}),
  };
  const saved = id ? await resources.update(ctx, 'employees', id, emp, 'Office staff details') : await resources.create(ctx, 'employees', emp);
  if (body.basic !== undefined && body.basic !== null && body.basic !== '') {
    const last = await prisma.salaryStructure.findFirst({ where: { employeeId: saved.id }, orderBy: { effectiveFrom: 'desc' } });
    const same = last && [['salaryRate', 'basic'], ['hra', 'hra'], ['conveyance', 'conveyance'], ['otherAllowance', 'otherAllowance']].every(([a, b]) => num(last[a] || 0, 2) === Number(body[b] || 0)) && last.rateUnit === 'PER_MONTH';
    if (!same) {
      await resources.create(ctx, 'salary-structures', {
        employeeId: saved.id, effectiveFrom: body.effectiveFrom || body.joiningDate || ymd(dayjs.utc()), salaryRate: body.basic, rateUnit: 'PER_MONTH',
        hra: body.hra || null, conveyance: body.conveyance || null, otherAllowance: body.otherAllowance || null, remarks: body.salaryRemarks || 'Office staff monthly salary',
      });
    }
  }
  return saved;
}

module.exports.musterSheet = musterSheet;
module.exports.saveMuster = saveMuster;
module.exports.labourCost = labourCost;
module.exports.labourCostRange = labourCostRange;
module.exports.labourTrend = labourTrend;
module.exports.staffList = staffList;
module.exports.saveStaff = saveStaff;
