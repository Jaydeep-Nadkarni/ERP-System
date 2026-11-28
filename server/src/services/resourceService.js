'use strict';
const { prisma } = require('../config/prisma');
const { resources } = require('../config/resources');
const { audit } = require('./auditService');
const { nameKey, cleanName } = require('../utils/normalize');
const { parsePaging, parseSort, parseFilters, searchWhere, paged } = require('../utils/query');
const { notFound, forbidden, conflict, validationError } = require('../utils/errors');
const { hasPermission } = require('../middleware/auth');

const getConfig = (name) => {
  const cfg = resources[name];
  if (!cfg) throw notFound(`Resource "${name}"`);
  return cfg;
};

const canView = (user, cfg) => [].concat(cfg.permissions.view).some((p) => hasPermission(user, p));
const canWrite = (user, cfg) => [].concat(cfg.permissions.write).some((p) => hasPermission(user, p));
const assertView = (user, cfg) => { if (!canView(user, cfg)) throw forbidden(); };
const assertWrite = (user, cfg) => { if (!canWrite(user, cfg)) throw forbidden(); };

const out = (cfg, row) => (cfg.transformOut ? cfg.transformOut(row) : row);

async function nextCode(tx, prefix) {
  const rows = await tx.$queryRaw`
    INSERT INTO document_sequences (key, value) VALUES (${'CODE-' + prefix}, 1)
    ON CONFLICT (key) DO UPDATE SET value = document_sequences.value + 1 RETURNING value`;
  return `${prefix}-${String(rows[0].value).padStart(4, '0')}`;
}

async function prepareData(tx, cfg, data, { creating, id }) {
  const d = { ...data };
  if (cfg.nameKey && d[cfg.nameKey] !== undefined) {
    d[cfg.nameKey] = cleanName(d[cfg.nameKey]);
    const key = nameKey(d[cfg.nameKey]);
    d.nameKey = key;
    if (!cfg.nameKeyNotUnique) {
      const existing = await tx[cfg.model].findFirst({ where: { nameKey: key, ...(id ? { NOT: { id } } : {}) } });
      if (existing) {
        throw conflict(existing.deletedAt
          ? `"${d[cfg.nameKey]}" already exists but is deleted — restore it instead of creating a duplicate`
          : `"${d[cfg.nameKey]}" already exists (names are compared ignoring case and spaces)`, { field: cfg.nameKey, existingId: existing.id });
      }
    }
  }
  const codeField = cfg.codeField || 'code';
  if (creating && cfg.codePrefix && !d[codeField]) d[codeField] = await nextCode(tx, cfg.codePrefix);
  return d;
}

async function list(user, name, q) {
  const cfg = getConfig(name);
  assertView(user, cfg);
  const paging = parsePaging(q);
  const where = { ...parseFilters(q, cfg.filters), ...searchWhere(q.search, cfg.searchFields) };
  if (cfg.softDelete && q.includeDeleted !== 'true') where.deletedAt = null;
  if (cfg.softDelete && q.onlyDeleted === 'true') where.deletedAt = { not: null };
  const orderBy = parseSort(q, cfg.sortable || [], cfg.defaultSort || { id: 'desc' });
  const [rows, total] = await prisma.$transaction([
    prisma[cfg.model].findMany({ where, orderBy, skip: paging.skip, take: paging.take, include: cfg.include }),
    prisma[cfg.model].count({ where }),
  ]);
  return paged(rows.map((r) => out(cfg, r)), total, paging);
}

async function get(user, name, id) {
  const cfg = getConfig(name);
  assertView(user, cfg);
  const row = await prisma[cfg.model].findUnique({ where: { id: Number(id) }, include: cfg.include });
  if (!row) throw notFound(cfg.label);
  return out(cfg, row);
}

