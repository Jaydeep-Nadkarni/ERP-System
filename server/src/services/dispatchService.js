'use strict';
/**
 * Dispatch batches (BR-44, BR-47, BR-48, BR-49). A PO is closed batch by batch: every dispatch is a
 * separate record linked to PO lines; cumulative dispatched / pending quantities are derived.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const { prisma, Prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { nextDocNo } = require('./sequenceService');
const settings = require('./settingsService');
const po = require('./poService');
const { publishChange } = require('../sockets/bus');
const { D, num, round } = require('../utils/decimal');
const { today, diffDays } = require('../utils/dates');
const { notFound, badRequest, conflict, forbidden } = require('../utils/errors');
const { hasPermission } = require('../middleware/auth');
const { parsePaging, paged } = require('../utils/query');

/**
 * body: { dispatchDate, vehicleNo, driverName, driverPhone, transporter, lrNo, invoiceNo, challanNo,
 *         deliveryAddress, expectedDeliveryDate, remarks, lines: [{ poLineId, qty, boxes, overrideReason, remarks }] }
 */
async function createDispatch(ctx, body, { tx: outerTx, importBatchId } = {}) {
  if (!body.lines?.length) throw badRequest('Add at least one PO line to dispatch');
  const blockOnNoStock = await settings.get('dispatch.blockOnNoStock');
  const warnings = [];
  const run = async (tx) => {
    const lineIds = body.lines.map((l) => Number(l.poLineId));
    if (new Set(lineIds).size !== lineIds.length) throw badRequest('The same PO line appears twice in this dispatch');
    // Row locks prevent two concurrent dispatches from over-shipping the same line.
    await tx.$queryRaw`SELECT id FROM customer_po_lines WHERE id IN (${Prisma.join(lineIds)}) FOR UPDATE`;
    const progress = await po.progressForLines(tx, lineIds);
    const progById = new Map(progress.map((p) => [p.poLineId, p]));
    const dbLines = await tx.customerPOLine.findMany({ where: { id: { in: lineIds } }, include: { po: true, item: true } });
    const byId = new Map(dbLines.map((l) => [l.id, l]));
    const customerIds = new Set(dbLines.map((l) => l.po.customerId));
    if (customerIds.size > 1) throw badRequest('All lines in one dispatch batch must belong to the same customer');
    const customerId = [...customerIds][0];
    const fg = await po.fgStock(tx, [...new Set(dbLines.map((l) => l.itemId))]);
    const fgUsed = new Map();

    const lineData = [];
    for (const input of body.lines) {
      const l = byId.get(Number(input.poLineId));
      if (!l) throw notFound(`PO line ${input.poLineId}`);
      const p = progById.get(l.id);
      const qty = D(input.qty);
      if (qty.lte(0)) throw badRequest(`Dispatch quantity for ${l.item.name} must be greater than 0`);
      if (l.po.state !== 'ACTIVE') throw conflict(`PO ${l.po.poNumber} is ${l.po.state}`);
      if (l.state !== 'ACTIVE') throw conflict(`Line ${l.lineNo} of PO ${l.po.poNumber} is ${l.state}`);
      const pending = D(p.pendingCustomerQty);
      if (qty.gt(pending)) {
        if (!hasPermission(ctx.user, 'dispatch.override')) {
          throw conflict(`Dispatch qty ${num(qty)} exceeds pending ${num(pending)} for ${l.po.poNumber} · ${l.item.name}`);
        }
        if (!input.overrideReason || input.overrideReason.trim().length < 3) throw badRequest(`Reason required to dispatch more than pending for ${l.item.name}`);
      }
      const avail = (fg.get(l.itemId) || D(0)).minus(fgUsed.get(l.itemId) || D(0));
      if (qty.gt(avail)) {
        const msg = `Finished-goods stock of ${l.item.name} is ${num(avail)} — dispatching ${num(qty)}`;
        if (blockOnNoStock) throw conflict(msg);
        warnings.push(msg);
      }
      fgUsed.set(l.itemId, (fgUsed.get(l.itemId) || D(0)).plus(qty));
      lineData.push({
        poLineId: l.id, itemId: l.itemId, qty, unitWeight: l.unitWeight, weight: round(qty.times(l.unitWeight), 3),
        boxes: input.boxes ?? (l.qtyPerBox ? Math.ceil(Number(qty) / l.qtyPerBox) : null),
        overrideReason: qty.gt(pending) ? input.overrideReason : null, remarks: input.remarks || null, _itemId: l.itemId,
      });
    }

    const dispatchDate = body.dispatchDate || today();
    const d = await tx.dispatch.create({
      data: {
        dispatchNo: await nextDocNo(tx, 'DSP', dispatchDate), dispatchDate, customerId,
        vehicleNo: body.vehicleNo || null, driverName: body.driverName || null, driverPhone: body.driverPhone || null, transporter: body.transporter || null,
        lrNo: body.lrNo || null, invoiceNo: body.invoiceNo || null, challanNo: body.challanNo || null, deliveryAddress: body.deliveryAddress || null,
        expectedDeliveryDate: body.expectedDeliveryDate || null, remarks: body.remarks || null, importBatchId: importBatchId || null, createdById: ctx.user?.id,
        lines: { create: lineData.map(({ _itemId, ...x }) => x) },
      },
      include: { lines: true },
    });
    for (const ld of lineData) {
      await po.postFg(tx, { itemId: ld._itemId, txnDate: dispatchDate, type: 'DISPATCH', qty: ld.qty.negated(), refType: 'Dispatch', refId: d.id, userId: ctx.user?.id });
    }
    await audit(tx, ctx, { action: 'CREATE', entity: 'dispatch', entityId: d.id, module: 'dispatch', after: d });
    return d;
  };
  const d = outerTx ? await run(outerTx) : await prisma.$transaction(run);
  if (!outerTx) {
    publishChange('dispatch', 'created', { id: d.id });
    publishChange('po', 'dispatched', { lineIds: d.lines.map((l) => l.poLineId) });
    setImmediate(() => po.evaluatePoAlerts().catch(() => {}));
  }
  return { ...d, warnings };
}

