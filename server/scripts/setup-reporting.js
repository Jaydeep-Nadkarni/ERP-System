'use strict';
/**
 * Creates / updates the read-only Power BI roles and their grants (docs/POWER_BI.md).
 * Idempotent — safe to run after every migration. Passwords come from .env:
 *   POWERBI_PASSWORD     → role powerbi_ro     (schema reporting)
 *   POWERBI_HR_PASSWORD  → role powerbi_hr_ro  (schemas reporting + reporting_hr)
 */
const env = require('../src/config/env');
const { prisma } = require('../src/config/prisma');

const quoteLiteral = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function ensureRole(name, password) {
  if (!password || /CHANGE_ME/.test(password)) {
    console.warn(`  ! ${name}: password not configured in .env — role not created/updated`);
    return false;
  }
  const exists = await prisma.$queryRawUnsafe(`SELECT 1 FROM pg_roles WHERE rolname = $1`, name);
  const verb = exists.length ? 'ALTER' : 'CREATE';
  await prisma.$executeRawUnsafe(`${verb} ROLE ${name} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD ${quoteLiteral(password)}`);
  await prisma.$executeRawUnsafe(`ALTER ROLE ${name} SET default_transaction_read_only = on`);
  await prisma.$executeRawUnsafe(`ALTER ROLE ${name} SET statement_timeout = '120s'`);
  console.log(`  ✓ role ${name} ${exists.length ? 'updated' : 'created'}`);
  return true;
}

async function main() {
  const db = (await prisma.$queryRawUnsafe('SELECT current_database() AS db'))[0].db;
  const owner = (await prisma.$queryRawUnsafe('SELECT current_user AS u'))[0].u;
  console.log(`Configuring reporting roles on database "${db}" (owner ${owner})`);

  // Dates are compared as UTC midnights (migration session_timezone_utc). A restored / hosted copy of the
  // database does not carry database-level settings, so set it again here (idempotent).
  await prisma.$executeRawUnsafe(`ALTER DATABASE "${db}" SET timezone TO 'UTC'`).catch((e) => console.warn('  ! could not set database timezone:', e.message));
  await prisma.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS reporting');
  await prisma.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS reporting_hr');
  // Nobody but the owner may create objects in public.
  await prisma.$executeRawUnsafe('REVOKE CREATE ON SCHEMA public FROM PUBLIC');

  const roles = [
    { name: 'powerbi_ro', password: process.env.POWERBI_PASSWORD, schemas: ['reporting'] },
    { name: 'powerbi_hr_ro', password: process.env.POWERBI_HR_PASSWORD, schemas: ['reporting', 'reporting_hr'] },
  ];
  for (const r of roles) {
    if (!(await ensureRole(r.name, r.password))) continue;
    await prisma.$executeRawUnsafe(`GRANT CONNECT ON DATABASE "${db}" TO ${r.name}`);
    await prisma.$executeRawUnsafe(`REVOKE ALL ON SCHEMA public FROM ${r.name}`);
    await prisma.$executeRawUnsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${r.name}`);
    for (const s of r.schemas) {
      await prisma.$executeRawUnsafe(`GRANT USAGE ON SCHEMA ${s} TO ${r.name}`);
      await prisma.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA ${s} TO ${r.name}`);
      await prisma.$executeRawUnsafe(`ALTER DEFAULT PRIVILEGES FOR ROLE "${owner}" IN SCHEMA ${s} GRANT SELECT ON TABLES TO ${r.name}`);
    }
    if (!r.schemas.includes('reporting_hr')) {
      await prisma.$executeRawUnsafe(`REVOKE ALL ON SCHEMA reporting_hr FROM ${r.name}`);
    }
  }
  await prisma.$executeRawUnsafe('REFRESH MATERIALIZED VIEW reporting.mv_monthly_summary').catch(() => {});
  console.log('Reporting setup complete.');
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
