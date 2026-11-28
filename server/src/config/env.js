'use strict';
const path = require('path');
const fs = require('fs');
const { z } = require('zod');

// Load the shared root .env (one file for Docker Compose and the API). Values already present in the
// process environment (e.g. from Docker) take precedence.
const rootEnv = path.resolve(__dirname, '../../../.env');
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
env.corsOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);

module.exports = env;