async function reverseDispatch(ctx, id, reason) {
  if (!reason || reason.trim().length < 3) throw badRequest('Reason is required to reverse a dispatch');
  const d = await prisma.$transaction(async (tx) => {
    const before = await tx.dispatch.findUnique({ where: { id: Number(id) }, include: { lines: { include: { poLine: { include: { po: true } } } } } });
    if (!before) throw notFound('Dispatch');
    if (before.status === 'REVERSED') throw conflict('Dispatch is already reversed');
    if (before.lines.some((l) => l.poLine?.po.state === 'CLOSED')) throw conflict('A linked PO is closed — reopen it before reversing this dispatch');
    const after = await tx.dispatch.update({ where: { id: before.id }, data: { status: 'REVERSED', reversedAt: new Date(), reversalReason: reason } });
    for (const l of before.lines) {
      await po.postFg(tx, { itemId: l.itemId, txnDate: today(), type: 'REVERSAL', qty: l.qty, refType: 'Dispatch', refId: before.id, remarks: `Reversal: ${reason}`, userId: ctx.user.id });
    }
    await audit(tx, ctx, { action: 'REVERSE', entity: 'dispatch', entityId: before.id, module: 'dispatch', before: { status: before.status }, after: { status: after.status }, reason });
    return { ...after, lines: before.lines };
  });
  publishChange('dispatch', 'reversed', { id: d.id });
  publishChange('po', 'dispatched', { lineIds: d.lines.map((l) => l.poLineId).filter(Boolean) });
  setImmediate(() => po.evaluatePoAlerts().catch(() => {}));
  return d;
}

/** Non-quantity fields (vehicle, invoice, delivery status) can be edited — quantities never. */
async function updateDispatchInfo(ctx, id, body) {
  const allowed = ['vehicleNo', 'driverName', 'driverPhone', 'transporter', 'lrNo', 'invoiceNo', 'challanNo', 'deliveryAddress', 'expectedDeliveryDate', 'deliveredAt', 'deliveryStatus', 'remarks'];
  const data = {};
  for (const k of allowed) if (body[k] !== undefined) data[k] = body[k] === '' ? null : body[k];
  if (data.deliveryStatus === 'DELIVERED' && !data.deliveredAt) data.deliveredAt = today();
  return prisma.$transaction(async (tx) => {
    const before = await tx.dispatch.findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound('Dispatch');
    const after = await tx.dispatch.update({ where: { id: before.id }, data });
    await audit(tx, ctx, { action: 'UPDATE', entity: 'dispatch', entityId: before.id, module: 'dispatch', before, after, reason: body.reason });
    return after;
  });
}

