'use strict';
const router = require('express').Router();
const svc = require('../services/resourceService');
const { asyncHandler, forbidden } = require('../utils/errors');
const { exportIfRequested, exportQuery, ctxOf } = require('./helpers');

router.get('/:resource', asyncHandler(async (req, res) => {
  const result = await svc.list(req.user, req.params.resource, exportQuery(req));
  const cfg = svc.getConfig(req.params.resource);
  if (await exportIfRequested(req, res, result.data, { name: cfg.label + 's' })) return;
  res.json({ ...result, entity: cfg.model, permissions: { write: svc.canWrite(req.user, cfg) } });
}));

router.get('/:resource/:id', asyncHandler(async (req, res) => res.json(await svc.get(req.user, req.params.resource, req.params.id))));
router.post('/:resource', asyncHandler(async (req, res) => res.status(201).json(await svc.create(ctxOf(req), req.params.resource, req.body))));
router.patch('/:resource/:id', asyncHandler(async (req, res) => {
  const { _reason, ...body } = req.body || {};
  res.json(await svc.update(ctxOf(req), req.params.resource, req.params.id, body, _reason));
}));
router.delete('/:resource/:id', asyncHandler(async (req, res) => res.json(await svc.remove(ctxOf(req), req.params.resource, req.params.id, req.body?.reason || req.query.reason))));
router.post('/:resource/:id/restore', asyncHandler(async (req, res) => res.json(await svc.restore(ctxOf(req), req.params.resource, req.params.id))));
router.post('/:resource/bulk/save', asyncHandler(async (req, res) => {
  if (!Array.isArray(req.body?.rows)) throw forbidden('rows[] required');
  if (req.body.rows.length > 1000) throw forbidden('At most 1000 rows per bulk save');
  res.json(await svc.bulkSave(ctxOf(req), req.params.resource, req.body.rows, req.body.reason));
}));

module.exports = router;
