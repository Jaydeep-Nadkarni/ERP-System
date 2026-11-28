'use strict';
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const env = require('./env');

fs.mkdirSync(env.logDir, { recursive: true });
const logFile = path.join(env.logDir, 'app.log');

const streams = [{ level: env.LOG_LEVEL, stream: pino.destination({ dest: logFile, sync: false, mkdir: true }) }];
if (env.NODE_ENV === 'production') {
  streams.push({ level: env.LOG_LEVEL, stream: process.stdout });
} else {
  let pretty;
  try {
    pretty = require('pino-pretty')({ colorize: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' });
  } catch {
    pretty = process.stdout;
  }
  streams.push({ level: env.LOG_LEVEL, stream: pretty });
}

const logger = pino(
  {
    level: env.LOG_LEVEL,
    base: { app: 'mangesh-erp-api' },
    redact: { paths: ['req.headers.authorization', 'password', '*.password', '*.passwordHash'], censor: '[redacted]' },
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  pino.multistream(streams),
);

logger.logFile = logFile;
module.exports = logger;
