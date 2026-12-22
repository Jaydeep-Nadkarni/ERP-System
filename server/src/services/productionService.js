'use strict';
/**
 * Production (BR-60..BR-65) and Quality (BR-70..BR-73).
 * Approved production adds to finished goods (FG ledger +qty); inspection rejections remove (−qty).
 */
const { prisma, Prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { nextDocNo } = require('./sequenceService');
const settings = require('./settingsService');
const alerts = require('./alertService');
const po = require('./poService');
const { findOrCreateHeat } = require('./inventoryService');
const { publishChange } = require('../sockets/bus');
const { D, num, round, pct } = require('../utils/decimal');
const { today, addDays, ymd, dayjs } = require('../utils/dates');
const { notFound, badRequest, conflict } = require('../utils/errors');
const { hasPermission } = require('../middleware/auth');
const { parsePaging, paged } = require('../utils/query');

// ───────────────────────────── heat numbers ─────────────────────────────
// Company format: <day><month letter A–L><YY>-<NN>, e.g. 16L26-02 = 16 Dec 2026, heat 2 of the day.
const MONTH_LETTERS = 'ABCDEFGHIJKL';
function heatPrefix(d) {
  const x = dayjs.utc(String(d instanceof Date ? d.toISOString() : d).slice(0, 10));
  return `${x.date()}${MONTH_LETTERS[x.month()]}${x.format('YY')}`;
}
function heatFromSeq(d, seq) {
  const n = String(seq ?? '').trim();
  if (!/^\d{1,3}$/.test(n) || Number(n) < 1) throw badRequest('Heat number: enter the heat sequence of the day, e.g. 01');
  return `${heatPrefix(d)}-${n.padStart(2, '0')}`;
}

/** Heats already poured on a date (to pick from) and the next free sequence. */
async function heatsOfDay(dateStr) {
  const d = dateStr || ymd(today());
  const prefix = heatPrefix(d);
  const rows = await prisma.$queryRaw`
    SELECT h.id, h.heat_no, COUNT(pe.id)::int AS entries, COALESCE(SUM(pe.qty), 0)::float AS castings,
           COALESCE(string_agg(DISTINCT i.name, ', '), '') AS items
    FROM heats h
    LEFT JOIN production_entries pe ON pe.heat_id = h.id AND pe.record_status = 'ACTIVE'
    LEFT JOIN items i ON i.id = pe.item_id
    WHERE h.heat_no LIKE ${prefix + '-%'}
    GROUP BY h.id, h.heat_no ORDER BY h.heat_no`;
  const seqs = rows.map((r) => Number(String(r.heat_no).split('-')[1])).filter((n) => Number.isFinite(n));
  const next = String((seqs.length ? Math.max(...seqs) : 0) + 1).padStart(2, '0');
  return { date: d, prefix, next, heats: rows.map((r) => ({ id: r.id, heatNo: r.heat_no, seq: String(r.heat_no).split('-')[1] || '', entries: r.entries, castings: r.castings, items: r.items })) };
}

/** Heats in which an item was produced — for the Quality heat dropdown (latest first, with what is still uninspected). */
async function heatsForItem(itemId, search) {
  const s = search ? `%${String(search).trim()}%` : '%';
  const rows = await prisma.$queryRaw`
    SELECT h.id, h.heat_no, MIN(pe.entry_date) AS produced_on, SUM(pe.qty)::float AS produced,
           COALESCE(SUM(insp.inspected), 0)::float AS inspected, COALESCE(SUM(insp.rejected), 0)::float AS rejected
    FROM production_entries pe
    JOIN heats h ON h.id = pe.heat_id
    LEFT JOIN (
      SELECT production_entry_id, SUM(inspected_qty) FILTER (WHERE stage IN ('FINAL', 'PRODUCTION')) AS inspected, SUM(rejected_qty) AS rejected
      FROM quality_inspections WHERE record_status = 'ACTIVE' GROUP BY production_entry_id
    ) insp ON insp.production_entry_id = pe.id
    WHERE pe.item_id = ${Number(itemId)} AND pe.record_status = 'ACTIVE' AND pe.status = 'APPROVED' AND h.heat_no ILIKE ${s}
    GROUP BY h.id, h.heat_no
    ORDER BY MIN(pe.entry_date) DESC, h.heat_no DESC
    LIMIT 150`;
  return rows.map((r) => ({
    id: r.id, heatNo: r.heat_no, producedOn: r.produced_on, produced: r.produced, inspected: r.inspected, rejected: r.rejected,
    uninspected: Math.max(r.produced - r.inspected, 0),
  }));
}

// ───────────────────────────── PO allocation (FIFO) ─────────────────────────────
/**
 * Plans how `qty` castings of an item count against open customer PO lines: the OLDEST PO first
 * (PO date, then committed date, then line), fill its pending production, then the next PO.
 * Anything beyond all open POs is stock (not allocated). Must run inside the transaction.
 */
async function planFifo(tx, itemId, qty) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(4711, ${Number(itemId)}::int)`; // one allocation at a time per item
  const lines = await tx.$queryRaw`
    SELECT v.po_line_id, v.po_number, v.unit_weight, v.pending_production_qty::float AS pending
    FROM v_po_line_progress v
    WHERE v.item_id = ${Number(itemId)} AND v.line_state = 'ACTIVE' AND v.po_state = 'ACTIVE' AND v.pending_production_qty > 0
    ORDER BY v.po_date ASC, v.committed_date ASC NULLS LAST, v.po_id ASC, v.line_no ASC`;
  let left = D(qty);
  const plan = [];
  for (const l of lines) {
    if (left.lte(0)) break;
    const take = D(Math.min(Number(left), Number(l.pending)));
    if (take.lte(0)) continue;
    plan.push({ poLineId: l.po_line_id, poNumber: l.po_number, unitWeight: l.unit_weight, qty: take });
    left = left.minus(take);
  }
  return { plan, stock: left.gt(0) ? left : D(0) };
}

async function writeAllocations(tx, entryId, plan) {
  await tx.productionPoAllocation.deleteMany({ where: { productionEntryId: entryId } });
  if (plan.length) await tx.productionPoAllocation.createMany({ data: plan.map((p) => ({ productionEntryId: entryId, poLineId: p.poLineId, qty: p.qty })) });
}

// ───────────────────────────── production entries ─────────────────────────────

async function createEntry(ctx, body, { tx: outerTx, importBatchId } = {}) {
  const requireApproval = await settings.get('production.requireApproval');
  const run = async (tx) => {
    let itemId = body.itemId ? Number(body.itemId) : null;
    let poLine = null;
    if (body.poLineId) {
      poLine = await tx.customerPOLine.findUnique({ where: { id: Number(body.poLineId) }, include: { po: true } });
      if (!poLine) throw notFound('PO line');
      if (poLine.po.state !== 'ACTIVE' || poLine.state !== 'ACTIVE') throw conflict(`PO ${poLine.po.poNumber} line ${poLine.lineNo} is not active`);
      if (itemId && itemId !== poLine.itemId) throw badRequest('Selected item does not match the PO line item');
      itemId = poLine.itemId;
    }
    if (!itemId) throw badRequest('Select an item or a PO line');
    const item = await tx.item.findUnique({ where: { id: itemId } });
    if (!item || item.deletedAt) throw notFound('Item');
    // Company sheet: QTY POURED (boxes) × BOX QUANTITY (item master) = NO. OF CASTING
    if (body.qtyPoured !== undefined && body.qtyPoured !== null && body.qtyPoured !== '') {
      const poured = Number(body.qtyPoured);
      if (!(poured > 0)) throw badRequest('Quantity poured must be greater than 0');
      body.boxes = Number.isInteger(poured) ? poured : null;
      body.qty = D(poured).times(item.qtyPerBox || 1);
    }
    const qty = D(body.qty);
    if (qty.lte(0)) throw badRequest('Produced quantity must be greater than 0');
    const entryDate = body.entryDate || today();
    if (body.heatSeq !== undefined && body.heatSeq !== null && body.heatSeq !== '') body.heatNo = heatFromSeq(entryDate, body.heatSeq);
    const heatId = await findOrCreateHeat(tx, { heatId: body.heatId, heatNo: body.heatNo, date: entryDate });
    // PO: an explicitly chosen line takes the whole entry; otherwise FIFO — oldest open PO of the item first
    const fifo = !poLine && body.autoLinkPo !== false;
    const plan = poLine ? [{ poLineId: poLine.id, unitWeight: poLine.unitWeight, qty }] : fifo ? (await planFifo(tx, itemId, qty)).plan : [];
    const unitWeight = plan[0]?.unitWeight ?? item.unitWeight; // snapshot (BR-60)
    const approved = !requireApproval || hasPermission(ctx.user, 'production.entry.approve');
    const e = await tx.productionEntry.create({
      data: {
        entryNo: await nextDocNo(tx, 'PRD', entryDate), entryDate, shift: body.shift || null, heatId, itemId, poLineId: plan[0]?.poLineId || null, poAllocated: true,
        machineId: body.machineId ? Number(body.machineId) : null, qty, unitWeight, weight: round(qty.times(unitWeight), 3),
        mouldingType: item.mouldingType, boxes: body.boxes ?? null, status: approved ? 'APPROVED' : 'PENDING',
        approvedById: approved ? ctx.user?.id : null, approvedAt: approved ? new Date() : null,
        remarks: body.remarks || null, importBatchId: importBatchId || null, createdById: ctx.user?.id,
      },
    });
    await writeAllocations(tx, e.id, plan);
    e.allocations = plan.map((p) => ({ poLineId: p.poLineId, poNumber: p.poNumber, qty: p.qty }));
    if (approved) await po.postFg(tx, { itemId, txnDate: entryDate, type: 'PRODUCTION', qty, refType: 'ProductionEntry', refId: e.id, userId: ctx.user?.id });
    await audit(tx, ctx, { action: 'CREATE', entity: 'productionEntry', entityId: e.id, module: 'production', after: e });
    return e;
  };
  const e = outerTx ? await run(outerTx) : await prisma.$transaction(run);
  if (!outerTx) {
    publishChange('production', 'created', { id: e.id });
    if (e.allocations?.length) publishChange('po', 'produced', { lineIds: e.allocations.map((a) => a.poLineId) });
  }
  return e;
}

/**
 * Correct a production entry (date, heat, item, quantity poured, remarks). Needs a reason; before/after go to the audit trail.
 * Finished-goods stock is adjusted by the difference and the PO allocation is redone (FIFO).
 */
async function updateEntry(ctx, id, body) {
  const reason = String(body.reason || '').trim();
  if (reason.length < 3) throw badRequest('Give a reason for the correction');
  const e = await prisma.$transaction(async (tx) => {
    const before = await tx.productionEntry.findUnique({ where: { id: Number(id) }, include: { inspections: { where: { recordStatus: 'ACTIVE' } }, allocations: true, heat: true } });
    if (!before) throw notFound('Production entry');
    if (before.recordStatus !== 'ACTIVE') throw conflict('A deleted entry cannot be edited');
    const own = before.createdById === ctx.user?.id && before.status === 'PENDING';
    if (!hasPermission(ctx.user, 'production.entry.edit') && !own) throw Object.assign(new Error('You can correct only your own entries that are still awaiting approval'), { status: 403, code: 'FORBIDDEN' });
    const itemId = body.itemId ? Number(body.itemId) : before.itemId;
    if (itemId !== before.itemId && before.inspections.length) throw conflict('This entry already has quality inspections — delete those first to change the item');
    const item = await tx.item.findUnique({ where: { id: itemId } });
    if (!item || item.deletedAt) throw notFound('Item');
    const entryDate = body.entryDate ? new Date(body.entryDate) : before.entryDate;
    let qty = D(before.qty); let boxes = before.boxes;
    if (body.qtyPoured !== undefined && body.qtyPoured !== null && body.qtyPoured !== '') {
      const poured = Number(body.qtyPoured);
      if (!(poured > 0)) throw badRequest('Quantity poured must be greater than 0');
      boxes = Number.isInteger(poured) ? poured : null;
      qty = D(poured).times(item.qtyPerBox || 1);
    }
    const inspected = before.inspections.filter((i) => ['FINAL', 'PRODUCTION'].includes(i.stage)).reduce((a, i) => a.plus(i.inspectedQty), D(0));
    if (qty.lt(inspected)) throw conflict(`${num(inspected)} castings of this entry are already inspected — the quantity cannot go below that`);
    let heatNo = before.heat?.heatNo || null;
    if (body.heatSeq !== undefined && body.heatSeq !== null && body.heatSeq !== '') heatNo = heatFromSeq(entryDate, body.heatSeq);
    else if (body.heatNo) heatNo = String(body.heatNo).trim().toUpperCase();
    const heatId = heatNo ? await findOrCreateHeat(tx, { heatNo, date: entryDate }) : before.heatId;
    // redo the PO allocation without this entry's old share
    await tx.productionPoAllocation.deleteMany({ where: { productionEntryId: before.id } });
    await tx.productionEntry.update({ where: { id: before.id }, data: { poAllocated: true, poLineId: null } });
    const { plan } = await planFifo(tx, itemId, qty);
    const unitWeight = plan[0]?.unitWeight ?? item.unitWeight;
    const after = await tx.productionEntry.update({
      where: { id: before.id },
      data: {
        entryDate, itemId, heatId, qty, boxes, unitWeight, weight: round(qty.times(unitWeight), 3), mouldingType: item.mouldingType,
        poLineId: plan[0]?.poLineId || null, poAllocated: true, remarks: body.remarks !== undefined ? body.remarks || null : before.remarks,
      },
    });
    await writeAllocations(tx, before.id, plan);
    if (heatId !== before.heatId && before.inspections.length) await tx.qualityInspection.updateMany({ where: { productionEntryId: before.id }, data: { heatId } });
    if (before.status === 'APPROVED') {
      const note = `Corrected ${before.entryNo}: ${reason}`;
      if (itemId !== before.itemId) {
        await po.postFg(tx, { itemId: before.itemId, txnDate: today(), type: 'REVERSAL', qty: D(before.qty).negated(), refType: 'ProductionEntry', refId: before.id, remarks: note, userId: ctx.user.id });
        await po.postFg(tx, { itemId, txnDate: entryDate, type: 'PRODUCTION', qty, refType: 'ProductionEntry', refId: before.id, remarks: note, userId: ctx.user.id });
      } else if (!qty.eq(before.qty)) {
        await po.postFg(tx, { itemId, txnDate: today(), type: 'ADJUSTMENT', qty: qty.minus(before.qty), refType: 'ProductionEntry', refId: before.id, remarks: note, userId: ctx.user.id });
      }
    }
    const pick = (x, h) => ({ entryDate: ymd(x.entryDate), itemId: x.itemId, heatNo: h, qty: num(x.qty), boxes: x.boxes, poLineId: x.poLineId, remarks: x.remarks });
    await audit(tx, ctx, { action: 'UPDATE', entity: 'productionEntry', entityId: before.id, module: 'production', before: { ...pick(before, before.heat?.heatNo || null), allocations: before.allocations.map((a) => ({ poLineId: a.poLineId, qty: num(a.qty) })) }, after: { ...pick(after, heatNo), allocations: plan.map((p) => ({ poLineId: p.poLineId, qty: num(p.qty) })) }, reason });
    return { ...after, lineIds: [...new Set([...before.allocations.map((a) => a.poLineId), ...(before.poLineId ? [before.poLineId] : []), ...plan.map((p) => p.poLineId)])] };
  });
  publishChange('production', 'updated', { id: e.id });
  if (e.lineIds.length) publishChange('po', 'produced', { lineIds: e.lineIds });
  publishChange('quality', 'updated', {});
  return e;
}

async function decideEntry(ctx, id, approve, note) {
  const e = await prisma.$transaction(async (tx) => {
    const before = await tx.productionEntry.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Production entry');
    if (before.status !== 'PENDING') throw conflict(`Entry is already ${before.status}`);
    const after = await tx.productionEntry.update({ where: { id: before.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx.user.id, approvedAt: new Date() } });
    if (approve) await po.postFg(tx, { itemId: before.itemId, txnDate: before.entryDate, type: 'PRODUCTION', qty: before.qty, refType: 'ProductionEntry', refId: before.id, userId: ctx.user.id });
    await audit(tx, ctx, { action: approve ? 'APPROVE' : 'REJECT', entity: 'productionEntry', entityId: before.id, module: 'production', before, after, reason: note });
    return after;
  });
  publishChange('production', 'decided', { id: e.id });
  return e;
}

async function reverseEntry(ctx, id, reason) {
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required');
  const e = await prisma.$transaction(async (tx) => {
    const before = await tx.productionEntry.findUnique({ where: { id: Number(id) }, include: { inspections: { where: { recordStatus: 'ACTIVE' } } } });
    if (!before) throw notFound('Production entry');
    if (before.recordStatus === 'REVERSED') throw conflict('Already reversed');
    if (before.inspections.length) throw conflict('Reverse the quality inspections of this entry first');
    const after = await tx.productionEntry.update({ where: { id: before.id }, data: { recordStatus: 'REVERSED', reversedAt: new Date(), reversalReason: reason } });
    if (before.status === 'APPROVED') {
      await po.postFg(tx, { itemId: before.itemId, txnDate: today(), type: 'REVERSAL', qty: D(before.qty).negated(), refType: 'ProductionEntry', refId: before.id, remarks: `Reversal: ${reason}`, userId: ctx.user.id });
    }
    await audit(tx, ctx, { action: 'REVERSE', entity: 'productionEntry', entityId: before.id, module: 'production', before: { recordStatus: before.recordStatus }, after: { recordStatus: 'REVERSED' }, reason });
    return after;
  });
  publishChange('production', 'reversed', { id: e.id });
  return e;
}

/** "Delete": reverses the entry and its quality inspections (stock & PO quantities restored); hidden from lists, kept in audit. */
async function deleteEntry(ctx, id, reason) {
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required');
  const e = await prisma.$transaction(async (tx) => {
    const before = await tx.productionEntry.findUnique({ where: { id: Number(id) }, include: { inspections: { where: { recordStatus: 'ACTIVE' } } } });
    if (!before) throw notFound('Production entry');
    if (before.recordStatus === 'REVERSED') throw conflict('Already deleted');
    for (const qi of before.inspections) {
      await tx.qualityInspection.update({ where: { id: qi.id }, data: { recordStatus: 'REVERSED' } });
      if (D(qi.rejectedQty).gt(0) && isInHouse(qi.stage)) await po.postFg(tx, { itemId: qi.itemId, txnDate: today(), type: 'REVERSAL', qty: qi.rejectedQty, refType: 'QualityInspection', refId: qi.id, remarks: `Deleted with ${before.entryNo}: ${reason}`, userId: ctx.user.id });
    }
    const after = await tx.productionEntry.update({ where: { id: before.id }, data: { recordStatus: 'REVERSED', reversedAt: new Date(), reversalReason: `Deleted: ${reason}` } });
    if (before.status === 'APPROVED') await po.postFg(tx, { itemId: before.itemId, txnDate: today(), type: 'REVERSAL', qty: D(before.qty).negated(), refType: 'ProductionEntry', refId: before.id, remarks: `Deleted: ${reason}`, userId: ctx.user.id });
    await audit(tx, ctx, { action: 'DELETE', entity: 'productionEntry', entityId: before.id, module: 'production', before, reason });
    return after;
  });
  publishChange('production', 'reversed', { id: e.id });
  publishChange('quality', 'reversed', {});
  return e;
}

async function listEntries(q) {
  const paging = parsePaging(q);
  const where = {};
  if (q.itemId) where.itemId = Number(q.itemId);
  if (q.heatId) where.heatId = Number(q.heatId);
  if (q.status) where.status = q.status;
  where.recordStatus = q.recordStatus || 'ACTIVE'; // deleted (reversed) entries only on request
  if (q.recordStatus === 'ALL') delete where.recordStatus;
  if (q.mouldingType) where.mouldingType = q.mouldingType;
  if (q.poLineId) where.poLineId = Number(q.poLineId);
  if (q.customerId) where.item = { customerId: Number(q.customerId) };
  if (q.from || q.to) where.entryDate = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  if (q.search) {
    const s = { contains: String(q.search), mode: 'insensitive' };
    where.OR = [{ entryNo: s }, { item: { name: s } }, { heat: { heatNo: s } }, { poLine: { po: { poNumber: s } } }, { allocations: { some: { poLine: { po: { poNumber: s } } } } }];
  }
  const include = {
    item: { select: { id: true, name: true, code: true, qtyPerBox: true, rrWeight: true, customer: { select: { id: true, name: true } } } },
    heat: { select: { id: true, heatNo: true } }, machine: { select: { id: true, name: true } },
    poLine: { select: { id: true, lineNo: true, po: { select: { id: true, poNumber: true } } } },
    allocations: { select: { poLineId: true, qty: true, poLine: { select: { po: { select: { id: true, poNumber: true } } } } }, orderBy: { id: 'asc' } },
    inspections: { where: { recordStatus: 'ACTIVE' }, select: { inspectedQty: true, rejectedQty: true, stage: true } },
  };
  const [rows, total] = await prisma.$transaction([
    prisma.productionEntry.findMany({ where, include, orderBy: [{ entryDate: 'desc' }, { id: 'desc' }], skip: paging.skip, take: paging.take }),
    prisma.productionEntry.count({ where }),
  ]);
  // Customer-end / vendor rejections are matched like the company sheet: same heat + same item (REJECTION register)
  const heatIds = [...new Set(rows.map((r) => r.heatId).filter(Boolean))];
  const other = heatIds.length ? await prisma.qualityInspection.groupBy({
    by: ['heatId', 'itemId', 'stage'], where: { heatId: { in: heatIds }, stage: { in: ['CUSTOMER_END', 'VENDOR'] }, recordStatus: 'ACTIVE' }, _sum: { rejectedQty: true },
  }) : [];
  const otherRej = new Map(other.map((o) => [`${o.heatId}|${o.itemId}|${o.stage}`, D(o._sum.rejectedQty || 0)]));
  return paged(rows.map((r) => {
    const rejected = r.inspections.reduce((a, i) => a.plus(i.rejectedQty), D(0));
    const inspected = r.inspections.reduce((a, i) => a.plus(i.inspectedQty), D(0));
    const qty = D(r.qty); const uw = D(r.unitWeight);
    const boxes = r.boxes ?? null;
    const boxQty = boxes ? qty.div(boxes) : D(r.item.qtyPerBox || 1);
    const rr = r.item.rrWeight !== null ? D(r.item.rrWeight) : null;
    const customerEndRej = r.heatId ? otherRej.get(`${r.heatId}|${r.itemId}|CUSTOMER_END`) || D(0) : D(0);
    const vendorRej = r.heatId ? otherRej.get(`${r.heatId}|${r.itemId}|VENDOR`) || D(0) : D(0);
    const good = qty.minus(rejected);
    // sheet columns: BOX WEIGHT = unit wt × box qty; BOX WEIGHT2 = box weight + RR; TOTAL WEIGHT = BOX WEIGHT2 × qty poured
    const boxWeight = uw.times(boxQty);
    const boxWeight2 = rr !== null ? boxWeight.plus(rr) : boxWeight;
    const poured = boxes ?? (boxQty.gt(0) ? qty.div(boxQty) : null);
    return {
      ...r, allocations: r.allocations.map((a) => ({ poLineId: a.poLineId, poId: a.poLine.po.id, poNumber: a.poLine.po.poNumber, qty: a.qty })),
      inspectedQty: inspected, rejectedQty: rejected, goodQty: good, goodWeight: good.times(uw), uninspectedQty: qty.minus(inspected),
      sheet: {
        poNumber: r.allocations.length > 1
          ? r.allocations.map((a) => `${a.poLine.po.poNumber} (${num(a.qty)})`).join(', ')
          : r.allocations[0]?.poLine.po.poNumber || r.poLine?.po.poNumber || r.poRef || null,
        heat: r.heat?.heatNo || (/^Opening stock/.test(r.remarks || '') ? 'stock' : null),
        qtyPoured: poured !== null ? num(poured, 3) : null,
        inHouseRej: num(rejected), customerEndRej: num(customerEndRej), totalRej: num(rejected.plus(customerEndRej)),
        unitWeight: num(uw), boxQty: num(boxQty, 3), boxWeight: num(boxWeight, 3), castings: num(qty),
        rrWeight: rr !== null ? num(rr) : null, totalRrWeight: rr !== null && poured !== null ? num(rr.times(poured), 3) : null,
        boxWeight2: num(boxWeight2, 3), totalWeight: poured !== null ? num(boxWeight2.times(poured), 3) : null,
        inHouseRejWeight: num(rejected.times(uw), 3), qcOk: num(good), goodCastingWeight: num(good.times(uw), 3),
        rejectionPct: qty.gt(0) ? num(rejected.div(qty).times(100), 2) : null, vendorRej: num(vendorRej),
        month: dayjs.utc(r.entryDate).format('MMM-YYYY'),
      },
    };
  }), total, paging);
}

/** Auto-fill when an item is selected on production / plan forms. */
async function itemContext(itemId) {
  const item = await prisma.item.findUnique({ where: { id: Number(itemId) }, include: { customer: { select: { id: true, name: true } }, uom: true, coreWeights: true } });
  if (!item) throw notFound('Item');
  const fg = await po.fgStock(prisma, [item.id]);
  const openLines = await po.openLinesForPicker({ itemId: item.id, forProduction: true });
  return {
    ...item,
    boxWeight: D(item.unitWeight).times(item.qtyPerBox),
    pouringWeight: item.rrWeight !== null ? D(item.unitWeight).plus(item.rrWeight) : null,
    coreWeightTotal: item.coreWeights.reduce((a, c) => a.plus(D(c.coreWeight).times(c.coresPerCasting)), D(0)),
    fgStock: num(fg.get(item.id) || 0),
    openPoLines: openLines,
  };
}

// ───────────────────────────── production plans (legacy AMS sheets) ─────────────────────────────

async function savePlan(ctx, body, { tx: outerTx, importBatchId } = {}) {
  const run = async (tx) => {
    if (!/^\d{4}-\d{2}$/.test(body.month || '')) throw badRequest('Month must be YYYY-MM');
    const lines = [];
    for (const l of body.lines || []) {
      const item = await tx.item.findUnique({ where: { id: Number(l.itemId) } });
      if (!item) throw notFound(`Item ${l.itemId}`);
      lines.push({
        itemId: item.id, customerId: l.customerId ? Number(l.customerId) : item.customerId, poLineId: l.poLineId ? Number(l.poLineId) : null,
        plannedQty: D(l.plannedQty), unitWeight: l.unitWeight ? D(l.unitWeight) : item.unitWeight, priority: l.priority || 'MEDIUM',
        mouldingType: l.mouldingType || item.mouldingType, remarks: l.remarks || null,
      });
    }
    let plan;
    if (body.id) {
      const before = await tx.productionPlan.findUnique({ where: { id: Number(body.id) }, include: { lines: true } });
      if (!before) throw notFound('Plan');
      await tx.productionPlanLine.deleteMany({ where: { planId: before.id } });
      plan = await tx.productionPlan.update({ where: { id: before.id }, data: { month: body.month, name: body.name || before.name, remarks: body.remarks ?? before.remarks, lines: { create: lines } }, include: { lines: true } });
      await audit(tx, ctx, { action: 'UPDATE', entity: 'productionPlan', entityId: plan.id, module: 'production', before, after: plan });
    } else {
      plan = await tx.productionPlan.create({ data: { month: body.month, name: body.name || `Plan ${body.month}`, remarks: body.remarks || null, importBatchId: importBatchId || null, createdById: ctx.user?.id, lines: { create: lines } }, include: { lines: true } });
      await audit(tx, ctx, { action: 'CREATE', entity: 'productionPlan', entityId: plan.id, module: 'production', after: plan });
    }
    return plan;
  };
  const plan = outerTx ? await run(outerTx) : await prisma.$transaction(run);
  publishChange('production', 'plan', { id: plan.id });
  return plan;
}

/** Plan vs actual for a plan's month (BR-61). */
async function planDetail(id) {
  const plan = await prisma.productionPlan.findUnique({
    where: { id: Number(id) },
    include: { lines: { include: { item: { select: { id: true, name: true, code: true } }, customer: { select: { id: true, name: true } }, poLine: { select: { id: true, po: { select: { poNumber: true } } } } } } },
  });
  if (!plan) throw notFound('Plan');
  const start = new Date(`${plan.month}-01T00:00:00.000Z`);
  const end = dayjs.utc(start).endOf('month').startOf('day').toDate();
  const actual = await prisma.$queryRaw`
    SELECT item_id, SUM(qty) AS qty, SUM(weight) AS weight FROM reporting.fact_production
    WHERE date BETWEEN ${start} AND ${end} GROUP BY item_id`;
  const act = new Map(actual.map((a) => [a.item_id, a]));
  const lines = plan.lines.map((l) => {
    const a = act.get(l.itemId);
    const plannedWeight = D(l.plannedQty).times(l.unitWeight);
    return {
      ...l, plannedWeight, actualQty: a ? num(a.qty) : 0, actualWeight: a ? num(a.weight) : 0,
      achievementPct: pct(a ? a.qty : 0, l.plannedQty, 1), balanceQty: num(Prisma.Decimal.max(D(l.plannedQty).minus(a ? a.qty : 0), 0)),
    };
  });
  const tot = (f) => lines.reduce((s, l) => s + Number(l[f] || 0), 0);
  return { ...plan, lines, totals: { plannedQty: tot('plannedQty'), plannedWeight: tot('plannedWeight'), actualQty: tot('actualQty'), actualWeight: tot('actualWeight') } };
}

// ───────────────────────────── quality (BR-70..BR-73) ─────────────────────────────

/** Inspection stages. In-house stages reduce finished-goods stock; CUSTOMER_END / VENDOR are castings already dispatched. */
const STAGES = ['PRODUCTION', 'FETTLING', 'MACHINING', 'FINAL', 'CUSTOMER_END', 'VENDOR'];
const OUTSIDE_STAGES = ['CUSTOMER_END', 'VENDOR', 'IN_HOUSE_UNLINKED'];
const isInHouse = (stage) => !OUTSIDE_STAGES.includes(stage);

async function createInspection(ctx, body, { tx: outerTx } = {}) {
  const run = async (tx) => {
    let entry = null;
    let itemId = body.itemId ? Number(body.itemId) : null;
    let heatId = body.heatId ? Number(body.heatId) : null;
    if (body.productionEntryId) {
      entry = await tx.productionEntry.findUnique({ where: { id: Number(body.productionEntryId) }, include: { inspections: { where: { recordStatus: 'ACTIVE' } } } });
      if (!entry) throw notFound('Production entry');
      if (entry.recordStatus !== 'ACTIVE' || entry.status !== 'APPROVED') throw conflict('Only approved, active production entries can be inspected');
      itemId = entry.itemId;
      heatId = entry.heatId;
    }
    if (!itemId) throw badRequest('Select a production entry or an item');
    const stage = body.stage || 'FINAL';
    if (!STAGES.includes(stage)) throw badRequest(`Stage must be one of ${STAGES.join(', ')}`);
    if (!heatId && body.heatNo) heatId = await findOrCreateHeat(tx, { heatNo: body.heatNo, date: body.inspectionDate || today() });
    // No production entry picked: link automatically to the production of this item + heat (in-house stages only)
    if (!entry && heatId && isInHouse(stage)) {
      const candidates = await tx.productionEntry.findMany({
        where: { itemId, heatId, recordStatus: 'ACTIVE', status: 'APPROVED' },
        include: { inspections: { where: { recordStatus: 'ACTIVE' } } }, orderBy: [{ entryDate: 'asc' }, { id: 'asc' }],
      });
      const remaining = (e) => D(e.qty).minus(e.inspections.filter((i) => ['FINAL', 'PRODUCTION'].includes(i.stage)).reduce((a, i) => a.plus(i.inspectedQty), D(0)));
      entry = candidates.find((e) => remaining(e).gte(D(body.inspectedQty || 0))) || candidates.find((e) => remaining(e).gt(0)) || null;
    }
    const item = await tx.item.findUnique({ where: { id: itemId } });
    const inspected = D(body.inspectedQty);
    if (inspected.lte(0)) throw badRequest('Inspected quantity must be greater than 0');
    if (entry && ['FINAL', 'PRODUCTION'].includes(stage)) {
      const already = entry.inspections.filter((i) => ['FINAL', 'PRODUCTION'].includes(i.stage)).reduce((a, i) => a.plus(i.inspectedQty), D(0));
      if (already.plus(inspected).gt(entry.qty)) throw conflict(`Inspected quantity exceeds produced quantity (${num(entry.qty)} produced, ${num(already)} already inspected)`);
    }
    const rejections = (body.rejections || []).filter((r) => r.defectId && D(r.qty).gt(0));
    const rejected = rejections.reduce((a, r) => a.plus(D(r.qty)), D(0));
    if (rejected.gt(inspected)) throw badRequest('Rejected quantity cannot exceed inspected quantity'); // BR-70
    const missingRca = rejections.findIndex((r) => !String(r.rootCause || '').trim() || !String(r.correctiveAction || '').trim());
    if (missingRca >= 0) throw badRequest(`Rejection ${missingRca + 1}: root cause and corrective action are required`);
    const unitWeight = entry ? entry.unitWeight : item.unitWeight;
    // customer-end / vendor rejections are castings already dispatched — they do not reduce our finished-goods stock
    const date = body.inspectionDate || today();
    const qi = await tx.qualityInspection.create({
      data: {
        inspectionNo: await nextDocNo(tx, 'QCI', date), inspectionDate: date, productionEntryId: entry?.id || null, itemId, heatId,
        stage, inspectedQty: inspected, acceptedQty: inspected.minus(rejected), rejectedQty: rejected, unitWeight,
        rejectedWeight: round(rejected.times(unitWeight), 3), materialQuality: body.materialQuality || null, inspectorName: body.inspectorName || ctx.user?.fullName || null,
        remarks: body.remarks || null, createdById: ctx.user?.id,
        rejections: {
          create: rejections.map((r) => ({
            defectId: Number(r.defectId), qty: D(r.qty), weight: round(D(r.qty).times(unitWeight), 3), reason: r.reason || null,
            rootCause: r.rootCause || null, correctiveAction: r.correctiveAction || null,
          })),
        },
      },
      include: { rejections: true },
    });
    if (rejected.gt(0) && isInHouse(stage)) await po.postFg(tx, { itemId, txnDate: date, type: 'REJECTION', qty: rejected.negated(), refType: 'QualityInspection', refId: qi.id, userId: ctx.user?.id });
    await audit(tx, ctx, { action: 'CREATE', entity: 'qualityInspection', entityId: qi.id, module: 'quality', after: qi });
    return qi;
  };
  const qi = outerTx ? await run(outerTx) : await prisma.$transaction(run);
  if (!outerTx) {
    publishChange('quality', 'created', { id: qi.id });
    if (qi.productionEntryId) publishChange('po', 'produced', {});
    setImmediate(() => evaluateQualityAlerts(qi.itemId).catch(() => {}));
  }
  return qi;
}

async function reverseInspection(ctx, id, reason) {
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required');
  const qi = await prisma.$transaction(async (tx) => {
    const before = await tx.qualityInspection.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Inspection');
    if (before.recordStatus === 'REVERSED') throw conflict('Already reversed');
    const after = await tx.qualityInspection.update({ where: { id: before.id }, data: { recordStatus: 'REVERSED' } });
    if (D(before.rejectedQty).gt(0) && isInHouse(before.stage)) await po.postFg(tx, { itemId: before.itemId, txnDate: today(), type: 'REVERSAL', qty: before.rejectedQty, refType: 'QualityInspection', refId: before.id, remarks: `Reversal: ${reason}`, userId: ctx.user.id });
    await audit(tx, ctx, { action: 'REVERSE', entity: 'qualityInspection', entityId: before.id, module: 'quality', before: { recordStatus: before.recordStatus }, after: { recordStatus: 'REVERSED' }, reason });
    return after;
  });
  publishChange('quality', 'reversed', { id: qi.id });
  setImmediate(() => evaluateQualityAlerts(qi.itemId).catch(() => {}));
  return qi;
}

async function listInspections(q) {
  const paging = parsePaging(q);
  const where = {};
  if (q.itemId) where.itemId = Number(q.itemId);
  if (q.heatId) where.heatId = Number(q.heatId);
  if (q.stage) where.stage = q.stage;
  where.recordStatus = q.recordStatus || 'ACTIVE'; // deleted (reversed) rows only on request
  if (q.recordStatus === 'ALL') delete where.recordStatus;
  if (q.customerId) where.item = { customerId: Number(q.customerId) };
  if (q.defectId) where.rejections = { some: { defectId: Number(q.defectId) } };
  if (q.from || q.to) where.inspectionDate = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  if (q.search) {
    const s = { contains: String(q.search), mode: 'insensitive' };
    where.OR = [{ inspectionNo: s }, { item: { name: s } }, { heat: { heatNo: s } }, { remarks: s }];
  }
  const include = {
    item: { select: { id: true, name: true, customer: { select: { id: true, name: true } } } },
    heat: { select: { heatNo: true } }, productionEntry: { select: { id: true, entryNo: true } },
    rejections: { include: { defect: { select: { id: true, name: true, code: true } } } },
  };
  const [rows, total] = await prisma.$transaction([
    prisma.qualityInspection.findMany({ where, include, orderBy: [{ inspectionDate: 'desc' }, { id: 'desc' }], skip: paging.skip, take: paging.take }),
    prisma.qualityInspection.count({ where }),
  ]);
  return paged(rows.map((r) => ({ ...r, rejectionPct: pct(r.rejectedQty, r.inspectedQty, 2) })), total, paging);
}

/** BR-73: rejection % for the item over 7 days, and repeated defects. */
async function evaluateQualityAlerts(itemId) {
  if (process.env.ERP_SILENT_ALERTS === 'true') return;
  const threshold = Number(await settings.get('quality.rejectionAlertPct'));
  const repeatCount = Number(await settings.get('quality.repeatDefectCount'));
  const from = addDays(today(), -6);
  const item = await prisma.item.findUnique({ where: { id: itemId } });
  if (!item) return;
  const agg = await prisma.qualityInspection.aggregate({ where: { itemId, recordStatus: 'ACTIVE', inspectionDate: { gte: from } }, _sum: { inspectedQty: true, rejectedQty: true } });
  const p = pct(agg._sum.rejectedQty || 0, agg._sum.inspectedQty || 0, 2);
  const key = `HIGH_REJECTION:item:${itemId}`;
  if (p !== null && p > threshold) {
    await alerts.raise({ dedupeKey: key, type: 'HIGH_REJECTION', category: 'QUALITY', severity: p > threshold * 2 ? 'HIGH' : 'MEDIUM', departmentCode: 'QA',
      entityType: 'item', entityId: itemId, link: `/quality/inspections?itemId=${itemId}`,
      title: `High rejection ${p}%: ${item.name}`, message: `${num(agg._sum.rejectedQty)} of ${num(agg._sum.inspectedQty)} pcs rejected in the last 7 days (threshold ${threshold}%).` });
    await alerts.raise({ dedupeKey: `EXCESSIVE_REJECTION:item:${itemId}`, type: 'EXCESSIVE_REJECTION', category: 'PRODUCTION', severity: 'MEDIUM', departmentCode: 'PROD',
      entityType: 'item', entityId: itemId, link: `/quality/inspections?itemId=${itemId}`,
      title: `Rejection impacting production: ${item.name}`, message: `Rejection is ${p}% over 7 days — rejected castings must be re-produced for pending POs.` });
  } else {
    await alerts.resolve(key);
    await alerts.resolve(`EXCESSIVE_REJECTION:item:${itemId}`);
  }
  const repeats = await prisma.$queryRaw`
    SELECT r.defect_id, d.name, COUNT(DISTINCT qi.id) AS n FROM rejection_records r
    JOIN quality_inspections qi ON qi.id = r.inspection_id AND qi.record_status = 'ACTIVE'
    JOIN defects d ON d.id = r.defect_id
    WHERE qi.item_id = ${itemId} AND qi.inspection_date >= ${from}
    GROUP BY r.defect_id, d.name HAVING COUNT(DISTINCT qi.id) >= ${repeatCount}`;
  const active = [];
  for (const r of repeats) {
    const k = `REPEAT_DEFECT:item:${itemId}:defect:${r.defect_id}`;
    active.push(k);
    await alerts.raise({ dedupeKey: k, type: 'REPEAT_DEFECT', category: 'QUALITY', severity: 'MEDIUM', departmentCode: 'QA', entityType: 'item', entityId: itemId,
      link: `/quality/inspections?itemId=${itemId}&defectId=${r.defect_id}`, title: `Repeated defect "${r.name}" on ${item.name}`,
      message: `Seen on ${Number(r.n)} inspections in the last 7 days — root-cause analysis recommended.` });
  }
  const open = await prisma.alert.findMany({ where: { type: 'REPEAT_DEFECT', status: { not: 'RESOLVED' }, dedupeKey: { startsWith: `REPEAT_DEFECT:item:${itemId}:` } } });
  for (const o of open) if (!active.includes(o.dedupeKey)) await alerts.resolve(o.dedupeKey);
}

/** Material quality issue — inward QC rejected (scan). */
async function evaluateMaterialQualityAlerts() {
  const rows = await prisma.materialInward.findMany({ where: { qcStatus: { in: ['REJECTED', 'PARTIAL'] }, status: 'ACTIVE', inwardDate: { gte: addDays(today(), -30) } }, include: { material: true, vendor: true } });
  const keys = [];
  for (const r of rows) {
    const k = `MATERIAL_QUALITY:inward:${r.id}`;
    keys.push(k);
    await alerts.raise({ dedupeKey: k, type: 'MATERIAL_QUALITY', category: 'QUALITY', severity: r.qcStatus === 'REJECTED' ? 'HIGH' : 'MEDIUM', departmentCode: 'QA',
      entityType: 'materialInward', entityId: r.id, link: `/store/inward?search=${encodeURIComponent(r.inwardNo)}`,
      title: `Material QC ${r.qcStatus.toLowerCase()}: ${r.material.name}`, message: `${r.inwardNo}${r.vendor ? ` from ${r.vendor.name}` : ''} on ${ymd(r.inwardDate)}. ${r.qcRemarks || ''}` });
  }
  await alerts.reconcile(['MATERIAL_QUALITY'], keys);
}

/** Production below target (month-to-date vs pro-rata monthly target). */
async function evaluateProductionAlerts() {
  const t = today();
  const monthStart = dayjs.utc(t).startOf('month').toDate();
  const target = await prisma.productionTarget.findFirst({ where: { periodType: 'MONTH', periodStart: monthStart, mouldingType: null } });
  const key = `PRODUCTION_BELOW_TARGET:month:${ymd(monthStart)}`;
  if (!target?.targetWeight) return alerts.resolve(key);
  const [g] = await prisma.$queryRaw`SELECT COALESCE(SUM(weight), 0) AS weight FROM reporting.fact_production WHERE date BETWEEN ${monthStart} AND ${t}`;
  const agg = { _sum: { weight: g.weight } }; // good-casting weight
  const dayOfMonth = dayjs.utc(t).date();
  const daysInMonth = dayjs.utc(t).daysInMonth();
  const proRata = D(target.targetWeight).times(dayOfMonth).div(daysInMonth);
  const achievement = pct(agg._sum.weight || 0, proRata, 1);
  const minPct = Number(await settings.get('production.belowTargetPct'));
  if (achievement !== null && achievement < minPct && dayOfMonth >= 3) {
    await alerts.raise({ dedupeKey: key, type: 'PRODUCTION_BELOW_TARGET', category: 'PRODUCTION', severity: achievement < minPct / 2 ? 'HIGH' : 'MEDIUM', departmentCode: 'PROD',
      link: '/production', title: `Production below target: ${achievement}% of pro-rata`,
      message: `${num(agg._sum.weight || 0, 0)} kg produced month-to-date vs ${num(proRata, 0)} kg pro-rata (monthly target ${num(target.targetWeight, 0)} kg).` });
  } else {
    await alerts.resolve(key);
  }
}

// ───────────────────────────── fixed monthly targets ─────────────────────────────

/** One target per month (all moulding types). Actual = good casting weight (reporting.fact_production). */
async function targetYear(year) {
  const y = Number(year) || dayjs.utc().year();
  const from = new Date(Date.UTC(y, 0, 1)); const to = new Date(Date.UTC(y, 11, 31));
  const [targets, actual] = await Promise.all([
    prisma.productionTarget.findMany({ where: { periodType: 'MONTH', mouldingType: null, periodStart: { gte: from, lte: to } } }),
    prisma.$queryRaw`SELECT EXTRACT(MONTH FROM date)::int AS m, SUM(weight) AS weight, SUM(qty) AS qty FROM reporting.fact_production WHERE date BETWEEN ${from} AND ${to} GROUP BY 1`,
  ]);
  const tm = new Map(targets.map((t) => [t.periodStart.getUTCMonth() + 1, t]));
  const am = new Map(actual.map((a) => [a.m, a]));
  const t = dayjs.utc(today());
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = i + 1; const tg = tm.get(m); const a = am.get(m);
    const start = dayjs.utc(Date.UTC(y, i, 1)); const days = start.daysInMonth();
    const elapsed = t.isBefore(start) ? 0 : t.isAfter(start.endOf('month')) ? days : t.date();
    const target = tg?.targetWeight !== null && tg?.targetWeight !== undefined ? num(tg.targetWeight, 0) : null;
    const w = a ? num(a.weight, 1) : 0;
    return {
      month: start.format('YYYY-MM'), label: start.format('MMM YYYY'), id: tg?.id || null, target, targetQty: tg?.targetQty !== null && tg?.targetQty !== undefined ? num(tg.targetQty, 0) : null, remarks: tg?.remarks || '',
      actual: w, qty: a ? num(a.qty, 0) : 0, achievementPct: target ? +((w / target) * 100).toFixed(1) : null,
      expectedPct: +((elapsed / days) * 100).toFixed(1), state: elapsed === 0 ? 'FUTURE' : elapsed === days ? 'CLOSED' : 'RUNNING',
    };
  });
  const withT = months.filter((m) => m.target);
  return { year: y, months, totals: { target: withT.reduce((a, m) => a + m.target, 0), actual: +months.reduce((a, m) => a + m.actual, 0).toFixed(1) } };
}

async function setMonthTarget(ctx, month, body) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('Month must be YYYY-MM');
  const periodStart = new Date(`${month}-01T00:00:00.000Z`);
  return prisma.$transaction(async (tx) => {
    const before = await tx.productionTarget.findFirst({ where: { periodType: 'MONTH', mouldingType: null, periodStart } });
    const data = { targetWeight: body.targetWeight === null || body.targetWeight === '' ? null : D(body.targetWeight), targetQty: body.targetQty === null || body.targetQty === '' || body.targetQty === undefined ? null : D(body.targetQty), remarks: body.remarks || null };
    const after = before
      ? await tx.productionTarget.update({ where: { id: before.id }, data })
      : await tx.productionTarget.create({ data: { periodType: 'MONTH', periodStart, mouldingType: null, ...data } });
    await audit(tx, ctx, { action: before ? 'UPDATE' : 'CREATE', entity: 'productionTarget', entityId: after.id, module: 'production', before, after });
    return after;
  });
}

module.exports = {
  targetYear, setMonthTarget,
  STAGES,
  createEntry, updateEntry, decideEntry, reverseEntry, deleteEntry, listEntries, itemContext, savePlan, planDetail,
  heatPrefix, heatsOfDay, heatsForItem, planFifo,
  createInspection, reverseInspection, listInspections, evaluateQualityAlerts, evaluateMaterialQualityAlerts, evaluateProductionAlerts,
};
