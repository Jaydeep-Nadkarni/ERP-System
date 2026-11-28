'use strict';
const router = require('express').Router();
const svc = require('../services/import/importService');
const { send } = require('../services/exportService');
const { requirePermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z } = require('zod');
const { asyncHandler } = require('../utils/errors');
const { upload, ctxOf } = require('./helpers');

router.use(requirePermission('import.run'));

router.get('/targets', asyncHandler(async (req, res) => res.json(svc.targetsInfo(req.user))));
router.post('/inspect', upload.single('file'), asyncHandler(async (req, res) => res.json(await svc.inspect(ctxOf(req), req.file))));
router.post('/suggest-mapping', asyncHandler(async (req, res) => res.json(svc.suggestMapping(req.body.target, req.body.headers || []))));
router.post('/preview', validate(z.object({
  token: z.string(), sheetName: z.string(), target: z.string(), headerRow: z.coerce.number().int().min(1).optional(),
  mapping: z.record(z.union([z.number(), z.string(), z.null()])).optional(), options: z.record(z.any()).optional(),
})), asyncHandler(async (req, res) => res.json(await svc.preview(ctxOf(req), req.body))));
router.post('/:id/commit', validate(z.object({ duplicatePolicy: z.enum(['skip', 'update']).default('skip'), confirmOverwrite: z.boolean().default(false) })), asyncHandler(async (req, res) => res.json(await svc.commit(ctxOf(req), req.params.id, req.body))));
router.post('/:id/rollback', requirePermission('import.rollback'), validate(z.object({ reason: z.string().min(3) })), asyncHandler(async (req, res) => res.json(await svc.rollback(ctxOf(req), req.params.id, req.body.reason))));
router.get('/', asyncHandler(async (_req, res) => res.json(await svc.listBatches())));
router.get('/:id', asyncHandler(async (req, res) => res.json(await svc.getBatch(req.params.id))));
router.get('/:id/report', asyncHandler(async (req, res) => send(res, await svc.errorReport(req.params.id), `import-${req.params.id}-report`)));

module.exports = router;
