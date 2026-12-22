'use strict';
const router = require('express').Router();
const svc = require('../services/poService');
const { requirePermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dec, decOpt, id, date, dateOpt, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { exportIfRequested, ctxOf } = require('./helpers');

const view = requirePermission('po.view');
const manage = requirePermission('po.manage');

// Column names follow the legacy po2 sheet so exports feel familiar.
const PO2_COLUMNS = [
  { header: 'PO_NUMBER', key: 'poNumber' }, { header: 'ITEM', key: 'itemName' }, { header: 'STATUS', key: 'status' }, { header: 'CUSTOMER', key: 'customerName' },
  { header: 'UNIT WEIGHT', key: 'unitWeight' }, { header: 'CORE', key: 'itemCoreType' }, { header: 'PO_DATE', key: 'poDate' }, { header: 'COMMITED_DATE', key: 'committedDate' },
  { header: 'LAST DISPATCH DATE', key: 'lastDispatchDate' }, { header: 'DELAY/EARLY BY', key: 'delayLabel' }, { header: 'PO_PRICE', key: 'poPrice' }, { header: 'ORDER_QTY', key: 'orderQty' },
  { header: 'PRODUCED', key: 'producedQty' }, { header: 'PRODUCTION %', get: (r) => (r.orderQty ? Math.round((r.producedQty / r.orderQty) * 1000) / 10 : null) },
  { header: 'DISPATCHED', key: 'dispatchedQty' }, { header: 'DISPATCH %', get: (r) => (r.orderQty ? Math.round((r.dispatchedQty / r.orderQty) * 1000) / 10 : null) }, { header: 'DISPATCH BATCHES', key: 'dispatchBatches' },
  { header: 'PENDING QTY (CUSTOMER)', key: 'pendingCustomerQty' }, { header: 'PENDING QTY (PRODUCTION DEPT)', key: 'pendingProductionQty' },
  { header: 'PENDING WEIGHT (PRODUCTION DEPT)', key: 'pendingProductionWeight' }, { header: 'STOCK (FG allocated)', key: 'fgAllocated' },
  { header: 'PENDING WEIGHT (CUSTOMER)', key: 'pendingCustomerWeight' }, { header: 'HM/MM', key: 'mouldingType' }, { header: 'TOTAL WT', key: 'totalWeight' },
];

router.get('/', view, asyncHandler(async (req, res) => {
  const rows = await svc.listPOs(req.query);
  if (await exportIfRequested(req, res, rows, { name: 'Customer POs' })) return;
  res.json(rows);
}));
router.get('/lines', view, asyncHandler(async (req, res) => {
  const rows = await svc.listLines(req.query);
  if (await exportIfRequested(req, res, rows, { name: 'po2', title: 'Customer PO book', columns: PO2_COLUMNS })) return;
  res.json(rows);
}));
router.get('/:id', view, asyncHandler(async (req, res) => res.json(await svc.getPO(req.params.id))));

const lineSchema = z.object({ itemId: id(), orderQty: dec({ positive: true }), poPrice: decOpt({ min: 0 }), committedDate: dateOpt(), priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).nullable().optional(), remarks: strOpt(), unitWeight: decOpt({ min: 0 }) });
router.post('/', manage, validate(z.object({ poNumber: z.string().trim().min(1).max(60), customerId: id(), poDate: date(), remarks: strOpt(), referencePending: z.boolean().optional(), allowOtherCustomerItems: z.boolean().optional(), lines: z.array(lineSchema).min(1) })), asyncHandler(async (req, res) => res.status(201).json(await svc.getPO((await svc.createPO(ctxOf(req), req.body)).id))));
router.patch('/:id', manage, validate(z.object({ poNumber: z.string().trim().min(1).max(60).optional(), poDate: dateOpt(), remarks: strOpt(), referencePending: z.boolean().optional(), reason: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.updatePO(ctxOf(req), req.params.id, req.body))));
router.post('/:id/lines', manage, validate(lineSchema), asyncHandler(async (req, res) => res.status(201).json(await svc.addLine(ctxOf(req), req.params.id, req.body))));
router.patch('/lines/:lineId', manage, validate(lineSchema.partial().extend({ reason: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.updateLine(ctxOf(req), req.params.lineId, req.body))));
router.post('/:id/state', manage, validate(z.object({ state: z.enum(['ACTIVE', 'ON_HOLD', 'CANCELLED']), reason: strOpt(), lineId: z.coerce.number().int().positive().optional() })), asyncHandler(async (req, res) => res.json(await svc.setState(ctxOf(req), { poId: req.params.id, lineId: req.body.lineId, state: req.body.state, reason: req.body.reason }))));
router.post('/:id/close', requirePermission('po.close'), validate(z.object({ reason: strOpt(), shortClose: z.boolean().optional() })), asyncHandler(async (req, res) => res.json(await svc.closePO(ctxOf(req), req.params.id, req.body))));
router.post('/:id/reopen', requirePermission('po.close'), validate(z.object({ reason: z.string().min(3) })), asyncHandler(async (req, res) => res.json(await svc.reopenPO(ctxOf(req), req.params.id, req.body.reason))));
router.post('/lines/:lineId/adjustments', requirePermission('po.adjust'), validate(z.object({ field: z.enum(['PRODUCED', 'DISPATCHED']), qty: dec(), reason: z.string().min(5) })), asyncHandler(async (req, res) => res.status(201).json(await svc.requestAdjustment(ctxOf(req), req.params.lineId, req.body))));
router.post('/adjustments/:id/decision', requirePermission('po.adjust.approve'), validate(z.object({ approve: z.boolean(), note: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.decideAdjustment(ctxOf(req), req.params.id, req.body.approve, req.body.note))));

module.exports = router;
