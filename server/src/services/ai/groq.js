'use strict';
/** Minimal Groq (OpenAI-compatible) chat client. The API key stays on the server. */
const env = require('../../config/env');
const { AppError } = require('../../utils/errors');

const URL = 'https://api.groq.com/openai/v1/chat/completions';

async function chat({ messages, tools, temperature = 0.1, maxTokens = 1500, json = false }) {
  if (!env.aiEnabled) throw new AppError(503, 'AI_DISABLED', 'AI assistant is not configured (GROQ_API_KEY missing in server/.env).');
  const body = {
    model: env.GROQ_MODEL,
    messages,
    temperature,
    max_completion_tokens: maxTokens,
    reasoning_effort: 'low',
  };
  if (tools?.length) { body.tools = tools; body.tool_choice = 'auto'; }
  if (json) body.response_format = { type: 'json_object' };

  // Free-tier Groq has a small tokens-per-minute budget: honour "try again in Xs" up to ~25 s total.
  let waited = 0;
  for (;;) {
    const r = await once(body);
    if (r.status !== 429) return r.result;
    const m = /try again in ([\d.]+)(ms|s)/i.exec(r.errMsg || '');
    const wait = m ? Math.ceil(parseFloat(m[1]) * (m[2] === 'ms' ? 1 : 1000)) + 400 : 4000;
    if (waited + wait > 25000) throw new AppError(429, 'AI_RATE_LIMIT', 'The AI service is busy (rate limit). Please try again in a minute.');
    waited += wait;
    await new Promise((ok) => setTimeout(ok, wait));
  }
}

async function once(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  let res;
  try {
    res = await fetch(URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new AppError(502, 'AI_UNREACHABLE', `AI service unreachable: ${e.name === 'AbortError' ? 'timeout' : e.message}`);
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 429) return { status: 429, errMsg: data?.error?.message };
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new AppError(502, 'AI_ERROR', `AI service error: ${msg}`);
  }
  return { status: res.status, result: { message: data.choices?.[0]?.message || {}, usage: data.usage } };
}

module.exports = { chat };
