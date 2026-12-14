# Business Rules

Every derived value in the ERP is calculated **on the server** from transactional records. The
frontend never re-implements these rules; it only displays what the API returns. Rule IDs (BR-xx)
are referenced from code comments (`// BR-12`) so each calculation can be traced.

Configurable values live in the `system_settings` table (Administration → Settings) and are listed in §10.

## 1. Units and number handling

* **BR-01** Canonical units: `KG`, `NOS`, `PAIR`, `LTR`, `MT`. Workbook aliases are mapped on import
  (`kg/kgs/Kgs/KGS → KG`, `nos/Nos/NOS → NOS`, `ltr → LTR`, `Pair → PAIR`).
* **BR-02** Customer-order quantities are pieces (`NOS`). Casting weights are kilograms.
* **BR-03** Database types: quantities `DECIMAL(14,3)`, weights `DECIMAL(14,3)`, money `DECIMAL(16,2)`,
  unit rates `DECIMAL(14,4)`, percentages `DECIMAL(7,3)`. Arithmetic on the server uses `Prisma.Decimal`
  (decimal.js) — never JavaScript floats — for anything that is stored.
* **BR-04** Item/material/customer/vendor names are matched case-insensitively after trimming and
  collapsing internal whitespace. Names are unique under that normalisation (`name_key` column).

## 2. Item master

* **BR-10** `Box weight = UNIT_WEIGHT × QTY_PER_BOX` (computed, read-only).
* **BR-11** `Core weight` is master data held in `item_core_weights` (one or more cores per item, each
  with core type, weight per core and cores per casting). `Total core weight per casting = Σ(core
  weight × cores per casting)`. The legacy single `CORE WEIGHT` column is imported as one core row.
* **BR-12** `Pouring weight per casting = UNIT_WEIGHT + RR_WEIGHT` (RR = runner & riser). Used for
  production-weight and yield analytics; shown only when RR weight is recorded.
* **BR-13** `HM` = hand moulding, `MM` = machine moulding. An item's machine-moulded variant is a
  separate item (legacy naming `"<item> MM"`); items can reference a `parent item` to group variants.

## 3. Inventory (raw material) — ledger based

* **BR-20** Every stock movement is one immutable row in `inventory_transactions` with a signed quantity:
  `OPENING (+)`, `INWARD (+)`, `CONSUMPTION (−)`, `ADJUSTMENT (±)`, `TRANSFER_OUT (−)`, `TRANSFER_IN (+)`,
  `REVERSAL (opposite sign of the reversed row)`.
* **BR-21** **Book (calculated) stock** = Σ signed quantity of all transactions up to the as-of date
  = `Opening physical stock + Total inward − Total consumption ± Approved adjustments` (Excel
  `STOCK = PHYSICAL STOCK + INWARD − USED`).
* **BR-22** **Physical stock** is only what is entered in a *stock verification*. `Variance = Physical
  count − Book stock` at the verification date. Approving a verification optionally posts an
  `ADJUSTMENT` equal to the variance (reason required). Physical count is never written into book stock
  directly.
* **BR-23** Stock status (Excel `IF(E<F,"LOW STOCK",IF(E<F*1.5,"MODERATE","OK"))`):
  * `OUT_OF_STOCK` if book stock ≤ 0 (added severity, shown as LOW STOCK family)
  * `LOW` if book stock < minimum stock
  * `MODERATE` if book stock < minimum stock × moderate factor (default 1.5, per material)
  * `OK` otherwise; `NOT_SET` when no minimum stock is configured.
* **BR-24** `Deficit = max(0, minimum stock − book stock)`. `Suggested reorder qty = max(0, reorder
  target − book stock)` — only when a reorder target is configured; otherwise not shown.
* **BR-25** Negative book stock is allowed to be **recorded** (it happens in reality when inward is
  entered late) but always raises a `NEGATIVE_STOCK` alert. Configurable: `inventory.blockNegative`.
