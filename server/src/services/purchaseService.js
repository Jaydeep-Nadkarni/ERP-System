'use strict';
/** Purchase requests and purchase orders to vendors (BR-30, BR-33). Receipt happens via Store inward. */
const { prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { nextDocNo } = require('./sequenceService');
const alerts = require('./alertService');
const { publishChange } = require('../sockets/bus');
const { D, num, round } = require('../utils/decimal');
const { today, ymd, diffDays, addDays } = require('../utils/dates');
const { notFound, badRequest, conflict } = require('../utils/errors');
const { parsePaging, paged } = require('../utils/query');

// ───── purchase requests ─────
async function createRequest(ctx, body) {
  if (!body.lines?.length) throw badRequest('Add at least one material');
  const pr = await prisma.$transaction(async (tx) => {
    const r = await tx.purchaseRequest.create({
      data: {
        prNo: await nextDocNo(tx, 'PR', body.requestDate || today()), requestDate: body.requestDate || today(),
        departmentId: body.departmentId || ctx.user.departmentId || null, requestedById: ctx.user.id, status: 'SUBMITTED', remarks: body.remarks || null,
        lines: { create: body.lines.map((l) => ({ materialId: Number(l.materialId), qty: D(l.qty), requiredBy: l.requiredBy || null, remarks: l.remarks || null })) },
      },
      include: { lines: true },
    });
    await audit(tx, ctx, { action: 'CREATE', entity: 'purchaseRequest', entityId: r.id, module: 'purchase', after: r });
    return r;
  });
  publishChange('purchase', 'request.created', { id: pr.id });
  return pr;
}

async function decideRequest(ctx, id, status, note) {
  if (!['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)) throw badRequest('Invalid status');
  return prisma.$transaction(async (tx) => {
    const before = await tx.purchaseRequest.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Purchase request');
    if (!['SUBMITTED', 'DRAFT'].includes(before.status) && status !== 'CANCELLED') throw conflict(`Request is ${before.status}`);
    const after = await tx.purchaseRequest.update({ where: { id: before.id }, data: { status, approvedById: ctx.user.id, approvedAt: new Date() } });
    await audit(tx, ctx, { action: status, entity: 'purchaseRequest', entityId: before.id, module: 'purchase', before, after, reason: note });
    return after;
  });
}

async function listRequests(q) {
  const paging = parsePaging(q);
  const where = {};
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ prNo: { contains: q.search, mode: 'insensitive' } }, { lines: { some: { material: { name: { contains: q.search, mode: 'insensitive' } } } } }];
  const [rows, total] = await prisma.$transaction([
    prisma.purchaseRequest.findMany({ where, include: { department: { select: { name: true } }, lines: { include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } } } } }, orderBy: { requestDate: 'desc' }, skip: paging.skip, take: paging.take }),
    prisma.purchaseRequest.count({ where }),
  ]);
  return paged(rows, total, paging);
}

// ───── purchase orders ─────
async function createOrder(ctx, body) {
  if (!body.lines?.length) throw badRequest('Add at least one line');
  const order = await prisma.$transaction(async (tx) => {
    const vendor = await tx.vendor.findUnique({ where: { id: Number(body.vendorId) } });
    if (!vendor) throw notFound('Vendor');
    const o = await tx.purchaseOrder.create({
      data: {
        poNo: await nextDocNo(tx, 'PO', body.poDate || today()), vendorId: vendor.id, poDate: body.poDate || today(), expectedDate: body.expectedDate || null,
        status: 'DRAFT', requestId: body.requestId ? Number(body.requestId) : null, remarks: body.remarks || null, createdById: ctx.user.id,
        lines: { create: body.lines.map((l) => ({ materialId: Number(l.materialId), qty: D(l.qty), unitRate: D(l.unitRate), gstPct: l.gstPct !== undefined && l.gstPct !== null ? D(l.gstPct) : null, expectedDate: l.expectedDate || body.expectedDate || null, remarks: l.remarks || null })) },
      },
      include: { lines: true },
    });
    if (o.requestId) await tx.purchaseRequest.update({ where: { id: o.requestId }, data: { status: 'ORDERED' } });
    await audit(tx, ctx, { action: 'CREATE', entity: 'purchaseOrder', entityId: o.id, module: 'purchase', after: o });
    return o;
  });
  publishChange('purchase', 'order.created', { id: order.id });
  return order;
}

async function setOrderStatus(ctx, id, status, note) {
  const allowed = { APPROVED: ['DRAFT'], CANCELLED: ['DRAFT', 'APPROVED'], CLOSED: ['APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED'] };
  if (!allowed[status]) throw badRequest('Invalid status');
  const o = await prisma.$transaction(async (tx) => {
    const before = await tx.purchaseOrder.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Purchase order');
    if (!allowed[status].includes(before.status)) throw conflict(`Cannot change ${before.status} → ${status}`);
    const after = await tx.purchaseOrder.update({ where: { id: before.id }, data: { status, ...(status === 'APPROVED' ? { approvedById: ctx.user.id, approvedAt: new Date() } : {}) } });
    await audit(tx, ctx, { action: `PO_${status}`, entity: 'purchaseOrder', entityId: before.id, module: 'purchase', before, after, reason: note });
    return after;
  });
  publishChange('purchase', 'order.status', { id: o.id });
  return o;
}

async function setPaymentStatus(ctx, id, paymentStatus) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.purchaseOrder.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Purchase order');
    const after = await tx.purchaseOrder.update({ where: { id: before.id }, data: { paymentStatus } });
    await audit(tx, ctx, { action: 'PAYMENT_STATUS', entity: 'purchaseOrder', entityId: before.id, module: 'purchase', before, after });
    return after;
  });
}

