'use strict';
/**
 * Customer purchase orders (legacy "po2") — header + lines (BR-40..BR-51).
 * Quantities (produced, dispatched, pending, weights, status, delay) are read from the
 * public.v_po_line_progress view, which aggregates approved transactions. They are never stored.
 */
const { prisma, Prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const settings = require('./settingsService');
const alerts = require('./alertService');
const { publishChange } = require('../sockets/bus');
const { D, num } = require('../utils/decimal');
const { today, addDays, ymd, diffDays } = require('../utils/dates');
const { cleanName } = require('../utils/normalize');
const { notFound, badRequest, conflict, forbidden } = require('../utils/errors');
const { hasPermission } = require('../middleware/auth');

const PROGRESS_NUMERIC = ['order_qty', 'unit_weight', 'po_price', 'produced_gross_qty', 'rejected_qty', 'produced_qty', 'dispatched_qty', 'pending_customer_qty',
  'pending_production_qty', 'over_production_qty', 'pending_production_weight', 'pending_customer_weight', 'total_weight', 'order_value'];

const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
function mapProgress(r) {
  const o = {};
  for (const [k, v] of Object.entries(r)) {
    if (PROGRESS_NUMERIC.includes(k)) o[camel(k)] = v === null ? null : num(v);
    else if (typeof v === 'bigint') o[camel(k)] = Number(v);
    else o[camel(k)] = v;
  }
  o.delayLabel = delayLabel(o);
  return o;
}

/** BR-49 — human label like the legacy "DELAY/EARLY BY" column. */
function delayLabel(p) {
  if (p.delayDays !== null && p.delayDays !== undefined) {
    if (p.delayDays < 0) return `Early by ${-p.delayDays} days`;
    if (p.delayDays > 0) return `Delayed by ${p.delayDays} days`;
    return 'On time';
  }
  if (p.overdueDays > 0) return `Overdue by ${p.overdueDays} days`;
  return '';
}

async function progressForLines(client, lineIds) {
  if (!lineIds.length) return [];
  const rows = await client.$queryRaw`SELECT * FROM v_po_line_progress WHERE po_line_id IN (${Prisma.join(lineIds)})`;
  return rows.map(mapProgress);
}

// ───────────────────────────── finished goods (BR-50) ─────────────────────────────

async function fgStock(client, itemIds = null) {
  const rows = itemIds
    ? await client.$queryRaw`SELECT item_id, SUM(qty) AS qty FROM fg_transactions WHERE item_id IN (${Prisma.join(itemIds)}) GROUP BY item_id`
    : await client.$queryRaw`SELECT item_id, SUM(qty) AS qty FROM fg_transactions GROUP BY item_id`;
  const map = new Map();
  for (const r of rows) map.set(r.item_id, D(r.qty));
  return map;
}

/** FIFO allocation of FG stock to the oldest open PO lines of each item. Returns Map(lineId → allocatedQty). */
async function fgAllocation(client, itemIds) {
  const stock = await fgStock(client, itemIds);
  const open = await client.$queryRaw`
    SELECT po_line_id, item_id, pending_customer_qty FROM v_po_line_progress
    WHERE item_id IN (${Prisma.join(itemIds)}) AND status NOT IN ('CLOSED','CANCELLED','FULLY_DISPATCHED','ON_HOLD') AND pending_customer_qty > 0
    ORDER BY po_date ASC, po_line_id ASC`;
  const remaining = new Map([...stock].map(([k, v]) => [k, v.gt(0) ? v : D(0)]));
  const alloc = new Map();
  for (const r of open) {
    const left = remaining.get(r.item_id) || D(0);
    const take = Prisma.Decimal.min(left, D(r.pending_customer_qty));
    alloc.set(r.po_line_id, num(take));
    remaining.set(r.item_id, left.minus(take));
  }
  return { alloc, stock };
}

async function postFg(tx, { itemId, txnDate, type, qty, refType, refId, remarks, userId }) {
  return tx.fgTransaction.create({ data: { itemId, txnDate, type, qty: D(qty), refType, refId, remarks: remarks || null, createdById: userId || null } });
}

// ───────────────────────────── commands ─────────────────────────────

async function snapshotLine(tx, itemId, poDate, input, leadDays) {
  const item = await tx.item.findUnique({ where: { id: Number(itemId) } });
  if (!item || item.deletedAt) throw notFound('Item');
  const orderQty = D(input.orderQty);
  if (orderQty.lte(0)) throw badRequest('Order quantity must be greater than 0');
  return {
    item,
    data: {
      itemId: item.id, orderQty,
      unitWeight: input.unitWeight !== undefined && input.unitWeight !== null ? D(input.unitWeight) : item.unitWeight,
      qtyPerBox: item.qtyPerBox, coreType: item.coreType, mouldingType: item.mouldingType,
      poPrice: input.poPrice !== undefined && input.poPrice !== null && input.poPrice !== '' ? D(input.poPrice) : null,
      committedDate: input.committedDate || addDays(poDate, Number(leadDays)), // BR-42
      priority: input.priority || null, remarks: input.remarks || null,
    },
  };
}

async function createPO(ctx, body, { tx: outerTx, importBatchId } = {}) {
  const leadDays = await settings.get('po.defaultLeadDays');
  const run = async (tx) => {
    const customer = await tx.customer.findUnique({ where: { id: Number(body.customerId) } });
    if (!customer || customer.deletedAt) throw notFound('Customer');
    const poNumber = cleanName(body.poNumber);
    if (!poNumber) throw badRequest('PO number is required');
    if (await tx.customerPO.findFirst({ where: { customerId: customer.id, poNumber } })) throw conflict(`PO ${poNumber} already exists for ${customer.name}`);
    if (!body.lines?.length) throw badRequest('Add at least one item line');
    const lines = [];
    for (let i = 0; i < body.lines.length; i++) {
      const { item, data } = await snapshotLine(tx, body.lines[i].itemId, body.poDate, body.lines[i], leadDays);
      if (item.customerId && item.customerId !== customer.id && !body.allowOtherCustomerItems) {
        throw badRequest(`Item "${item.name}" belongs to a different customer. Tick "allow items of other customers" to continue.`);
      }
      lines.push({ ...data, lineNo: i + 1 });
    }
    const po = await tx.customerPO.create({
      data: {
        poNumber, customerId: customer.id, poDate: body.poDate, remarks: body.remarks || null, referencePending: !!body.referencePending,
        importBatchId: importBatchId || null, createdById: ctx.user?.id, lines: { create: lines },
      },
      include: { lines: true },
    });
    await audit(tx, ctx, { action: 'CREATE', entity: 'customerPO', entityId: po.id, module: 'po', after: po });
    return po;
  };
  if (outerTx) return run(outerTx);
  const po = await prisma.$transaction(run);
  publishChange('po', 'created', { id: po.id });
  return po;
}

async function updatePO(ctx, id, body) {
  const po = await prisma.$transaction(async (tx) => {
    const before = await tx.customerPO.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('PO');
    if (before.state === 'CLOSED' || before.state === 'CANCELLED') throw conflict(`PO is ${before.state} — reopen it first`);
    const data = {};
    if (body.poNumber !== undefined) data.poNumber = cleanName(body.poNumber);
    if (body.poDate !== undefined) data.poDate = body.poDate;
    if (body.remarks !== undefined) data.remarks = body.remarks;
    if (body.referencePending !== undefined) data.referencePending = !!body.referencePending;
    const after = await tx.customerPO.update({ where: { id: before.id }, data });
    await audit(tx, ctx, { action: 'UPDATE', entity: 'customerPO', entityId: before.id, module: 'po', before, after, reason: body.reason });
    return after;
  });
  publishChange('po', 'updated', { id: po.id });
  return po;
}

async function addLine(ctx, poId, body) {
  const leadDays = await settings.get('po.defaultLeadDays');
  const line = await prisma.$transaction(async (tx) => {
    const po = await tx.customerPO.findUnique({ where: { id: Number(poId) }, include: { lines: { select: { lineNo: true } } } });
    if (!po) throw notFound('PO');
    if (po.state !== 'ACTIVE') throw conflict(`PO is ${po.state}`);
    const { data } = await snapshotLine(tx, body.itemId, po.poDate, body, leadDays);
    const lineNo = Math.max(0, ...po.lines.map((l) => l.lineNo)) + 1;
    const l = await tx.customerPOLine.create({ data: { ...data, poId: po.id, lineNo } });
    await audit(tx, ctx, { action: 'ADD_LINE', entity: 'customerPOLine', entityId: l.id, module: 'po', after: l });
    return l;
  });
  publishChange('po', 'line.added', { id: line.poId });
  return line;
}

async function updateLine(ctx, lineId, body) {
  const line = await prisma.$transaction(async (tx) => {
    const before = await tx.customerPOLine.findUnique({ where: { id: Number(lineId) }, include: { po: true } });
    if (!before) throw notFound('PO line');
    if (before.po.state !== 'ACTIVE' || before.state === 'CLOSED' || before.state === 'CANCELLED') throw conflict('Line cannot be edited in its current state');
    const [prog] = await progressForLines(tx, [before.id]);
    const data = {};
    if (body.orderQty !== undefined) {
      const q = D(body.orderQty);
      if (q.lt(D(prog.dispatchedQty))) throw conflict(`Order quantity cannot be less than already dispatched (${prog.dispatchedQty})`);
      if (q.lte(0)) throw badRequest('Order quantity must be greater than 0');
      data.orderQty = q;
    }
    for (const f of ['committedDate', 'priority', 'remarks']) if (body[f] !== undefined) data[f] = body[f];
    if (body.poPrice !== undefined) data.poPrice = body.poPrice === null || body.poPrice === '' ? null : D(body.poPrice);
    if (body.unitWeight !== undefined) {
      if (!hasPermission(ctx.user, 'po.adjust')) throw forbidden('Changing the unit-weight snapshot needs po.adjust');
      data.unitWeight = D(body.unitWeight);
    }
    const after = await tx.customerPOLine.update({ where: { id: before.id }, data });
    await audit(tx, ctx, { action: 'UPDATE_LINE', entity: 'customerPOLine', entityId: before.id, module: 'po', before, after, reason: body.reason });
    return after;
  });
  publishChange('po', 'line.updated', { id: line.poId });
  return line;
}

/** ON_HOLD / ACTIVE / CANCELLED at line or PO level. */
async function setState(ctx, { poId, lineId, state, reason }) {
  if (!['ACTIVE', 'ON_HOLD', 'CANCELLED'].includes(state)) throw badRequest('Invalid state');
  if (state !== 'ACTIVE' && (!reason || reason.trim().length < 3)) throw badRequest('Reason is required');
  const res = await prisma.$transaction(async (tx) => {
    if (lineId) {
      const before = await tx.customerPOLine.findUnique({ where: { id: Number(lineId) } });
      if (!before) throw notFound('PO line');
      if (before.state === 'CLOSED') throw conflict('Line is closed');
      if (state === 'CANCELLED') {
        const [p] = await progressForLines(tx, [before.id]);
        if (p.dispatchedQty > 0) throw conflict('Line has dispatches — use short-close instead of cancel');
      }
      const after = await tx.customerPOLine.update({ where: { id: before.id }, data: { state, holdReason: state === 'ACTIVE' ? null : reason } });
      await audit(tx, ctx, { action: `LINE_${state}`, entity: 'customerPOLine', entityId: before.id, module: 'po', before, after, reason });
      return { poId: before.poId };
    }
    const before = await tx.customerPO.findUnique({ where: { id: Number(poId) }, include: { lines: true } });
    if (!before) throw notFound('PO');
    if (before.state === 'CLOSED') throw conflict('PO is closed — reopen it first');
    if (state === 'CANCELLED') {
      const prog = await progressForLines(tx, before.lines.map((l) => l.id));
      if (prog.some((p) => p.dispatchedQty > 0)) throw conflict('PO has dispatches — use short-close instead of cancel');
    }
    const after = await tx.customerPO.update({ where: { id: before.id }, data: { state } });
    await audit(tx, ctx, { action: `PO_${state}`, entity: 'customerPO', entityId: before.id, module: 'po', before, after, reason });
    return { poId: before.id };
  });
  publishChange('po', 'state', { id: res.poId });
  setImmediate(() => evaluatePoAlerts().catch(() => {}));
  return getPO(res.poId);
}

/**
 * BR-47 closure. Normal close requires every active line fully dispatched. Short-close requires
 * po.allowShortClose and a reason. Always requires po.close (enforced by the route).
 */
async function closePO(ctx, id, { reason, shortClose = false }) {
  const po = await prisma.$transaction(async (tx) => {
    const before = await tx.customerPO.findUnique({ where: { id: Number(id) }, include: { lines: true } });
    if (!before) throw notFound('PO');
    if (before.state === 'CLOSED') throw conflict('PO is already closed');
    if (before.state === 'CANCELLED') throw conflict('PO is cancelled');
    const prog = await progressForLines(tx, before.lines.map((l) => l.id));
    const active = prog.filter((p) => !['CANCELLED'].includes(p.lineState));
    const pending = active.filter((p) => p.pendingCustomerQty > 0);
    if (pending.length && !shortClose) {
      throw conflict(`Cannot close: ${pending.length} line(s) still have pending quantity. Use short-close with a reason if the customer agreed.`, {
        pending: pending.map((p) => ({ lineNo: p.lineNo, pending: p.pendingCustomerQty })),
      });
    }
    if (shortClose) {
      if (!(await settings.get('po.allowShortClose'))) throw forbidden('Short-closing is disabled in settings');
      if (!reason || reason.trim().length < 3) throw badRequest('Reason is required to short-close a PO');
    }
    const now = new Date();
    await tx.customerPOLine.updateMany({ where: { poId: before.id, state: { in: ['ACTIVE', 'ON_HOLD'] } }, data: { state: 'CLOSED', closedAt: now } });
    const after = await tx.customerPO.update({
      where: { id: before.id },
      data: { state: 'CLOSED', closedAt: now, closedById: ctx.user.id, closeReason: reason || null, shortClosed: !!shortClose && pending.length > 0 },
    });
    await audit(tx, ctx, { action: shortClose && pending.length ? 'SHORT_CLOSE' : 'CLOSE', entity: 'customerPO', entityId: before.id, module: 'po', before, after, reason });
    return after;
  });
  await alerts.resolve(`PO_AWAITING_CLOSURE:po:${po.id}`, 'PO closed');
  publishChange('po', 'closed', { id: po.id });
  setImmediate(() => evaluatePoAlerts().catch(() => {}));
  return getPO(po.id);
}

async function reopenPO(ctx, id, reason) {
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required to reopen a PO');
  const po = await prisma.$transaction(async (tx) => {
    const before = await tx.customerPO.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('PO');
    if (before.state !== 'CLOSED') throw conflict('Only closed POs can be reopened');
    await tx.customerPOLine.updateMany({ where: { poId: before.id, state: 'CLOSED' }, data: { state: 'ACTIVE', closedAt: null } });
    const after = await tx.customerPO.update({ where: { id: before.id }, data: { state: 'ACTIVE', closedAt: null, closedById: null, shortClosed: false } });
    await audit(tx, ctx, { action: 'REOPEN', entity: 'customerPO', entityId: before.id, module: 'po', before, after, reason });
    return after;
  });
  publishChange('po', 'reopened', { id: po.id });
  return getPO(po.id);
}

async function requestAdjustment(ctx, lineId, { field, qty, reason }) {
  if (!['PRODUCED', 'DISPATCHED'].includes(field)) throw badRequest('field must be PRODUCED or DISPATCHED');
  if (!reason || reason.trim().length < 5) throw badRequest('A detailed reason is required');
  if (D(qty).isZero()) throw badRequest('Quantity cannot be zero');
  return prisma.$transaction(async (tx) => {
    const line = await tx.customerPOLine.findUnique({ where: { id: Number(lineId) } });
    if (!line) throw notFound('PO line');
    const a = await tx.poQtyAdjustment.create({ data: { poLineId: line.id, field, qty: D(qty), reason, createdById: ctx.user.id } });
    await audit(tx, ctx, { action: 'REQUEST_ADJUSTMENT', entity: 'poQtyAdjustment', entityId: a.id, module: 'po', after: a, reason });
    return a;
  });
}

async function decideAdjustment(ctx, id, approve, note) {
  const a = await prisma.$transaction(async (tx) => {
    const before = await tx.poQtyAdjustment.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Adjustment');
    if (before.status !== 'PENDING') throw conflict(`Adjustment is already ${before.status}`);
    if (before.createdById === ctx.user.id && ctx.user.roleCode !== 'SUPER_ADMIN') throw conflict('Must be approved by a different user');
    const after = await tx.poQtyAdjustment.update({ where: { id: before.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx.user.id, approvedAt: new Date() } });
    await audit(tx, ctx, { action: approve ? 'APPROVE' : 'REJECT', entity: 'poQtyAdjustment', entityId: before.id, module: 'po', before, after, reason: note });
    return after;
  });
  publishChange('po', 'adjustment', { lineId: a.poLineId });
  return a;
}

// ───────────────────────────── queries ─────────────────────────────

/** Flattened PO book (one row per line) — the ERP version of the po2 sheet. */
async function listLines(q = {}) {
  const conds = [Prisma.sql`TRUE`];
  if (q.status) conds.push(Prisma.sql`v.status IN (${Prisma.join(String(q.status).split(','))})`);
  if (q.open === 'true') conds.push(Prisma.sql`v.status NOT IN ('CLOSED','CANCELLED')`);
  if (q.customerId) conds.push(Prisma.sql`v.customer_id = ${Number(q.customerId)}`);
  if (q.itemId) conds.push(Prisma.sql`v.item_id = ${Number(q.itemId)}`);
  if (q.mouldingType) conds.push(Prisma.sql`v.moulding_type::text = ${q.mouldingType}`);
  if (q.overdue === 'true') conds.push(Prisma.sql`v.overdue_days > 0`);
  if (q.from) conds.push(Prisma.sql`v.po_date >= ${new Date(q.from)}`);
  if (q.to) conds.push(Prisma.sql`v.po_date <= ${new Date(q.to)}`);
  if (q.search) {
    const s = `%${String(q.search).trim()}%`;
    conds.push(Prisma.sql`(v.po_number ILIKE ${s} OR i.name ILIKE ${s} OR c.name ILIKE ${s})`);
  }
  const rows = await prisma.$queryRaw`
    SELECT v.*, c.name AS customer_name, i.name AS item_name, i.code AS item_code, i.core_type AS item_core_type,
           p.reference_pending
    FROM v_po_line_progress v
    JOIN customers c ON c.id = v.customer_id
    JOIN items i ON i.id = v.item_id
    JOIN customer_pos p ON p.id = v.po_id
    WHERE ${Prisma.join(conds, ' AND ')}
    ORDER BY v.po_date DESC, v.po_id DESC, v.line_no ASC
    LIMIT 5000`;
  const mapped = rows.map(mapProgress);
  const itemIds = [...new Set(mapped.map((r) => r.itemId))];
  if (itemIds.length) {
    const { alloc, stock } = await fgAllocation(prisma, itemIds);
    for (const r of mapped) {
      r.fgStock = num(stock.get(r.itemId) || 0);
      r.fgAllocated = alloc.get(r.poLineId) || 0; // legacy STOCK column (FIFO to oldest open PO)
    }
  }
  return mapped;
}

/** PO headers with aggregated progress. */
async function listPOs(q = {}) {
  const lines = await listLines({ ...q, status: undefined });
  const byPo = new Map();
  for (const l of lines) {
    if (!byPo.has(l.poId)) {
      byPo.set(l.poId, {
        id: l.poId, poNumber: l.poNumber, customerId: l.customerId, customerName: l.customerName, poDate: l.poDate, state: l.poState,
        referencePending: l.referencePending, lines: 0, orderQty: 0, dispatchedQty: 0, producedQty: 0, pendingCustomerQty: 0,
        pendingProductionQty: 0, totalWeight: 0, pendingCustomerWeight: 0, orderValue: 0, earliestCommitted: null, maxOverdue: 0, statuses: [],
      });
    }
    const h = byPo.get(l.poId);
    h.lines += 1;
    for (const f of ['orderQty', 'dispatchedQty', 'producedQty', 'pendingProductionQty', 'totalWeight', 'pendingCustomerWeight', 'orderValue']) h[f] += l[f] || 0;
    h.pendingCustomerQty += Math.max(0, l.pendingCustomerQty);
    if (l.committedDate && (!h.earliestCommitted || l.committedDate < h.earliestCommitted)) h.earliestCommitted = l.committedDate;
    h.maxOverdue = Math.max(h.maxOverdue, l.overdueDays || 0);
    h.statuses.push(l.status);
  }
  const ORDER = ['OPEN', 'PARTIALLY_PRODUCED', 'PRODUCTION_COMPLETED', 'PARTIALLY_DISPATCHED', 'FULLY_DISPATCHED'];
  let out = [...byPo.values()].map((h) => {
    let status;
    if (h.state === 'CLOSED') status = 'CLOSED';
    else if (h.state === 'CANCELLED') status = 'CANCELLED';
    else if (h.state === 'ON_HOLD') status = 'ON_HOLD';
    else {
      const active = h.statuses.filter((s) => ORDER.includes(s));
      // BR-46: header = least-advanced active line; but any dispatch shows as partially dispatched
      const min = active.length ? active.reduce((a, s) => (ORDER.indexOf(s) < ORDER.indexOf(a) ? s : a)) : 'FULLY_DISPATCHED';
      status = min;
      if (active.every((s) => s === 'FULLY_DISPATCHED')) status = 'FULLY_DISPATCHED';
      else if (h.dispatchedQty > 0 && ORDER.indexOf(min) < ORDER.indexOf('PARTIALLY_DISPATCHED')) status = 'PARTIALLY_DISPATCHED';
    }
    const { statuses, ...rest } = h;
    return { ...rest, status, awaitingClosure: status === 'FULLY_DISPATCHED' };
  });
  if (q.status) { const s = String(q.status).split(','); out = out.filter((h) => s.includes(h.status)); }
  return out;
}

async function getPO(id) {
  const po = await prisma.customerPO.findUnique({
    where: { id: Number(id) },
    include: { customer: true, lines: { orderBy: { lineNo: 'asc' }, include: { item: { include: { coreWeights: true } }, adjustments: { orderBy: { createdAt: 'desc' } } } } },
  });
  if (!po) throw notFound('PO');
  const prog = await progressForLines(prisma, po.lines.map((l) => l.id));
  const progById = new Map(prog.map((p) => [p.poLineId, p]));
  const itemIds = [...new Set(po.lines.map((l) => l.itemId))];
  const { alloc, stock } = itemIds.length ? await fgAllocation(prisma, itemIds) : { alloc: new Map(), stock: new Map() };
  const batches = await prisma.dispatchLine.findMany({
    where: { poLineId: { in: po.lines.map((l) => l.id) } },
    include: { dispatch: { select: { id: true, dispatchNo: true, dispatchDate: true, vehicleNo: true, invoiceNo: true, status: true, deliveryStatus: true } } },
    orderBy: { dispatch: { dispatchDate: 'asc' } },
  });
  const lineIds = po.lines.map((l) => l.id);
  const productionRaw = await prisma.productionEntry.findMany({
    where: { OR: [{ poAllocated: false, poLineId: { in: lineIds } }, { poAllocated: true, allocations: { some: { poLineId: { in: lineIds } } } }] },
    select: {
      id: true, entryNo: true, entryDate: true, qty: true, weight: true, unitWeight: true, status: true, recordStatus: true, poLineId: true, poAllocated: true,
      heat: { select: { heatNo: true } }, allocations: { where: { poLineId: { in: lineIds } }, select: { poLineId: true, qty: true } },
    },
    orderBy: { entryDate: 'asc' },
  });
  // one row per (entry, PO line): FIFO entries can be split over several lines — show the share counted for that line
  const production = productionRaw.flatMap((e) => (e.poAllocated
    ? e.allocations.map((a) => ({ ...e, allocations: undefined, poLineId: a.poLineId, qty: a.qty, weight: D(a.qty).times(e.unitWeight), entryQty: e.qty, split: !D(a.qty).eq(e.qty) }))
    : [{ ...e, allocations: undefined, entryQty: e.qty, split: false }]));
  const lines = po.lines.map((l) => {
    const p = progById.get(l.id) || {};
    const lineBatches = batches.filter((b) => b.poLineId === l.id).map((b) => {
      const delay = l.committedDate ? diffDays(b.dispatch.dispatchDate, l.committedDate) : null;
      return {
        id: b.id, dispatchId: b.dispatch.id, dispatchNo: b.dispatch.dispatchNo, dispatchDate: b.dispatch.dispatchDate, qty: b.qty, weight: b.weight,
        vehicleNo: b.dispatch.vehicleNo, invoiceNo: b.dispatch.invoiceNo, status: b.dispatch.status, deliveryStatus: b.dispatch.deliveryStatus,
        delayDays: delay, performance: delay === null ? 'NO_COMMITMENT' : delay < 0 ? 'EARLY' : delay === 0 ? 'ON_TIME' : 'DELAYED',
      };
    });
    // cumulative after each active batch (batch-level history, BR-47)
    let cum = 0;
    for (const b of lineBatches) {
      if (b.status === 'ACTIVE') cum += Number(b.qty);
      b.cumulativeDispatched = cum;
      b.remainingAfter = Number(l.orderQty) - cum;
    }
    return {
      ...l, progress: p, batches: lineBatches, production: production.filter((x) => x.poLineId === l.id),
      fgStock: num(stock.get(l.itemId) || 0), fgAllocated: alloc.get(l.id) || 0,
      coreWeightTotal: l.item.coreWeights.reduce((a, c) => a.plus(D(c.coreWeight).times(c.coresPerCasting)), D(0)),
    };
  });
  const headers = await listPOs({ search: po.poNumber, customerId: po.customerId });
  const header = headers.find((h) => h.id === po.id);
  return { ...po, lines, summary: header || null };
}

/** Auto-fill for dispatch / production when a PO line is selected (critical requirement). */
async function lineContext(lineId) {
  const l = await prisma.customerPOLine.findUnique({
    where: { id: Number(lineId) },
    include: { po: { include: { customer: true } }, item: { include: { uom: true, coreWeights: true } } },
  });
  if (!l) throw notFound('PO line');
  const [p] = await progressForLines(prisma, [l.id]);
  const { alloc, stock } = await fgAllocation(prisma, [l.itemId]);
  return {
    poLineId: l.id, poId: l.poId, poNumber: l.po.poNumber, poDate: l.po.poDate, lineNo: l.lineNo,
    customer: { id: l.po.customer.id, name: l.po.customer.name, address: l.po.customer.address, city: l.po.customer.city, gstin: l.po.customer.gstin },
    item: {
      id: l.item.id, code: l.item.code, name: l.item.name, unitWeight: l.item.unitWeight, qtyPerBox: l.item.qtyPerBox, rrWeight: l.item.rrWeight,
      uom: l.item.uom.code, moldType: l.item.moldType, coreRequired: l.item.coreRequired, coreType: l.item.coreType, mouldingType: l.item.mouldingType,
      machining: l.item.machining, coreWeights: l.item.coreWeights,
      coreWeightTotal: l.item.coreWeights.reduce((a, c) => a.plus(D(c.coreWeight).times(c.coresPerCasting)), D(0)),
      boxWeight: D(l.item.unitWeight).times(l.item.qtyPerBox),
    },
    orderQty: p.orderQty, unitWeight: p.unitWeight, producedQty: p.producedQty, dispatchedQty: p.dispatchedQty,
    pendingCustomerQty: p.pendingCustomerQty, pendingProductionQty: p.pendingProductionQty, pendingCustomerWeight: p.pendingCustomerWeight,
    committedDate: p.committedDate, status: p.status, dispatchBatches: p.dispatchBatches, overdueDays: p.overdueDays, delayLabel: p.delayLabel,
    fgStock: num(stock.get(l.itemId) || 0), fgAllocated: alloc.get(l.id) || 0, poPrice: p.poPrice,
    lineState: l.state, poState: l.po.state,
  };
}

/** Open lines for pickers (dispatch / production): optionally by customer or item. */
async function openLinesForPicker({ customerId, itemId, search, forProduction } = {}) {
  const rows = await listLines({ customerId, itemId, search, open: 'true' });
  return rows
    .filter((r) => r.lineState === 'ACTIVE' && r.poState === 'ACTIVE')
    .filter((r) => (forProduction ? r.pendingProductionQty > 0 : r.pendingCustomerQty > 0))
    // production: FIFO — oldest PO first (same order the server allocates in); dispatch: most urgent committed date first
    .sort((a, b) => (forProduction
      ? String(a.poDate).localeCompare(String(b.poDate)) || String(a.committedDate || '9999').localeCompare(String(b.committedDate || '9999')) || a.poLineId - b.poLineId
      : String(a.committedDate || '9999').localeCompare(String(b.committedDate || '9999')) || String(a.poDate).localeCompare(String(b.poDate))))
    .slice(0, 200)
    .map((r) => ({
      id: r.poLineId, label: `${r.poNumber} · ${r.itemName}`, poNumber: r.poNumber, itemName: r.itemName, customerName: r.customerName,
      customerId: r.customerId, itemId: r.itemId, pendingCustomerQty: r.pendingCustomerQty, pendingProductionQty: r.pendingProductionQty,
      committedDate: r.committedDate, status: r.status,
    }));
}

// ───────────────────────────── alerts (BR-47, BR-51) ─────────────────────────────

async function evaluatePoAlerts() {
  if (process.env.ERP_SILENT_ALERTS === 'true') return;
  const dueSoon = Number(await settings.get('po.dueSoonDays'));
  const t = today();
  const rows = await listLines({ open: 'true' });
  const keys = { PO_OVERDUE: [], PO_DUE_SOON: [], PENDING_PRODUCTION: [], READY_FOR_DISPATCH: [], PARTIAL_DISPATCH: [], PO_AWAITING_CLOSURE: [] };
  for (const r of rows) {
    if (r.lineState !== 'ACTIVE' || r.poState !== 'ACTIVE') continue;
    const link = `/purchase-orders/${r.poId}`;
    const base = { entityType: 'customerPOLine', entityId: r.poLineId, link };
    const label = `${r.poNumber} · ${r.itemName}`;
    const daysLeft = r.committedDate ? diffDays(r.committedDate, t) : null;
    if (r.pendingCustomerQty > 0 && r.overdueDays > 0) {
      const k = `PO_OVERDUE:line:${r.poLineId}`; keys.PO_OVERDUE.push(k);
      await alerts.raise({ ...base, dedupeKey: k, type: 'PO_OVERDUE', category: 'PO', departmentCode: 'DISP', severity: r.overdueDays > 7 ? 'HIGH' : 'MEDIUM',
        title: `PO overdue ${r.overdueDays}d: ${label}`, message: `${r.pendingCustomerQty} pcs pending for ${r.customerName}; committed ${ymd(r.committedDate)}.`,
        data: { overdueDays: r.overdueDays, pending: r.pendingCustomerQty } });
    } else if (r.pendingCustomerQty > 0 && daysLeft !== null && daysLeft >= 0 && daysLeft <= dueSoon) {
      const k = `PO_DUE_SOON:line:${r.poLineId}`; keys.PO_DUE_SOON.push(k);
      await alerts.raise({ ...base, dedupeKey: k, type: 'PO_DUE_SOON', category: 'PO', departmentCode: 'DISP', severity: daysLeft <= 1 ? 'MEDIUM' : 'LOW',
        title: `PO due in ${daysLeft}d: ${label}`, message: `${r.pendingCustomerQty} pcs still to dispatch to ${r.customerName} by ${ymd(r.committedDate)}.` });
    }
    if (r.pendingProductionQty > 0 && daysLeft !== null && daysLeft <= dueSoon) {
      const k = `PENDING_PRODUCTION:line:${r.poLineId}`; keys.PENDING_PRODUCTION.push(k);
      await alerts.raise({ ...base, dedupeKey: k, type: 'PENDING_PRODUCTION', category: 'PRODUCTION', departmentCode: 'PROD', severity: daysLeft < 0 ? 'HIGH' : 'MEDIUM',
        title: `Production pending: ${label}`, message: `${r.pendingProductionQty} pcs (${num(r.pendingProductionWeight, 1)} kg) still to produce; committed ${ymd(r.committedDate)}.` });
    }
    if (r.status === 'PRODUCTION_COMPLETED' && r.pendingCustomerQty > 0) {
      const k = `READY_FOR_DISPATCH:line:${r.poLineId}`; keys.READY_FOR_DISPATCH.push(k);
      await alerts.raise({ ...base, dedupeKey: k, type: 'READY_FOR_DISPATCH', category: 'PO', departmentCode: 'DISP', severity: 'LOW',
        title: `Ready for dispatch: ${label}`, message: `Production complete; ${r.pendingCustomerQty} pcs awaiting dispatch.` });
    }
    if (r.status === 'PARTIALLY_DISPATCHED') {
      const k = `PARTIAL_DISPATCH:line:${r.poLineId}`; keys.PARTIAL_DISPATCH.push(k);
      await alerts.raise({ ...base, dedupeKey: k, type: 'PARTIAL_DISPATCH', category: 'PO', departmentCode: 'DISP', severity: 'INFO',
        title: `Partially dispatched: ${label}`, message: `${r.dispatchedQty} of ${r.orderQty} pcs dispatched in ${r.dispatchBatches} batch(es); ${r.pendingCustomerQty} pending.` });
    }
  }
  // POs where every line is fully dispatched but the PO is still open
  const headers = await listPOs({ open: 'true' });
  for (const h of headers.filter((x) => x.state === 'ACTIVE' && x.status === 'FULLY_DISPATCHED')) {
    const k = `PO_AWAITING_CLOSURE:po:${h.id}`; keys.PO_AWAITING_CLOSURE.push(k);
    await alerts.raise({ dedupeKey: k, type: 'PO_AWAITING_CLOSURE', category: 'PO', departmentCode: 'DISP', severity: 'LOW', entityType: 'customerPO', entityId: h.id,
      link: `/purchase-orders/${h.id}`, title: `PO awaiting closure: ${h.poNumber}`, message: `All lines fully dispatched for ${h.customerName}. An authorised user should close the PO.` });
  }
  for (const [type, k] of Object.entries(keys)) await alerts.reconcile([type], k);
}

module.exports = {
  createPO, updatePO, addLine, updateLine, setState, closePO, reopenPO, requestAdjustment, decideAdjustment,
  listLines, listPOs, getPO, lineContext, openLinesForPicker, evaluatePoAlerts, progressForLines, fgStock, fgAllocation, postFg, delayLabel, mapProgress,
};
