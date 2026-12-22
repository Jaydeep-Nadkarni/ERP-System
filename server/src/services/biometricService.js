'use strict';
/**
 * Fingerprint / face sign-in.
 *  - Website: passkeys (WebAuthn). The browser keeps the private key, we store the public key.
 *  - Phone app: a random secret that the phone stores behind its fingerprint lock, we store its hash.
 * Biometric data itself never leaves the user's device.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } = require('@simplewebauthn/server');
const env = require('../config/env');
const { prisma } = require('../config/prisma');
const { audit } = require('./auditService');
const { startSession, userInclude } = require('./authService');
const { AppError, badRequest, unauthorized, notFound } = require('../utils/errors');

const FRESH_LOGIN_MS = 10 * 60 * 1000;
const FLOW_MS = 5 * 60 * 1000;
const MAX_CREDENTIALS = 20;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const REFUSED = 'Fingerprint sign-in is not active for this device. Please sign in with your password.';

// ───── one-time challenges (single API process, so memory is enough) ─────
const flows = new Map();
function openFlow(data) {
  const now = Date.now();
  for (const [k, v] of flows) if (v.expires < now) flows.delete(k);
  if (flows.size > 5000) flows.delete(flows.keys().next().value);
  const flowId = crypto.randomUUID();
  flows.set(flowId, { ...data, expires: now + FLOW_MS });
  return flowId;
}
function takeFlow(flowId, kind) {
  const f = flows.get(flowId);
  flows.delete(flowId);
  if (!f || f.kind !== kind || f.expires < Date.now()) throw badRequest('This took too long. Please try again.');
  return f;
}

/** Passkeys belong to the site address, so only the configured addresses are accepted. */
function siteOf(origin) {
  if (!origin || !env.corsOrigins.includes(origin)) throw badRequest('Fingerprint sign-in is not available at this address');
  return { origin, rpID: new URL(origin).hostname };
}

function browserLabel(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

const view = { id: true, type: true, credentialId: true, label: true, createdAt: true, lastUsedAt: true };
const list = (userId) => prisma.userCredential.findMany({ where: { userId }, select: view, orderBy: { createdAt: 'desc' } });

async function remove(ctx, id) {
  const c = await prisma.userCredential.findFirst({ where: { id, userId: ctx.user.id }, select: view });
  if (!c) throw notFound('Device');
  await prisma.userCredential.delete({ where: { id: c.id } });
  await audit(null, ctx, { action: 'BIOMETRIC_REMOVED', entity: 'user', entityId: ctx.user.id, module: 'auth', before: { type: c.type, label: c.label } });
}

/** Signed in within the last minutes, or the password given again. */
async function assertRecentProof(userId, sessionId, password) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user.mustChangePassword) throw badRequest('Set your new password first');
  if (password) {
    if (!(await bcrypt.compare(password, user.passwordHash))) throw badRequest('Password is incorrect');
    return;
  }
  const s = await prisma.userSession.findUnique({ where: { id: sessionId } });
  if (!s || Date.now() - s.createdAt.getTime() > FRESH_LOGIN_MS) throw new AppError(400, 'PASSWORD_REQUIRED', 'Enter your password to turn on fingerprint sign-in');
}

async function save(ctx, data) {
  if ((await prisma.userCredential.count({ where: { userId: ctx.user.id } })) >= MAX_CREDENTIALS) throw badRequest('Too many devices. Remove an old one in Settings first.');
  const c = await prisma.userCredential.create({ data: { userId: ctx.user.id, ...data }, select: view });
  await audit(null, ctx, { action: 'BIOMETRIC_ENABLED', entity: 'user', entityId: ctx.user.id, module: 'auth', after: { type: c.type, label: c.label } });
  return c;
}

