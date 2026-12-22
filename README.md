# Mangesh Alloys — Manufacturing ERP

A centralised ERP for the foundry, replacing the `INV MASTER` Excel workbook: master data, stores &
inventory ledger, purchase & material price intelligence, customer POs with batch-wise dispatch,
production & heats, quality, HR, IT infrastructure, analytics (incl. SQPDCM), alerts, Excel
import/export and Power BI reporting views.

**Stack:** React 18 + Vite + Tailwind 4 (JavaScript/JSX) · Node.js + Express · PostgreSQL 16 (Docker) ·
Prisma · Socket.IO · Recharts · TanStack Query/Table.

> The database ships with **fictional demo data** (a banner says so). No record from the confidential
> workbook is included. Import the real workbook through *Administration → Excel import* when ready.

## One-click start / stop (Windows)

Double-click **`start.bat`** in the project folder. It:
1. starts Docker Desktop if it isn't running and waits for it,
2. starts the PostgreSQL container and waits until it accepts connections,
3. installs npm packages on the first run only,
4. applies any pending database migrations (never deletes data),
5. opens the API and the web app in their own windows (skipped if already running) and opens
   http://localhost:5173 once the API is healthy.

If `server/.env` is missing it creates one from `server/.env.example` and opens it so you can fill in the values.
**`stop.bat`** stops the API, the web app and the database container (data is kept in the Docker volume).
`start.bat` never seeds or resets data — first-time demo data still comes from `npm run setup` below.

## Quick start (Windows)

Prerequisites: **Node.js 20+** and **Docker Desktop** (running). No local PostgreSQL install is needed.

```powershell
Copy-Item server\.env.example server\.env; Copy-Item client\.env.example client\.env
```
Edit `server/.env` and replace every `CHANGE_ME` (use long random values; `DATABASE_URL` must contain the
same password as `POSTGRES_PASSWORD`).

```powershell
docker compose --env-file server/.env up -d db
```
```powershell
cd server; npm install; npm run setup; cd ..
```
```powershell
cd client; npm install; cd ..
```
Start the API and the web app in two terminals:
```powershell
npm --prefix server run dev
```
```powershell
npm --prefix client run dev
```
Open http://localhost:5173 and sign in as `admin` with the `SEED_DEMO_PASSWORD` from `server/.env`.
Other demo users (one per role): `management`, `prod.manager`, `prod.user`, `qa.manager`, `qa.user`,
`dispatch.manager`, `dispatch.user`, `purchase.manager`, `purchase.user`, `hr.manager`, `hr.user`,
`store.manager`, `store.user`, `it.admin` — same password. **Change passwords before real use.**

`npm run setup` = `prisma migrate deploy` (tables + reporting views) → `db:reporting` (Power BI
read-only roles) → `db:seed` (wipes and recreates demo data — never run it on a real database).

### Useful commands
| Command (in `server/`) | Purpose |
|---|---|
| `npm run db:migrate` | apply migrations |
| `npm run db:reporting` | (re)create Power BI roles & grants |
| `npm run db:seed` | reset to demo data (refuses when `NODE_ENV=production`) |
| `npm run prisma -- studio` | browse the database |

### Production-like stack (Docker)
```powershell
docker compose --env-file server/.env --profile full up -d --build
```
Runs Postgres, the API, Nginx (SPA + `/api` + `/socket.io` proxy) on `WEB_PORT` (default 8080) and the
scheduled `pg_dump` backup container (`./backups`, 7 daily / 4 weekly / 6 monthly kept).
For backups only: `docker compose --env-file server/.env --profile backup up -d`.

## Documentation
| Document | Contents |
|---|---|
| [docs/WORKBOOK_ANALYSIS.md](docs/WORKBOOK_ANALYSIS.md) | sheet/column inventory, formulas, broken references, relationships |
| [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md) | every calculation (BR-xx), settings, **open questions** |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | system design, security, real-time, jobs |
| [docs/DATABASE.md](docs/DATABASE.md) | schema, ledgers, views, backup & restore |
| [docs/EXCEL_IMPORT.md](docs/EXCEL_IMPORT.md) | importing the workbook sheet by sheet |
| [docs/POWER_BI.md](docs/POWER_BI.md) | connecting Power BI to the read-only views |
| [docs/HOSTING.md](docs/HOSTING.md) | hosting on a VPS (Docker, HTTPS, backups) or free on Render + Neon |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | day-to-day use per department |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | phases, verification status, known limitations |

## Verification performed
* API smoke test of 62 endpoints (all 200) and role checks (production / HR users blocked from pay,
  IT and management data; salary fields never sent without `hr.salary.view`).
* Workflow test (30 checks): PO of 1,000 dispatched 200 + 300 + 250 + 250 stays open until the last
  batch, close blocked while pending, batch reversal restores pending qty, short-close needs a reason,
  inward amount → rate/GST/total, ledger after consumption/reversal/verification, four-eyes approval,
  duplicate-name protection, alert de-duplication, audit trail, logout revocation.
* Excel import test on a synthetic workbook with the same sheet layouts (all 10 targets, duplicates,
  invalid rows, repeated po2 header, rollback). The real workbook was only *inspected* (read-only): all
  14 sheets parse in ~8 s.
* Browser check of every page (no runtime errors), inline grid editing and the dispatch auto-fill.
* Not yet verified: building the Docker images (`--profile full`) and the backup container.
