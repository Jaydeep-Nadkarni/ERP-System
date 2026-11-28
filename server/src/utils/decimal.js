'use strict';
/**
 * Decimal helpers (BR-03). All stored arithmetic uses Prisma.Decimal (decimal.js) — never floats.
 */
const { Prisma } = require('@prisma/client');

const D = (v) => {
  if (v instanceof Prisma.Decimal) return v;
  if (v === null || v === undefined || v === '') return new Prisma.Decimal(0);
  return new Prisma.Decimal(typeof v === 'number' ? v.toString() : String(v).replace(/,/g, '').trim());
};
const Dn = (v) => (v === null || v === undefined || v === '' ? null : D(v));
const isDecimalLike = (v) => {
  if (v === null || v === undefined || v === '') return false;
  try { D(v); return true; } catch { return false; }
};
const sum = (arr, pick = (x) => x) => arr.reduce((acc, x) => acc.plus(D(pick(x))), D(0));
const max0 = (d) => (D(d).isNegative() ? D(0) : D(d));
const round = (d, dp = 3) => D(d).toDecimalPlaces(dp, Prisma.Decimal.ROUND_HALF_UP);
/** Convert to a JS number for JSON/analytics output only (never for storage). */
const num = (d, dp = 3) => (d === null || d === undefined ? null : Number(round(d, dp).toString()));
const pct = (part, whole, dp = 2) => {
  const w = D(whole);
  if (w.isZero()) return null;
  return num(D(part).div(w).times(100), dp);
};

module.exports = { D, Dn, isDecimalLike, sum, max0, round, num, pct, Decimal: Prisma.Decimal };
