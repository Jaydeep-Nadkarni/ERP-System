# Excel import & export

*Administration → Excel import* (permission `import.run`; rollback needs `import.rollback`).

## Workflow
1. **Upload** `.xlsx`, `.xls`, `.xlsm` or `.csv` (≤ 60 MB). The file is stored temporarily on the server
   (deleted after 2 days); the original workbook is never modified.
2. **Sheet & target** — every worksheet is listed with its row count, hidden flag and a guessed header
   row (e.g. row 3 for `RM STOCK New`). Choose what the sheet contains.
3. **Map columns** — ERP fields are pre-mapped from the workbook's headers (aliases), adjustable.
   Calculated workbook columns (box weight, MONTH, pending quantities, STATUS of stock) are **not**
   imported — the ERP recalculates them.
4. **Preview** — nothing is written. Each row is VALID / WARNING / DUPLICATE / ERROR / SKIP with
   messages and calculated values (rate from amount, box weight, total weight, committed date…).
5. **Commit** — valid + warning rows are imported in one DB transaction with a savepoint per row: an
   unexpected failure on one row is reported and the rest still commit. Duplicates are skipped unless
   you choose *update existing master records* **and** tick the explicit confirmation (master data only —
   transactions are never overwritten).
6. **Report & history** — download the row-by-row report (Excel) any time. **Rollback** reverses a
   batch: ledger entries get reversal rows dated like the originals (historical stock stays correct),
   imported POs/plans are removed (blocked if production/dispatch already reference them), created
   masters are deleted (or soft-deleted if referenced), updated masters restored to their old values.

## Recommended order for the real workbook
| # | Sheet | Target | Notes |
|---|---|---|---|
| 1 | RM MASTER | Material master | ITEM, MSQ, UNITS, URGENCY. Non-numeric MSQ → warning, left empty |
| 2 | RM MASTER | Vendor list | VENDOR column (independent list on the same sheet) |
| 3 | CUSTOMER | Customer master | duplicates by case/spacing are detected |
| 4 | ITEM MASTER DATA | Item master | CORE WEIGHT becomes an item core-weight record; `" MM"` names default to MM |
| 5 | EMPLOYEE MASTER | Employee master | pay fields only imported with `hr.salary.manage` |
| 6 | RM STOCK New | Opening physical stock | choose the count date (e.g. 30-09-2026); optional min-stock update |
| 7 | RM INWARD | Material inward | **choose whether PRICE is a line amount or a unit rate**; `stock` rows → opening, `adj` rows → approved adjustment |
| 8 | RM USED | Consumption | heats are created from HEAT NUMBER; 0-qty rows skipped |
| 9 | po2 | Customer POs | lines with the same PO number + customer become one PO; repeated header rows skipped; blank PO numbers → `UNREF-<batch>-<n>` flagged *reference pending*; `CLOSED` lines imported as closed (short-closed, no dispatch history) |
| 10 | AMS / AMS SEPT | Production plan | choose the month |

Import RM STOCK New **or** the `stock` rows of RM INWARD as the opening balance — not both for the same date.

## Validation rules
* Types: numbers (commas allowed), dates (Excel serials, `YYYY-MM-DD`, `DD-MM-YYYY`), Yes/No, units
  (`kg/kgs/KGS → KG`, `nos → NOS` …), HM/MM.
* Excel error cells (`#REF!`, `#VALUE!`) are reported, never imported as values.
* References (material, vendor, customer, item) must exist — or tick *create missing masters*.
* Duplicates: within the file and against the database (same name for masters; same material/date/
  bill/qty for inward; same material/date/heat/qty for consumption; same PO number + item for POs;
  same opening/adjustment).

## Export
Every list has **Excel / CSV** buttons that export *all rows matching the current filters* (not just the
visible page). *Reports* collects the standard department reports with date ranges. Exports keep
workbook-style column names (`PO_NUMBER`, `PENDING QTY (CUSTOMER)` …), real dates, number formats,
frozen header and auto-filter. CSV is UTF-8 with BOM so Excel shows ₹ and names correctly.
Analytics tables export via `/api/v1/analytics/<section>?export=xlsx&dataset=<table>`.