const dispatchInclude = {
  customer: { select: { id: true, name: true } },
  lines: { include: { item: { select: { id: true, name: true, code: true } }, poLine: { include: { item: { select: { id: true, name: true, code: true } }, po: { select: { id: true, poNumber: true } } } } } },
  documents: true,
};

function decorate(d) {
  return {
    ...d,
    totalQty: d.lines.reduce((a, l) => a.plus(l.qty), D(0)),
    totalWeight: d.lines.reduce((a, l) => a.plus(l.weight), D(0)),
    lines: d.lines.map((l) => {
      const delay = l.poLine?.committedDate ? diffDays(d.dispatchDate, l.poLine.committedDate) : null;
      return { ...l, delayDays: delay, performance: delay === null ? 'NO_COMMITMENT' : delay < 0 ? 'EARLY' : delay === 0 ? 'ON_TIME' : 'DELAYED' };
    }),
  };
}

async function list(q) {
  const paging = parsePaging(q);
  const where = {};
  if (q.customerId) where.customerId = Number(q.customerId);
  if (q.status) where.status = q.status;
  if (q.deliveryStatus) where.deliveryStatus = q.deliveryStatus;
  if (q.from || q.to) where.dispatchDate = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  if (q.poId) where.lines = { some: { poLine: { poId: Number(q.poId) } } };
  if (q.search) {
    const s = { contains: String(q.search), mode: 'insensitive' };
    where.OR = [{ dispatchNo: s }, { vehicleNo: s }, { invoiceNo: s }, { challanNo: s }, { customer: { name: s } }, { lines: { some: { poLine: { po: { poNumber: s } } } } }];
  }
  const [rows, total] = await prisma.$transaction([
    prisma.dispatch.findMany({ where, include: dispatchInclude, orderBy: [{ dispatchDate: 'desc' }, { id: 'desc' }], skip: paging.skip, take: paging.take }),
    prisma.dispatch.count({ where }),
  ]);
  return paged(rows.map(decorate), total, paging);
}

async function get(id) {
  const d = await prisma.dispatch.findUnique({ where: { id: Number(id) }, include: dispatchInclude });
  if (!d) throw notFound('Dispatch');
  return decorate(d);
}

const ALLOWED_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);

async function addDocument(ctx, dispatchId, file, docType = 'OTHER') {
  if (!file) throw badRequest('No file uploaded');
  if (!ALLOWED_MIME.has(file.mimetype)) throw badRequest('Only PDF, image, Excel or Word documents are allowed');
  const d = await prisma.dispatch.findUnique({ where: { id: Number(dispatchId) } });
  if (!d) throw notFound('Dispatch');
  const dir = path.join(env.uploadDir, 'dispatch');
  fs.mkdirSync(dir, { recursive: true });
  const storedName = `${d.id}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')}`;
  fs.writeFileSync(path.join(dir, storedName), file.buffer);
  const doc = await prisma.dispatchDocument.create({
    data: { dispatchId: d.id, docType, fileName: file.originalname.slice(0, 200), storedName, mimeType: file.mimetype, sizeBytes: file.size, uploadedById: ctx.user.id },
  });
  await audit(null, ctx, { action: 'UPLOAD_DOCUMENT', entity: 'dispatch', entityId: d.id, module: 'dispatch', after: { fileName: doc.fileName, docType } });
  return doc;
}

async function getDocument(docId) {
  const doc = await prisma.dispatchDocument.findUnique({ where: { id: Number(docId) } });
  if (!doc) throw notFound('Document');
  const file = path.join(env.uploadDir, 'dispatch', path.basename(doc.storedName));
  if (!fs.existsSync(file)) throw notFound('Document file');
  return { doc, file };
}

module.exports = { createDispatch, reverseDispatch, updateDispatchInfo, list, get, addDocument, getDocument, forbidden };
