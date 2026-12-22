'use strict';
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const auth = require('../services/authService');
const bio = require('../services/biometricService');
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

router.post('/change-password', authenticate, validate(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(200), keepCredentialId: z.string().max(1000).optional() })), asyncHandler(async (req, res) => {
  await auth.changePassword(ctxOf(req), req.body, req.sessionId);
  res.json({ ok: true });
}));

// ───── fingerprint / face sign-in ─────
const metaOf = (req) => ({ ip: req.ip, userAgent: req.headers['user-agent'] });
const limitMsg = { error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts. Try again in 15 minutes.' } };
const bioLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true, message: limitMsg });
const enrolLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true, message: limitMsg });
const passkeyBody = z.object({ flowId: z.string().uuid(), response: z.object({ id: z.string().min(1).max(1500) }).passthrough() });

router.post('/login/passkey/options', bioLimiter, asyncHandler(async (req, res) => res.json(await bio.passkeyLoginOptions(req.headers.origin))));
router.post('/login/passkey', bioLimiter, validate(passkeyBody), asyncHandler(async (req, res) => res.json(await bio.passkeyLogin(req.body, req.headers.origin, metaOf(req)))));
router.post('/login/device', bioLimiter, validate(z.object({ credentialId: z.string().min(1).max(100), secret: z.string().min(1).max(100) })), asyncHandler(async (req, res) => res.json(await bio.deviceLogin(req.body, metaOf(req)))));

// Turning it on needs a fresh sign-in or the password again (a forgotten open session must not be enough).
const proof = z.object({ password: z.string().max(200).optional(), label: z.string().trim().max(80).optional() });
router.get('/credentials', authenticate, asyncHandler(async (req, res) => res.json(await bio.list(req.user.id))));
router.delete('/credentials/:id', authenticate, asyncHandler(async (req, res) => { await bio.remove(ctxOf(req), Number(req.params.id)); res.json({ ok: true }); }));
router.post('/credentials/passkey/options', authenticate, enrolLimiter, validate(proof), asyncHandler(async (req, res) => {
  await bio.assertRecentProof(req.user.id, req.sessionId, req.body.password);
  res.json(await bio.passkeyRegisterOptions(req.user, req.headers.origin));
}));
router.post('/credentials/passkey', authenticate, enrolLimiter, validate(passkeyBody), asyncHandler(async (req, res) => res.status(201).json(await bio.passkeyRegister(ctxOf(req), req.body, req.headers.origin, req.headers['user-agent']))));
router.post('/credentials/device', authenticate, enrolLimiter, validate(proof), asyncHandler(async (req, res) => {
  await bio.assertRecentProof(req.user.id, req.sessionId, req.body.password);
  res.status(201).json(await bio.deviceRegister(ctxOf(req), req.body.label));
}));

module.exports = router;
