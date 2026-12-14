'use strict';
const router = require('express').Router();
const { prisma } = require('../config/prisma');
const inv = require('../services/inventoryService');
const { requirePermission, requireAnyPermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dec, decOpt, id, idOpt, date, dateOpt, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { parsePaging, paged } = require('../utils/query');
const { exportIfRequested, exportQuery, ctxOf } = require('./helpers');

const view = requirePermission('inventory.view');

router.get('/stock', view, asyncHandler(async (req, res) => {
  const data = await inv.stockList(req.query);
  if (await exportIfRequested(req, res, data.rows, {
    name: 'Stock', title: `Material stock as on ${data.asOf}`,
    columns: [
      { header: 'MATERIAL', key: 'name' }, { header: 'Code', key: 'code' }, { header: 'Unit', key: 'uom' }, { header: 'Book stock', key: 'bookQty' },
      { header: 'MINIMUM STOCK', key: 'minStock' }, { header: 'STATUS', key: 'status' }, { header: 'Deficit', key: 'deficit' }, { header: 'Suggested reorder', key: 'suggestedReorder' },
      { header: 'Avg rate', key: 'avgRate' }, { header: 'Latest rate', key: 'latestRate' }, { header: 'Value (₹)', key: 'value' }, { header: 'Coverage (days)', key: 'coverageDays' }, { header: 'Movement', key: 'movement' },
    ],
  })) return;
  res.json(data);
}));

router.get('/statement', view, asyncHandler(async (req, res) => {
  const data = await inv.stockStatement(req.query);
  if (await exportIfRequested(req, res, data.rows, {
    name: 'Stock statement', title: `Stock statement ${data.from} to ${data.to}`,
    columns: [{ header: 'MATERIAL', key: 'name' }, { header: 'Unit', key: 'uom' }, { header: `OPENING (${data.from})`, key: 'opening' }, { header: 'INWARD', key: 'inward' }, { header: 'USED', key: 'used' }, { header: 'ADJUSTMENTS', key: 'adjustments' }, { header: 'STOCK', key: 'closing' }, { header: 'MINIMUM STOCK', key: 'minStock' }, { header: 'STATUS', key: 'status' }],
  })) return;
  res.json(data);
}));

router.get('/ledger/:materialId', view, asyncHandler(async (req, res) => {
  const data = await inv.ledger(req.params.materialId, req.query);
  if (await exportIfRequested(req, res, data.rows, { name: `Ledger ${data.material.name}`, columns: [{ header: 'Date', key: 'txnDate' }, { header: 'Type', key: 'type' }, { header: 'Qty', key: 'qty' }, { header: 'Balance', key: 'balance' }, { header: 'Rate', key: 'unitRate' }, { header: 'Heat', key: 'heatNo' }, { header: 'Location', key: 'location' }, { header: 'Ref', key: 'refType' }, { header: 'Remarks', key: 'remarks' }] })) return;
  res.json(data);
}));

router.get('/materials/:id/context', requireAnyPermission('inventory.view', 'purchase.view'), asyncHandler(async (req, res) => res.json(await inv.materialContext(req.params.id))));

// ───── inward ─────
const inwardSchema = z.object({
  inwardDate: date(), billNo: strOpt(60), billDate: dateOpt(), vendorId: idOpt(), materialId: id(), qty: dec({ positive: true }),
  unitRate: decOpt({ min: 0 }), amount: decOpt({ min: 0 }), gstPct: decOpt({ min: 0 }), freight: decOpt({ min: 0 }), otherCharges: decOpt({ min: 0 }),
  purchaseOrderLineId: idOpt(), paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(), qcStatus: z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'PARTIAL']).optional(),
  qcRemarks: strOpt(), vehicleNo: strOpt(30), remarks: strOpt(), locationId: idOpt(),
});
router.post('/inward', requirePermission('inventory.inward.create'), validate(inwardSchema), asyncHandler(async (req, res) => res.status(201).json(await inv.recordInward(ctxOf(req), req.body))));

