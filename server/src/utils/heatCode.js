'use strict';
/**
 * Mangesh Alloys heat numbers: <day><month letter A–L><2-digit year>-<sequence>
 *   e.g. 24J26-01 = 24 October 2026, first heat (A = January … L = December).
 *
 * The company workbook has a few typing slips: October written with "I" (September), or the
 * month letter missing ("2926-01"). When the day and year in the code match the entry date and
 * only the month letter is wrong/missing, the letter is corrected. Anything else is left as typed
 * and reported, so nothing is silently changed.
 */
const LETTERS = 'ABCDEFGHIJKL';

/**
 * @param {string} heatNo  as typed
 * @param {Date} date      entry date (UTC midnight, from the import date parser)
 * @returns {{ heatNo: string, changed: boolean, note?: string, mismatch?: boolean }}
 */
function normalizeHeatCode(heatNo, date) {
  const raw = String(heatNo ?? '').trim();
  if (!raw || !(date instanceof Date) || Number.isNaN(date.getTime())) return { heatNo: raw, changed: false };
  const day = date.getUTCDate();
  const letter = LETTERS[date.getUTCMonth()];
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');

  let m = /^(\d{1,2})([A-Za-z])(\d{2})(-\d+)?$/.exec(raw); // RM USED writes the day heat without the -NN sequence
  if (m) {
    const [, d, l, y, seq] = m;
    if (Number(d) === day && y === yy && l.toUpperCase() !== letter) {
      const fixed = `${d}${letter}${y}${seq || ''}`;
      return { heatNo: fixed, changed: true, note: `Heat ${raw} → ${fixed} (month letter corrected to match ${date.toISOString().slice(0, 10)})` };
    }
    if (l !== l.toUpperCase() && Number(d) === day && y === yy) return { heatNo: raw.toUpperCase(), changed: true, note: `Heat ${raw} → ${raw.toUpperCase()}` };
    const ok = Number(d) === day && l.toUpperCase() === letter && y === yy;
    return ok ? { heatNo: raw, changed: false } : { heatNo: raw, changed: false, mismatch: true, note: `Heat ${raw} does not match entry date ${date.toISOString().slice(0, 10)} — kept as typed` };
  }
  m = /^(\d{1,2})(\d{2})-(\d+)$/.exec(raw); // month letter missing, e.g. 2926-01 (needs the -NN to be unambiguous)
  if (m && Number(m[1]) === day && m[2] === yy) {
    const fixed = `${m[1]}${letter}${m[2]}-${m[3]}`;
    return { heatNo: fixed, changed: true, note: `Heat ${raw} → ${fixed} (missing month letter added)` };
  }
  return { heatNo: raw, changed: false };
}

module.exports = { normalizeHeatCode, LETTERS };
