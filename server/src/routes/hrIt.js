'use strict';
const express = require('express');
const hrSvc = require('../services/hrService');
const itSvc = require('../services/itService');
const { requirePermission, hasPermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dateOpt, decOpt, id, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { exportIfRequested, ctxOf } = require('./helpers');

// ───────────── HR ─────────────
const hr = express.Router();
hr.get('/attendance/sheet', requirePermission('hr.attendance.manage'), asyncHandler(async (req, res) => res.json(await hrSvc.attendanceSheet(req.query.date, req.query.departmentId))));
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
