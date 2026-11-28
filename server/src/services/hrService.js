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

async function attendanceSheet(date, departmentId) {
  const d = toDate(date);
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null, status: 'ACTIVE', ...(departmentId ? { departmentId: Number(departmentId) } : {}) },
    select: { id: true, employeeCode: true, name: true, designation: true, reportType: true, attendance: { where: { date: d } } },
    orderBy: { name: 'asc' },
  });
  return employees.map((e) => ({ employeeId: e.id, employeeCode: e.employeeCode, name: e.name, designation: e.designation, reportType: e.reportType, ...(e.attendance[0] || {}), id: e.attendance[0]?.id }));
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
