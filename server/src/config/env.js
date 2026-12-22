'use strict';
const path = require('path');
const fs = require('fs');
const { z } = require('zod');

// Load server/.env (also used by Docker Compose via --env-file server/.env). Values already in the
// process environment (e.g. from Docker) take precedence.
const rootEnv = path.resolve(__dirname, '../../.env'); // server/.env
if (fs.existsSync(rootEnv)) require('dotenv').config({ path: rootEnv });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  UPLOAD_DIR: z.string().default('./uploads'),
  BACKUP_DIR: z.string().default('../backups'),
  DISABLE_JOBS: z.string().optional(),
  // Hosting (Render + Neon): serve the built web app from this server; backups handled by the DB provider
  CLIENT_DIST: z.string().default('../client/dist'),
  MANAGED_BACKUPS: z.string().optional(), // e.g. "neon" — the provider's point-in-time restore replaces local dumps
  // AI assistant (optional). The assistant reads data through the read-only powerbi_ro role.
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('openai/gpt-oss-20b'),
  POWERBI_PASSWORD: z.string().optional(),
  AI_DATABASE_URL: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:\n' +
    parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n') +
    '\nCopy .env.example to .env in the project root and fill in the values.');
  process.exit(1);
}

const env = parsed.data;
if (env.NODE_ENV === 'production' && /CHANGE_ME/i.test(env.JWT_SECRET)) {
  // eslint-disable-next-line no-console
  console.error('Refusing to start in production with a placeholder JWT_SECRET.');
  process.exit(1);
}

const serverRoot = path.resolve(__dirname, '../..');
env.uploadDir = path.resolve(serverRoot, env.UPLOAD_DIR);
env.backupDir = path.resolve(serverRoot, env.BACKUP_DIR);
env.logDir = path.resolve(serverRoot, 'logs');
env.clientDist = path.resolve(serverRoot, env.CLIENT_DIST);
env.corsOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);

env.aiEnabled = !!(env.GROQ_API_KEY && env.GROQ_API_KEY.trim());
// Read-only connection for AI queries: same server/database as DATABASE_URL, but as powerbi_ro.
if (!env.AI_DATABASE_URL && env.POWERBI_PASSWORD) {
  try {
    const u = new URL(env.DATABASE_URL);
    u.username = 'powerbi_ro';
    u.password = env.POWERBI_PASSWORD;
    u.search = '';
    env.AI_DATABASE_URL = u.toString();
  } catch { /* leave unset */ }
}

module.exports = env;
