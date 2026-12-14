# Architecture

## 1. System overview

```
 Browser (React + Vite SPA)
   │  REST /api/v1/*  (JWT bearer)          Socket.IO /socket.io (JWT handshake)
   ▼                                          ▼
 Nginx (prod)  ──────────────►  Node.js / Express API  ◄──── node-cron jobs (alerts, snapshots,
                                  │ Prisma ORM                 materialized-view refresh, backups)
                                  ▼
                           PostgreSQL 16 (Docker)
                             ├─ schema public        → ERP tables (owned by app user)
                             ├─ schema reporting     → read-only views for Power BI (role powerbi_ro)
                             └─ schema reporting_hr  → salary views (role powerbi_hr_ro only)
```

* **Backend is the single source of truth** for every calculation (see BUSINESS_RULES.md). The
  frontend renders values the API returns and only performs *input* validation (Zod) for UX.
* **Ledger-first design**: stock, finished goods and PO progress are computed from immutable
  transaction rows (inventory transactions, production entries, dispatch lines). Nothing derived is
  stored as an editable column; corrections are reversals or audited adjustments.
* **No AI/LLM dependencies.** All automation is deterministic look-ups and rule evaluation.

## 2. Backend (`server/`)

```
server/src
├── app.js                 Express app (helmet, cors, rate-limit, pino-http, routes, errors)
├── server.js              HTTP + Socket.IO bootstrap, job scheduler start, graceful shutdown
├── config/                env (Zod-validated), logger (pino), prisma client, permissions catalog
├── middleware/            authenticate, requirePermission, validate, errorHandler, upload
├── routes/                one router per module (/api/v1); handlers are thin (validate → service → respond),
│                          so a separate controllers/ layer was not needed
├── services/              business logic (inventory, purchase, customerPo, dispatch, production,
│                          quality, hr, it, alerts, notifications, analytics, import, export, audit)
├── services/resourceService.js + config/resources.js  generic CRUD (the repository layer)
├── validators/            shared Zod field types (route schemas are declared next to each route)
├── jobs/                  scheduled tasks (alert scan, snapshots, MV refresh, backup monitor)
├── sockets/               Socket.IO auth + rooms (user:<id>, dept:<code>, perm:<key>)
└── utils/                 decimal helpers, dates/FY, pagination, errors, normalise names
```

### Request pipeline
`rateLimit → helmet → cors → json → pino-http → authenticate (JWT + session check) →
requirePermission('<module>.<action>') → validate(zod) → controller → service (Prisma $transaction) →
audit log (same transaction) → response`. Errors map to a uniform envelope
`{ error: { code, message, details } }`.

### Authentication & authorization
* Passwords hashed with **bcrypt** (cost 12). Login returns a short-lived **access JWT** (default
  12 h) that embeds a `sessionId`; sessions live in `user_sessions` and are revoked on logout or
  password change, so a stolen token stops working immediately.
* **Permission-based RBAC**: permissions are strings (`inventory.inward.create`, `hr.salary.view`, …)
  from a catalog in `config/permissions.js`. Roles own permission sets (editable in Administration).
  Every route declares the permission it needs; the frontend uses the same list only to hide UI.
* **Field-level protection**: HR salary fields and IT infrastructure data are stripped server-side
  unless the caller holds `hr.salary.view` / `it.view`.
* Login attempts are rate-limited separately (10 / 15 min / IP).

### Transactions and integrity
All multi-row writes (e.g. a dispatch batch = header + lines + FG ledger + audit + alert re-evaluation)
run inside `prisma.$transaction`. Reversals create mirror rows and link them (`reversal_of_id`).
Historical rows (inventory transactions, dispatch batches, production entries) cannot be deleted
through the API.

### Real-time
Socket.IO authenticates with the same JWT. After a write, services emit domain events
(`inventory.changed`, `po.changed`, `alert.created`, `notification.new`); clients invalidate the
matching TanStack Query keys, so dashboards refresh without polling.

### Jobs (node-cron)
| Job | Default schedule | Purpose |
|-----|------------------|---------|
| alert-scan | every 15 min | time-based alerts (overdue / due-soon POs, delayed inward, slow-moving, backups) |
| stock-snapshot | 23:55 daily | writes `stock_snapshots` (book qty + value per material) |
| refresh-mv | every 30 min | `REFRESH MATERIALIZED VIEW CONCURRENTLY reporting.mv_monthly_summary` |
| infra-check | every 5 min | pings registered application services, records uptime, disk-space check |

## 3. Frontend (`client/`)

