# Workbook Analysis — `INV MASTER jaydeep.xlsx`

> Analysis was performed on a **copy** of the workbook. The original file is never opened for writing
> by any tool or by the ERP. Business records (customer names, employee names, salaries, vendor names,
> PO numbers, item codes) are confidential and are deliberately **not reproduced** in this document —
> only structure, data types, formulas, counts and generic domain vocabulary are recorded.

## 1. Workbook overview

| # | Worksheet | Visibility | Rows in use* | Role |
|---|-----------|-----------|-------------|------|
| 1 | HELPER | hidden | ~23 | Scratch area for dynamic-array lookups (open PO list, employee search) |
| 2 | RM USED | visible | ~1,830 data rows (formula column runs to ~4,145) | Raw-material consumption per heat |
| 3 | RM INWARD | visible | ~170 | Raw-material receipts (bills) incl. opening stock rows |
| 4 | RM MASTER | visible | ~62 materials, ~53 vendors | Material master + vendor list (two independent lists on one sheet) |
| 5 | RM STOCK New | visible | ~19 materials | Period stock statement (opening physical + inward − used) |
| 6 | CUSTOMER | visible | ~31 | Customer list |
| 7 | EMPLOYEE MASTER | visible | ~33 | Employee + wage master (confidential) |
| 8 | ITEM MASTER DATA | visible | ~227 (Excel table `Table6`) | Casting/item master |
| 9 | AMS | visible | ~30 | Monthly production plan (one month) |
| 10 | AMS SEPT | visible | ~41 | Monthly production plan (September) |
| 11 | po2 | visible | ~212 PO lines, 49 distinct PO numbers | Customer purchase-order book |
| 12 | production dept planning report | hidden | pivot | Pivot of pending production weight by HM/MM → customer → item × month |
| 13 | SQPDCM DASHBOARD | hidden | ~28 | Daily Safety/Quality/Productivity/Delivery/Cost/Management dashboard |
| 14 | FORMULAS | hidden | ~93 | Helper ranges feeding the dashboard (open-PO list, top rejected items) |

\* Counted over non-empty rows. `RM USED` has a data-validation/format range down to row 1,048,576,
which is why that single sheet is ~150 MB of XML.

Other workbook objects:

* **External link** to a workbook/sheet named `FilteredPO` — path missing (`xlPathMissing`, `refreshError`).
* **Two pivot caches** on `po2` (`A1:U77` and `A1:U505`). The older cache contains two fields that no
  longer exist on the sheet: **`AMOUNT (Rs)`** and differently-named pending columns
  (`PENDING(CUSTOMER)`, `TOTAL WEIGHT (PRODUCTION DEPT)`), proving the sheet layout changed over time.
* **Named ranges**: `RMLIST`, `VENDOR`/`VendorList`, `ITEMLIST`, `EmployeeList`, `OpenPOlist`
  (working) and `EMPLOYEE_NAME`, `po_number_list`, `POList` (LAMBDA), `POLAB`, `A2A50`,
  `rootCauseList` (**all broken → `#REF!`**).
* **Calc chain** is large (≈150 KB) — heavy use of whole-column `SUMIFS`/`VLOOKUP`.

## 2. Worksheet details

Data types: `text`, `int`, `decimal`, `date`, `bool(Yes/No)`, `enum`. "F" = formula column.

### 2.1 RM USED — material consumption

