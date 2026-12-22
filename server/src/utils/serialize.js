'use strict';
const { Prisma } = require('@prisma/client');

/**
 * Deep-convert Prisma results for JSON output: Decimal → number, BigInt → number (or string when
 * unsafe). Values are converted only at the HTTP boundary; services keep Decimal arithmetic.
 * (Decimal#toJSON runs before any JSON replacer, so a pre-walk is required.)
 */
function toPlain(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value;
  if (Prisma.Decimal.isDecimal(value)) return Number(value.toString());
  if (Array.isArray(value)) return value.map(toPlain);
  if (Buffer.isBuffer(value)) return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = toPlain(v);
  return out;
}

/** Middleware: patch res.json so every response body is converted. */
function jsonSerializer(_req, res, next) {
  const original = res.json.bind(res);
  res.json = (body) => original(toPlain(body));
  next();
}

module.exports = { toPlain, jsonSerializer };
