'use strict';
const express = require('express');
const hrSvc = require('../services/hrService');
const slipSvc = require('../services/salarySlipService');
const { audit } = require('../services/auditService');
const itSvc = require('../services/itService');
const { requirePermission, requireAnyPermission, hasPermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dateOpt, decOpt, id, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { exportIfRequested, ctxOf } = require('./helpers');

// ───────────── HR ─────────────
const hr = express.Router();
// group = staff (office / white collar) | labour (workers + contract) — separate sheets; standard shift hours pre-filled
hr.get('/attendance/sheet', requirePermission('hr.attendance.manage'), asyncHandler(async (req, res) => res.json(await hrSvc.attendanceSheet(req.query.date, req.query.departmentId, req.query.group))));
hr.post('/attendance', requirePermission('hr.attendance.manage'), validate(z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rows: z.array(z.object({ employeeId: id(), status: z.enum(['PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF']).nullable().optional(), hoursWorked: decOpt({ min: 0 }), otHours: decOpt({ min: 0 }), outputQty: decOpt({ min: 0 }), remarks: strOpt() })).min(1),
})), asyncHandler(async (req, res) => res.json(await hrSvc.saveAttendance(ctxOf(req), req.body))));
hr.get('/payroll', requirePermission('hr.salary.view'), asyncHandler(async (req, res) => {
  const rows = await hrSvc.payroll();
  if (await exportIfRequested(req, res, rows, { name: 'EMPLOYEE MASTER', columns: [
    { header: 'Code', key: 'employeeCode' }, { header: 'EMPLOYEE NAME', key: 'name' }, { header: 'DESIGNATION', key: 'designation' }, { header: 'REPORT TYPE', key: 'reportType' },
    { header: 'SALARY RATE', get: (r) => r.salary?.salaryRate }, { header: 'Rate unit', get: (r) => r.salary?.rateUnit }, { header: 'WORKING HRS', get: (r) => r.salary?.workingHours },
    { header: 'OT TYPE', get: (r) => r.salary?.otType }, { header: 'OT RATE', get: (r) => r.salary?.otRate }, { header: 'TRANSPORT ALLOWANCE', get: (r) => r.salary?.transportAllowance },
    { header: 'PF', get: (r) => (r.pfApplicable ? 'YES' : 'NO') }, { header: 'ESI', get: (r) => (r.esiApplicable ? 'YES' : 'NO') }, { header: 'SALARY TYPE', key: 'salaryType' }, { header: 'STATUS', key: 'status' },
  ] })) return;
  res.json(rows);
}));
hr.get('/wages', requirePermission('hr.salary.view'), asyncHandler(async (req, res) => {
  const data = await hrSvc.wageEstimate(req.query);
  if (await exportIfRequested(req, res, data.rows, { name: 'Wage estimate', title: `Wage estimate ${data.from} to ${data.to} (estimate, not payroll)` })) return;
  res.json(data);
}));
// salary slips (PDF, company logo) for any month — pay data, so hr.salary.view only; every generation is audited
const slipQuery = (q) => ({
  employeeIds: q.employeeIds ? String(q.employeeIds).split(',').map(Number).filter(Boolean) : q.employeeId ? [Number(q.employeeId)] : undefined,
  category: ['OFFICE_STAFF', 'WORKER', 'CONTRACT'].includes(q.category) ? q.category : undefined,
});
hr.get('/salary-slips', requirePermission('hr.salary.view'), asyncHandler(async (req, res) => res.json(await slipSvc.slipData(req.query.month, slipQuery(req.query)))));
hr.get('/salary-slips/pdf', requirePermission('hr.salary.view'), asyncHandler(async (req, res) => {
  const q = slipQuery(req.query);
  await audit(null, ctxOf(req), { action: 'EXPORT', entity: 'salarySlip', entityId: String(req.query.month), module: 'hr', after: { month: req.query.month, ...q } });
  await slipSvc.slipsPdf(req.query.month, q, res);
}));
// monthly muster (what was worked — no pay data) and labour cost (pay data)
const month = z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM');
hr.get('/muster', requireAnyPermission('hr.attendance.manage', 'hr.salary.view'), asyncHandler(async (req, res) => res.json(await hrSvc.musterSheet(req.query.month))));
hr.post('/muster', requireAnyPermission('hr.attendance.manage', 'hr.salary.manage'), validate(z.object({
  month,
  rows: z.array(z.object({ employeeId: id(), daysWorked: decOpt({ min: 0, max: 31 }), otHours: decOpt({ min: 0 }), outputQty: decOpt({ min: 0 }), incentive: decOpt({ min: 0 }), remarks: strOpt() })).min(1),
})), asyncHandler(async (req, res) => res.json(await hrSvc.saveMuster(ctxOf(req), req.body))));
hr.get('/labour-cost', requirePermission('hr.salary.view'), asyncHandler(async (req, res) => {
  const data = await hrSvc.labourCost(req.query.month);
  if (await exportIfRequested(req, res, data.rows, { name: 'Labour cost', title: `Labour cost ${data.label}${data.estimate ? ' (contains estimates)' : ''}`, columns: [
    { header: 'Code', key: 'employeeCode' }, { header: 'Name', key: 'name' }, { header: 'Designation', key: 'designation' }, { header: 'Category', key: 'categoryLabel' },
    { header: 'Rate unit', key: 'rateUnit' }, { header: 'Rate', key: 'rate' }, { header: 'Days', key: 'days' }, { header: 'OT hrs', key: 'otHours' }, { header: 'Output', key: 'output' },
    { header: 'Basic / wages', key: 'basic' }, { header: 'Allowances', key: 'allowances' }, { header: 'Overtime', key: 'overtime' }, { header: 'Transport', key: 'transport' }, { header: 'Incentive', key: 'incentive' },
    { header: 'Gross', key: 'gross' }, { header: 'Employer PF', key: 'employerPf' }, { header: 'Employer ESI', key: 'employerEsi' }, { header: 'Cost to company', key: 'cost' }, { header: 'Basis', key: 'basis' },
  ] })) return;
  res.json(data);
}));
hr.get('/labour-cost/trend', requirePermission('hr.salary.view'), asyncHandler(async (req, res) => res.json(await hrSvc.labourTrend(req.query.year))));

