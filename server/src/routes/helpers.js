'use strict';
const multer = require('multer');
const { buildExport, send } = require('../services/exportService');
const { hasPermission } = require('../middleware/auth');
const { forbidden } = require('../utils/errors');
const { ctxOf } = require('../services/auditService');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024, files: 1 } });

/**
 * If ?export=xlsx|csv is present, stream the rows as a file and return true.
 * Export requires export.run in addition to the route's own view permission.
 */
async function exportIfRequested(req, res, rows, { name, columns, title } = {}) {
  const format = req.query.export;
  if (!format) return false;
  if (!hasPermission(req.user, 'export.run')) throw forbidden('Export requires export.run');
  const file = await buildExport({ rows, columns, format: format === 'csv' ? 'csv' : 'xlsx', sheetName: name, title: title || name });
  send(res, file, String(name || 'export').toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  return true;
}

/** For list endpoints that page: when exporting, fetch everything matching the filters. */
const exportQuery = (req) => (req.query.export ? { ...req.query, all: 'true' } : req.query);

module.exports = { upload, exportIfRequested, exportQuery, ctxOf };
