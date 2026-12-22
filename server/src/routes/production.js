'use strict';
const router = require('express').Router();
const { prisma } = require('../config/prisma');
const svc = require('../services/productionService');
const { requirePermission, requireAnyPermission } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { z, dec, decOpt, id, idOpt, date, dateOpt, strOpt } = require('../validators/common');
const { asyncHandler } = require('../utils/errors');
const { exportIfRequested, exportQuery, ctxOf } = require('./helpers');

// ───── production entries ─────
router.get('/entries', requirePermission('production.view'), asyncHandler(async (req, res) => {
  const r = await svc.listEntries(exportQuery(req));
  const S = (k) => (x) => x.sheet[k];
  if (await exportIfRequested(req, res, r.data, { name: 'Production', columns: [
    { header: 'DATE', key: 'entryDate' }, { header: 'ITEM', get: (x) => x.item.name }, { header: 'HEAT NUMBER', get: S('heat') }, { header: 'PO NUMBER', get: S('poNumber') },
    { header: 'QTY POURED', get: S('qtyPoured') }, { header: 'IN HOUSE REJ', get: S('inHouseRej') }, { header: 'CUSTOMER END REJ', get: S('customerEndRej') }, { header: 'TOTAL REJ', get: S('totalRej') },
    { header: 'CUSTOMER', get: (x) => x.item.customer?.name }, { header: 'UNIT_WEIGHT', get: S('unitWeight') }, { header: 'BOX QUANTITY', get: S('boxQty') }, { header: 'BOX WEIGHT', get: S('boxWeight') },
    { header: 'NO. OF CASTING', get: S('castings') }, { header: 'RR WEIGHT', get: S('rrWeight') }, { header: 'TOTAL RR WEIGHT', get: S('totalRrWeight') }, { header: 'BOX WEIGHT2', get: S('boxWeight2') },
    { header: 'TOTAL WEIGHT', get: S('totalWeight') }, { header: 'INHOUSE_REJECTED_WEIGHT_(KG)', get: S('inHouseRejWeight') }, { header: 'INHOUSE_QC_OK', get: S('qcOk') },
    { header: 'GOOD CASTING WT', get: S('goodCastingWeight') }, { header: 'REJECTION %', get: S('rejectionPct') }, { header: 'VENDOR REJECTION', get: S('vendorRej') },
    { header: 'MM/HM', key: 'mouldingType' }, { header: 'MONTH', get: S('month') }, { header: 'Entry no.', key: 'entryNo' }, { header: 'Approval', key: 'status' },
  ] })) return;
  res.json(r);
}));
router.post('/entries', requirePermission('production.entry.create'), validate(z.object({
  entryDate: date(), shift: strOpt(10), heatId: idOpt(), heatNo: strOpt(40), heatSeq: z.string().trim().regex(/^\d{1,3}$/, 'Heat sequence is a number like 01').optional().nullable(), itemId: idOpt(), poLineId: idOpt(), machineId: idOpt(),
  qty: dec({ positive: true }).optional(), qtyPoured: dec({ positive: true }).optional(), boxes: z.coerce.number().int().min(0).nullable().optional(), remarks: strOpt(),
}).refine((b) => b.qty || b.qtyPoured, { message: 'Enter the quantity poured', path: ['qtyPoured'] })), asyncHandler(async (req, res) => res.status(201).json(await svc.createEntry(ctxOf(req), req.body))));
// correction (audited): Production Manager / Super Admin, or the operator for their own entry still awaiting approval
router.put('/entries/:id', requireAnyPermission('production.entry.edit', 'production.entry.create'), validate(z.object({
  entryDate: dateOpt(), itemId: idOpt(), heatNo: strOpt(40), heatSeq: z.string().trim().regex(/^\d{1,3}$/, 'Heat sequence is a number like 01').optional().nullable(),
  qtyPoured: dec({ positive: true }).optional(), remarks: strOpt(), reason: z.string().trim().min(3, 'Give a reason for the correction'),
})), asyncHandler(async (req, res) => res.json(await svc.updateEntry(ctxOf(req), req.params.id, req.body))));
// heat numbers: today's heats + next sequence; heats an item was produced in (Quality dropdown)
router.get('/heats/day', requireAnyPermission('production.view', 'quality.view'), asyncHandler(async (req, res) => res.json(await svc.heatsOfDay(req.query.date))));
router.get('/heats/for-item', requireAnyPermission('production.view', 'quality.view'), asyncHandler(async (req, res) => {
  if (!req.query.itemId) return res.json([]);
  return res.json(await svc.heatsForItem(req.query.itemId, req.query.search));
}));
router.delete('/entries/:id', requirePermission('production.reverse'), validate(z.object({ reason: z.string().trim().min(3) })), asyncHandler(async (req, res) => res.json(await svc.deleteEntry(ctxOf(req), req.params.id, req.body.reason))));
router.post('/entries/:id/decision', requirePermission('production.entry.approve'), validate(z.object({ approve: z.boolean(), note: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.decideEntry(ctxOf(req), req.params.id, req.body.approve, req.body.note))));
router.post('/entries/:id/reverse', requirePermission('production.reverse'), validate(z.object({ reason: z.string().min(3) })), asyncHandler(async (req, res) => res.json(await svc.reverseEntry(ctxOf(req), req.params.id, req.body.reason))));

// ───── plans (legacy AMS) ─────
router.get('/plans', requirePermission('production.view'), asyncHandler(async (_req, res) => res.json(await prisma.productionPlan.findMany({ orderBy: [{ month: 'desc' }, { id: 'desc' }], include: { _count: { select: { lines: true } } } }))));
router.get('/plans/:id', requirePermission('production.view'), asyncHandler(async (req, res) => {
  const p = await svc.planDetail(req.params.id);
  if (await exportIfRequested(req, res, p.lines, { name: `AMS ${p.month}`, columns: [{ header: 'ITEM', get: (l) => l.item.name }, { header: 'CUSTOMER', get: (l) => l.customer?.name }, { header: 'QTY', key: 'plannedQty' }, { header: 'UNIT WT', key: 'unitWeight' }, { header: 'TOTAL WT', key: 'plannedWeight' }, { header: 'PRIORITY', key: 'priority' }, { header: 'MM/HM', key: 'mouldingType' }, { header: 'ACTUAL QTY', key: 'actualQty' }, { header: 'ACTUAL WT', key: 'actualWeight' }, { header: 'ACHIEVEMENT %', key: 'achievementPct' }] })) return;
  res.json(p);
}));
router.post('/plans', requirePermission('production.plan.manage'), validate(z.object({
  id: idOpt(), month: z.string().regex(/^\d{4}-\d{2}$/), name: strOpt(100), remarks: strOpt(),
  lines: z.array(z.object({ itemId: id(), customerId: idOpt(), poLineId: idOpt(), plannedQty: dec({ positive: true }), unitWeight: decOpt({ min: 0 }), priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'), mouldingType: z.enum(['HM', 'MM']).optional(), remarks: strOpt() })),
})), asyncHandler(async (req, res) => res.json(await svc.planDetail((await svc.savePlan(ctxOf(req), req.body)).id))));
router.delete('/plans/:id', requirePermission('production.plan.manage'), asyncHandler(async (req, res) => {
  const { audit } = require('../services/auditService');
  const before = await prisma.productionPlan.findUnique({ where: { id: Number(req.params.id) }, include: { lines: true } });
  await prisma.productionPlan.delete({ where: { id: Number(req.params.id) } });
  await audit(null, ctxOf(req), { action: 'DELETE', entity: 'productionPlan', entityId: req.params.id, module: 'production', before });
  res.json({ ok: true });
}));

// ───── fixed monthly targets ─────
router.get('/targets', requireAnyPermission('production.view', 'analytics.view'), asyncHandler(async (req, res) => res.json(await svc.targetYear(req.query.year))));
router.put('/targets/:month', requirePermission('production.plan.manage'), validate(z.object({ targetWeight: decOpt({ min: 0 }), targetQty: decOpt({ min: 0 }), remarks: strOpt() })), asyncHandler(async (req, res) => res.json(await svc.setMonthTarget(ctxOf(req), req.params.month, req.body))));

// ───── quality ─────
router.get('/inspections', requireAnyPermission('quality.view'), asyncHandler(async (req, res) => {
  const r = await svc.listInspections(exportQuery(req));
  if (await exportIfRequested(req, res, r.data.flatMap((i) => (i.rejections.length ? i.rejections : [null]).map((rj) => ({
    inspectionNo: i.inspectionNo, date: i.inspectionDate, item: i.item.name, customer: i.item.customer?.name, heat: i.heat?.heatNo, stage: i.stage, inspectedQty: i.inspectedQty,
    acceptedQty: i.acceptedQty, rejectedQty: i.rejectedQty, rejectionPct: i.rejectionPct, rejectedWeight: i.rejectedWeight, defect: rj?.defect.name, defectQty: rj?.qty, reason: rj?.reason, rootCause: rj?.rootCause, status: i.recordStatus,
  }))), { name: 'Quality inspections' })) return;
  res.json(r);
}));
router.post('/inspections', requirePermission('quality.inspection.create'), validate(z.object({
  inspectionDate: date(), productionEntryId: idOpt(), itemId: idOpt(), heatId: idOpt(), heatNo: strOpt(40), stage: z.enum(svc.STAGES).default('FINAL'), inspectedQty: dec({ positive: true }),
  materialQuality: strOpt(30), inspectorName: strOpt(100), remarks: strOpt(),
  rejections: z.array(z.object({
    defectId: id(), qty: dec({ positive: true }), reason: strOpt(),
    rootCause: z.string({ required_error: 'Root cause is required' }).trim().min(2, 'Root cause is required'),
    correctiveAction: z.string({ required_error: 'Corrective action is required' }).trim().min(2, 'Corrective action is required'),
  })).default([]),
})), asyncHandler(async (req, res) => res.status(201).json(await svc.createInspection(ctxOf(req), req.body))));
router.delete('/inspections/:id', requirePermission('quality.reverse'), validate(z.object({ reason: z.string().trim().min(3) })), asyncHandler(async (req, res) => res.json(await svc.reverseInspection(ctxOf(req), req.params.id, `Deleted: ${req.body.reason}`))));
router.post('/inspections/:id/reverse', requirePermission('quality.reverse'), validate(z.object({ reason: z.string().min(3) })), asyncHandler(async (req, res) => res.json(await svc.reverseInspection(ctxOf(req), req.params.id, req.body.reason))));

module.exports = router;