router.get('/inward', requireAnyPermission('inventory.view', 'purchase.view'), asyncHandler(async (req, res) => {
  const q = exportQuery(req);
  const paging = parsePaging(q);
  const where = {};
  if (q.materialId) where.materialId = Number(q.materialId);
  if (q.vendorId) where.vendorId = Number(q.vendorId);
  if (q.status) where.status = q.status;
  if (q.qcStatus) where.qcStatus = q.qcStatus;
  if (q.paymentStatus) where.paymentStatus = q.paymentStatus;
  if (q.from || q.to) where.inwardDate = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  if (q.search) { const s = { contains: q.search, mode: 'insensitive' }; where.OR = [{ inwardNo: s }, { billNo: s }, { material: { name: s } }, { vendor: { name: s } }]; }
  const [rows, total] = await prisma.$transaction([
    prisma.materialInward.findMany({ where, include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } }, vendor: { select: { id: true, name: true } }, purchaseOrderLine: { select: { order: { select: { poNo: true } } } } }, orderBy: [{ inwardDate: 'desc' }, { id: 'desc' }], skip: paging.skip, take: paging.take }),
    prisma.materialInward.count({ where }),
  ]);
  if (await exportIfRequested(req, res, rows, { name: 'RM INWARD', columns: [{ header: 'GRN', key: 'inwardNo' }, { header: 'BILL NO.', key: 'billNo' }, { header: 'DATE', key: 'inwardDate' }, { header: 'VENDOR', get: (r) => r.vendor?.name }, { header: 'ITEM', get: (r) => r.material.name }, { header: 'QTY', key: 'qty' }, { header: 'UNITS', get: (r) => r.material.uom.code }, { header: 'RATE (excl. GST)', key: 'unitRate' }, { header: 'PRICE (Excluding GST)', key: 'taxableAmount' }, { header: 'GST %', key: 'gstPct' }, { header: 'GST', key: 'gstAmount' }, { header: 'TOTAL', key: 'totalAmount' }, { header: 'QC', key: 'qcStatus' }, { header: 'PAYMENT', key: 'paymentStatus' }, { header: 'STATUS', key: 'status' }, { header: 'REMARKS', key: 'remarks' }] })) return;
  res.json(paged(rows, total, paging));
}));

router.patch('/inward/:id/status', requireAnyPermission('inventory.inward.create', 'purchase.order.manage'), validate(z.object({ paymentStatus: z.enum(['UNPAID', 'PARTIAL', 'PAID']).optional(), qcStatus: z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'PARTIAL']).optional(), qcRemarks: strOpt() })), asyncHandler(async (req, res) => {
  const { audit } = require('../services/auditService');
  const before = await prisma.materialInward.findUnique({ where: { id: Number(req.params.id) } });
  const after = await prisma.materialInward.update({ where: { id: Number(req.params.id) }, data: req.body });
  await audit(null, ctxOf(req), { action: 'UPDATE_STATUS', entity: 'materialInward', entityId: after.id, module: 'inventory', before, after });
  res.json(after);
}));

// ───── consumption ─────
const consumptionSchema = z.object({ consumptionDate: date(), materialId: id(), qty: dec({ min: 0 }), heatId: idOpt(), heatNo: strOpt(40), purpose: strOpt(60), remarks: strOpt(), locationId: idOpt() });
router.post('/consumption', requirePermission('inventory.consumption.create'), validate(consumptionSchema), asyncHandler(async (req, res) => res.status(201).json(await inv.recordConsumption(ctxOf(req), req.body))));
router.post('/consumption/heat', requirePermission('inventory.consumption.create'), validate(z.object({
  consumptionDate: date(), heatNo: strOpt(40), heatId: idOpt(), remarks: strOpt(),
  lines: z.array(z.object({ materialId: id(), qty: decOpt({ min: 0 }), remarks: strOpt() })).min(1),
})), asyncHandler(async (req, res) => res.status(201).json(await inv.recordHeatConsumption(ctxOf(req), req.body))));

router.get('/consumption', view, asyncHandler(async (req, res) => {
  const q = exportQuery(req);
  const paging = parsePaging(q);
  const where = {};
  if (q.materialId) where.materialId = Number(q.materialId);
  if (q.heatId) where.heatId = Number(q.heatId);
  if (q.status) where.status = q.status;
  if (q.from || q.to) where.consumptionDate = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  if (q.search) { const s = { contains: q.search, mode: 'insensitive' }; where.OR = [{ material: { name: s } }, { heat: { heatNo: s } }, { remarks: s }]; }
  const [rows, total] = await prisma.$transaction([
    prisma.materialConsumption.findMany({ where, include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } }, heat: { select: { id: true, heatNo: true } } }, orderBy: [{ consumptionDate: 'desc' }, { id: 'desc' }], skip: paging.skip, take: paging.take }),
    prisma.materialConsumption.count({ where }),
  ]);
  if (await exportIfRequested(req, res, rows, { name: 'RM USED', columns: [{ header: 'ITEM', get: (r) => r.material.name }, { header: 'DATE', key: 'consumptionDate' }, { header: 'HEAT NUMBER', get: (r) => r.heat?.heatNo }, { header: 'QTY', key: 'qty' }, { header: 'UNITS', get: (r) => r.material.uom.code }, { header: 'MONTH', get: (r) => new Date(r.consumptionDate).toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(' ', '-') }, { header: 'STATUS', key: 'status' }] })) return;
  res.json(paged(rows, total, paging));
}));

