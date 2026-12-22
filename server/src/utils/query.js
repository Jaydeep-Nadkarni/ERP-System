'use strict';
/** Shared list-query parsing: ?page=1&pageSize=50&search=&sort=field:asc&f_<field>=value */

const parsePaging = (q, { maxPageSize = 500, defaultPageSize = 50 } = {}) => {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const all = q.all === 'true' || q.all === '1';
  const pageSize = all ? 100000 : Math.min(maxPageSize, Math.max(1, parseInt(q.pageSize, 10) || defaultPageSize));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
};

const parseSort = (q, allowed, fallback) => {
  if (!q.sort) return fallback;
  const [field, dirRaw] = String(q.sort).split(':');
  const dir = dirRaw === 'desc' ? 'desc' : 'asc';
  if (!allowed.includes(field)) return fallback;
  // nested sort support: "customer.name"
  if (field.includes('.')) {
    const [rel, f] = field.split('.');
    return { [rel]: { [f]: dir } };
  }
  return { [field]: dir };
};

/** Build Prisma filters from f_<field> query params using a typed filter spec. */
const parseFilters = (q, spec = {}) => {
  const where = {};
  for (const [field, type] of Object.entries(spec)) {
    const raw = q[`f_${field}`];
    if (raw === undefined || raw === '') continue;
    if (type === 'int') {
      const vals = String(raw).split(',').map((v) => parseInt(v, 10)).filter(Number.isFinite);
      if (vals.length) where[field] = vals.length === 1 ? vals[0] : { in: vals };
    } else if (type === 'boolean') {
      where[field] = raw === 'true' || raw === '1';
    } else if (type === 'enum') {
      const vals = String(raw).split(',');
      where[field] = vals.length === 1 ? vals[0] : { in: vals };
    } else if (type === 'dateRange') {
      const [from, to] = String(raw).split('..');
      where[field] = {};
      if (from) where[field].gte = new Date(from);
      if (to) where[field].lte = new Date(to);
    } else {
      where[field] = { contains: String(raw), mode: 'insensitive' };
    }
  }
  return where;
};

const searchWhere = (search, fields) => {
  if (!search || !fields?.length) return {};
  const s = String(search).trim();
  if (!s) return {};
  return {
    OR: fields.map((f) => {
      if (f.includes('.')) {
        const [rel, sub] = f.split('.');
        return { [rel]: { [sub]: { contains: s, mode: 'insensitive' } } };
      }
      return { [f]: { contains: s, mode: 'insensitive' } };
    }),
  };
};

const paged = (rows, total, { page, pageSize }) => ({ data: rows, meta: { total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) } });

module.exports = { parsePaging, parseSort, parseFilters, searchWhere, paged };