* **BR-26** Transactions are never deleted or edited. Corrections are done by **reversal** (creates
  the opposite transaction, links both, requires a reason and `inventory.reverse` permission).
* **BR-27** Valuation: `Inventory value = book stock × valuation rate`, where the rate is selectable:
  `WEIGHTED_AVG` (default, moving weighted-average of inward unit rates) or `LATEST` (last recorded
  purchase rate). `Replacement cost` = book stock × latest rate. Materials with no priced inward show
  value "—" (not 0) and are counted as *unvalued*.
* **BR-28** Stock coverage (days) = book stock ÷ average daily consumption over the last N days
  (default 30). Shown only if there was consumption in that window.
* **BR-29** Slow-moving = no consumption in the last 60 days while stock > 0. Fast-moving = top 20% of
  materials by consumption quantity in the last 30 days (thresholds configurable).

## 4. Purchase and price history

* **BR-30** A purchase line holds `qty`, `unit rate (excl. GST)`, `taxable amount = qty × rate`,
  `GST % (default from material, else 18%)`, `GST amount = taxable × GST%`, `total = taxable + GST`,
  optional freight/other charges → `landed unit cost = (taxable + freight + other) ÷ qty` (GST is
  treated as recoverable input credit and excluded from landed cost; configurable).
* **BR-31** Every priced inward creates one `material_price_history` row (date, vendor, qty, rate,
  previous rate, change %, source = PURCHASE). Inward with no price creates no price point.
* **BR-32** Price analytics (high/low/average/latest, % change, moving averages) are computed only
  from recorded purchase prices and are labelled **"Recorded purchase price (internal)"**. The system
  does not claim to know live market prices.
* **BR-33** Purchase-order status: `DRAFT → APPROVED → PARTIALLY_RECEIVED → RECEIVED → CLOSED`
  (or `CANCELLED`); received qty = Σ inward linked to the PO line. A PO line with expected date < today
  and pending qty > 0 is *delayed inward*.
* **BR-34** Price-increase alert when the new rate is ≥ `purchase.priceAlertPct` (default 10%) above
  the previous recorded rate for that material.

## 5. Customer purchase orders (legacy `po2`)

* **BR-40** A customer PO is a **header** (`PO number`, customer, PO date, status) with one or more
  **lines** (item, order qty, unit weight snapshot, PO price, committed date). This matches the
  workbook (39 of 49 POs have several lines). PO number is unique **per customer**.
* **BR-41** On adding a line, item data is looked up and **snapshotted**: unit weight, qty per box,
  core type, HM/MM. (Snapshots keep historical POs correct when the item master changes later.)
* **BR-42** Default `committed date = PO date + 15 days` (`po.defaultLeadDays`, editable per line).
* **BR-43** `Produced qty` = Σ approved production quantity booked against the PO line, using the
  basis `po.producedBasis`: `GOOD` (default: produced − rejected) or `GROSS`.
* **BR-44** `Dispatched qty` = Σ approved (non-reversed) dispatch-batch quantity for the PO line.
* **BR-45** `Pending qty (customer) = order qty − dispatched qty`.
  `Pending qty (production) = max(0, order qty − produced qty)`; `Over-production = max(0, produced − order)`.
  `Pending weight (production) = pending production qty × unit weight`.
  `Pending weight (customer) = pending customer qty × unit weight`. `Total weight = order qty × unit weight`.
  Derived quantities are **never stored as editable fields**; a controlled *quantity adjustment*
  (with reason, permission `po.adjust`, audited) is the only way to correct them.
* **BR-46** Line status (computed):
  `CANCELLED` / `ON_HOLD` (manual flags) → `CLOSED` (approved closure) → `FULLY_DISPATCHED`
  (dispatched ≥ order) → `PARTIALLY_DISPATCHED` (dispatched > 0) → `PRODUCTION_COMPLETED`
  (produced ≥ order) → `PARTIALLY_PRODUCED` (produced > 0) → `OPEN`.
  Header status = least-advanced status among its active lines; `CLOSED` only when every line is closed
  or cancelled.
