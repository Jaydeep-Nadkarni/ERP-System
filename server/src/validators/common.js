'use strict';
const { z } = require('zod');

const emptyToNull = (v) => (v === '' || v === undefined ? null : v);

/** Decimal input → string accepted by Prisma Decimal columns. */
const dec = (opts = {}) => {
  let s = z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/,/g, '').trim() : v),
    z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/, 'Must be a number')]),
  ).transform((v) => String(v));
  if (opts.min !== undefined) s = s.refine((v) => Number(v) >= opts.min, `Must be ≥ ${opts.min}`);
  if (opts.positive) s = s.refine((v) => Number(v) > 0, 'Must be greater than 0');
  if (opts.max !== undefined) s = s.refine((v) => Number(v) <= opts.max, `Must be ≤ ${opts.max}`);
  return s;
};
const decOpt = (opts) => z.preprocess(emptyToNull, dec(opts).nullable()).optional();

const int = () => z.coerce.number().int();
const intOpt = () => z.preprocess(emptyToNull, z.coerce.number().int().nullable()).optional();
const id = () => z.coerce.number().int().positive();
const idOpt = () => z.preprocess(emptyToNull, z.coerce.number().int().positive().nullable()).optional();

const date = () => z.preprocess((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use date format YYYY-MM-DD')).transform((s) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`));
const dateOpt = () => z.preprocess(emptyToNull, date().nullable()).optional();

const str = (max = 255) => z.string().trim().min(1, 'Required').max(max);
const strOpt = (max = 1000) => z.preprocess(emptyToNull, z.string().trim().max(max).nullable()).optional();
const bool = () => z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());
const boolOpt = () => bool().optional();

module.exports = { z, dec, decOpt, int, intOpt, id, idOpt, date, dateOpt, str, strOpt, bool, boolOpt };
