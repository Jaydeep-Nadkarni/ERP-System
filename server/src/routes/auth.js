'use strict';
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const auth = require('../services/authService');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../utils/errors');
const { ctxOf } = require('./helpers');

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true, message: { error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many login attempts. Try again in 15 minutes.' } } });

router.post('/login', loginLimiter, validate(z.object({ username: z.string().min(1).max(50), password: z.string().min(1).max(200) })), asyncHandler(async (req, res) => {
  res.json(await auth.login(req.body, { ip: req.ip, userAgent: req.headers['user-agent'] }));
}));

router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await auth.logout(req.sessionId, ctxOf(req));
  res.json({ ok: true });
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => res.json(await auth.me(req.user.id))));

router.put('/preferences', authenticate, validate(z.object({}).passthrough()), asyncHandler(async (req, res) => res.json(await auth.savePreferences(req.user.id, req.body))));

router.post('/change-password', authenticate, validate(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(200) })), asyncHandler(async (req, res) => {
  await auth.changePassword(ctxOf(req), req.body, req.sessionId);
  res.json({ ok: true });
}));

module.exports = router;
