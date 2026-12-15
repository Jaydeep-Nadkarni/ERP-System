'use strict';
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const env = require('../config/env');
const { asyncHandler, badRequest } = require('../utils/errors');
const { requireAnyPermission, hasPermission } = require('../middleware/auth');
const { audit, ctxOf } = require('../services/auditService');
const assistant = require('../services/ai/assistant');
const { insights, SECTIONS } = require('../services/ai/insights');
const { allowedViews } = require('../services/ai/knowledge');
const logger = require('../config/logger');

const perUser = rateLimit({
  windowMs: 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => `ai:${req.user?.id}`,
  message: { error: { code: 'AI_RATE_LIMIT', message: 'Too many AI requests — please wait a minute.' } },
});

const settings = require('../services/settingsService');

router.get('/status', asyncHandler(async (req, res) => {
  const switchedOn = (await settings.get('ai.enabled')) !== false;
  res.json({
    enabled: switchedOn && env.aiEnabled && !!env.AI_DATABASE_URL, switchedOff: !switchedOn,
    model: env.aiEnabled ? env.GROQ_MODEL : null,
    sections: Object.entries(SECTIONS).filter(([, s]) => s.perms.some((p) => hasPermission(req.user, p))).map(([k]) => k),
  });
}));

// Administration → Settings → ai.enabled switches the whole assistant off for every user
router.use(asyncHandler(async (req, res, next) => {
  if ((await settings.get('ai.enabled')) === false) {
    return res.status(403).json({ error: { code: 'AI_DISABLED', message: 'The AI assistant has been switched off by the administrator.' } });
  }
  return next();
}));

const SUGGEST = [
  { perm: ['production.view', 'analytics.view'], q: 'How much did we produce this month vs last month (kg)?' },
  { perm: ['production.view', 'analytics.view'], q: 'Top 5 items by production weight in the last 30 days' },
  { perm: ['dispatch.view', 'po.view', 'analytics.view'], q: 'Which customer POs are overdue and how much is pending?' },
  { perm: ['dispatch.view', 'analytics.view'], q: 'What was our on-time delivery % by customer this month?' },
  { perm: ['quality.view', 'analytics.view'], q: 'What are the top defects by rejected quantity this month?' },
  { perm: ['inventory.view', 'analytics.view'], q: 'Which materials are below minimum stock right now?' },
  { perm: ['prices.view', 'purchase.view', 'analytics.view'], q: 'How has the pig iron rate changed over the last 6 months?' },
  { perm: ['purchase.view', 'analytics.view'], q: 'Top vendors by purchase value this financial year' },
  { perm: ['hr.view'], q: 'Active employee headcount by department' },
  { perm: null, q: 'How are partial dispatches against a PO handled?' },
];
router.get('/suggestions', (req, res) => {
  res.json(SUGGEST.filter((s) => !s.perm || s.perm.some((p) => hasPermission(req.user, p))).map((s) => s.q).slice(0, 6));
});

const chatSchema = z.object({
  question: z.string().trim().min(2).max(1000),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) })).max(20).optional(),
});

router.post('/chat', perUser, asyncHandler(async (req, res) => {
  const p = chatSchema.safeParse(req.body);
  if (!p.success) throw badRequest('question is required (2–1000 characters)');
  if (!allowedViews(req.user).size) throw badRequest('Your role has no data the assistant can read.');
  const result = await assistant.ask(req.user, p.data.question, p.data.history || []);
  audit(null, ctxOf(req), {
    action: 'AI_QUERY', entity: 'ai_chat', module: 'ai',
    after: { question: p.data.question, queries: result.evidence.map((e) => e.sql), ms: result.ms, tokens: result.usage },
  }).catch((e) => logger.warn({ err: e }, 'AI audit write failed'));
  res.json(result);
}));

router.get('/insights/:section', perUser, (req, res, next) => {
  const s = SECTIONS[req.params.section];
  if (!s) return next(badRequest('Unknown analytics section'));
  return requireAnyPermission(...s.perms)(req, res, next);
}, asyncHandler(async (req, res) => {
  const result = await insights(req.params.section, { ...req.query, refresh: req.query.refresh === 'true' }, req.user);
  res.json(result);
}));

module.exports = router;