// ───── reversal / opening ─────
router.post('/reverse', requirePermission('inventory.reverse'), validate(z.object({ refType: z.enum(['MaterialInward', 'MaterialConsumption']), refId: id(), reason: z.string().min(3).max(500) })), asyncHandler(async (req, res) => res.json(await inv.reverseDocument(ctxOf(req), req.body))));
router.post('/opening', requirePermission('inventory.adjust.approve'), validate(z.object({ materialId: id(), date: date(), qty: dec(), unitRate: decOpt({ min: 0 }), remarks: strOpt() })), asyncHandler(async (req, res) => res.status(201).json(await inv.recordOpening(ctxOf(req), req.body))));

// ───── adjustments ─────
router.get('/adjustments', view, asyncHandler(async (req, res) => {
  const where = req.query.status ? { status: req.query.status } : {};
  res.json(await prisma.stockAdjustment.findMany({ where, include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } } }, orderBy: { createdAt: 'desc' }, take: 500 }));
}));
router.post('/adjustments', requirePermission('inventory.adjust.create'), validate(z.object({ materialId: id(), adjustmentDate: date(), qty: dec(), reason: z.string().min(3).max(500) })), asyncHandler(async (req, res) => res.status(201).json(await inv.requestAdjustment(ctxOf(req), req.body))));
router.post('/adjustments/:id/decision', requirePermission('inventory.adjust.approve'), validate(z.object({ approve: z.boolean(), note: strOpt() })), asyncHandler(async (req, res) => res.json(await inv.decideAdjustment(ctxOf(req), req.params.id, req.body.approve, req.body.note))));

// ───── transfers ─────
router.get('/transfers', view, asyncHandler(async (_req, res) => res.json(await prisma.stockTransfer.findMany({ include: { material: { select: { name: true, uom: { select: { code: true } } } }, fromLocation: true, toLocation: true }, orderBy: { transferDate: 'desc' }, take: 500 }))));
router.post('/transfers', requirePermission('inventory.transfer.create'), validate(z.object({ materialId: id(), transferDate: date(), fromLocationId: id(), toLocationId: id(), qty: dec({ positive: true }), remarks: strOpt() })), asyncHandler(async (req, res) => res.status(201).json(await inv.recordTransfer(ctxOf(req), req.body))));
router.get('/locations/stock', view, asyncHandler(async (_req, res) => {
  res.json(await prisma.$queryRaw`SELECT l.code AS location, m.name AS material, u.code AS uom, SUM(t.qty) AS qty FROM inventory_transactions t JOIN stock_locations l ON l.id = t.location_id JOIN materials m ON m.id = t.material_id JOIN units_of_measure u ON u.id = m.uom_id GROUP BY l.code, m.name, u.code HAVING SUM(t.qty) <> 0 ORDER BY m.name, l.code`);
}));

// ───── verification ─────
router.get('/verifications', view, asyncHandler(async (_req, res) => res.json(await prisma.stockVerification.findMany({ include: { _count: { select: { lines: true } } }, orderBy: { verificationDate: 'desc' }, take: 200 }))));
router.get('/verifications/:id', view, asyncHandler(async (req, res) => res.json(await prisma.stockVerification.findUnique({ where: { id: Number(req.params.id) }, include: { lines: { include: { material: { select: { name: true, uom: { select: { code: true } } } } } } } }))));
router.post('/verifications', requirePermission('inventory.verify.create'), validate(z.object({ verificationDate: date(), remarks: strOpt(), postAdjustments: z.boolean().default(true), lines: z.array(z.object({ materialId: id(), physicalQty: dec({ min: 0 }), remarks: strOpt() })).min(1) })), asyncHandler(async (req, res) => res.status(201).json(await inv.createVerification(ctxOf(req), req.body))));
router.post('/verifications/:id/decision', requirePermission('inventory.verify.approve'), validate(z.object({ approve: z.boolean(), note: strOpt() })), asyncHandler(async (req, res) => res.json(await inv.decideVerification(ctxOf(req), req.params.id, req.body.approve, req.body.note))));

