'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const pinoHttp = require('pino-http');
const env = require('./config/env');
const logger = require('./config/logger');
const { prisma } = require('./config/prisma');
const { authenticate } = require('./middleware/auth');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { jsonSerializer } = require('./utils/serialize');
const { hr, it } = require('./routes/hrIt');
const { alertRouter, notificationRouter } = require('./routes/alerts');

/** Installed version (commit), written by the release pipeline; "manual" when installed from a PC. */
function installedVersion() {
  try { return fs.readFileSync(path.resolve(__dirname, '../VERSION'), 'utf8').trim().slice(0, 7) || 'manual'; } catch { return 'manual'; }
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Nginx in production

  const web = webApp();
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'same-site' },
    // allow the small inline theme script of index.html (by hash) and blob: PDFs (salary slips)
    contentSecurityPolicy: { directives: { 'script-src': ["'self'", ...web.scriptHashes], 'img-src': ["'self'", 'data:', 'blob:'], 'frame-src': ["'self'", 'blob:'], 'object-src': ["'self'", 'blob:'] } },
  }));
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(compression());
  app.use(express.json({ limit: '5mb' }));
  app.use(pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url === '/api/health' },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    serializers: { req: (req) => ({ method: req.method, url: req.url }), res: (res) => ({ statusCode: res.statusCode }) },
  }));
  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }));
  app.use(jsonSerializer);

  const build = installedVersion();
  app.get('/api/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', db: 'up', time: new Date().toISOString(), environment: env.NODE_ENV, build });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  const v1 = express.Router();
  v1.use('/auth', require('./routes/auth'));
  v1.use(authenticate); // everything below requires a valid session
  v1.get('/meta', async (_req, res, next) => {
    try {
      const settings = require('./services/settingsService');
      const aiOn = (await settings.get('ai.enabled')) !== false;
      res.json({
        demoData: !!(await settings.get('system.demoData')), companyName: await settings.get('company.name'), version: require('../package.json').version,
        ai: { enabled: aiOn, askButton: aiOn && (await settings.get('ai.askButton')) !== false },
      });
    } catch (e) { next(e); }
  });
  v1.use('/resources', require('./routes/resources'));
  v1.use('/lookups', require('./routes/lookups'));
  v1.use('/inventory', require('./routes/inventory'));
  v1.use('/purchase', require('./routes/purchase'));
  v1.use('/customer-pos', require('./routes/customerPo'));
  v1.use('/dispatches', require('./routes/dispatch'));
  v1.use('/production', require('./routes/production'));
  v1.use('/hr', hr);
  v1.use('/it', it);
  v1.use('/analytics', require('./routes/analytics'));
  v1.use('/alerts', alertRouter);
  v1.use('/notifications', notificationRouter);
  v1.use('/imports', require('./routes/imports'));
  v1.use('/admin', require('./routes/admin'));
  v1.use('/ai', require('./routes/ai'));
  app.use('/api/v1', v1);

  app.use('/api', notFoundHandler);

  // Built web app (client/dist) — one address for browser + mobile app when hosted
  if (web.index) {
    app.use(express.static(web.dir, { index: false, maxAge: '7d', setHeaders: (res, p) => { if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get(/^\/(?!api\/|socket\.io\/).*/, (_req, res) => res.setHeader('Cache-Control', 'no-cache').type('html').send(web.index));
  }
  app.use(errorHandler);
  return app;
}

/** Reads client/dist/index.html once; returns it with the CSP hashes of its inline scripts. */
function webApp() {
  const dir = env.clientDist;
  const file = path.join(dir, 'index.html');
  if (!fs.existsSync(file)) return { dir, index: null, scriptHashes: [] };
  const index = fs.readFileSync(file, 'utf8');
  const scriptHashes = [...index.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
  logger.info({ dir }, 'serving web app');
  return { dir, index, scriptHashes };
}

module.exports = { createApp };
