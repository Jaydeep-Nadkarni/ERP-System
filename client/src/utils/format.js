import dayjs from 'dayjs';

// number grouping and date style follow the user's preference (Settings → My preferences)
const locale = () => (typeof window !== 'undefined' && window.__erpNumberLocale) || 'en-IN';
const dateFmt = () => (typeof window !== 'undefined' && window.__erpDateFormat) || 'DD MMM YYYY';
const nf = (dp, loc) => new Intl.NumberFormat(loc, { minimumFractionDigits: 0, maximumFractionDigits: dp });
const cache = {};
const fmt = (dp) => { const l = locale(); const k = `${l}|${dp}`; return (cache[k] = cache[k] || nf(dp, l)); };

export const isNum = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));
export const num = (v, dp = 2) => (isNum(v) ? fmt(dp).format(Number(v)) : '—');
export const qty = (v, unit, dp = 3) => (isNum(v) ? `${fmt(dp).format(Number(v))}${unit ? ` ${unit}` : ''}` : '—');
export const kg = (v, dp = 1) => (isNum(v) ? `${fmt(dp).format(Number(v))} kg` : '—');
export const inr = (v, dp = 0) => (isNum(v) ? `₹${fmt(dp).format(Number(v))}` : '—');
export const pct = (v, dp = 1) => (isNum(v) ? `${Number(v).toFixed(dp)}%` : '—');
/** Compact for KPI cards: 1.2L, 3.4Cr (Indian units) */
export function compact(v, prefix = '') {
  if (!isNum(v)) return '—';
  const n = Number(v);
  const a = Math.abs(n);
  if (a >= 1e7) return `${prefix}${(n / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${prefix}${(n / 1e5).toFixed(2)} L`;
  if (a >= 1e3) return `${prefix}${fmt(1).format(n / 1e3)}k`;
  return `${prefix}${fmt(2).format(n)}`;
}
export const date = (v) => (v ? dayjs(String(v).slice(0, 10)).format(dateFmt()) : '—');
export const shortDate = (v) => (v ? dayjs(String(v).slice(0, 10)).format('DD MMM') : '—');
export const dateTime = (v) => (v ? dayjs(v).format(`${dateFmt()}, HH:mm`) : '—');
export const ago = (v) => {
  if (!v) return '';
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};
export const iso = (d) => dayjs(d).format('YYYY-MM-DD');
export const todayIso = () => dayjs().format('YYYY-MM-DD');
export const titleCase = (s) => String(s || '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const bytes = (b) => {
  if (!isNum(b)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let n = Number(b);
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
};
