'use strict';
const router = require('express').Router();
const svc = require('../services/analyticsService');
const { requireAnyPermission, hasPermission } = require('../middleware/auth');
const { asyncHandler, badRequest } = require('../utils/errors');
const { exportIfRequested } = require('./helpers');

const SECTIONS = {
  management: { perms: ['analytics.view'], fn: (q) => svc.management(q) },
  production: { perms: ['production.view', 'analytics.view'], fn: (q) => svc.production(q) },
  quality: { perms: ['quality.view', 'analytics.view'], fn: (q) => svc.quality(q) },
  finance: { perms: ['finance.view'], fn: (q) => svc.finance(q) },
  'quality-explore': { perms: ['quality.view', 'analytics.view'], fn: (q) => svc.qualityExplore(q) },
  dispatch: { perms: ['dispatch.view', 'analytics.view'], fn: (q) => svc.dispatch(q) },
  purchase: { perms: ['purchase.view', 'analytics.view'], fn: (q) => svc.purchase(q) },
  inventory: { perms: ['inventory.view', 'analytics.view'], fn: (q) => svc.inventory(q) },
  hr: { perms: ['hr.view'], fn: (q, user) => svc.hr(q, hasPermission(user, 'hr.salary.view')) },
  sqpdcm: { perms: ['analytics.view', 'production.view', 'quality.view'], fn: (q) => svc.sqpdcm(q) },
};

const linkage = require('../services/linkageService');
const LINK_PERMS = ['analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'inventory.view', 'po.view', 'masters.view'];
router.get('/compare', requireAnyPermission('analytics.view', 'production.view', 'quality.view', 'dispatch.view', 'purchase.view', 'finance.view'), asyncHandler(async (req, res) => res.json(await require('../services/compareService').compare(req.query, req.user))));
router.get('/linkage/map', requireAnyPermission(...LINK_PERMS), asyncHandler(async (req, res) => res.json(await linkage.map(req.user))));
router.get('/linkage/heat', requireAnyPermission('production.view', 'quality.view', 'inventory.view', 'analytics.view'), asyncHandler(async (req, res) => res.json(await linkage.traceHeat(req.user, req.query.heatNo))));

router.get('/:section', (req, res, next) => {
  const s = SECTIONS[req.params.section];
  if (!s) return next(badRequest('Unknown analytics section'));
  return requireAnyPermission(...s.perms)(req, res, next);
}, asyncHandler(async (req, res) => {
  const data = await SECTIONS[req.params.section].fn(req.query, req.user);
  // ?export=xlsx&dataset=byItem exports any array inside the result (drill-down tables)
  if (req.query.export) {
    const ds = req.query.dataset;
    const rows = ds ? ds.split('.').reduce((o, k) => o?.[k], data) : null;
    if (!Array.isArray(rows)) throw badRequest('dataset must name an array in this analytics result');
    await exportIfRequested(req, res, rows, { name: `${req.params.section}-${ds}`, title: `${req.params.section} · ${ds} · ${data.range?.label || ''}` });
    return;
  }
  res.json(data);
}));

module.exports = router;
