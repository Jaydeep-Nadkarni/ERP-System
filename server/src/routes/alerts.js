'use strict';
const express = require('express');
const { prisma } = require('../config/prisma');
const alerts = require('../services/alertService');
const notifications = require('../services/notificationService');
const { requirePermission, hasPermission } = require('../middleware/auth');
const { ALERT_CATEGORY_PERMISSION } = require('../config/permissions');
const { audit } = require('../services/auditService');
const { asyncHandler, forbidden, notFound } = require('../utils/errors');
const { parsePaging, paged } = require('../utils/query');
const { ctxOf } = require('./helpers');

/** Categories a user may see (department-specific alert visibility). */
const visibleCategories = (user) => Object.entries(ALERT_CATEGORY_PERMISSION).filter(([, p]) => hasPermission(user, p)).map(([c]) => c);

const alertRouter = express.Router();
alertRouter.get('/', requirePermission('alerts.view'), asyncHandler(async (req, res) => {
  const paging = parsePaging(req.query);
  const cats = visibleCategories(req.user);
  const where = { category: { in: req.query.category ? String(req.query.category).split(',').filter((c) => cats.includes(c)) : cats } };
  where.status = req.query.status ? { in: String(req.query.status).split(',') } : { not: 'RESOLVED' };
  if (req.query.severity) where.severity = { in: String(req.query.severity).split(',') };
  if (req.query.search) where.OR = [{ title: { contains: req.query.search, mode: 'insensitive' } }, { message: { contains: req.query.search, mode: 'insensitive' } }];
  const [rows, total, counts] = await prisma.$transaction([
    prisma.alert.findMany({ where, orderBy: [{ status: 'asc' }, { lastSeenAt: 'desc' }], skip: paging.skip, take: paging.take }),
    prisma.alert.count({ where }),
    prisma.alert.groupBy({ by: ['category', 'severity'], where: { status: { not: 'RESOLVED' }, category: { in: cats } }, _count: true, orderBy: { category: 'asc' } }),
  ]);
  res.json({ ...paged(rows, total, paging), counts: counts.map((c) => ({ category: c.category, severity: c.severity, count: c._count })) });
}));

async function loadVisible(req) {
  const a = await prisma.alert.findUnique({ where: { id: Number(req.params.id) } });
  if (!a) throw notFound('Alert');
  if (!visibleCategories(req.user).includes(a.category)) throw forbidden();
  return a;
}
alertRouter.post('/:id/acknowledge', requirePermission('alerts.manage'), asyncHandler(async (req, res) => {
  const before = await loadVisible(req);
  const a = await alerts.acknowledge(before.id, req.user.id);
  await audit(null, ctxOf(req), { action: 'ACKNOWLEDGE', entity: 'alert', entityId: a.id, module: 'alerts', before: { status: before.status }, after: { status: a.status } });
  res.json(a);
}));
alertRouter.post('/:id/resolve', requirePermission('alerts.manage'), asyncHandler(async (req, res) => {
  const before = await loadVisible(req);
  const a = await alerts.manualResolve(before.id, req.user.id, req.body?.note);
  await audit(null, ctxOf(req), { action: 'RESOLVE', entity: 'alert', entityId: a.id, module: 'alerts', before: { status: before.status }, after: { status: a.status }, reason: req.body?.note });
  res.json(a);
}));
alertRouter.post('/scan', requirePermission('alerts.manage'), asyncHandler(async (_req, res) => {
  await require('../jobs/scheduler').runAlertScan();
  res.json({ ok: true });
}));

const notificationRouter = express.Router();
notificationRouter.get('/', asyncHandler(async (req, res) => res.json(await notifications.list(req.user.id, req.query))));
notificationRouter.post('/read', asyncHandler(async (req, res) => res.json(await notifications.markRead(req.user.id, req.body?.ids || []))));
notificationRouter.post('/read-all', asyncHandler(async (req, res) => res.json(await notifications.markAllRead(req.user.id))));
notificationRouter.get('/preferences', asyncHandler(async (req, res) => res.json(await notifications.getPreferences(req.user.id))));
notificationRouter.put('/preferences', asyncHandler(async (req, res) => res.json(await notifications.savePreferences(req.user.id, req.body?.preferences || []))));

module.exports = { alertRouter, notificationRouter };
