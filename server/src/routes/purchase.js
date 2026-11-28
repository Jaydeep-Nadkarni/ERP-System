'use strict';
const router = require('express').Router();
const svc = require('../services/purchaseService');
const analytics = require('../services/analyticsService');
const { requirePermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dec, decOpt, id, idOpt, date, dateOpt, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { exportIfRequested, exportQuery, ctxOf } = require('./helpers');

const view = requirePermission('purchase.view');

router.get('/requests', view, asyncHandler(async (req, res) => {
  const r = await svc.listRequests(exportQuery(req));
  if (await exportIfRequested(req, res, r.data.flatMap((pr) => pr.lines.map((l) => ({ prNo: pr.prNo, requestDate: pr.requestDate, status: pr.status, department: pr.department?.name, material: l.material.name, qty: l.qty, uom: l.material.uom.code, requiredBy: l.requiredBy }))), { name: 'Purchase requests' })) return;
  res.json(r);
}));
router.post('/requests', requirePermission('purchase.request.create'), validate(z.object({ requestDate: dateOpt(), departmentId: idOpt(), remarks: strOpt(), lines: z.array(z.object({ materialId: id(), qty: dec({ positive: true }), requiredBy: dateOpt(), remarks: strOpt() })).min(1) })), asyncHandler(async (req, res) => res.status(201).json(await svc.createRequest(ctxOf(req), req.body))));
router.post('/requests/:id/decision', requirePermission('purchase.request.approve'), validate(z.object({ status: z.enum(['APPROVED', 'REJECTED', 'CANCELLED']), note: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.decideRequest(ctxOf(req), req.params.id, req.body.status, req.body.note))));

router.get('/orders', view, asyncHandler(async (req, res) => {
  const r = await svc.listOrders(exportQuery(req));
  if (await exportIfRequested(req, res, r.data.flatMap((o) => o.lines.map((l) => ({ poNo: o.poNo, poDate: o.poDate, vendor: o.vendor.name, status: o.status, paymentStatus: o.paymentStatus, material: l.material.name, qty: l.qty, uom: l.material.uom.code, unitRate: l.unitRate, gstPct: l.gstPct, total: l.total, receivedQty: l.receivedQty, pendingQty: l.pendingQty, expectedDate: l.expectedDate || o.expectedDate }))), { name: 'Purchase orders' })) return;
  res.json(r);
}));
router.get('/orders/:id', view, asyncHandler(async (req, res) => res.json(await svc.getOrder(req.params.id))));
router.post('/orders', requirePermission('purchase.order.manage'), validate(z.object({
  vendorId: id(), poDate: dateOpt(), expectedDate: dateOpt(), requestId: idOpt(), remarks: strOpt(),
  lines: z.array(z.object({ materialId: id(), qty: dec({ positive: true }), unitRate: dec({ min: 0 }), gstPct: decOpt({ min: 0 }), expectedDate: dateOpt(), remarks: strOpt() })).min(1),
})), asyncHandler(async (req, res) => res.status(201).json(await svc.createOrder(ctxOf(req), req.body))));
router.post('/orders/:id/approve', requirePermission('purchase.order.approve'), asyncHandler(async (req, res) => res.json(await svc.setOrderStatus(ctxOf(req), req.params.id, 'APPROVED', req.body?.note))));
router.post('/orders/:id/status', requirePermission('purchase.order.manage'), validate(z.object({ status: z.enum(['CANCELLED', 'CLOSED']), note: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.setOrderStatus(ctxOf(req), req.params.id, req.body.status, req.body.note))));
router.post('/orders/:id/payment', requirePermission('purchase.order.manage'), validate(z.object({ paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']) })), asyncHandler(async (req, res) => res.json(await svc.setPaymentStatus(ctxOf(req), req.params.id, req.body.paymentStatus))));

// Material price intelligence (recorded purchase prices only)
router.get('/prices', requirePermission('prices.view'), asyncHandler(async (req, res) => {
  const rows = await analytics.priceOverview();
  if (await exportIfRequested(req, res, rows, { name: 'Material prices', columns: [{ header: 'Material', key: 'material' }, { header: 'Unit', key: 'uom' }, { header: 'Latest rate', key: 'latest' }, { header: 'Latest date', key: 'latestDate' }, { header: 'Change % (vs previous)', key: 'changePct' }, { header: '30-day change %', key: 'change30Pct' }, { header: 'High', key: 'high' }, { header: 'Low', key: 'low' }, { header: 'Purchases', key: 'purchases' }] })) return;
  res.json(rows);
}));
router.get('/prices/:materialId', requirePermission('prices.view'), asyncHandler(async (req, res) => {
  const data = await analytics.priceSeries(req.params.materialId, req.query);
  if (await exportIfRequested(req, res, data.transactions, { name: `Price history ${data.material.name}`, columns: [{ header: 'Date', key: 'date' }, { header: 'Vendor', key: 'vendor' }, { header: 'Qty', key: 'qty' }, { header: 'Rate (excl. GST)', key: 'rate' }, { header: 'Previous rate', key: 'previousRate' }, { header: 'Change %', key: 'changePct' }, { header: 'Landed cost', key: 'landedCost' }, { header: 'Invoice', key: 'invoiceNo' }] })) return;
  res.json(data);
}));

module.exports = router;