* **BR-47** **Partial closure**: a PO is closed batch by batch. Each dispatch batch is a separate
  record; the first batch never closes the PO. Closing requires (a) every active line fully
  dispatched, **or** (b) a *short-close* with a reason (`po.allowShortClose`, default on), **and**
  (c) a user with `po.close`. Lines that become fully dispatched raise a `PO_AWAITING_CLOSURE` alert.
* **BR-48** Over-dispatch (batch qty > pending customer qty) is blocked unless the user has
  `dispatch.override` and gives a reason. Dispatching more than available finished-goods stock produces
  a warning (`dispatch.blockOnNoStock`, default warn only).
* **BR-49** Delivery delay:
  * per batch line: `Delay days = dispatch date − line committed date` → `< 0 Early`, `0 On time`, `> 0 Delayed`.
  * per PO line (fully dispatched): measured on the **last** batch date.
  * per PO line (pending): `Days overdue = today − committed date` when positive.
  * On-time delivery % = batches (or qty, selectable) with delay ≤ 0 ÷ all batches in the period.
* **BR-50** Finished-goods stock of an item = Σ good production − Σ dispatched (+ FG adjustments).
  It is allocated **FIFO to the oldest open PO line** for that item (reconstruction of the broken
  `STOCK` column) and shown read-only.
* **BR-51** "Approaching committed date" alert when pending qty > 0 and committed date is within
  `po.dueSoonDays` (default 3) days.

## 6. Production

* **BR-60** A production entry records date, shift, heat, item, (optional) PO line, quantity produced,
  and weight. `Production weight = qty × item unit weight` (server-computed; snapshot of unit weight) is stored as the gross weight.
  **All reported production weight counts good castings only** — `(castings − rejected) × unit weight` (company decision 2026-12-14); gross is available as `gross_weight`.
* **BR-61** Monthly production plan (legacy `AMS`) lines: item, qty, unit weight, `total weight = qty ×
  unit weight`, priority (HIGH/MEDIUM/LOW), HM/MM. `Plan achievement % = actual ÷ planned × 100`.
* **BR-62** Daily/monthly targets are stored in `production_targets` (weight and/or qty, optional
  HM/MM). `Achievement % = actual ÷ target × 100`; shown "—" when no target exists for the period.
* **BR-63** `Efficiency (yield) % = good weight ÷ gross produced weight × 100`.
  `Capacity utilisation` is shown only when machine capacity is configured.
* **BR-64** Heats: one heat = one melt. `No. of heats` = count of distinct heats with production or
  consumption in the period (replaces the fragile `RIGHT(heat,2)` parsing). Heat number is unique.
* **BR-65** Production entry status: `APPROVED` immediately when `production.requireApproval` is off
  (default), otherwise `PENDING → APPROVED/REJECTED`. Only approved entries count.

## 7. Quality

* **BR-70** An inspection references a production entry (or item + heat) with `inspected qty`,
  `accepted qty`, `rejected qty` (`accepted + rejected = inspected`, enforced). Rejections are broken
  down into rejection records (defect, qty, reason, root cause, stage).
* **BR-71** `Rejection % = rejected qty ÷ inspected qty × 100`. `Rejected weight = rejected qty × unit
  weight`. `Rejection cost = rejected weight × costing rate per kg` (setting `quality.rejectionCostPerKg`;
  if not set, cost is not shown).
* **BR-72** `Good casting weight = (produced qty − rejected qty) × unit weight`.
* **BR-73** High-rejection alert when an item's rejection % in the last 7 days exceeds
  `quality.rejectionAlertPct` (default 5%). Repeated-defect alert when the same defect occurs on
  ≥ `quality.repeatDefectCount` (default 3) inspections within 7 days.

## 8. HR

* **BR-80** Employee master fields follow the workbook (designation, report type, salary rate,
  working hours, OT type/rate, transport allowance, PF, ESI, salary type, status) plus employee code,
  department, joining/leaving dates.
