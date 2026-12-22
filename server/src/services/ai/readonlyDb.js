'use strict';
/**
 * Read-only data access for the AI assistant.
 *
 * Defence in depth:
 *  1. Connects as `powerbi_ro`, a role that can only SELECT from the `reporting` schema
 *     (no public tables, no reporting_hr salary data, no write privileges).
 *  2. Every query runs in a READ ONLY transaction with a statement timeout and row cap.
 *  3. A static guard allows a single SELECT/WITH statement that references only the reporting
 *     views the signed-in user is permitted to see (per-user RBAC on top of the DB role).
 */
const { Pool, types } = require('pg');
const env = require('../../config/env');
const { AppError } = require('../../utils/errors');

let pool;
function getPool() {
  if (!env.AI_DATABASE_URL) throw new AppError(503, 'AI_DB_DISABLED', 'AI read-only database connection is not configured (POWERBI_PASSWORD / AI_DATABASE_URL).');
  if (!pool) {
    // Return numerics as JS numbers (not strings like "67.000", which models misread as 67 000).
    const parse = (v) => (v === null ? null : Number(v));
    const typeParsers = { getTypeParser: (oid, fmt) => ([1700, 20, 701, 700].includes(oid) ? parse : types.getTypeParser(oid, fmt)) };
    pool = new Pool({ connectionString: env.AI_DATABASE_URL, max: 4, idleTimeoutMillis: 30000, types: typeParsers });
  }
  return pool;
}

const MAX_ROWS = 200;
const BLOCKED = /\b(insert|update|delete|merge|drop|alter|create|grant|revoke|truncate|copy|call|do|execute|prepare|listen|notify|vacuum|analyze|refresh|set|reset|lock|comment|security|pg_\w+|information_schema|query_to_xml\w*|table_to_xml\w*|cursor_to_xml\w*|xpath|dblink\w*|lo_\w+|current_setting|set_config|reporting_hr|public)\b/i;

/** Strip comments and string literals so the guard only inspects SQL structure. */
function structural(sql) {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/\$(\w*)\$[\s\S]*?\$\1\$/g, "''");
}

/**
 * Validate SQL. Returns the list of reporting views referenced.
 * @param {string} sql
 * @param {Set<string>} allowedViews view names (without schema) this user may query
 */
function guardSql(sql, allowedViews) {
  if (typeof sql !== 'string' || !sql.trim()) throw new AppError(400, 'SQL_EMPTY', 'Empty query');
  if (sql.length > 6000) throw new AppError(400, 'SQL_TOO_LONG', 'Query too long');
  const s = structural(sql).trim().replace(/;\s*$/, '');
  if (s.includes(';')) throw new AppError(400, 'SQL_MULTI', 'Only one statement is allowed');
  if (!/^\s*(select|with)\b/i.test(s)) throw new AppError(400, 'SQL_NOT_SELECT', 'Only SELECT queries are allowed');
  const bad = s.match(BLOCKED);
  if (bad) throw new AppError(400, 'SQL_BLOCKED', `Keyword not allowed in AI queries: ${bad[0]}`);
  if (/"/.test(s)) throw new AppError(400, 'SQL_QUOTED_IDENT', 'Quoted identifiers are not allowed');

  // CTE names are local and allowed
  const ctes = new Set([...s.matchAll(/(?:\bwith\b|,)\s*(?:recursive\s+)?([a-z_][a-z0-9_]*)\s+as\s*\(/gi)].map((m) => m[1].toLowerCase()));
  const used = new Set();
  // remove FROM keywords that are not relations: EXTRACT(x FROM d), SUBSTRING(a FROM 1), IS DISTINCT FROM
  let scan = s;
  for (let i = 0; i < 3; i++) scan = scan.replace(/\b(extract|substring|trim|overlay|position)\s*\([^()]*\)/gi, '0');
  scan = scan.replace(/\bdistinct\s+from\b/gi, '<>');
  // every relation after FROM / JOIN (also comma-separated FROM lists)
  for (const m of scan.matchAll(/\b(from|join)\s+([a-z_][a-z0-9_.]*(?:\s*(?:as\s+)?[a-z_][a-z0-9_]*)?(?:\s*,\s*[a-z_][a-z0-9_.]*(?:\s*(?:as\s+)?[a-z_][a-z0-9_]*)?)*)/gi)) {
    for (const part of m[2].split(',')) {
      const name = part.trim().split(/\s+/)[0].toLowerCase();
      if (!name || name === 'lateral' || name === 'unnest' || name === 'generate_series') continue;
      const [schema, view] = name.includes('.') ? name.split('.') : [null, name];
      if (schema && schema !== 'reporting') throw new AppError(403, 'SQL_SCHEMA', `Only the reporting schema can be queried (got ${schema})`);
      if (!schema && ctes.has(view)) continue;
      if (!allowedViews.has(view)) throw new AppError(403, 'SQL_VIEW_FORBIDDEN', `You do not have access to reporting.${view}`);
      used.add(view);
    }
  }
  // execute the original text (string literals intact); the stripped form was only for checking
  return { sql: sql.trim().replace(/;\s*$/, ''), views: [...used] };
}

async function runSelect(sql, allowedViews) {
  const g = guardSql(sql, allowedViews);
  const client = await getPool().connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '8s'");
    await client.query('SET LOCAL search_path = reporting');
    const r = await client.query({ text: `SELECT * FROM (\n${g.sql}\n) AS ai_q LIMIT ${MAX_ROWS + 1}`, rowMode: 'array' });
    await client.query('ROLLBACK');
    const columns = r.fields.map((f) => f.name);
    const truncated = r.rows.length > MAX_ROWS;
    const rows = r.rows.slice(0, MAX_ROWS).map((row) => row.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v)));
    return { sql: g.sql, views: g.views, columns, rows, rowCount: rows.length, truncated };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof AppError) throw e;
    throw new AppError(400, 'SQL_ERROR', `Database error: ${e.message}`);
  } finally {
    client.release();
  }
}

/** Internal lookups (fixed SQL written by us, still via the read-only role). */
async function internalQuery(text, params = []) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '5s'");
    const r = await client.query(text, params);
    await client.query('ROLLBACK');
    return r.rows;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

module.exports = { runSelect, guardSql, internalQuery, MAX_ROWS };
