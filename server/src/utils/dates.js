'use strict';
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const isoWeek = require('dayjs/plugin/isoWeek');
const quarterOfYear = require('dayjs/plugin/quarterOfYear');
dayjs.extend(utc);
dayjs.extend(isoWeek);
dayjs.extend(quarterOfYear);

/** Dates are stored as DATE columns; we treat them as UTC midnight to avoid TZ drift. */
const toDate = (v) => {
  if (!v) return null;
  if (v instanceof Date) return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
  const s = String(v).slice(0, 10);
  const d = dayjs.utc(s, 'YYYY-MM-DD');
  return d.isValid() ? d.toDate() : null;
};
const today = () => toDate(new Date());
const ymd = (d) => (d ? dayjs.utc(d).format('YYYY-MM-DD') : null);
const addDays = (d, n) => dayjs.utc(d).add(n, 'day').toDate();
const diffDays = (a, b) => dayjs.utc(ymd(a)).diff(dayjs.utc(ymd(b)), 'day');

/** Indian financial year label (Apr–Mar), e.g. 2026-27. */
const fyLabel = (d) => {
  const x = dayjs.utc(d);
  const start = x.month() >= 3 ? x.year() : x.year() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

/**
 * Resolve a named range preset into {from, to} (inclusive dates) plus the previous comparable period.
 */
const resolveRange = (preset = 'thisMonth', fromStr, toStr) => {
  const t = dayjs.utc(ymd(new Date()));
  let from;
  let to;
  switch (preset) {
    case 'today': from = t; to = t; break;
    case 'yesterday': from = t.subtract(1, 'day'); to = from; break;
    case 'thisWeek': from = t.startOf('isoWeek'); to = t; break;
    case 'last7': from = t.subtract(6, 'day'); to = t; break;
    case 'last30': from = t.subtract(29, 'day'); to = t; break;
    case 'thisMonth': from = t.startOf('month'); to = t; break;
    case 'prevMonth': from = t.subtract(1, 'month').startOf('month'); to = from.endOf('month').startOf('day'); break;
    case 'thisQuarter': from = t.startOf('quarter'); to = t; break;
    case 'thisYear': from = t.month() >= 3 ? t.month(3).startOf('month') : t.subtract(1, 'year').month(3).startOf('month'); to = t; break;
    case 'custom':
    default:
      from = fromStr ? dayjs.utc(fromStr) : t.startOf('month');
      to = toStr ? dayjs.utc(toStr) : t;
  }
  if (to.isBefore(from)) [from, to] = [to, from];
  const days = to.diff(from, 'day') + 1;
  const prevTo = from.subtract(1, 'day');
  const prevFrom = prevTo.subtract(days - 1, 'day');
  return {
    preset,
    from: from.toDate(),
    to: to.toDate(),
    prevFrom: prevFrom.toDate(),
    prevTo: prevTo.toDate(),
    days,
    label: `${from.format('DD MMM YYYY')} – ${to.format('DD MMM YYYY')}`,
  };
};

module.exports = { dayjs, toDate, today, ymd, addDays, diffDays, fyLabel, resolveRange };
