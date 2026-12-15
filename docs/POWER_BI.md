# Power BI integration

Power BI reads **directly from PostgreSQL** through dedicated read-only roles. It never uses the ERP
application account and cannot modify data.

## Roles
| Role | Can read | Password (in `server/.env`) |
|---|---|---|
| `powerbi_ro` | schema `reporting` only (no salary data) | `POWERBI_PASSWORD` |
| `powerbi_hr_ro` | `reporting` + `reporting_hr` (salary, attendance by name) | `POWERBI_HR_PASSWORD` |

Created/updated by `npm --prefix server run db:reporting` (run after every migration — it is part of
`npm run setup` and the API container start). Both roles: `LOGIN`, no superuser, `default_transaction_read_only = on`,
`statement_timeout = 120s`, no privileges on schema `public`. New views in `reporting` are granted
automatically (default privileges).

## Connecting
1. Power BI Desktop → **Get data → PostgreSQL database**.
2. **Server**: `<host>:<POSTGRES_PORT>` — e.g. `localhost:5432` on the ERP machine, or the server's LAN
   IP. (Power BI Desktop includes the Npgsql driver from the Dec 2019 release onward.)
3. **Database**: `mangesh_erp` (value of `POSTGRES_DB`).
4. **Data connectivity mode**: *Import* (recommended).
5. Credentials: *Database* → user `powerbi_ro`, password from `server/.env`.
6. Select tables under **reporting**.

Open the port only to the LAN/VPN, never to the internet. For remote access, use a VPN or an
on-premises data gateway.

## Recommended views (`reporting.*`)
| View | Grain | Use |
|---|---|---|
| `dim_date` | day (Apr 2024 – Mar 2031) with month, quarter, ISO week, financial year | date slicer; relate to every `date` column |
| `dim_customer`, `dim_vendor`, `dim_material`, `dim_item` | master | slicers; `dim_item` has box weight, pouring weight, total core weight |
| `material_stock` | material | current book stock, status, rates, value |
| `fact_inventory_txn` | ledger row | stock movement analysis |
| `fact_inward` | inward | purchase value, GST, vendor, QC, payment |
| `fact_price_history` | priced purchase | price trends, vendor comparison |
| `fact_consumption` | consumption row | RM per heat / per period |
| `fact_production` | production entry | qty, weight (= good casting weight), rejected, good weight, gross_weight, HM/MM, heat |
| `fact_quality_inspection` | inspection | rejection %, rejected weight |
| `fact_rejection` | defect line | defect / root-cause Pareto |
| `fact_dispatch` | dispatch batch line | dispatch weight, delay days, on-time flag |
| `po_line_status` | PO line | ordered/produced/dispatched/pending/status/overdue |
| `pending_production` | open PO line | replaces the *production dept planning report* pivot |
| `safety_incidents` | incident | SQPDCM safety |
| `hr_employee_summary`, `hr_attendance_summary` | employee / day | headcount, attendance (no pay, no names in summary) |
| `mv_monthly_summary` (materialized) | month | fast management KPIs |
| `reporting_hr.employee_pay`, `reporting_hr.attendance` | employee | **HR role only** |

Suggested relationships: `fact_*.<entity>_id → dim_*`, `fact_*.date → dim_date.date`.

## Import vs DirectQuery
* **Import** (recommended): fast visuals, scheduled refresh; data is as fresh as the last refresh.
* **DirectQuery**: live, but every visual queries PostgreSQL — keep visuals few, avoid high-cardinality
  slicers, prefer `mv_monthly_summary` and aggregated views. The 120 s statement timeout protects the
  ERP.

## Refresh
* Power BI Service needs an **on-premises data gateway** on a machine that can reach the database.
  Configure the data source with the `powerbi_ro` account and schedule refresh (e.g. every 2 h in
  working hours).
* `mv_monthly_summary` is refreshed by the ERP every 30 minutes.

## Security notes
* Rotate `POWERBI_PASSWORD` by changing `server/.env` and running `npm --prefix server run db:reporting`.
* Do not share the `powerbi_hr_ro` credentials outside HR / management.
* Reporting views never expose password hashes, sessions or audit details.
