# Database

PostgreSQL 16 in Docker (`docker compose up -d db`, volume `pgdata`). Schema source of truth:
`server/prisma/schema.prisma`; migrations in `server/prisma/migrations/`; calculation & reporting
views in `database/reporting-views.sql` (applied by migration `20261128000100_reporting_views`).

## Principles
* **Normalised** tables with FK constraints and indexes on every FK / date filter.
* **DECIMAL everywhere** quantities, weights and money are stored: qty/weight `DECIMAL(14,3)`, money
  `DECIMAL(16,2)`, rates `DECIMAL(14,4)`. The API computes with `Prisma.Decimal`.
* **Ledgers are immutable**: `inventory_transactions` (raw material) and `fg_transactions` (finished
  goods). Corrections are new rows (`REVERSAL`, `ADJUSTMENT`) linked to the original (`reversal_of_id`).
* **Derived values are not stored**: PO produced / dispatched / pending / status / delay come from
  `public.v_po_line_progress`; stock and status from the ledger (`public.v_material_stock`,
  `inventoryService.stockList`).
* **Master data uses soft delete** (`deleted_at`) and a normalised `name_key` (upper-case, single
  spaces) with a unique index to stop duplicates such as `"C04-1 "` vs `"c04-1"`.
* **Audit**: `audit_logs` (user, action, entity, before/after diff, reason, IP, time) written in the same
  transaction as the change.
* One open alert per dedupe key: partial unique index `alerts_open_dedupe_key`.

## Entity groups
| Group | Tables |
|---|---|
| Security | `users`, `roles`, `permissions`, `role_permissions`, `user_sessions`, `audit_logs`, `system_settings`, `document_sequences` |
| Masters | `departments`, `units_of_measure`, `customers`, `vendors`, `materials`, `items`, `item_core_weights`, `defects`, `heats`, `machines`, `stock_locations` |
| Inventory | `inventory_transactions`, `material_inwards`, `material_consumptions`, `stock_adjustments`, `stock_transfers`, `stock_verifications`, `stock_verification_lines`, `stock_snapshots`, `material_price_history` |
| Purchase | `purchase_requests`, `purchase_request_lines`, `purchase_orders`, `purchase_order_lines` |
| Customer orders | `customer_pos` (header), `customer_po_lines`, `po_qty_adjustments` |
| Production | `production_plans`, `production_plan_lines`, `production_targets`, `production_entries`, `fg_transactions` |
| Quality | `quality_inspections`, `rejection_records` |
| Dispatch | `dispatches` (batch), `dispatch_lines`, `dispatch_documents` |
| HR | `employees`, `salary_structures`, `attendance` |
| SQPDCM | `safety_incidents`, `management_kpis` |
| IT | `it_assets`, `app_services`, `uptime_checks`, `software_licenses`, `backup_records`, `maintenance_records` |
| Alerts | `alerts`, `notifications`, `notification_preferences` |
| Import | `import_batches`, `import_errors`, `import_batch_records` |

## Key relationships
```
customers 1─* items 1─* item_core_weights
customers 1─* customer_pos 1─* customer_po_lines *─1 items
customer_po_lines 1─* production_entries 1─* quality_inspections 1─* rejection_records *─1 defects
customer_po_lines 1─* dispatch_lines *─1 dispatches *─1 customers
heats 1─* material_consumptions / production_entries / quality_inspections
materials 1─* inventory_transactions (ledger) ; material_inwards ─ inventory_transactions (ref)
vendors 1─* material_inwards 1─* material_price_history
purchase_orders 1─* purchase_order_lines 1─* material_inwards
items 1─* fg_transactions (finished-goods ledger)
employees 1─* salary_structures ; employees 1─* attendance
```

## Calculation views (schema `public`)
* `v_po_line_progress` — ordered, produced (GOOD/GROSS per setting), dispatched, pending
  customer/production qty & weight, over-production, status, delay & overdue days (BR-43…BR-51).
* `v_material_stock` — book stock, inward, consumption, min/moderate/status, weighted-average and
  latest rate, value.

## Reporting views
See [POWER_BI.md](POWER_BI.md). Schemas `reporting` and `reporting_hr`, materialized view
`reporting.mv_monthly_summary` (refreshed every 30 min by the API).

## Backup & restore
* Scheduled: `docker compose --profile backup up -d` → `./backups/{daily,weekly,monthly}` (`pg_dump`
  custom format, gzip). The IT workspace scans this folder and raises an alert if no successful backup
  is newer than `infra.backupMaxAgeHours` (default 26 h).
* Manual backup:
  ```powershell
  docker exec mangesh-erp-db pg_dump -U erp_app -d mangesh_erp -Fc -f /tmp/erp.dump; docker cp mangesh-erp-db:/tmp/erp.dump .\backups\manual.dump
  ```
* Restore into an empty database:
  ```powershell
  docker cp .\backups\manual.dump mangesh-erp-db:/tmp/erp.dump; docker exec mangesh-erp-db pg_restore -U erp_app -d mangesh_erp --clean --if-exists /tmp/erp.dump
  ```
  Then run `npm --prefix server run db:reporting` to re-apply Power BI grants.
* Test a restore at least once a quarter on a separate machine.
