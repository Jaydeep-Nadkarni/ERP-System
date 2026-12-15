'use strict';
const router = require('express').Router();
const svc = require('../services/dispatchService');
const { requirePermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dec, id, date, dateOpt, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { upload, exportIfRequested, exportQuery, ctxOf } = require('./helpers');

const view = requirePermission('dispatch.view');

router.get('/', view, asyncHandler(async (req, res) => {
  const r = await svc.list(exportQuery(req));
  if (await exportIfRequested(req, res, r.data.flatMap((d) => d.lines.map((l) => ({
    dispatchNo: d.dispatchNo, dispatchDate: d.dispatchDate, customer: d.customer.name, poNumber: l.poLine?.po.poNumber || '', item: l.item?.name || l.poLine?.item.name, qty: l.qty, weight: l.weight,
    boxes: l.boxes, vehicleNo: d.vehicleNo, invoiceNo: d.invoiceNo, challanNo: d.challanNo, committedDate: l.poLine?.committedDate || null, delayDays: l.delayDays, performance: l.performance, status: d.status, deliveryStatus: d.deliveryStatus,
  }))), { name: 'Dispatches' })) return;
  res.json(r);
}));
router.get('/:id', view, asyncHandler(async (req, res) => res.json(await svc.get(req.params.id))));

router.post('/', requirePermission('dispatch.create'), validate(z.object({
  dispatchDate: date(), vehicleNo: strOpt(30), driverName: strOpt(100), driverPhone: strOpt(30), transporter: strOpt(100), lrNo: strOpt(60), invoiceNo: strOpt(60),
  challanNo: strOpt(60), deliveryAddress: strOpt(), expectedDeliveryDate: dateOpt(), remarks: strOpt(),
  lines: z.array(z.object({ poLineId: id(), qty: dec({ positive: true }), boxes: z.coerce.number().int().min(0).nullable().optional(), overrideReason: strOpt(), remarks: strOpt() })).min(1),
})), asyncHandler(async (req, res) => res.status(201).json(await svc.createDispatch(ctxOf(req), req.body))));

router.patch('/:id', requirePermission('dispatch.create'), validate(z.object({
  vehicleNo: strOpt(30), driverName: strOpt(100), driverPhone: strOpt(30), transporter: strOpt(100), lrNo: strOpt(60), invoiceNo: strOpt(60), challanNo: strOpt(60),
  deliveryAddress: strOpt(), expectedDeliveryDate: dateOpt(), deliveredAt: dateOpt(), deliveryStatus: z.enum(['DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'RETURNED']).optional(), remarks: strOpt(), reason: strOpt(),
})), asyncHandler(async (req, res) => res.json(await svc.updateDispatchInfo(ctxOf(req), req.params.id, req.body))));

router.post('/:id/reverse', requirePermission('dispatch.reverse'), validate(z.object({ reason: z.string().min(3).max(500) })), asyncHandler(async (req, res) => res.json(await svc.reverseDispatch(ctxOf(req), req.params.id, req.body.reason))));

router.post('/:id/documents', requirePermission('dispatch.create'), upload.single('file'), asyncHandler(async (req, res) => res.status(201).json(await svc.addDocument(ctxOf(req), req.params.id, req.file, req.body?.docType || 'OTHER'))));
router.get('/documents/:docId', view, asyncHandler(async (req, res) => {
  const { doc, file } = await svc.getDocument(req.params.docId);
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.fileName)}"`);
  res.sendFile(file);
}));

module.exports = router;
