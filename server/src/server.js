'use strict';
const http = require('http');
const env = require('./config/env');
const logger = require('./config/logger');
const { prisma } = require('./config/prisma');
const { createApp } = require('./app');
const sockets = require('./sockets');
const scheduler = require('./jobs/scheduler');

async function main() {
  await prisma.$connect();
  const app = createApp();
  const server = http.createServer(app);
  sockets.attach(server);
  server.listen(env.PORT, () => logger.info(`Mangesh Alloys ERP API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`));
  scheduler.start();

  const shutdown = async (signal) => {
    logger.info({ signal }, 'shutting down');
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandled rejection'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