function parse(cfg, body, partial) {
  const schema = partial ? cfg.schema.partial() : cfg.schema;
  const r = schema.safeParse(body);
  if (!r.success) throw validationError('Please correct the highlighted fields', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}

async function create(ctx, name, body) {
  const cfg = getConfig(name);
  assertWrite(ctx.user, cfg);
  const data = parse(cfg, body, false);
  return prisma.$transaction(async (tx) => {
    const prepared = await prepareData(tx, cfg, data, { creating: true });
    const row = await tx[cfg.model].create({ data: prepared, include: cfg.include });
    await audit(tx, ctx, { action: 'CREATE', entity: cfg.model, entityId: row.id, module: cfg.module, after: row });
    return out(cfg, row);
  });
}

async function update(ctx, name, id, body, reason) {
  const cfg = getConfig(name);
  assertWrite(ctx.user, cfg);
  const data = parse(cfg, body, true);
  return prisma.$transaction(async (tx) => {
    const before = await tx[cfg.model].findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound(cfg.label);
    const prepared = await prepareData(tx, cfg, data, { creating: false, id: Number(id) });
    const row = await tx[cfg.model].update({ where: { id: Number(id) }, data: prepared, include: cfg.include });
    await audit(tx, ctx, { action: 'UPDATE', entity: cfg.model, entityId: row.id, module: cfg.module, before, after: row, reason });
    return out(cfg, row);
  });
}

async function remove(ctx, name, id, reason) {
  const cfg = getConfig(name);
  assertWrite(ctx.user, cfg);
  return prisma.$transaction(async (tx) => {
    const before = await tx[cfg.model].findUnique({ where: { id: Number(id) } });
    if (!before) throw notFound(cfg.label);
    let row;
    if (cfg.softDelete) {
      row = await tx[cfg.model].update({ where: { id: Number(id) }, data: { deletedAt: new Date() } });
    } else {
      row = await tx[cfg.model].delete({ where: { id: Number(id) } });
    }
    await audit(tx, ctx, { action: cfg.softDelete ? 'SOFT_DELETE' : 'DELETE', entity: cfg.model, entityId: id, module: cfg.module, before, reason });
    return { id: row.id, deleted: true };
  });
}

async function restore(ctx, name, id) {
  const cfg = getConfig(name);
  assertWrite(ctx.user, cfg);
  if (!cfg.softDelete) throw notFound('Restorable record');
  return prisma.$transaction(async (tx) => {
    const row = await tx[cfg.model].update({ where: { id: Number(id) }, data: { deletedAt: null } });
    await audit(tx, ctx, { action: 'RESTORE', entity: cfg.model, entityId: id, module: cfg.module, after: row });
    return out(cfg, row);
  });
}

/**
 * Spreadsheet-style bulk save. `rows` = [{ id?, ...fields }]. All rows are validated first; if any
 * row fails nothing is written and per-row errors are returned (so the grid can highlight them).
 */
async function bulkSave(ctx, name, rows, reason) {
  const cfg = getConfig(name);
  assertWrite(ctx.user, cfg);
  const errors = [];
  const parsed = rows.map((r, idx) => {
    const isNew = !r.id;
    const schema = isNew ? cfg.schema : cfg.schema.partial();
    const { id: _ignore, ...fields } = r;
    const res = schema.safeParse(fields);
    if (!res.success) {
      errors.push({ index: idx, id: r.id ?? null, issues: res.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      return null;
    }
    return { id: r.id ? Number(r.id) : null, data: res.data };
  });
  if (errors.length) throw validationError(`${errors.length} row(s) have errors — nothing was saved`, { rows: errors });

  return prisma.$transaction(async (tx) => {
    const results = [];
    for (let i = 0; i < parsed.length; i++) {
      const p = parsed[i];
      try {
        if (p.id) {
          const before = await tx[cfg.model].findUnique({ where: { id: p.id } });
          if (!before) throw notFound(cfg.label);
          const prepared = await prepareData(tx, cfg, p.data, { creating: false, id: p.id });
          const row = await tx[cfg.model].update({ where: { id: p.id }, data: prepared });
          await audit(tx, ctx, { action: 'BULK_UPDATE', entity: cfg.model, entityId: row.id, module: cfg.module, before, after: row, reason });
          results.push({ index: i, id: row.id, action: 'UPDATED' });
        } else {
          const prepared = await prepareData(tx, cfg, p.data, { creating: true });
          const row = await tx[cfg.model].create({ data: prepared });
          await audit(tx, ctx, { action: 'BULK_CREATE', entity: cfg.model, entityId: row.id, module: cfg.module, after: row, reason });
          results.push({ index: i, id: row.id, action: 'CREATED' });
        }
      } catch (e) {
        e.details = { rows: [{ index: i, id: p.id, issues: [{ path: e.details?.field || '', message: e.message }] }] };
        throw e;
      }
    }
    return { saved: results.length, results };
  });
}

module.exports = { list, get, create, update, remove, restore, bulkSave, getConfig, canView, canWrite };
