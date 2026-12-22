'use strict';
/**
 * AI analytics: the numbers are computed by the existing analytics service (exact SQL over the
 * ledgers); the model only interprets them into a narrative, risks and recommended actions.
 */
const { chat } = require('./groq');
const svc = require('../analyticsService');
const env = require('../../config/env');

const SECTIONS = {
  management: { perms: ['analytics.view'], fn: (q) => svc.management(q), focus: 'overall plant performance across production, quality, dispatch, purchase, stores and orders' },
  production: { perms: ['production.view', 'analytics.view'], fn: (q) => svc.production(q), focus: 'production output vs target, mix (HM/MM), heats, items and customers' },
  quality: { perms: ['quality.view', 'analytics.view'], fn: (q) => svc.quality(q), focus: 'rejection rate, top defects, problem items and trends' },
  dispatch: { perms: ['dispatch.view', 'analytics.view'], fn: (q) => svc.dispatch(q), focus: 'dispatch volume, on-time delivery, delays, pending orders by customer' },
  purchase: { perms: ['purchase.view', 'analytics.view'], fn: (q) => svc.purchase(q), focus: 'spend, vendors, price movements and unpriced receipts' },
  inventory: { perms: ['inventory.view', 'analytics.view'], fn: (q) => svc.inventory(q), focus: 'stock levels, shortages, consumption and stock value' },
  sqpdcm: { perms: ['analytics.view', 'production.view', 'quality.view'], fn: (q) => svc.sqpdcm(q), focus: 'Safety, Quality, Production, Delivery, Cost, Morale scorecard' },
};

/** Shrink analytics payloads: keep totals, cap lists, drop audit/activity noise. */
function compact(value, depth = 0) {
  if (Array.isArray(value)) {
    const cap = depth <= 1 ? 14 : 8;
    // long time series: keep evenly spaced points so the trend shape survives
    const src = value.length > cap && value.every((v) => v && typeof v === 'object' && 'date' in v)
      ? Array.from({ length: cap }, (_, i) => value[Math.round((i * (value.length - 1)) / (cap - 1))])
      : value;
    if (src !== value) return src.map((v) => compact(v, depth + 1));
    const arr = value.slice(0, cap).map((v) => compact(v, depth + 1));
    return value.length > cap ? [...arr, `… ${value.length - cap} more`] : arr;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/^(recentActivity|id|.*Id|ids)$/.test(k)) continue;
      out[k] = compact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'number') return Math.round(value * 100) / 100;
  return value;
}

const cache = new Map();

async function insights(section, q, user) {
  const s = SECTIONS[section];
  const key = JSON.stringify([section, q.preset || '', q.from || '', q.to || '', user.roleCode]);
  const hit = cache.get(key);
  if (hit && !q.refresh && Date.now() - hit.at < 15 * 60 * 1000) return { ...hit.value, cached: true };

  const data = await s.fn(q);
  const payload = compact(data);
  let json = JSON.stringify(payload);
  if (json.length > 9000) json = JSON.stringify(compact({ range: data.range, kpis: data.kpis, totals: data.totals, departments: data.departments }));
  if (json.length > 9000) json = json.slice(0, 9000);

  const { message, usage } = await chat({
    json: true,
    maxTokens: 1400,
    messages: [
      {
        role: 'system',
        content: [
          'You are a manufacturing analyst for Mangesh Alloys, an iron foundry. You write short, precise insights for plant management.',
          'Use ONLY the numbers in the provided JSON. Do not invent figures, names or causes that the data does not show; when you infer a likely cause, say "possible".',
          'Weights are kg (convert to tonnes when large). Currency is INR (₹, Indian grouping). Percentages to 1 decimal.',
          'Glossary: openPOs / overduePOs / pendingDispatch* refer to CUSTOMER sales orders (castings we must deliver), not purchase orders. purchaseValue / inwards refer to raw-material buying. hm_mm: HM = hand moulding, MM = machine moulding. Rejection % = rejected / inspected.',
          'If a metric is 0 for the period, say there are no records in this period; do not claim a shutdown unless the data clearly shows it.',
          'Fields named like {current, previous, changePct} compare this period with the previous equal period.',
          'Respond as JSON: {"summary": string (2-3 sentences), "highlights": [{"title": string, "detail": string, "metric": string (the human-readable value, e.g. "3.8 %" or "46.8 t" — never a field name), "tone": "good"|"warn"|"bad"|"info"}] (3-6 items), "risks": [{"title": string, "detail": string}] (0-4), "actions": [{"title": string, "detail": string, "owner": string (department)}] (2-5)}',
        ].join('\n'),
      },
      { role: 'user', content: `Section: ${section} — focus on ${s.focus}.\nPeriod: ${data.range?.label || ''} (${data.range?.from || ''} to ${data.range?.to || ''}).\nDATA:\n${json}` },
    ],
  });
  let parsed;
  try { parsed = JSON.parse(message.content || '{}'); } catch { parsed = { summary: message.content || '', highlights: [], risks: [], actions: [] }; }
  const value = {
    section,
    range: data.range,
    summary: String(parsed.summary || ''),
    highlights: Array.isArray(parsed.highlights) ? parsed.highlights.slice(0, 6) : [],
    risks: Array.isArray(parsed.risks) ? parsed.risks.slice(0, 4) : [],
    actions: Array.isArray(parsed.actions) ? parsed.actions.slice(0, 5) : [],
    model: env.GROQ_MODEL,
    generatedAt: new Date().toISOString(),
    usage,
  };
  // flag any figure in the narrative that does not trace back to the analytics data
  const nums = [];
  (function walk(v) { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.values(v).forEach(walk); else if (typeof v === 'number') nums.push(v); }(payload));
  const text = [value.summary, ...value.highlights.map((h) => `${h.metric} ${h.detail}`), ...value.risks.map((r) => r.detail), ...value.actions.map((a) => a.detail)].join(' ');
  value.verification = require('./assistant').verifyNumbers(text, [{ rows: [nums.slice(0, 2000)] }]);
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return value;
}

module.exports = { insights, SECTIONS };