| Col | Header | Type | Notes |
|-----|--------|------|-------|
| A | ITEM | enum → RM MASTER.ITEM | List validation from `'RM MASTER'!M2#` (search-filtered material list) |
| B | DATE | date | Date validation between serials 45658–46387 (1-Jan-2025 → 31-Dec-2026) |
| C | HEAT NUMBER | text | ~172 distinct heats; ~11 material rows per heat (a heat's charge mix) |
| D | QTY | decimal | 0 – ~3,200; **one non-numeric value** found (data-quality issue) |
| E | UNITS | enum | `kg`, `nos` |
| F | MONTH | F | `=TEXT(B,"MMM-YYYY")` — derived, not stored in ERP |

Stray values in L and T/J (a `=L-L` subtraction and blanks) are ad-hoc calculations, not data.

**Workflow meaning**: each heat (melt) records the charge-mix consumed: pig iron, MS scrap, CI scrap,
RR (returns), carbon, silicon, manganese, inoculant, chromium, temperature sticks, carbon cups.

### 2.2 RM INWARD — material receipts

| Col | Header | Type | Notes |
|-----|--------|------|-------|
| A | BILL NO. | text | Mixed int/text; ~20 rows blank (opening-stock rows) |
| B | DATE | date | ≥ 1-Jan-2025 validation |
| C | VENDOR | text → RM MASTER.VENDOR | ~19 rows blank |
| D | ITEM | enum → RM MASTER.ITEM | 6 item names **not present** in RM MASTER |
| E | QTY | decimal | |
| F | PRICE (Excluding GST) | decimal | ~72 rows blank. **Ambiguous**: values range from ~580 to ~980,000 → this is most likely the **bill line amount**, not a unit rate. Must be confirmed (see BUSINESS_RULES §Open questions). |
| G | UNITS | enum | `kg`, `nos` |
| H | REMARKS | text | `stock` (opening balance entry), `adj` (adjustment) |

**Important**: `REMARKS = stock` rows are opening balances and `adj` rows are adjustments mixed into the
inward ledger. The ERP separates these into *opening balance* and *stock adjustment* transaction types.

### 2.3 RM MASTER — material + vendor master

| Col | Header | Type | Notes |
|-----|--------|------|-------|
| A | ITEM | text (unique) | ~62 materials |
| B | MSQ | int | Minimum stock quantity; 3 non-numeric values |
| C | UNITS | enum | `KGS`, `Nos`, `NOS`, `Pair`, `ltr` (inconsistent casing; differs from `kg/nos` used in transactions) |
| D | URGENCY | enum | `CRITICAL` (only value used) |
| I | VENDOR | text | **Independent vendor list** — not related row-by-row to column A |
| M | (F) | `=FILTER(RMLIST, ISNUMBER(SEARCH(L2,RMLIST)),"")` | search-as-you-type material dropdown source |
| O | (F) | `=FILTER(VENDOR, ISNUMBER(SEARCH(K2,VENDOR)),"")` | search-as-you-type vendor dropdown source |

→ ERP: `Material` and `Vendor` are separate masters; "searchable dropdown" replaces the FILTER trick.

### 2.4 RM STOCK New — stock statement

| Cell/Col | Header | Type | Formula |
|----------|--------|------|---------|
| B1 | STOCK AS ON | date | period end date |
| A | MATERIAL | F | `='RM MASTER'!A<n>` (hand-picked rows — fragile; row 7 points to RM MASTER row 12) |
| B | PHYSICAL STOCK 30-09-2026 | decimal | **manually counted opening physical stock** (date in header text) |
| C | INWARD | F | `SUMIFS('RM INWARD'!E, D=material, B > DATE(2026,9,30), B <= $B$1)` |
| D | USED | F | `SUMIFS('RM USED'!D, A=material, B > DATE(2026,9,30), B <= $B$1)` |
| E | STOCK | F | `=B+C-D` |
| F | MINIMUM STOCK | int | typed manually — **differs from RM MASTER.MSQ** for several materials |
| G | STATUS | F | `IF(E<F,"LOW STOCK",IF(E<F*1.5,"MODERATE","OK"))` + conditional formatting |

Observations: the opening date `30-09-2026` is hard-coded in both the header and formulas; negative
calculated stock occurs (consumption recorded without matching inward) — a sign of missing inward
entries or unit mismatches. The ERP must flag negative book stock rather than hide it.

### 2.5 CUSTOMER

| Col | Header | Notes |
|-----|--------|-------|
| A | CUSTOMERID | `=SEQUENCE(COUNTA(B2:B98))` → currently `#VALUE!` (spill blocked) |
| B | CUSTOMER | ~31 names |
| G | (F) | `=PROPER(SORT(B2:B98))` → sorted list used for ITEM MASTER's customer dropdown |
| I | Max ID | `=MAX(A:A)` |
| K | (F) | `FILTER('ITEM MASTER DATA'!A:A, 'ITEM MASTER DATA'!#REF! = K1)` — **broken**; intent: list items of a customer |

1 customer used in ITEM MASTER is missing from this list; casing differs between sheets (PROPER() vs raw).

### 2.6 EMPLOYEE MASTER (confidential)

| Col | Header | Type / domain |
|-----|--------|---------------|
| A | EMPLOYEE NAME | text |
| B | DESIGNATION | enum: Helper, Sand mixing, Molder, Machine Molder, Core man |
| C | REPORT TYPE | enum (validated): `daily wage`, `contract`, `contract MM` |
| D | SALARY RATE | decimal — per day for daily wage; values < 10 for contract workers ⇒ **per-kg / per-piece rate** (to confirm) |
| E | WORKING HRS | int (0, 8, 10) |
| F | OT TYPE | enum: `fixed`, `per hour` |
| G | OT RATE | decimal |
| H | TRANSPORT ALLOWANCE | decimal |
| I | PF | Yes/No |
| J | ESI | Yes/No |
| K | SALARY TYPE | enum: `WEEKLY`, `MONTHLY` (pay cycle) |
| L | STATUS | enum (validated): `ACTIVE`, `RESIGNED` |

No employee code, department, joining date or attendance exists in the workbook — the ERP adds them.

### 2.7 ITEM MASTER DATA (Excel table `Table6`, A1:K228)

| Col | Header | Type | Notes |
|-----|--------|------|-------|
| A | ITEM | text | 4 exact duplicates; 10 names with leading/trailing spaces; mixed case (`c04-…` vs `C04-…`); 12 numeric codes |
| B | CUSTOMER | text → CUSTOMER | list validation (sorted proper-case list) |
| C | UNIT_WEIGHT | decimal (kg) | 0.4 – 290 |
| D | QTY_PER_BOX | int | 1–16; whole > 0 validation |
| E | RR_WEIGHT | decimal (kg) | Runner & riser weight per casting (returns to melt as "RR") |
| F | UOM | enum | `kgs` / `Kgs` |
| G | MOLD_TYPE | enum | Green sand, CO2, Shell |
| H | CORE | Yes/No | |
| I | CORE_TYPE | enum (validated) | No bake, Shell |
| J | MM/HM | enum | HM, MM — **H**and **M**oulding / **M**achine **M**oulding (inferred from designations "Molder"/"Machine Molder" and item-name suffix " MM") |
| K | MACHINING | — | **empty** in every row |
| L | box weight | F | `=UNIT_WEIGHT × QTY_PER_BOX` |
| M | CORE WEIGHT | decimal (kg) | populated for only 2 items — must become first-class master data |
| N | (F) | `TRANSPOSE(FILTER(#REF!, (#REF!=item)*(#REF!="Open")))` — **broken**; intent: list open POs for this item |
| AJ | (F) | search-filtered ITEMLIST for the PO item dropdown |

23 item names end in " MM" and 27 are flagged MM — the machine-moulded variant of a casting is kept
as a **separate item** (e.g. `X` and `X MM`).

### 2.8 AMS / AMS SEPT — monthly production plan

| Col | Header | Type |
|-----|--------|------|
| A | ITEM | text → ITEM MASTER |
| B | CUSTOMER | text (casing differs from master: `C tech` vs `C Tech`) |
| C | QTY | int (planned pieces) |
| D | UNIT WT | decimal (copied, not looked up) |
| E | TOTAL WT | decimal (= C × D, typed as value) |
| F | PRIORITY | enum: HIGH, MEDIUM, LOW |
| G | MM/HM | enum |
| H | (unnamed, AMS SEPT) | int — boxes/heats? |
| I | (F, AMS SEPT) | `=H × D` — weight of H units |

"AMS" is interpreted as the monthly production plan (Advance/Annual Monthly Schedule). One sheet is
created per month → ERP replaces this with `ProductionPlan` (month) + `ProductionPlanLine`.

### 2.9 po2 — customer purchase orders (most important)

The sheet contains **two blocks**: rows 2–160 and a second block with its own header at row 161
(rows 162+, print area `A162:X214`) that adds `TOTAL WEIGHT`, `WEEKNUM`, and `STOCK` values.

| Col | Header | Type | Formula / meaning |
|-----|--------|------|-------------------|
| A | PO_NUMBER | text | Customer PO reference. **Same PO number repeats on several rows (one per item)** — 39 of 49 POs have >1 line, max 7. 64 lines in the 2nd block have no PO number (planned / verbal orders). |
| B | ITEM | → ITEM MASTER | search-filtered list validation |
| C | STATUS | enum | `OPEN`, `CLOSED` (validated) |
| D | CUSTOMER | F | `VLOOKUP(item, ITEM MASTER, 2)` — customer derived from item |
| E | UNIT WEIGHT | F | `VLOOKUP(item, …, 3)` |
| F | NO.OF BOXES | F | `VLOOKUP(item, …, 4)` — actually returns **QTY_PER_BOX**, not a box count |
| G | CORE | F | `VLOOKUP(item, …, 9)` — returns **CORE_TYPE** (col 9), header says CORE |
| H | PO_DATE | date | |
| I | COMMITED_DATE | date / F | often `=PO_DATE + 15` (92 of ~190 lines); others typed |
| J | DISPATCH DATE | date | **never filled** |
| K | DELAY/EARLY BY | F | `IF(J<I,"Early by "&(I-J)&" days",IF(J>I,"Delayed by "&(J-I)&" days",""))` |
| L | PO_PRICE | decimal | **never filled** (an `AMOUNT (Rs)` column existed earlier per pivot cache) |
| M | ORDER_QTY | int (pcs) | |
| N | PRODUCED | F (**broken**) | `SUMIFS(#REF!, #REF!, item, #REF!, po) + SUMIFS(#REF!, #REF!, V, #REF!, po)` |
| O | DISPATCHED | F (**broken**) | same pattern against a deleted dispatch sheet |
| P | PENDING QTY (CUSTOMER) | F | `= ORDER_QTY − DISPATCHED` |
| Q | PENDING QTY (PRODUCTION DEPT) | F | `= ORDER_QTY − PRODUCED` |
| R | PENDING WEIGHT (PRODUCTION DEPT) | F | `= Q × UNIT WEIGHT` |
| S | STOCK | F (**broken**) | `IF(MINIFS(PO_DATE, item=B, status="OPEN") = this PO_DATE, VLOOKUP(item, #REF!, 5), 0)` |
| T | PENDING WEIGHT (CUSTOMER) | F | `= P × UNIT WEIGHT` |
| U | HM/MM | F | `VLOOKUP(item, …, 10)` |
| V | TOTAL WT | F | `= ORDER_QTY × UNIT WEIGHT` (2nd block); in some rows holds an **alternate item name** (e.g. the " MM" variant) |
| W | (unnamed) | F | `=WEEKNUM(COMMITED_DATE)` |
| X | STOCK | int | manually typed finished-goods stock (2nd block) |

**Reconstructed intent of broken formulas**

* `PRODUCED` = Σ production quantity from a (deleted) production sheet where item = ITEM **and**
  PO = PO_NUMBER, **plus** production booked under the alternate item name in column V. ⇒ production
  entries were booked *against a PO*; HM and MM variants of the same casting could both count.
* `DISPATCHED` = the same against a (deleted) dispatch sheet. ⇒ dispatches were booked *against a PO*.
* `STOCK` (S) = finished-goods stock of the item (column 5 of a deleted FG stock sheet) is shown **only
  on the oldest open PO line for that item** ⇒ **FIFO allocation of FG stock to the earliest open PO.**

### 2.10 production dept planning report (hidden pivot)

Pivot of `Sum of TOTAL WEIGHT (PRODUCTION DEPT)` (= pending production weight), filter `STATUS = OPEN`,
rows `HM/MM → CUSTOMER → ITEM`, columns = PO month. Negative values exist, meaning *produced > ordered*
for some lines (over-production or production booked against the wrong PO). ERP equivalent: Pending
production report grouped by HM/MM, customer, item, month — with over-production flagged.

### 2.11 SQPDCM DASHBOARD (hidden)

Period selector `WEEK FROM` (B2) – `TO` (D2). Almost every metric references deleted sheets (`#REF!`).

| Section | KPI | Reconstructed formula | Source in ERP |
|---------|-----|----------------------|---------------|
| S | Days since last accident | (no formula – manual) | Safety incident log |
| S | Incidents this week | manual | Safety incident log |
| S | Near miss reports today | manual (Yes/No validation on E6) | Safety incident log (type = near miss) |
| Q | Rejection % | Σ rejected qty / Σ inspected (or produced) qty × 100 within period | Quality inspections |
| Q | Top defect today | defect with MAX(COUNTIFS(date = B2, defect)) | Rejection records |
| Q | Total rejected WT | Σ rejected weight in period | Rejection records |
| Q | Top 3 rejected items | from FORMULAS: UNIQUE items in period, SUMIFS rejected qty, SORTBY desc; rejected wt; top defect per item; "root cause" column actually computes `item rej wt / total produced wt × 100` | Rejection records |
| P | Total castings | Σ production qty in period | Production entries |
| P | No. of heats | `MAX(VALUE(RIGHT(heat_no,2)))` in period — parses the heat serial from the heat number's last 2 characters | Heat master (count distinct) |
| P | Weight produced (kg) | Σ production weight in period (note: uses `<` end date, others `<=`) | Production entries |
| P | Target weight | typed constant (50,000 kg) | Production targets |
| P | Achievement | produced / target × 100 | derived |
| D | Open POs | `COUNTIF(po2!C,"OPEN")` (counts **lines**, not POs) | PO lines |
| D | Dispatches today | COUNTIFS(dispatch date = B2) | Dispatch batches |
| D | Overdue POs | `COUNTIFS(status="OPEN", COMMITED_DATE < B2)` | PO lines |
| C | Rejected weight | Σ rejected wt on B2 | Rejection records |
| C | RM consumed (per kg) | `SUMIFS('RM USED'!D, date = B2)` — total kg consumed, **not** per kg of good casting | Consumption ÷ good casting weight |
| C | Labour cost (per kg) | Σ labour cost / Σ weight on B2 | Attendance × wage rates ÷ good weight |
| C | Good casting weight | Σ good weight on B2 | Production − rejection |
| M | Management | — (not present) | configurable KPIs |

### 2.12 FORMULAS and HELPER (hidden)

* `FORMULAS!A2#` = `FILTER(po2!A:A, po2!C:C="OPEN")` → feeds named range `OpenPOlist`.
* `FORMULAS!C1:F1` = top rejected items (UNIQUE/SUMIFS/SORTBY over a deleted rejection sheet).
* `HELPER!AA2#` = open PO numbers in `po2!A2:A64`; `HELPER!G2:G6` and `J5` = broken PO-number and
  employee search filters; `HELPER!D2:D4` = status list (OPEN/CLOSED). A custom validation on
  `HELPER!O20` calls the broken LAMBDA `POList(item)` → intent: *pick an open PO for a given item*.

## 3. Relationships between worksheets

```
RM MASTER.ITEM ──< RM INWARD.ITEM          (material receipts)
RM MASTER.ITEM ──< RM USED.ITEM            (material consumption, per HEAT NUMBER)
RM MASTER.ITEM ──< RM STOCK New.MATERIAL   (stock statement = opening + inward − used)
RM MASTER.VENDOR ─< RM INWARD.VENDOR
CUSTOMER ────────< ITEM MASTER DATA.CUSTOMER   (an item belongs to one customer)
ITEM MASTER DATA ─< po2.ITEM                   (customer/unit wt/box qty/core/HM-MM looked up)
ITEM MASTER DATA ─< AMS*.ITEM                  (monthly plan)
po2 (PO_NUMBER+ITEM) ─< [deleted] production sheet (PRODUCED)
po2 (PO_NUMBER+ITEM) ─< [deleted] dispatch sheet   (DISPATCHED, DISPATCH DATE)
ITEM ──── [deleted] FG stock sheet                 (STOCK, FIFO to oldest open PO)
[deleted] rejection sheet ─> SQPDCM / FORMULAS     (rejection %, top defects)
RM USED.HEAT NUMBER ─── [deleted] production sheet (No. of heats)
EMPLOYEE MASTER ─── HELPER employee search         (attendance sheet probably deleted)
```

## 4. Mapping Excel workflow → ERP modules

| Excel | ERP module | ERP entities |
|-------|-----------|--------------|
| RM MASTER (A–D) | Master Data → Materials | `Material`, `UnitOfMeasure` |
| RM MASTER (I) | Master Data → Vendors | `Vendor` |
| RM INWARD | Store → Material Inward (+ Purchase) | `MaterialInward`, `InventoryTransaction(INWARD)`, `MaterialPriceHistory` |
| RM INWARD `REMARKS=stock` | Store → Opening balance | `InventoryTransaction(OPENING)` |
| RM INWARD `REMARKS=adj` | Store → Stock adjustment | `StockAdjustment`, `InventoryTransaction(ADJUSTMENT)` |
| RM USED | Store → Consumption | `MaterialConsumption`, `InventoryTransaction(CONSUMPTION)`, `Heat` |
| RM STOCK New | Inventory → Stock statement / Stock verification | computed from ledger; `StockVerification` (physical count) |
| CUSTOMER | Master Data → Customers | `Customer` |
| ITEM MASTER DATA | Master Data → Items (+ core weight) | `Item`, `ItemCoreWeight` |
| AMS / AMS SEPT | Production → Planning | `ProductionPlan`, `ProductionPlanLine` |
| po2 | Purchase Orders (customer orders) | `CustomerPO`, `CustomerPOLine` |
| [deleted] production sheet | Production → Daily entry | `ProductionEntry`, `Heat` |
| [deleted] dispatch sheet | Dispatch → Batches | `Dispatch` (batch header), `DispatchLine` |
| [deleted] FG stock | Inventory → Finished goods | `FgTransaction` ledger |
| [deleted] rejection sheet | Quality | `QualityInspection`, `RejectionRecord`, `Defect` |
| EMPLOYEE MASTER | HR | `Employee`, `SalaryStructure`, `Attendance` |
| production dept planning report | Reports → Pending production | SQL view `rpt_pending_production` |
| SQPDCM DASHBOARD | Analytics → SQPDCM | `SafetyIncident` + computed KPIs |

## 5. Calculations that can be safely automated

| Calculation | Safe? | Note |
|-------------|-------|------|
| Book stock = opening + inward − used (+ adjustments) | ✅ | from ledger |
| Stock status LOW/MODERATE/OK | ✅ | thresholds per material |
| Box weight = unit wt × qty per box | ✅ | |
| Item look-ups on PO (customer, unit wt, qty/box, core type, HM/MM) | ✅ | snapshot at PO creation |
| Committed date default = PO date + 15 | ✅ (default only, editable) | 15 is configurable |
| Produced / dispatched per PO line | ✅ | from approved transactions |
| Pending qty / weight (customer & production) | ✅ | |
| Delay / early days | ✅ | per batch and per line |
| Total weight = order qty × unit wt | ✅ | |
| Month / week number | ✅ | derived at query time |
| FG stock FIFO allocation to oldest open PO | ✅ | computed, read-only |
| Rejection %, top defect, top rejected items | ✅ | once inspections exist |
| RM consumption per kg of good casting | ✅ | needs good weight |
| Labour cost per kg | ⚠️ | needs attendance + pay-rate semantics (contract per-kg rates) |
| Purchase unit price | ⚠️ | depends on whether `PRICE (Excluding GST)` is a rate or an amount |

## 6. Data-quality issues found

1. Duplicate item names (4 exact duplicates) and 10 names with stray spaces; mixed casing.
2. Inconsistent units: `KGS`/`kg`/`kgs`/`Kgs`, `Nos`/`NOS`/`nos`.
3. 6 material names in RM INWARD that do not exist in RM MASTER.
4. Opening stock and adjustments recorded as inward rows.
5. Minimum stock duplicated (RM MASTER.MSQ vs RM STOCK New.MINIMUM STOCK) with different values.
6. Hard-coded period dates inside formulas (`DATE(2026,9,30)`).
7. Broken references: PRODUCED, DISPATCHED, STOCK (po2); all SQPDCM quality/productivity metrics;
   several named ranges; an external link to `FilteredPO`.
8. CUSTOMERID column broken (`#VALUE!`); customer casing inconsistent across sheets.
9. 64 PO lines without a PO number; DISPATCH DATE and PO_PRICE never filled.
10. "NO.OF BOXES" and "CORE" columns on po2 look up the wrong item fields.
11. Negative calculated stock and negative pending weights (over-production) exist.
12. One non-numeric quantity in RM USED, three non-numeric MSQ values.

The import module (docs/EXCEL_IMPORT.md) normalises names (trim, case-insensitive match), maps unit
aliases, reports every one of these issues per row, and never silently drops a row.