function decorateOrder(o) {
  const lines = o.lines.map((l) => {
    const received = l.inwards.filter((i) => i.status === 'ACTIVE').reduce((a, i) => a.plus(i.qty), D(0));
    const taxable = round(D(l.qty).times(l.unitRate), 2);
    const gst = l.gstPct ? round(taxable.times(l.gstPct).div(100), 2) : D(0);
    return { ...l, receivedQty: received, pendingQty: D(l.qty).minus(received).isNegative() ? D(0) : D(l.qty).minus(received), taxable, gstAmount: gst, total: taxable.plus(gst) };
  });
  const total = lines.reduce((a, l) => a.plus(l.total), D(0));
  const pendingLines = lines.filter((l) => D(l.pendingQty).gt(0));
  const exp = o.expectedDate;
  const delayed = exp && ['APPROVED', 'PARTIALLY_RECEIVED'].includes(o.status) && pendingLines.length && diffDays(today(), exp) > 0;
  return { ...o, lines, totalAmount: total, delayedDays: delayed ? diffDays(today(), exp) : 0 };
}

const orderInclude = { vendor: { select: { id: true, name: true } }, lines: { include: { material: { select: { id: true, name: true, uom: { select: { code: true } } } }, inwards: { select: { id: true, qty: true, inwardDate: true, status: true, inwardNo: true } } } } };

async function listOrders(q) {
  const paging = parsePaging(q);
  const where = {};
  if (q.status) where.status = { in: String(q.status).split(',') };
  if (q.vendorId) where.vendorId = Number(q.vendorId);
  if (q.paymentStatus) where.paymentStatus = q.paymentStatus;
  if (q.search) where.OR = [{ poNo: { contains: q.search, mode: 'insensitive' } }, { vendor: { name: { contains: q.search, mode: 'insensitive' } } }];
  const [rows, total] = await prisma.$transaction([
    prisma.purchaseOrder.findMany({ where, include: orderInclude, orderBy: { poDate: 'desc' }, skip: paging.skip, take: paging.take }),
    prisma.purchaseOrder.count({ where }),
  ]);
  return paged(rows.map(decorateOrder), total, paging);
}

async function getOrder(id) {
  const o = await prisma.purchaseOrder.findUnique({ where: { id: Number(id) }, include: orderInclude });
  if (!o) throw notFound('Purchase order');
  return decorateOrder(o);
}

/** Open PO lines for a material + vendor — used by the inward form to link a receipt. */
async function openOrderLines({ materialId, vendorId }) {
  const lines = await prisma.purchaseOrderLine.findMany({
    where: { ...(materialId ? { materialId: Number(materialId) } : {}), order: { status: { in: ['APPROVED', 'PARTIALLY_RECEIVED'] }, ...(vendorId ? { vendorId: Number(vendorId) } : {}) } },
    include: { order: { select: { id: true, poNo: true, vendorId: true, poDate: true } }, inwards: { where: { status: 'ACTIVE' }, select: { qty: true } } },
  });
  return lines.map((l) => {
    const rec = l.inwards.reduce((a, i) => a.plus(i.qty), D(0));
    return { id: l.id, poNo: l.order.poNo, vendorId: l.order.vendorId, qty: l.qty, receivedQty: rec, pendingQty: D(l.qty).minus(rec), unitRate: l.unitRate, gstPct: l.gstPct, expectedDate: l.expectedDate };
  }).filter((l) => D(l.pendingQty).gt(0));
}

/** Scheduled: delayed inward + pending (unapproved) purchase orders (BR-33). */
async function evaluatePurchaseAlerts() {
  const orders = await prisma.purchaseOrder.findMany({ where: { status: { in: ['DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED'] } }, include: orderInclude });
  const delayedKeys = [];
  const pendingKeys = [];
  for (const raw of orders) {
    const o = decorateOrder(raw);
    if (o.delayedDays > 0) {
      const k = `DELAYED_INWARD:po:${o.id}`; delayedKeys.push(k);
      await alerts.raise({ dedupeKey: k, type: 'DELAYED_INWARD', category: 'PURCHASE', severity: o.delayedDays > 7 ? 'HIGH' : 'MEDIUM', departmentCode: 'PUR',
        entityType: 'purchaseOrder', entityId: o.id, link: `/purchase/orders/${o.id}`,
        title: `Inward delayed ${o.delayedDays}d: ${o.poNo}`, message: `${o.vendor.name} — expected ${ymd(o.expectedDate)}; ${o.lines.filter((l) => D(l.pendingQty).gt(0)).length} line(s) pending.` });
    }
    if (o.status === 'DRAFT' && diffDays(today(), o.poDate) >= 2) {
      const k = `PENDING_PURCHASE_ORDER:po:${o.id}`; pendingKeys.push(k);
      await alerts.raise({ dedupeKey: k, type: 'PENDING_PURCHASE_ORDER', category: 'PURCHASE', severity: 'LOW', departmentCode: 'PUR', entityType: 'purchaseOrder', entityId: o.id,
        link: `/purchase/orders/${o.id}`, title: `Purchase order awaiting approval: ${o.poNo}`, message: `Created ${ymd(o.poDate)} for ${o.vendor.name}; total ₹${num(o.totalAmount, 0)}.` });
    }
  }
  await alerts.reconcile(['DELAYED_INWARD'], delayedKeys);
  await alerts.reconcile(['PENDING_PURCHASE_ORDER'], pendingKeys);
}

module.exports = { createRequest, decideRequest, listRequests, createOrder, setOrderStatus, setPaymentStatus, listOrders, getOrder, openOrderLines, evaluatePurchaseAlerts, addDays };