```
client/src
├── main.jsx / App.jsx      providers (QueryClient, Auth, Theme, Socket, Router, Toaster)
├── routes/                 route table + <ProtectedRoute permission="…">
├── layouts/                AppLayout (sidebar, topbar, breadcrumbs, notification panel)
├── components/
│   ├── ui/                 Button, Input, Select, SearchSelect (async combobox), DatePicker, Modal,
│   │                       ConfirmDialog, Badge, StatCard, Tabs, Skeleton, EmptyState, ErrorState
│   ├── data/               DataGrid (TanStack Table: sort/filter/paginate/column visibility, inline
│   │                       editing, keyboard navigation, paste, dirty/invalid indicators)
│   ├── charts/             TrendChart, BarBreakdown, DonutChart, PriceChart (market style)
│   └── forms/              FormField, AutoFillPanel
├── pages/<module>/         dashboard, production, quality, dispatch, purchase, hr, store, it,
│                           inventory, masterData, purchaseOrders, analytics, reports, administration
├── services/               api client (axios + interceptors), per-module API functions
├── hooks/                  useAuth, usePermission, useResource, useDateRange, useSocketEvents
├── context/                AuthContext, ThemeContext, SocketContext
└── utils/                  formatters (Indian number format, kg, ₹), date presets
```

* **Generic resource pages** (master data, many department lists) are driven by a column/field config
  and the generic `/api/v1/resources/:resource` CRUD endpoints, so behaviour (search, filters, export,
  inline edit, audit) is identical everywhere.
* **Auto-fill** uses lookup endpoints (`/lookups/items/:id`, `/lookups/po-lines/:id`,
  `/lookups/materials/:id`, `/lookups/vendors/:id`) that return master + computed context (pending
  qty, FG stock, book stock, last price). Auto-filled fields are rendered read-only with a
  "from master" marker; only fields the business may override are editable.

## 4. Database design

Normalised PostgreSQL schema (Prisma). Main groups (full list in `server/prisma/schema.prisma`,
reference in DATABASE.md):

| Group | Tables |
|-------|--------|
| Security | users, roles, permissions, role_permissions, user_sessions, audit_logs, system_settings |
| Masters | departments, units_of_measure, customers, vendors, materials, items, item_core_weights, defects, heats, machines, stock_locations |
| Inventory | inventory_transactions (ledger), material_inwards, material_consumptions, stock_adjustments, stock_transfers, stock_verifications(+lines), stock_snapshots, material_price_history |
| Purchase | purchase_requests(+lines), purchase_orders(+lines) |
| Customer orders | customer_pos, customer_po_lines, po_qty_adjustments |
| Production | production_plans(+lines), production_targets, production_entries, fg_transactions |
| Quality | quality_inspections, rejection_records |
| Dispatch | dispatches (batch header), dispatch_lines, dispatch_documents |
| HR | employees, salary_structures, attendance |
| SQPDCM | safety_incidents, management_kpis |
| IT | it_assets, app_services, uptime_checks, software_licenses, backup_records, maintenance_records |
| Alerts | alerts, notifications, notification_preferences |
| Import | import_batches, import_errors, import_batch_records |

Conventions: `snake_case` tables/columns, `id` integer identity PKs, `created_at/updated_at`,
`created_by_id`, soft delete (`deleted_at`) for master data only, `name_key` (normalised name) unique
indexes for masters, `DECIMAL` for every quantity/weight/money column, FK indexes on every relation,
composite indexes on `(material_id, txn_date)`, `(po_line_id)`, `(item_id, entry_date)`.
A partial unique index guarantees **one open alert per dedupe key**.

## 5. Power BI
Power BI connects **directly to PostgreSQL** with the read-only role `powerbi_ro`, which can only
`SELECT` from views in schema `reporting` (no access to `public`). Salary views live in
`reporting_hr`, granted only to `powerbi_hr_ro`. See POWER_BI.md.

## 6. Deployment
* `docker-compose.yml` runs `db` (postgres:16-alpine, named volume, init scripts creating reporting
  schemas/roles) and `backup` (scheduled `pg_dump`, 7 daily + 4 weekly retained) for local use; the
  `api` and `web` (Nginx serving the built SPA and proxying `/api` + `/socket.io`) services are in the
  `full` profile for production-like runs.
* All secrets come from `server/.env` (see `.env.example`); nothing is hard-coded.
* Logs: structured JSON (pino) to stdout and `server/logs/app.log`.

## 7. Key decisions (ADR summary)
1. **Customer PO = header + lines** — workbook evidence (multi-line POs). PO number unique per customer.
2. **Ledger-based inventory and FG stock** — reproduces Excel's `opening + inward − used` while
   allowing audit, reversal and as-of-date reporting.
3. **Snapshots on PO lines** of item unit weight etc. — historical POs stay correct.
4. **Single role per user, configurable role→permission matrix** — simple for a plant, flexible enough.
5. **JavaScript only** (no TypeScript) per requirement; runtime safety via Zod on both API and forms.
6. **SheetJS (official CDN build) for reading .xlsx/.xls, ExcelJS for formatted .xlsx export.**
