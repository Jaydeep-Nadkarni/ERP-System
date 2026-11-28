'use strict';
/**
 * Inventory engine — ledger based (BR-20..BR-29), material inward with price history (BR-30..BR-34).
 * Every movement = one immutable inventory_transactions row written in the same DB transaction as
 * its source document and its audit entry. Corrections are reversals, never edits/deletes.
 */
const { prisma, Prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { nextDocNo } = require('./sequenceService');
const settings = require('./settingsService');
const alerts = require('./alertService');
const { publishChange } = require('../sockets/bus');
const { D, num, round, pct } = require('../utils/decimal');
const { toDate, today, ymd, addDays } = require('../utils/dates');
const { nameKey } = require('../utils/normalize');
const { notFound, badRequest, conflict } = require('../utils/errors');

// ───────────────────────────── helpers ─────────────────────────────

async function defaultLocationId(tx) {
  const loc = (await tx.stockLocation.findFirst({ where: { isDefault: true } })) || (await tx.stockLocation.findFirst({ orderBy: { id: 'asc' } }));
  if (loc) return loc.id;
  return (await tx.stockLocation.create({ data: { code: 'MAIN', name: 'Main Store', isDefault: true } })).id;
}

async function bookQty(tx, materialId, asOf = null, locationId = null) {
  const where = { materialId };
  if (asOf) where.txnDate = { lte: asOf };
  if (locationId) where.locationId = locationId;
  const agg = await tx.inventoryTransaction.aggregate({ where, _sum: { qty: true } });
  return D(agg._sum.qty || 0);
}

async function getMaterial(tx, id) {
  const m = await tx.material.findUnique({ where: { id: Number(id) }, include: { uom: true } });
  if (!m || m.deletedAt) throw notFound('Material');
  return m;
}

async function findOrCreateHeat(tx, { heatId, heatNo, date }) {
  if (heatId) return Number(heatId);
  if (!heatNo) return null;
  const no = String(heatNo).trim();
  const existing = await tx.heat.findUnique({ where: { heatNo: no } });
  if (existing) return existing.id;
  return (await tx.heat.create({ data: { heatNo: no, heatDate: date } })).id;
}

function postTxn(tx, { materialId, locationId, txnDate, type, qty, unitRate, refType, refId, heatId, remarks, reversalOfId, importBatchId, userId }) {
  const q = D(qty);
  return tx.inventoryTransaction.create({
    data: {
      materialId, locationId, txnDate, type, qty: q,
      unitRate: unitRate !== null && unitRate !== undefined ? D(unitRate) : null,
      value: unitRate !== null && unitRate !== undefined ? round(q.times(D(unitRate)), 2) : null,
      refType: refType || null, refId: refId || null, heatId: heatId || null, remarks: remarks || null,
      reversalOfId: reversalOfId || null, importBatchId: importBatchId || null, createdById: userId || null,
    },
  });
}

/** BR-23 */
function stockStatus(book, minStock, factor) {
  const b = D(book);
  if (b.lte(0)) return 'OUT_OF_STOCK';
  if (minStock === null || minStock === undefined) return 'NOT_SET';
  const min = D(minStock);
  if (b.lt(min)) return 'LOW';
  if (b.lt(min.times(D(factor)))) return 'MODERATE';
  return 'OK';
}

/** Evaluate and raise/resolve stock alerts for one material (BR-23, BR-24, BR-25). */
async function evaluateMaterialAlerts(materialId) {
  if (process.env.ERP_SILENT_ALERTS === 'true') return;
  const m = await prisma.material.findUnique({ where: { id: materialId }, include: { uom: true } });
  if (!m) return;
  const book = await bookQty(prisma, materialId);
  const factor = m.moderateFactor ?? (await settings.get('inventory.moderateFactor'));
  const status = stockStatus(book, m.minStock, factor);
  const key = `STOCK:material:${materialId}`;
  const negKey = `NEGATIVE_STOCK:material:${materialId}`;
  const link = `/inventory/materials/${materialId}`;
  const unit = m.uom.code;
  if (book.isNegative()) {
    await alerts.raise({
      dedupeKey: negKey, type: 'NEGATIVE_STOCK', category: 'INVENTORY', severity: 'HIGH', departmentCode: 'STORE', link,
      entityType: 'material', entityId: materialId,
      title: `Negative book stock: ${m.name}`,
      message: `Book stock is ${num(book)} ${unit}. Consumption has been recorded without matching inward — check for missing inward entries.`,
      data: { bookQty: num(book) },
    });
  } else {
    await alerts.resolve(negKey);
  }
  if (['OUT_OF_STOCK', 'LOW', 'MODERATE'].includes(status) && (m.minStock !== null || status === 'OUT_OF_STOCK')) {
    const min = m.minStock !== null ? D(m.minStock) : null;
    const deficit = min ? Prisma.Decimal.max(min.minus(book), 0) : null;
    const reorder = m.reorderTarget !== null ? Prisma.Decimal.max(D(m.reorderTarget).minus(book), 0) : null;
    const sev = status === 'OUT_OF_STOCK' ? 'CRITICAL' : status === 'LOW' ? 'HIGH' : 'MEDIUM';
    const label = status === 'OUT_OF_STOCK' ? 'Out of stock' : status === 'LOW' ? 'Low stock' : 'Approaching minimum stock';
    await alerts.raise({
      dedupeKey: key, type: status === 'MODERATE' ? 'MODERATE_STOCK' : status === 'LOW' ? 'LOW_STOCK' : 'OUT_OF_STOCK',
      category: 'INVENTORY', severity: sev, departmentCode: 'STORE', link, entityType: 'material', entityId: materialId,
      title: `${label}: ${m.name}`,
      message: `Current ${num(book)} ${unit}` + (min ? `, minimum ${num(min)} ${unit}, deficit ${num(deficit)} ${unit}` : '') +
        (reorder ? `. Suggested reorder ${num(reorder)} ${unit}.` : '.'),
      data: { currentStock: num(book), minStock: min ? num(min) : null, deficit: deficit ? num(deficit) : null, suggestedReorder: reorder ? num(reorder) : null, status },
    });
  } else {
    await alerts.resolve(key);
  }
}

const afterCommit = (materialIds, action) => {
  publishChange('inventory', action, { materialIds });
  // Alerts are evaluated outside the write transaction so a notification failure never rolls back stock.
  setImmediate(() => { for (const id of new Set(materialIds)) evaluateMaterialAlerts(id).catch(() => {}); });
};

// ───────────────────────────── inward (BR-30, BR-31) ─────────────────────────────

/**
 * data: { inwardDate, billNo, billDate, vendorId, materialId, qty, unitRate | amount, gstPct, freight,
 *         otherCharges, purchaseOrderLineId, paymentStatus, qcStatus, qcRemarks, vehicleNo, remarks }
 */
async function recordInward(ctx, data, { tx: outerTx, importBatchId } = {}) {
  const run = async (tx) => {
    const material = await getMaterial(tx, data.materialId);
    const qty = D(data.qty);
    if (qty.lte(0)) throw badRequest('Quantity must be greater than 0');
    let unitRate = data.unitRate !== undefined && data.unitRate !== null ? D(data.unitRate) : null;
    if (!unitRate && data.amount !== undefined && data.amount !== null) unitRate = D(data.amount).div(qty).toDecimalPlaces(4);
    if (data.vendorId) {
      const v = await tx.vendor.findUnique({ where: { id: Number(data.vendorId) } });
      if (!v) throw notFound('Vendor');
    }
    if (data.purchaseOrderLineId) {
      const pol = await tx.purchaseOrderLine.findUnique({ where: { id: Number(data.purchaseOrderLineId) }, include: { order: true } });
      if (!pol) throw notFound('Purchase order line');
      if (pol.materialId !== material.id) throw badRequest('Purchase order line is for a different material');
      if (['CANCELLED', 'CLOSED', 'DRAFT'].includes(pol.order.status)) throw badRequest(`Purchase order ${pol.order.poNo} is ${pol.order.status}`);
      if (!unitRate) unitRate = D(pol.unitRate);
    }
    const defaultGst = material.gstPct ?? (await settings.get('purchase.defaultGstPct'));
    const gstPct = data.gstPct !== undefined && data.gstPct !== null ? D(data.gstPct) : unitRate ? D(defaultGst) : null;
    const taxable = unitRate ? round(qty.times(unitRate), 2) : null;
    const gstAmount = taxable && gstPct ? round(taxable.times(gstPct).div(100), 2) : null;
    const freight = data.freight ? D(data.freight) : null;
    const other = data.otherCharges ? D(data.otherCharges) : null;
    const totalAmount = taxable ? round(taxable.plus(gstAmount || 0).plus(freight || 0).plus(other || 0), 2) : null;
    const includeGst = await settings.get('purchase.landedCostIncludesGst');
    const landed = taxable ? taxable.plus(freight || 0).plus(other || 0).plus(includeGst ? gstAmount || 0 : 0).div(qty).toDecimalPlaces(4) : null;

    const inwardDate = data.inwardDate || today();
    const inward = await tx.materialInward.create({
      data: {
        inwardNo: await nextDocNo(tx, 'GRN', inwardDate),
        inwardDate, billNo: data.billNo ? String(data.billNo) : null, billDate: data.billDate || null,
        vendorId: data.vendorId ? Number(data.vendorId) : null, materialId: material.id, qty,
        unitRate, taxableAmount: taxable, gstPct, gstAmount, freight, otherCharges: other, totalAmount, landedUnitCost: landed,
        purchaseOrderLineId: data.purchaseOrderLineId ? Number(data.purchaseOrderLineId) : null,
        paymentStatus: data.paymentStatus || 'UNPAID', qcStatus: data.qcStatus || 'PENDING', qcRemarks: data.qcRemarks || null,
        vehicleNo: data.vehicleNo || null, remarks: data.remarks || null, importBatchId: importBatchId || null, createdById: ctx.user?.id,
      },
    });
    const locationId = data.locationId ? Number(data.locationId) : await defaultLocationId(tx);
    await postTxn(tx, {
      materialId: material.id, locationId, txnDate: inwardDate, type: 'INWARD', qty, unitRate,
      refType: 'MaterialInward', refId: inward.id, remarks: data.remarks, importBatchId, userId: ctx.user?.id,
    });

    let priceAlert = null;
    if (unitRate) {
      const prev = await tx.materialPriceHistory.findFirst({
        where: { materialId: material.id, isActive: true, priceDate: { lte: inwardDate } },
        orderBy: [{ priceDate: 'desc' }, { id: 'desc' }],
      });
      const changePct = prev && !D(prev.unitRate).isZero() ? unitRate.minus(prev.unitRate).div(prev.unitRate).times(100).toDecimalPlaces(3) : null;
      await tx.materialPriceHistory.create({
        data: {
          materialId: material.id, vendorId: inward.vendorId, priceDate: inwardDate, qty, unitRate, gstPct, landedCost: landed,
          previousRate: prev ? prev.unitRate : null, changePct, inwardId: inward.id, invoiceNo: inward.billNo, source: 'PURCHASE',
        },
      });
      const threshold = await settings.get('purchase.priceAlertPct');
      if (changePct && changePct.gte(D(threshold))) priceAlert = { material, prevRate: prev.unitRate, unitRate, changePct, inwardId: inward.id };
    }
    if (inward.purchaseOrderLineId) await refreshPurchaseOrderStatus(tx, inward.purchaseOrderLineId);
    await audit(tx, ctx, { action: 'CREATE', entity: 'materialInward', entityId: inward.id, module: 'inventory', after: inward });
    return { inward, priceAlert };
  };

  if (outerTx) return (await run(outerTx)).inward;
  const { inward, priceAlert } = await prisma.$transaction(run);
  afterCommit([inward.materialId], 'inward');
  if (priceAlert) {
    alerts.raise({
      dedupeKey: `PRICE_INCREASE:inward:${priceAlert.inwardId}`, type: 'PRICE_INCREASE', category: 'PURCHASE', severity: 'MEDIUM',
      departmentCode: 'PUR', link: `/purchase/prices?material=${priceAlert.material.id}`, entityType: 'material', entityId: priceAlert.material.id,
      title: `Price increase: ${priceAlert.material.name} +${num(priceAlert.changePct, 1)}%`,
      message: `Recorded purchase rate moved from ₹${num(priceAlert.prevRate, 2)} to ₹${num(priceAlert.unitRate, 2)} per ${priceAlert.material.uom.code}.`,
      data: { previousRate: num(priceAlert.prevRate, 4), newRate: num(priceAlert.unitRate, 4), changePct: num(priceAlert.changePct, 2) },
    });
  }
  return inward;
}

async function refreshPurchaseOrderStatus(tx, purchaseOrderLineId) {
  const line = await tx.purchaseOrderLine.findUnique({ where: { id: purchaseOrderLineId } });
  const order = await tx.purchaseOrder.findUnique({ where: { id: line.orderId }, include: { lines: { include: { inwards: { where: { status: 'ACTIVE' } } } } } });
  if (['CANCELLED', 'CLOSED', 'DRAFT'].includes(order.status)) return;
  let anyReceived = false;
  let allReceived = true;
  for (const l of order.lines) {
    const rec = l.inwards.reduce((a, i) => a.plus(i.qty), D(0));
    if (rec.gt(0)) anyReceived = true;
    if (rec.lt(l.qty)) allReceived = false;
  }
  const status = allReceived ? 'RECEIVED' : anyReceived ? 'PARTIALLY_RECEIVED' : 'APPROVED';
  if (status !== order.status) await tx.purchaseOrder.update({ where: { id: order.id }, data: { status } });
}

// ───────────────────────────── consumption ─────────────────────────────

async function assertNotNegative(tx, materialId, qty, date) {
  if (!(await settings.get('inventory.blockNegative'))) return;
  const book = await bookQty(tx, materialId);
  if (book.minus(qty).isNegative()) {
    const m = await tx.material.findUnique({ where: { id: materialId } });
    throw conflict(`Not enough stock of ${m.name}: book stock ${num(book)}, requested ${num(qty)} on ${ymd(date)}`);
  }
}

/** data: { consumptionDate, materialId, qty, heatId | heatNo, purpose, remarks } */
async function recordConsumption(ctx, data, { tx: outerTx, importBatchId } = {}) {
  const run = async (tx) => {
    const material = await getMaterial(tx, data.materialId);
    const qty = D(data.qty);
    if (qty.lt(0)) throw badRequest('Quantity cannot be negative');
    const date = data.consumptionDate || today();
    await assertNotNegative(tx, material.id, qty, date);
    const heatId = await findOrCreateHeat(tx, { heatId: data.heatId, heatNo: data.heatNo, date });
    const c = await tx.materialConsumption.create({
      data: { consumptionDate: date, materialId: material.id, heatId, qty, purpose: data.purpose || null, remarks: data.remarks || null, importBatchId: importBatchId || null, createdById: ctx.user?.id },
    });
    await postTxn(tx, {
      materialId: material.id, locationId: data.locationId ? Number(data.locationId) : await defaultLocationId(tx), txnDate: date,
      type: 'CONSUMPTION', qty: qty.negated(), refType: 'MaterialConsumption', refId: c.id, heatId, remarks: data.remarks, importBatchId, userId: ctx.user?.id,
    });
    await audit(tx, ctx, { action: 'CREATE', entity: 'materialConsumption', entityId: c.id, module: 'inventory', after: c });
    return c;
  };
  if (outerTx) return run(outerTx);
  const c = await prisma.$transaction(run);
  afterCommit([c.materialId], 'consumption');
  return c;
}

/** Charge-mix entry for one heat (legacy RM USED layout: one row per material per heat). */
async function recordHeatConsumption(ctx, { consumptionDate, heatNo, heatId, lines, remarks }) {
  if (!lines?.length) throw badRequest('Add at least one material line');
  const created = await prisma.$transaction(async (tx) => {
    const hId = await findOrCreateHeat(tx, { heatId, heatNo, date: consumptionDate });
    const out = [];
    for (const l of lines) {
      if (l.qty === undefined || l.qty === null || l.qty === '') continue;
      out.push(await recordConsumption(ctx, { ...l, consumptionDate, heatId: hId, remarks: l.remarks || remarks }, { tx }));
    }
    return out;
  });
  afterCommit(created.map((c) => c.materialId), 'consumption');
  return created;
}

// ───────────────────────────── reversals (BR-26) ─────────────────────────────

async function reverseDocument(ctx, { refType, refId, reason }) {
  if (!reason || reason.trim().length < 3) throw badRequest('A reason is required to reverse a transaction');
  const modelFor = { MaterialInward: 'materialInward', MaterialConsumption: 'materialConsumption', StockTransfer: 'stockTransfer' };
  const model = modelFor[refType];
  if (!model) throw badRequest('This document type cannot be reversed here');
  const result = await prisma.$transaction(async (tx) => {
    const doc = await tx[model].findUnique({ where: { id: Number(refId) } });
    if (!doc) throw notFound('Document');
    if (doc.status === 'REVERSED') throw conflict('Already reversed');
    const txns = await tx.inventoryTransaction.findMany({ where: { refType, refId: doc.id, reversalOfId: null, type: { not: 'REVERSAL' } } });
    for (const t of txns) {
      if (refType === 'MaterialInward') await assertNotNegative(tx, t.materialId, D(t.qty), today());
      await postTxn(tx, {
        materialId: t.materialId, locationId: t.locationId, txnDate: today(), type: 'REVERSAL', qty: D(t.qty).negated(), unitRate: t.unitRate,
        refType, refId: doc.id, heatId: t.heatId, remarks: `Reversal: ${reason}`, reversalOfId: t.id, userId: ctx.user?.id,
      });
    }
    const updated = await tx[model].update({ where: { id: doc.id }, data: { status: 'REVERSED' } });
    if (refType === 'MaterialInward') {
      await tx.materialPriceHistory.updateMany({ where: { inwardId: doc.id }, data: { isActive: false } });
      if (doc.purchaseOrderLineId) await refreshPurchaseOrderStatus(tx, doc.purchaseOrderLineId);
    }
    await audit(tx, ctx, { action: 'REVERSE', entity: model, entityId: doc.id, module: 'inventory', before: doc, after: updated, reason });
    return { doc: updated, materialIds: txns.map((t) => t.materialId) };
  });
  afterCommit(result.materialIds, 'reversal');
  return result.doc;
}

// ───────────────────────────── opening / adjustments / transfers ─────────────────────────────

async function recordOpening(ctx, { materialId, date, qty, unitRate, remarks }, { tx: outerTx, importBatchId } = {}) {
  const run = async (tx) => {
    const m = await getMaterial(tx, materialId);
    const t = await postTxn(tx, {
      materialId: m.id, locationId: await defaultLocationId(tx), txnDate: date, type: 'OPENING', qty: D(qty), unitRate: unitRate ?? null,
      refType: 'Opening', remarks: remarks || 'Opening physical stock', importBatchId, userId: ctx.user?.id,
    });
    await audit(tx, ctx, { action: 'OPENING_BALANCE', entity: 'inventoryTransaction', entityId: t.id, module: 'inventory', after: t });
    return t;
  };
  if (outerTx) return run(outerTx);
  const t = await prisma.$transaction(run);
  afterCommit([t.materialId], 'opening');
  return t;
}

async function requestAdjustment(ctx, { materialId, adjustmentDate, qty, reason }) {
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required');
  if (D(qty).isZero()) throw badRequest('Adjustment quantity cannot be zero');
  const adj = await prisma.$transaction(async (tx) => {
    await getMaterial(tx, materialId);
    const a = await tx.stockAdjustment.create({ data: { materialId: Number(materialId), adjustmentDate: adjustmentDate || today(), qty: D(qty), reason, createdById: ctx.user.id } });
    await audit(tx, ctx, { action: 'REQUEST', entity: 'stockAdjustment', entityId: a.id, module: 'inventory', after: a, reason });
    return a;
  });
  publishChange('inventory', 'adjustment.requested', { id: adj.id });
  return adj;
}

async function decideAdjustment(ctx, id, approve, note) {
  const adj = await prisma.$transaction(async (tx) => {
    const a = await tx.stockAdjustment.findUnique({ where: { id: Number(id) } });
    if (!a) throw notFound('Adjustment');
    if (a.status !== 'PENDING') throw conflict(`Adjustment is already ${a.status}`);
    if (a.createdById === ctx.user.id && ctx.user.roleCode !== 'SUPER_ADMIN') throw conflict('An adjustment must be approved by a different user');
    const updated = await tx.stockAdjustment.update({ where: { id: a.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx.user.id, approvedAt: new Date() } });
    if (approve) {
      await postTxn(tx, {
        materialId: a.materialId, locationId: await defaultLocationId(tx), txnDate: a.adjustmentDate, type: 'ADJUSTMENT', qty: a.qty,
        refType: 'StockAdjustment', refId: a.id, remarks: a.reason, userId: ctx.user.id,
      });
    }
    await audit(tx, ctx, { action: approve ? 'APPROVE' : 'REJECT', entity: 'stockAdjustment', entityId: a.id, module: 'inventory', before: a, after: updated, reason: note });
    return updated;
  });
  afterCommit([adj.materialId], 'adjustment.decided');
  return adj;
}

async function recordTransfer(ctx, { materialId, transferDate, fromLocationId, toLocationId, qty, remarks }) {
  if (Number(fromLocationId) === Number(toLocationId)) throw badRequest('From and to locations must differ');
  const q = D(qty);
  if (q.lte(0)) throw badRequest('Quantity must be greater than 0');
  const tr = await prisma.$transaction(async (tx) => {
    await getMaterial(tx, materialId);
    const avail = await bookQty(tx, Number(materialId), null, Number(fromLocationId));
    if (avail.lt(q)) throw conflict(`Only ${num(avail)} available at the source location`);
    const t = await tx.stockTransfer.create({ data: { materialId: Number(materialId), transferDate, fromLocationId: Number(fromLocationId), toLocationId: Number(toLocationId), qty: q, remarks, createdById: ctx.user.id } });
    const common = { materialId: t.materialId, txnDate: transferDate, refType: 'StockTransfer', refId: t.id, remarks, userId: ctx.user.id };
    await postTxn(tx, { ...common, locationId: t.fromLocationId, type: 'TRANSFER_OUT', qty: q.negated() });
    await postTxn(tx, { ...common, locationId: t.toLocationId, type: 'TRANSFER_IN', qty: q });
    await audit(tx, ctx, { action: 'CREATE', entity: 'stockTransfer', entityId: t.id, module: 'inventory', after: t });
    return t;
  });
  publishChange('inventory', 'transfer', { materialIds: [tr.materialId] });
  return tr;
}

// ───────────────────────────── verification (BR-22) ─────────────────────────────

async function createVerification(ctx, { verificationDate, remarks, postAdjustments = true, lines }) {
  if (!lines?.length) throw badRequest('Enter at least one physical count');
  const v = await prisma.$transaction(async (tx) => {
    const lineData = [];
    for (const l of lines) {
      const book = await bookQty(tx, Number(l.materialId), verificationDate);
      const physical = D(l.physicalQty);
      lineData.push({ materialId: Number(l.materialId), bookQty: book, physicalQty: physical, variance: physical.minus(book), remarks: l.remarks || null });
    }
    const created = await tx.stockVerification.create({
      data: {
        verificationNo: await nextDocNo(tx, 'PSV', verificationDate), verificationDate, remarks, postAdjustments,
        createdById: ctx.user.id, lines: { create: lineData },
      },
      include: { lines: { include: { material: { include: { uom: true } } } } },
    });
    await audit(tx, ctx, { action: 'CREATE', entity: 'stockVerification', entityId: created.id, module: 'inventory', after: { ...created, lines: lineData } });
    return created;
  });
  // Abnormal variance alerts
  const threshold = D(await settings.get('inventory.varianceAlertPct'));
  for (const l of v.lines) {
    const base = D(l.bookQty).abs();
    const p = base.isZero() ? (D(l.variance).isZero() ? D(0) : D(100)) : D(l.variance).abs().div(base).times(100);
    if (p.gte(threshold)) {
      alerts.raise({
        dedupeKey: `STOCK_VARIANCE:verification:${v.id}:${l.materialId}`, type: 'STOCK_VARIANCE', category: 'INVENTORY', severity: p.gte(threshold.times(3)) ? 'HIGH' : 'MEDIUM',
        departmentCode: 'STORE', link: `/inventory/verification/${v.id}`, entityType: 'material', entityId: l.materialId,
        title: `Stock variance ${num(p, 1)}%: ${l.material.name}`,
        message: `Physical ${num(l.physicalQty)} vs book ${num(l.bookQty)} ${l.material.uom.code} (variance ${num(l.variance)}) in ${v.verificationNo}.`,
      });
    }
  }
  publishChange('inventory', 'verification.created', { id: v.id });
  return v;
}

async function decideVerification(ctx, id, approve, note) {
  const res = await prisma.$transaction(async (tx) => {
    const v = await tx.stockVerification.findUnique({ where: { id: Number(id) }, include: { lines: true } });
    if (!v) throw notFound('Stock verification');
    if (v.status !== 'PENDING') throw conflict(`Verification is already ${v.status}`);
    const updated = await tx.stockVerification.update({ where: { id: v.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx.user.id, approvedAt: new Date() } });
    const materialIds = [];
    if (approve && v.postAdjustments) {
      const loc = await defaultLocationId(tx);
      for (const l of v.lines) {
        if (D(l.variance).isZero()) continue;
        await postTxn(tx, {
          materialId: l.materialId, locationId: loc, txnDate: v.verificationDate, type: 'ADJUSTMENT', qty: l.variance,
          refType: 'StockVerification', refId: v.id, remarks: `Physical verification ${v.verificationNo}`, userId: ctx.user.id,
        });
        materialIds.push(l.materialId);
      }
    }
    await audit(tx, ctx, { action: approve ? 'APPROVE' : 'REJECT', entity: 'stockVerification', entityId: v.id, module: 'inventory', before: { status: v.status }, after: { status: updated.status }, reason: note });
    if (approve) {
      for (const l of v.lines) await alerts.resolve(`STOCK_VARIANCE:verification:${v.id}:${l.materialId}`, 'Verification approved');
    }
    return { updated, materialIds };
  });
  afterCommit(res.materialIds, 'verification.decided');
  return res.updated;
}

// ───────────────────────────── queries ─────────────────────────────

/** Current stock per material with status, valuation, coverage (BR-21..BR-29). */
async function stockList({ asOf, search, status, category } = {}) {
  const asOfDate = asOf ? toDate(asOf) : null;
  const windowDays = Number(await settings.get('inventory.coverageWindowDays'));
  const slowDays = Number(await settings.get('inventory.slowMovingDays'));
  const method = await settings.get('inventory.valuationMethod');
  const factorDefault = D(await settings.get('inventory.moderateFactor'));
  const end = asOfDate || today();
  const windowStart = addDays(end, -(windowDays - 1));
  const slowStart = addDays(end, -(slowDays - 1));

  const rows = await prisma.$queryRaw`
    SELECT m.id, m.code, m.name, m.category, u.code AS uom, m.min_stock, m.moderate_factor, m.reorder_target, m.urgency,
      COALESCE((SELECT SUM(t.qty) FROM inventory_transactions t WHERE t.material_id = m.id AND t.txn_date <= ${end}), 0) AS book_qty,
      COALESCE((SELECT SUM(-t.qty) FROM inventory_transactions t WHERE t.material_id = m.id AND t.type = 'CONSUMPTION' AND t.txn_date BETWEEN ${windowStart} AND ${end}), 0) AS window_consumption,
      COALESCE((SELECT SUM(-t.qty) FROM inventory_transactions t WHERE t.material_id = m.id AND t.type = 'CONSUMPTION' AND t.txn_date BETWEEN ${slowStart} AND ${end}), 0) AS slow_window_consumption,
      (SELECT MAX(t.txn_date) FROM inventory_transactions t WHERE t.material_id = m.id AND t.type = 'CONSUMPTION' AND t.txn_date <= ${end}) AS last_consumption_date,
      (SELECT MAX(t.txn_date) FROM inventory_transactions t WHERE t.material_id = m.id AND t.type = 'INWARD' AND t.txn_date <= ${end}) AS last_inward_date,
      (SELECT CASE WHEN SUM(p.qty) > 0 THEN SUM(p.qty * p.unit_rate) / SUM(p.qty) END FROM material_price_history p WHERE p.material_id = m.id AND p.is_active AND p.price_date <= ${end}) AS avg_rate,
      (SELECT p.unit_rate FROM material_price_history p WHERE p.material_id = m.id AND p.is_active AND p.price_date <= ${end} ORDER BY p.price_date DESC, p.id DESC LIMIT 1) AS latest_rate
    FROM materials m JOIN units_of_measure u ON u.id = m.uom_id
    WHERE m.deleted_at IS NULL AND m.active = true
    ORDER BY m.name`;

  // fast-moving = top 20% by window consumption among consumed materials
  const consumed = rows.filter((r) => D(r.window_consumption).gt(0)).sort((a, b) => D(b.window_consumption).cmp(D(a.window_consumption)));
  const fastIds = new Set(consumed.slice(0, Math.max(1, Math.ceil(consumed.length * 0.2))).map((r) => r.id));

  let out = rows.map((r) => {
    const book = D(r.book_qty);
    const factor = r.moderate_factor !== null ? D(r.moderate_factor) : factorDefault;
    const st = stockStatus(book, r.min_stock, factor);
    const rate = method === 'LATEST' ? r.latest_rate : r.avg_rate ?? r.latest_rate;
    const avgDaily = D(r.window_consumption).div(windowDays);
    return {
      id: r.id, code: r.code, name: r.name, category: r.category, uom: r.uom, urgency: r.urgency,
      bookQty: num(book), minStock: r.min_stock !== null ? num(r.min_stock) : null, moderateFactor: num(factor),
      moderateLevel: r.min_stock !== null ? num(D(r.min_stock).times(factor)) : null,
      reorderTarget: r.reorder_target !== null ? num(r.reorder_target) : null,
      status: st,
      deficit: r.min_stock !== null ? num(Prisma.Decimal.max(D(r.min_stock).minus(book), 0)) : null,
      suggestedReorder: r.reorder_target !== null ? num(Prisma.Decimal.max(D(r.reorder_target).minus(book), 0)) : null,
      avgRate: r.avg_rate !== null ? num(r.avg_rate, 4) : null,
      latestRate: r.latest_rate !== null ? num(r.latest_rate, 4) : null,
      valuationRate: rate !== null && rate !== undefined ? num(rate, 4) : null,
      value: rate !== null && rate !== undefined ? num(book.gt(0) ? book.times(rate) : D(0), 2) : null,
      replacementCost: r.latest_rate !== null ? num(book.gt(0) ? book.times(r.latest_rate) : D(0), 2) : null,
      avgDailyConsumption: num(avgDaily),
      coverageDays: avgDaily.gt(0) && book.gt(0) ? num(book.div(avgDaily), 1) : null,
      lastConsumptionDate: r.last_consumption_date, lastInwardDate: r.last_inward_date,
      movement: D(r.slow_window_consumption).isZero() && book.gt(0) ? 'SLOW' : fastIds.has(r.id) ? 'FAST' : 'NORMAL',
    };
  });
  if (search) { const k = nameKey(search); out = out.filter((r) => nameKey(r.name).includes(k) || nameKey(r.code).includes(k)); }
  if (status) { const s = String(status).split(','); out = out.filter((r) => s.includes(r.status)); }
  if (category) out = out.filter((r) => r.category === category);
  return { asOf: ymd(end), valuationMethod: method, windowDays, rows: out };
}

/**
 * Stock statement for a period — the ERP equivalent of the "RM STOCK New" sheet:
 * OPENING (book stock on `from − 1`) + INWARD − USED ± ADJUSTMENTS = CLOSING.
 */
async function stockStatement({ from, to }) {
  const f = toDate(from);
  const t = toDate(to);
  if (!f || !t) throw badRequest('from and to dates are required');
  const rows = await prisma.$queryRaw`
    SELECT m.id, m.code, m.name, u.code AS uom, m.min_stock,
      COALESCE(SUM(CASE WHEN tx.txn_date < ${f} THEN tx.qty END), 0) AS opening,
      COALESCE(SUM(CASE WHEN tx.txn_date BETWEEN ${f} AND ${t} AND tx.type IN ('INWARD') THEN tx.qty END), 0) AS inward,
      COALESCE(SUM(CASE WHEN tx.txn_date BETWEEN ${f} AND ${t} AND tx.type = 'OPENING' THEN tx.qty END), 0) AS opening_entries,
      COALESCE(SUM(CASE WHEN tx.txn_date BETWEEN ${f} AND ${t} AND tx.type = 'CONSUMPTION' THEN -tx.qty END), 0) AS used,
      COALESCE(SUM(CASE WHEN tx.txn_date BETWEEN ${f} AND ${t} AND tx.type IN ('ADJUSTMENT','REVERSAL','TRANSFER_IN','TRANSFER_OUT') THEN tx.qty END), 0) AS adjustments,
      COALESCE(SUM(CASE WHEN tx.txn_date <= ${t} THEN tx.qty END), 0) AS closing
    FROM materials m
    JOIN units_of_measure u ON u.id = m.uom_id
    LEFT JOIN inventory_transactions tx ON tx.material_id = m.id
    WHERE m.deleted_at IS NULL
    GROUP BY m.id, m.code, m.name, u.code, m.min_stock
    ORDER BY m.name`;
  const factor = D(await settings.get('inventory.moderateFactor'));
  return {
    from: ymd(f), to: ymd(t),
    rows: rows.map((r) => ({
      id: r.id, code: r.code, name: r.name, uom: r.uom,
      opening: num(D(r.opening).plus(r.opening_entries)), inward: num(r.inward), used: num(r.used), adjustments: num(r.adjustments),
      closing: num(r.closing), minStock: r.min_stock !== null ? num(r.min_stock) : null,
      status: stockStatus(r.closing, r.min_stock, factor),
    })),
  };
}

/** Ledger with running balance for one material. */
async function ledger(materialId, { from, to } = {}) {
  const m = await getMaterial(prisma, materialId);
  const f = from ? toDate(from) : null;
  const t = to ? toDate(to) : null;
  const opening = f ? await bookQty(prisma, m.id, addDays(f, -1)) : D(0);
  const where = { materialId: m.id };
  if (f || t) where.txnDate = { ...(f ? { gte: f } : {}), ...(t ? { lte: t } : {}) };
  const txns = await prisma.inventoryTransaction.findMany({ where, orderBy: [{ txnDate: 'asc' }, { id: 'asc' }], include: { heat: { select: { heatNo: true } }, location: { select: { code: true } } } });
  let bal = opening;
  const rows = txns.map((x) => {
    bal = bal.plus(x.qty);
    return { ...x, heatNo: x.heat?.heatNo || null, location: x.location.code, balance: num(bal) };
  });
  return { material: m, opening: num(opening), closing: num(bal), rows };
}

/** Auto-fill context when a material is selected (unit, min stock, book stock, last price/vendor). */
async function materialContext(materialId) {
  const m = await prisma.material.findUnique({ where: { id: Number(materialId) }, include: { uom: true, defaultVendor: { select: { id: true, name: true } } } });
  if (!m) throw notFound('Material');
  const book = await bookQty(prisma, m.id);
  const factor = m.moderateFactor ?? (await settings.get('inventory.moderateFactor'));
  const last = await prisma.materialPriceHistory.findFirst({ where: { materialId: m.id, isActive: true }, orderBy: [{ priceDate: 'desc' }, { id: 'desc' }], include: { vendor: { select: { id: true, name: true } } } });
  const avg = await prisma.$queryRaw`SELECT CASE WHEN SUM(qty) > 0 THEN SUM(qty*unit_rate)/SUM(qty) END AS r FROM material_price_history WHERE material_id = ${m.id} AND is_active`;
  return {
    id: m.id, code: m.code, name: m.name, uom: m.uom.code, category: m.category, minStock: m.minStock, reorderTarget: m.reorderTarget,
    gstPct: m.gstPct ?? (await settings.get('purchase.defaultGstPct')), defaultVendor: m.defaultVendor,
    bookQty: num(book), status: stockStatus(book, m.minStock, factor),
    lastRate: last ? num(last.unitRate, 4) : null, lastPriceDate: last?.priceDate || null, lastVendor: last?.vendor || null,
    avgRate: avg[0]?.r !== null && avg[0]?.r !== undefined ? num(avg[0].r, 4) : null,
  };
}

async function evaluateAllMaterialAlerts() {
  const mats = await prisma.material.findMany({ where: { deletedAt: null, active: true }, select: { id: true } });
  for (const m of mats) await evaluateMaterialAlerts(m.id);
}

/** Consumption spike: today's consumption > factor × 30-day daily average (scheduled). */
async function evaluateConsumptionSpikes() {
  const factor = D(await settings.get('inventory.consumptionSpikeFactor'));
  const end = today();
  const start = addDays(end, -30);
  const rows = await prisma.$queryRaw`
    SELECT m.id, m.name,
      COALESCE(SUM(CASE WHEN t.txn_date = ${end} THEN -t.qty END), 0) AS today_qty,
      COALESCE(SUM(CASE WHEN t.txn_date >= ${start} AND t.txn_date < ${end} THEN -t.qty END), 0) / 30.0 AS avg_qty
    FROM materials m JOIN inventory_transactions t ON t.material_id = m.id AND t.type = 'CONSUMPTION'
    GROUP BY m.id, m.name`;
  const active = [];
  for (const r of rows) {
    if (D(r.avg_qty).gt(0) && D(r.today_qty).gt(D(r.avg_qty).times(factor))) {
      const key = `CONSUMPTION_SPIKE:material:${r.id}:${ymd(end)}`;
      active.push(key);
      await alerts.raise({
        dedupeKey: key, type: 'CONSUMPTION_SPIKE', category: 'INVENTORY', severity: 'MEDIUM', departmentCode: 'STORE',
        link: `/inventory/materials/${r.id}`, entityType: 'material', entityId: r.id,
        title: `Consumption spike: ${r.name}`,
        message: `Today's consumption ${num(r.today_qty)} is ${num(D(r.today_qty).div(r.avg_qty), 1)}× the 30-day daily average (${num(r.avg_qty)}).`,
      });
    }
  }
  return active;
}

module.exports = {
  recordInward, recordConsumption, recordHeatConsumption, reverseDocument, recordOpening, requestAdjustment, decideAdjustment,
  recordTransfer, createVerification, decideVerification, stockList, stockStatement, ledger, materialContext, bookQty,
  stockStatus, evaluateMaterialAlerts, evaluateAllMaterialAlerts, evaluateConsumptionSpikes, defaultLocationId, findOrCreateHeat, pct,
};
