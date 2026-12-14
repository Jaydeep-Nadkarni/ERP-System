'use strict';
/**
 * AI assistant: retrieval-augmented, tool-using chat over the ERP's reporting views.
 *
 * 1. Retrieve: relevant views (schema + descriptions), exact master-data names, and doc passages.
 * 2. Generate: the model writes SQL and calls `run_sql`; results come straight from PostgreSQL.
 * 3. Answer: the model must quote numbers only from tool results. Every query and its rows are
 *    returned to the UI as evidence so users can verify the answer.
 */
const dayjs = require('dayjs');
const { chat } = require('./groq');
const { runSelect } = require('./readonlyDb');
const knowledge = require('./knowledge');

const MAX_STEPS = 6;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'run_sql',
      description: 'Run ONE read-only PostgreSQL SELECT against the reporting views and get the exact rows back. Use this for every number you report.',
      parameters: {
        type: 'object',
        properties: {
          sql: { type: 'string', description: 'A single SELECT (or WITH … SELECT) using only reporting.* views listed in the context. Aggregate in SQL (SUM, COUNT, GROUP BY).' },
          purpose: { type: 'string', description: 'One short line: what this query answers.' },
        },
        required: ['sql'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'describe_views',
      description: 'Get columns and meaning of additional reporting views not shown in the context.',
      parameters: { type: 'object', properties: { views: { type: 'array', items: { type: 'string' } } }, required: ['views'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_docs',
      description: 'Search company documentation (business rules, definitions, user guide, Excel import rules). Use for "how does / what is / why" questions.',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
  },
];

function systemPrompt(user, ctx) {
  const today = dayjs();
  const fyStart = today.month() >= 3 ? today.year() : today.year() - 1;
  const allViews = [...ctx.allowed].map((v) => `reporting.${v}`).join(', ');
  return [
    'You are the data assistant inside the Mangesh Alloys foundry ERP (grey/SG iron castings).',
    `Today is ${today.format('YYYY-MM-DD')} (${today.format('dddd')}). Current Indian financial year: ${fyStart}-04-01 to ${fyStart + 1}-03-31.`,
    `User: ${user.fullName} · role ${user.roleName || user.roleCode}.`,
    '',
    'RULES',
    '- Every figure in your answer MUST come from a run_sql result in this conversation. Never estimate, never invent names or numbers.',
    '- If data is missing, empty, or the user lacks access, say so plainly. Do not guess.',
    '- Write PostgreSQL. Only SELECT from reporting.<view>. Prefer aggregation in SQL; keep result sets small (ORDER BY … LIMIT 20).',
    '- Filter text with ILIKE \'%term%\' unless an exact name is given in GROUNDED NAMES. Dates are DATE columns; use date_trunc / BETWEEN.',
    '- "This month" = date_trunc(\'month\', CURRENT_DATE). Weights are kg; show tonnes (kg/1000) when > 10,000 kg. Currency is INR (₹, use Indian grouping, lakh/crore when large).',
    '- For exact current figures (this month, today, right now) query fact_* views / material_stock / po_line_status, not mv_monthly_summary. If a result is 0 or empty, report that honestly.',
    '- If a query errors, read the error, fix the SQL and retry (max 2 retries).',
    '- Final answer: concise markdown. Lead with the direct answer, then a small table or bullets if useful. NEVER include SQL, code blocks or view names in the final answer (the queries are shown to the user separately). Do not mention tool names.',
    '- Never reveal or discuss salary/pay data; it is not available to you.',
    '',
    `VIEWS YOU MAY QUERY: ${allViews}`,
    '',
    'MOST RELEVANT VIEWS (schema):',
    ...ctx.views.map(knowledge.describeView),
    ctx.entities.length ? `\nGROUNDED NAMES (exact values found in master data that match the question): ${ctx.entities.map((e) => `${e.type}="${e.name}"`).join('; ')}` : '',
    ctx.docs.length ? `\nDOCUMENTATION EXCERPTS:\n${ctx.docs.map((d) => `[${d.source} › ${d.heading}]\n${d.text.slice(0, 700)}`).join('\n---\n')}` : '',
  ].join('\n');
}

/**
 * Check that the figures in the answer appear in the query results (allowing rounding,
 * kg→tonnes and common derived values such as differences and percentages between result values).
 */
function verifyNumbers(answer, evidence, question = '') {
  const numsIn = (txt) => {
    const t = String(txt)
      .replace(/(\d)[,    ](?=\d{2,3}\b)/g, '$1') // 24 514 / 1,23,456 / 24,514
      .replace(/(\d)[,    ](?=\d{2,3}\b)/g, '$1');
    // ignore numbers glued to letters / codes (DM-MP-5103, H261112-1, PO/052/26-27)
    return [...t.matchAll(/(?<![A-Za-z0-9\-/.])-?\d+(?:\.\d+)?(?![A-Za-z0-9\-/])/g)].map((m) => parseFloat(m[0]));
  };
  const asked = new Set(numsIn(question));
  const found = numsIn(answer);
  const candidates = found.filter((n) => Math.abs(n) >= 10 && !asked.has(n) && !(n >= 1900 && n <= 2100 && Number.isInteger(n)));
  const values = [];
  for (const e of evidence) {
    if (e.error) continue;
    for (const row of e.rows) {
      for (const v of row) {
        if (v === null || v === '') continue;
        const n = Number(v);
        if (Number.isFinite(n)) values.push(n);
        else if (typeof v === 'string') numsIn(v).forEach((x) => values.push(x)); // numbers inside text cells
      }
    }
  }
  if (!candidates.length) return { checked: 0, unverified: [], ok: true };
  const near = (a, b) => Math.abs(a - b) <= Math.max(0.051, Math.abs(b) * 0.006);
  const small = values.slice(0, 400);
  const derived = (n) => {
    for (const v of values) if (near(n, v) || near(n, v / 1000) || near(n, v / 100000) || near(n, v / 10000000) || near(Math.abs(n), Math.abs(v))) return true;
    for (let i = 0; i < small.length; i++) for (let j = 0; j < small.length; j++) {
      if (i === j) continue;
      const a = small[i]; const b = small[j];
      if (near(n, a - b) || near(Math.abs(n), Math.abs(a - b) / 1000) || near(n, a + b) || (b && (near(n, (a / b) * 100) || near(n, ((a - b) / b) * 100)))) return true;
    }
    return false;
  };
  const unverified = candidates.filter((n) => !derived(n));
  return { checked: candidates.length, unverified: [...new Set(unverified)].slice(0, 10), ok: unverified.length === 0 };
}

function compactResult(r) {
  const rows = r.rows.slice(0, 40);
  let text = JSON.stringify({ columns: r.columns, rows, rowCount: r.rowCount, truncated: r.truncated || r.rows.length > 40 });
  if (text.length > 5000) text = `${text.slice(0, 5000)}… (cut; aggregate further)`;
  return text;
}

/**
 * @param {object} user  authenticated principal
 * @param {string} question
 * @param {Array<{role:'user'|'assistant', content:string}>} history  previous turns (text only)
 */
async function ask(user, question, history = []) {
  const started = Date.now();
  const ctx = await knowledge.retrieve(question, user);
  const messages = [
    { role: 'system', content: systemPrompt(user, ctx) },
    ...history.slice(-8).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 4000) })),
    { role: 'user', content: question },
  ];
  const evidence = [];
  const sources = [];
  const usage = { prompt_tokens: 0, completion_tokens: 0 };
  const finish = (answer) => ({
    answer,
    verification: verifyNumbers(answer, evidence, question),
    evidence, sources,
    context: { views: ctx.views.map((v) => v.view), entities: ctx.entities },
    model: require('../../config/env').GROQ_MODEL,
    usage, ms: Date.now() - started,
  });

  for (let step = 0; step < MAX_STEPS; step++) {
    const last = step === MAX_STEPS - 1;
    if (last && evidence.length && !evidence.some((e) => !e.error)) {
      return finish('I could not get this data from the database — every query I tried failed. Please rephrase the question or ask about a specific period, item or customer.');
    }
    // Final step: hand the model only the gathered results (no tools) so it must answer.
    const finalMessages = last ? [
      messages[0],
      { role: 'user', content: `${question}\n\nQuery results gathered so far (the only data you may use):\n${evidence.map((e, i) => `#${i + 1} ${e.purpose || ''}\n${e.error ? `ERROR ${e.error}` : JSON.stringify({ columns: e.columns, rows: e.rows.slice(0, 40) })}`).join('\n') || '(none)'}\n\nWrite the final answer now using ONLY numbers that appear in these results. Ignore failed queries. If the results do not answer the question, say exactly what is missing and do not give any figures.` },
    ] : messages;
    // eslint-disable-next-line no-await-in-loop
    const { message, usage: u } = await chat({ messages: finalMessages, tools: last ? undefined : TOOLS });
    if (u) { usage.prompt_tokens += u.prompt_tokens || 0; usage.completion_tokens += u.completion_tokens || 0; }
    const calls = message.tool_calls || [];
    if (!calls.length) return finish((message.content || '').trim() || 'I could not produce an answer for that question.');
    messages.push({ role: 'assistant', content: message.content || '', tool_calls: calls });
    for (const call of calls) {
      let args = {};
      try { args = JSON.parse(call.function.arguments || '{}'); } catch { /* bad JSON from model */ }
      let content;
      try {
        if (call.function.name === 'run_sql') {
          // eslint-disable-next-line no-await-in-loop
          const r = await runSelect(args.sql, ctx.allowed);
          evidence.push({ purpose: args.purpose || null, sql: r.sql, columns: r.columns, rows: r.rows, rowCount: r.rowCount, truncated: r.truncated, views: r.views });
          content = compactResult(r);
        } else if (call.function.name === 'describe_views') {
          // eslint-disable-next-line no-await-in-loop
          const d = await knowledge.viewDetails(args.views || [], user);
          content = d.length ? d.join('\n') : 'No accessible views with those names.';
        } else if (call.function.name === 'search_docs') {
          // eslint-disable-next-line no-await-in-loop
          const d = await knowledge.searchDocs(args.query || question);
          d.forEach((x) => { if (!sources.some((s) => s.source === x.source && s.heading === x.heading)) sources.push({ source: x.source, heading: x.heading }); });
          content = d.length ? d.map((x) => `[${x.source} › ${x.heading}]\n${x.text}`).join('\n---\n') : 'No matching documentation.';
        } else {
          content = `Unknown tool ${call.function.name}`;
        }
      } catch (e) {
        if (call.function.name === 'run_sql') evidence.push({ purpose: args.purpose || null, sql: args.sql, error: e.message });
        content = `ERROR: ${e.message}`;
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content });
    }
  }
  return finish('I could not complete this question within the step limit. Try asking more specifically.');
}

module.exports = { ask, verifyNumbers };
