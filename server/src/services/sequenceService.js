'use strict';
const { docNo } = require('../utils/normalize');

/**
 * Returns the next document number for a prefix within the given transaction client.
 * Uses INSERT … ON CONFLICT DO UPDATE so concurrent requests never get the same number.
 */
async function nextDocNo(tx, prefix, date = new Date()) {
  const year = new Date(date).getUTCFullYear();
  const key = `${prefix}-${year}`;
  const rows = await tx.$queryRaw`
    INSERT INTO document_sequences (key, value) VALUES (${key}, 1)
    ON CONFLICT (key) DO UPDATE SET value = document_sequences.value + 1
    RETURNING value`;
  return docNo(prefix, year, rows[0].value);
}

module.exports = { nextDocNo };