* **BR-81** Report type `daily wage` → rate per day; `contract`/`contract MM` → rate per unit of
  output (unit configurable: per kg or per piece). Monthly wage estimate for daily wage =
  `present days × rate + OT hours × OT rate (per-hour type) or OT fixed amount + transport`.
* **BR-82** Salary/rate fields are visible only with `hr.salary.view`. Other departments never
  receive these fields (removed server-side, not hidden in the UI).
* **BR-83** Labour cost per kg (SQPDCM) = Σ estimated wage cost of the period ÷ good casting weight.
  Shown with a "estimated" label; hidden when attendance data is missing.

## 9. Alerts and notifications

* **BR-90** An alert is identified by a **dedupe key** (`type:entity:id`). While an alert is `OPEN`
  or `ACKNOWLEDGED`, re-evaluation updates it (severity, value, last-seen time) instead of creating a
  new one. When the condition clears it becomes `RESOLVED` (auto) with a resolution time. A new alert
  is created only if the condition re-occurs after resolution.
* **BR-91** Alerts are evaluated on the relevant transaction (event-driven) **and** by a scheduled job
  (default every 15 minutes) for time-based conditions (overdue POs, delayed inward, backups).
* **BR-92** Notifications are delivered per department/permission to users' in-app inbox and pushed via
  Socket.IO. Users can mute categories and set minimum severity.

## 10. Configurable settings (defaults)

| Key | Default | Used by |
|-----|---------|---------|
| `inventory.moderateFactor` | 1.5 | BR-23 (overridable per material) |
| `inventory.valuationMethod` | WEIGHTED_AVG | BR-27 |
| `inventory.blockNegative` | false | BR-25 |
| `inventory.coverageWindowDays` | 30 | BR-28 |
| `inventory.varianceAlertPct` | 5 | abnormal variance alert |
| `purchase.defaultGstPct` | 18 | BR-30 |
| `purchase.priceAlertPct` | 10 | BR-34 |
| `po.defaultLeadDays` | 15 | BR-42 |
| `po.producedBasis` | GOOD | BR-43 |
| `po.allowShortClose` | true | BR-47 |
| `po.dueSoonDays` | 3 | BR-51 |
| `dispatch.blockOnNoStock` | false | BR-48 |
| `production.requireApproval` | false | BR-65 |
| `quality.rejectionAlertPct` | 5 | BR-73 |
| `quality.repeatDefectCount` | 3 | BR-73 |
| `quality.rejectionCostPerKg` | (unset) | BR-71 |
| `alerts.scanIntervalMinutes` | 15 | BR-91 |

## 11. Open questions (need confirmation from Mangesh Alloys)

These are implemented with the default shown, are configurable, and are flagged in the UI/import.

1. **RM INWARD `PRICE (Excluding GST)` — unit rate or bill amount?** Values span ~580 to ~980,000, which
   suggests a line *amount*. The import wizard asks per import (`Line amount` default → rate = amount ÷ qty).
2. **PO "PRODUCED" basis** — gross castings or good castings (after rejection)? Default: good.
3. **Contract salary rate unit** — rates < 10 for contract workers look like per-kg (or per-piece)
   rates. Default: per kg of good castings.
4. **Heat number format** — is the heat number unique across years, or does it restart each year/month?
   Default: unique overall (import reports duplicates).
5. **Column V on po2** sometimes contains an alternate item name (MM variant) that was added into
   PRODUCED/DISPATCHED. Default: not imported as a separate quantity; variants are linked via
   *parent item* for reporting only.
6. **PO lines without a PO number** (planned/verbal orders) — import as POs with generated numbers
   `UNREF-<seq>` flagged "reference pending". Confirm whether these are firm orders.
7. **MINIMUM STOCK** — RM MASTER `MSQ` and RM STOCK New `MINIMUM STOCK` differ. Default: the import
   wizard lets the user choose which column is authoritative.
8. **SQPDCM target weight** (50,000 kg constant) — per day, week or month? Default: per period selected
   (configured as monthly target in Production → Targets).
