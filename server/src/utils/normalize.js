'use strict';
/** BR-04 — case-insensitive, whitespace-normalised key used for uniqueness of master names. */
const nameKey = (s) => (s === null || s === undefined ? '' : String(s).replace(/\s+/g, ' ').trim().toUpperCase());
const cleanName = (s) => (s === null || s === undefined ? '' : String(s).replace(/\s+/g, ' ').trim());

/** BR-01 — unit aliases from the workbook. */
const UNIT_ALIASES = {
  KG: ['KG', 'KGS', 'KILOGRAM', 'KILOGRAMS', 'KG.'],
  NOS: ['NOS', 'NO', 'NOS.', 'PCS', 'PC', 'PIECES', 'NUMBERS'],
  PAIR: ['PAIR', 'PAIRS', 'PR'],
  LTR: ['LTR', 'LTRS', 'LITRE', 'LITRES', 'L'],
  MT: ['MT', 'TON', 'TONNE', 'TONNES'],
};
const unitCode = (s) => {
  const k = nameKey(s);
  if (!k) return null;
  for (const [code, aliases] of Object.entries(UNIT_ALIASES)) if (aliases.includes(k)) return code;
  return null;
};

const yesNo = (v) => {
  if (typeof v === 'boolean') return v;
  const k = nameKey(v);
  if (['YES', 'Y', 'TRUE', '1'].includes(k)) return true;
  if (['NO', 'N', 'FALSE', '0', ''].includes(k)) return false;
  return null;
};

/** Next sequential document number, e.g. DSP-2026-00042. */
const docNo = (prefix, year, seq) => `${prefix}-${year}-${String(seq).padStart(5, '0')}`;

module.exports = { nameKey, cleanName, unitCode, yesNo, docNo, UNIT_ALIASES };
