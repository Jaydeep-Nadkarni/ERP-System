'use strict';
const ExcelJS = require('exceljs');
const { toPlain } = require('../utils/serialize');

const humanize = (k) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const SKIP = new Set(['passwordHash', 'nameKey', 'importBatchId', 'deletedAt', '_count']);

/** Derive export columns from rows: scalars + `<relation>.name` for included relations. */
function deriveColumns(rows) {
  const cols = [];
  const seen = new Set();
  for (const row of rows.slice(0, 50)) {
    for (const [k, v] of Object.entries(row)) {
      if (SKIP.has(k) || seen.has(k)) continue;
      if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) {
        const sub = ['name', 'code', 'heatNo', 'poNumber', 'assetTag'].find((s) => s in v);
        if (sub) { cols.push({ key: k, header: humanize(k), get: (r) => r[k]?.[sub] ?? '' }); seen.add(k); }
        continue;
      }
      if (Array.isArray(v)) continue;
      cols.push({ key: k, header: humanize(k), get: (r) => r[k] });
      seen.add(k);
    }
  }
  return cols;
}

const isDateOnly = (d) => d instanceof Date && d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;

/**
 * Build an export. columns: [{ header, get(row) | key, numFmt?, width? }]
 * Returns { buffer, contentType, extension }.
 */
async function buildExport({ rows, columns, format = 'xlsx', sheetName = 'Data', title }) {
  const plain = rows.map(toPlain);
  const cols = (columns && columns.length ? columns : deriveColumns(plain)).map((c) => ({ ...c, get: c.get || ((r) => r[c.key]) }));

  if (format === 'csv') {
    const esc = (v) => {
      if (v === null || v === undefined) return '';
      let s = v instanceof Date ? (isDateOnly(v) ? v.toISOString().slice(0, 10) : v.toISOString()) : String(v);
      if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [cols.map((c) => esc(c.header)).join(',')];
    for (const r of plain) lines.push(cols.map((c) => esc(c.get(r))).join(','));
    // BOM so Excel opens UTF-8 (₹, names) correctly
    return { buffer: Buffer.from('﻿' + lines.join('\r\n'), 'utf8'), contentType: 'text/csv; charset=utf-8', extension: 'csv' };
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mangesh Alloys ERP';
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  let headerRowIdx = 1;
  if (title) {
    ws.addRow([title]).font = { bold: true, size: 13 };
    ws.addRow([`Exported ${new Date().toLocaleString('en-IN')}`]).font = { italic: true, color: { argb: 'FF64748B' } };
    ws.addRow([]);
    headerRowIdx = 4;
  }
  const header = ws.addRow(cols.map((c) => c.header));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
  header.alignment = { vertical: 'middle' };
  for (const r of plain) {
    const values = cols.map((c) => {
      const v = c.get(r);
      if (v instanceof Date) return v;
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(v)) return new Date(v);
      return v ?? null;
    });
    ws.addRow(values);
  }
  cols.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    const sample = plain.slice(0, 200).map((r) => c.get(r));
    if (c.numFmt) col.numFmt = c.numFmt;
    else if (sample.some((v) => v instanceof Date || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)))) col.numFmt = 'dd-mmm-yyyy';
    else if (sample.some((v) => typeof v === 'number' && !Number.isInteger(v))) col.numFmt = '#,##0.000';
    else if (sample.some((v) => typeof v === 'number')) col.numFmt = '#,##0';
    const maxLen = Math.max(c.header.length, ...sample.map((v) => (v === null || v === undefined ? 0 : String(v instanceof Date ? '00-Mmm-0000' : v).length)));
    col.width = c.width || Math.min(50, Math.max(10, maxLen + 2));
  });
  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = { from: { row: headerRowIdx, column: 1 }, to: { row: headerRowIdx, column: Math.max(1, cols.length) } };
  const buffer = await wb.xlsx.writeBuffer();
  return { buffer: Buffer.from(buffer), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' };
}

function send(res, file, baseName) {
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${baseName}-${stamp}.${file.extension}"`);
  res.send(file.buffer);
}

module.exports = { buildExport, send, deriveColumns, humanize };