// office staff (white collar)
hr.get('/staff', requirePermission('hr.view'), asyncHandler(async (req, res) => res.json(await hrSvc.staffList(hasPermission(req.user, 'hr.salary.view')))));
const staffSchema = z.object({
  name: z.string().trim().min(2), employeeCode: strOpt(20), designation: strOpt(80), departmentId: z.coerce.number().int().positive().nullable().optional(),
  status: z.enum(['ACTIVE', 'RESIGNED', 'TERMINATED', 'ON_LEAVE']).optional(), joiningDate: strOpt(10), leavingDate: strOpt(10), phone: strOpt(30),
  pfApplicable: z.boolean().optional(), esiApplicable: z.boolean().optional(), remarks: strOpt(),
  basic: decOpt({ min: 0 }), hra: decOpt({ min: 0 }), conveyance: decOpt({ min: 0 }), otherAllowance: decOpt({ min: 0 }), effectiveFrom: strOpt(10), salaryRemarks: strOpt(),
});
const staffPerm = (req, _res, next) => (req.body?.basic !== undefined && req.body?.basic !== null && req.body?.basic !== '' ? requirePermission('hr.manage', 'hr.salary.manage') : requirePermission('hr.manage'))(req, _res, next);
hr.post('/staff', staffPerm, validate(staffSchema), asyncHandler(async (req, res) => res.status(201).json(await hrSvc.saveStaff(ctxOf(req), req.body))));
hr.put('/staff/:id', staffPerm, validate(staffSchema), asyncHandler(async (req, res) => res.json(await hrSvc.saveStaff(ctxOf(req), req.body, Number(req.params.id)))));

hr.get('/employees/:id', requirePermission('hr.view'), asyncHandler(async (req, res) => res.json(await hrSvc.employeeDetail(req.params.id, hasPermission(req.user, 'hr.salary.view')))));

// ───────────── IT ─────────────
const it = express.Router();
it.use(requirePermission('it.view'));
it.get('/overview', asyncHandler(async (_req, res) => res.json(await itSvc.overview())));
it.get('/logs', asyncHandler(async (req, res) => res.json(itSvc.logTail({ lines: Math.min(1000, Number(req.query.lines) || 200), level: req.query.level }))));
it.post('/checks/run', requirePermission('it.manage'), asyncHandler(async (_req, res) => {
  await itSvc.checkServices();
  await itSvc.evaluateInfraAlerts();
  res.json(await itSvc.overview());
}));
it.post('/backups/scan', requirePermission('it.manage'), asyncHandler(async (_req, res) => res.json({ added: await itSvc.syncBackupsFromDisk() })));

module.exports = { hr, it, dateOpt };