// FG stock per item
router.get('/finished-goods', requireAnyPermission('inventory.view', 'dispatch.view', 'production.view'), asyncHandler(async (req, res) => {
  const rows = await prisma.$queryRaw`
    SELECT i.id, i.name, i.code, c.name AS customer, i.moulding_type,
      COALESCE(SUM(f.qty),0) AS qty, COALESCE(SUM(f.qty),0) * i.unit_weight AS weight,
      COALESCE(SUM(CASE WHEN f.type = 'PRODUCTION' THEN f.qty END),0) AS produced,
      COALESCE(SUM(CASE WHEN f.type = 'REJECTION' THEN -f.qty END),0) AS rejected,
      COALESCE(SUM(CASE WHEN f.type = 'DISPATCH' THEN -f.qty END),0) AS dispatched
    FROM items i LEFT JOIN fg_transactions f ON f.item_id = i.id LEFT JOIN customers c ON c.id = i.customer_id
    WHERE i.deleted_at IS NULL GROUP BY i.id, i.name, i.code, c.name, i.moulding_type, i.unit_weight
    HAVING COALESCE(SUM(f.qty),0) <> 0 OR COUNT(f.id) > 0 ORDER BY i.name`;
  if (await exportIfRequested(req, res, rows, { name: 'Finished goods' })) return;
  res.json(rows);
}));

// ───── closing stock statement (RM + castings, editable) ─────
const closing = require('../services/closingStockService');
const csRm = z.object({ materialId: idOpt(), name: z.string().trim().max(150), openingQty: decOpt({ allowNegative: true }), inwardQty: decOpt({ allowNegative: true }), usedQty: decOpt({ allowNegative: true }), physicalQty: decOpt({ allowNegative: true }), rate: decOpt(), remarks: strOpt() });
const csCast = z.object({ itemId: idOpt(), name: z.string().trim().max(150), customer: strOpt(), qty: decOpt({ allowNegative: true }), unitWeight: decOpt(), remarks: strOpt() });
const csBody = z.object({ asOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), castingRatePerKg: dec(), remarks: strOpt(), rmLines: z.array(csRm).max(500), castingLines: z.array(csCast).max(1000) });
const csEdit = requirePermission('inventory.verify.create');
router.get('/closing-stock', view, asyncHandler(async (_req, res) => res.json(await closing.list())));
router.get('/closing-stock/prefill', csEdit, asyncHandler(async (req, res) => res.json(await closing.prefill(String(req.query.asOn || '')))));
router.get('/closing-stock/masters', view, asyncHandler(async (_req, res) => res.json({
  materials: await prisma.material.findMany({ where: { deletedAt: null }, select: { id: true, name: true, uom: { select: { code: true } } }, orderBy: { name: 'asc' } }),
  items: (await prisma.item.findMany({ where: { deletedAt: null }, select: { id: true, name: true, unitWeight: true, customer: { select: { name: true } } }, orderBy: { name: 'asc' } }))
    .map((i) => ({ id: i.id, name: i.name, unitWeight: Number(i.unitWeight), customer: i.customer?.name || null })),
})));
router.get('/closing-stock/:id', view, asyncHandler(async (req, res) => res.json(await closing.get(req.params.id))));
router.get('/closing-stock/:id/export', view, asyncHandler(async (req, res) => {
  const { buffer, fileName } = await closing.exportXlsx(req.params.id);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(buffer);
}));
router.post('/closing-stock', csEdit, validate(csBody), asyncHandler(async (req, res) => res.status(201).json(await closing.save(ctxOf(req), null, req.body))));
router.put('/closing-stock/:id', csEdit, validate(csBody), asyncHandler(async (req, res) => res.json(await closing.save(ctxOf(req), req.params.id, req.body))));
router.post('/closing-stock/:id/finalize', requirePermission('inventory.verify.approve'), validate(z.object({ postVerification: z.boolean().default(false) })), asyncHandler(async (req, res) => res.json(await closing.finalize(ctxOf(req), req.params.id, req.body))));
router.post('/closing-stock/:id/reopen', requirePermission('inventory.verify.approve'), validate(z.object({ reason: z.string().trim().min(3) })), asyncHandler(async (req, res) => res.json(await closing.reopen(ctxOf(req), req.params.id, req.body.reason))));
router.delete('/closing-stock/:id', csEdit, asyncHandler(async (req, res) => { await closing.remove(ctxOf(req), req.params.id); res.status(204).end(); }));

module.exports = router;
