# Implementation Plan

Status legend: ✅ built and verified · 🟡 built, partly verified (see notes) · ⏳ planned

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Workbook analysis, business rules, architecture, DB design | ✅ |
| 2 | Docker/Postgres, Express API, Prisma, auth (JWT + sessions), RBAC, audit log, UI kit, layout | ✅ |
| 3 | Master data: materials, items (+core weights), customers, vendors, employees, UOM, defects, heats, departments, machines, locations | ✅ |
| 4 | Inventory ledger, inward, consumption, adjustments, transfers, verification, stock status, valuation, price history, purchase requests/orders | ✅ |
| 5 | Production plans/targets/entries, heats, FG ledger, quality inspections & rejections | ✅ |
| 6 | Customer POs (header+lines), multi-batch dispatch, pending qty, delay, partial/short closure | ✅ |
| 7 | HR (employees, salary structures, attendance) and IT (assets, services, licences, backups, maintenance, logs) | ✅ |
| 8 | Management, departmental and SQPDCM dashboards, alert engine, Socket.IO notifications | ✅ |
| 9 | Excel import (sheet pick, mapping, validation, duplicates, preview, commit, rollback), export, Power BI views | ✅ |
| 10 | Verification, security review, docs | 🟡 API, workflow, import and browser checks done (README → Verification); Docker images for the `full` profile and the backup container not yet built/tested |

## Phase details and acceptance criteria

### Phase 2 — Foundation
* `docker compose up -d db` starts Postgres with persistent volume; `npm run setup` migrates + seeds.
* Login/logout/change password; sessions revocable; 15 seeded roles; permission matrix editable.
* Every mutating service writes `audit_logs` in the same transaction.

### Phase 3 — Master data
* Generic resource API with search, filter, sort, pagination, soft delete, restore, export.
* Name normalisation (`name_key`) prevents duplicates like `"C04-1 "` vs `"c04-1"`.
* Item form shows computed box weight, total core weight, pouring weight.

### Phase 4 — Inventory & purchase
* Inward → ledger `+qty`, price history row, alert re-evaluation, socket event — one transaction.
* Consumption (per heat) → ledger `−qty`; negative stock raises an alert.
* Stock statement reproduces the Excel `RM STOCK New` sheet for any as-of date and opening date.
* Verification: book vs physical, variance, optional adjustment posting on approval.
* Price module: market-style chart, ranges 7D/30D/3M/6M/1Y/ALL, SMA(3)/SMA(5), vendor comparison.

### Phase 5 — Production & quality
* Production entry auto-fills from item / PO line; weight computed server-side.
* Inspection enforces accepted + rejected = inspected; rejection lines by defect; FG ledger updated.

### Phase 6 — PO & dispatch
* PO lines show ordered/produced/dispatched/pending/weights/status/delay computed from transactions.
* Dispatch entry: select PO line → everything else auto-filled; enter qty, date, vehicle only.
* Four batches against a 1,000-unit PO leave it `PARTIALLY_DISPATCHED` until the 4th; closure then
  requires an authorised user. Batch reversal restores pending quantities.

### Phase 7 — HR & IT
* Salary fields stripped for users without `hr.salary.view`.
* IT workspace only for `it.view`; DB size/connection stats read live from Postgres.

### Phase 8 — Analytics & alerts
* All KPIs from live data with date presets and previous-period comparison; drill-down tables; export.
* Alert dedupe (one open alert per key), auto-resolve, acknowledgement, notification inbox.

### Phase 9 — Excel & Power BI
* Import targets: materials, vendors, customers, items, employees, RM inward, RM used, opening stock
  (RM STOCK New), customer POs (po2), production plan (AMS).
* Preview never writes; commit is one transaction per batch; rollback reverses everything created by
  the batch (ledger reversals for transactions, deletes for untouched master rows).
* `reporting.*` views + `powerbi_ro` role.

## Known limitations / next steps
* Open business questions (BUSINESS_RULES §11) — especially whether RM INWARD *PRICE* is a rate or an amount and whether PO *PRODUCED* is gross or good — must be confirmed before importing the real workbook.
* No automated test suite in the repo yet (verification scripts were run ad hoc); add API integration tests next.
* Authentication token is kept in browser storage (session or, with “keep me signed in”, local storage); moving to an httpOnly cookie would further reduce XSS exposure.
* Email delivery channel is designed (notification channel interface) but not enabled.
* Machine capacity utilisation needs capacity data entered in Machine master.
* Labour cost per kg is an estimate until real attendance is captured.
* Items open questions in BUSINESS_RULES §11 must be confirmed before importing the full workbook.