/** Common end of every fingerprint sign-in: active user → normal session. */
async function finish(cred, meta, patch = {}) {
  const user = await prisma.user.findUnique({ where: { id: cred.userId }, include: userInclude });
  if (!user || user.status !== 'ACTIVE') return refuse(meta, cred.userId);
  await prisma.userCredential.update({ where: { id: cred.id }, data: { lastUsedAt: new Date(), ...patch } });
  return startSession(user, meta, cred.type === 'DEVICE' ? 'fingerprint (app)' : 'fingerprint (web)');
}
async function refuse(meta, userId) {
  await audit(null, { ip: meta.ip }, { action: 'LOGIN_FAILED', entity: 'user', entityId: userId, module: 'auth', after: { method: 'fingerprint' } });
  throw unauthorized(REFUSED);
}

// ───── website (passkeys) ─────
async function passkeyRegisterOptions(user, originHeader) {
  const { rpID } = siteOf(originHeader);
  const existing = await prisma.userCredential.findMany({ where: { userId: user.id, type: 'PASSKEY' } });
  const options = await generateRegistrationOptions({
    rpName: 'Mangesh Alloys ERP', rpID,
    userID: new TextEncoder().encode(`erp-user-${user.id}`), userName: user.username, userDisplayName: user.fullName,
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.credentialId, transports: c.transports })),
    // this computer / phone itself (Windows Hello, Touch ID …), always with fingerprint, face or PIN
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
  });
  return { flowId: openFlow({ kind: 'register', challenge: options.challenge, userId: user.id }), options };
}

async function passkeyRegister(ctx, { flowId, response }, originHeader, userAgent) {
  const { origin, rpID } = siteOf(originHeader);
  const flow = takeFlow(flowId, 'register');
  if (flow.userId !== ctx.user.id) throw badRequest('Please try again');
  let result;
  try {
    result = await verifyRegistrationResponse({ response, expectedChallenge: flow.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  } catch { throw badRequest('This device could not be verified. Please try again.'); }
  if (!result.verified) throw badRequest('This device could not be verified. Please try again.');
  const { credential } = result.registrationInfo;
  return save(ctx, { type: 'PASSKEY', credentialId: credential.id, publicKey: Buffer.from(credential.publicKey), counter: BigInt(credential.counter), transports: credential.transports || [], label: browserLabel(userAgent) });
}

async function passkeyLoginOptions(originHeader) {
  const { rpID } = siteOf(originHeader);
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
  return { flowId: openFlow({ kind: 'login', challenge: options.challenge }), options };
}

async function passkeyLogin({ flowId, response }, originHeader, meta) {
  const { origin, rpID } = siteOf(originHeader);
  const flow = takeFlow(flowId, 'login');
  const cred = await prisma.userCredential.findFirst({ where: { credentialId: response.id, type: 'PASSKEY' } });
  if (!cred) return refuse(meta);
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response, expectedChallenge: flow.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: cred.credentialId, publicKey: new Uint8Array(cred.publicKey), counter: Number(cred.counter), transports: cred.transports },
    });
  } catch { return refuse(meta, cred.userId); }
  if (!result.verified) return refuse(meta, cred.userId);
  return finish(cred, meta, { counter: BigInt(result.authenticationInfo.newCounter) });
}

// ───── phone app ─────
async function deviceRegister(ctx, label) {
  const secret = crypto.randomBytes(32).toString('base64url');
  const c = await save(ctx, { type: 'DEVICE', credentialId: crypto.randomUUID(), secretHash: sha256(secret), label: label || 'Phone app' });
  return { ...c, secret }; // shown once; only its hash is stored
}

async function deviceLogin({ credentialId, secret }, meta) {
  const cred = await prisma.userCredential.findFirst({ where: { credentialId, type: 'DEVICE' } });
  const ok = crypto.timingSafeEqual(Buffer.from(sha256(secret)), Buffer.from(cred?.secretHash || sha256(crypto.randomUUID())));
  if (!cred || !ok) return refuse(meta, cred?.userId);
  return finish(cred, meta);
}

module.exports = { list, remove, assertRecentProof, passkeyRegisterOptions, passkeyRegister, passkeyLoginOptions, passkeyLogin, deviceRegister, deviceLogin };
