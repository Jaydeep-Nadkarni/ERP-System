# User guide

The sidebar shows only the areas your role may use. Everything you enter is saved with your name and
time (audit trail). Values marked **auto** come from master data; values with ✦ are calculated by the
system and cannot be typed over.

## Everyday basics
* **Search boxes / dropdowns**: type part of a name or code. Lists show the most relevant first.
* **Excel / CSV** buttons export exactly what the list shows (all pages, current filters).
* **Spreadsheet grids** (Master data, HR, IT): click a cell and type, `Enter` to edit, `Tab`/arrows to
  move, `Ctrl+V` to paste rows copied from Excel, `Ctrl+S` to save. Amber = unsaved, red = error (hover
  for the reason). Nothing is saved until you press *Save changes*; invalid rows block the whole save.
* **Mistakes in transactions** are not deleted: use *Reverse* (with a reason). The original stays in
  history and a correcting entry is posted.
* **Live updates**: the green *Live* badge means screens refresh automatically when colleagues post
  entries. The bell shows alerts for your department.

## Store
* **Material inward** — date, bill no., vendor, material, quantity and price (rate *or* line amount).
  Stock, price history and the purchase order (if linked) update immediately. Leave price empty for
  returns such as RR.
* **Consumption (heat-wise)** — enter the heat number and the charge-mix quantities, like the RM USED
  sheet. A red box means more than book stock — check for a missing inward.
* **Issue consumables** — sand, resin, CO₂, gloves…
* **Physical verification** (Inventory) — enter counted quantities; the system shows variance against
  book stock. A different user approves; approval posts the variance as an adjustment.

## Purchase
* **Requests → Orders**: create a purchase order (draft), approve it, receive material through Store
  inward linked to the PO. Delayed receipts raise alerts.
* **Material prices**: watch-list with latest rate and change; click a material for the market-style
  chart (7D…ALL, line or candles, SMA 3/5, vendor comparison). These are *recorded purchase prices*,
  not live market prices.

## Customer purchase orders & dispatch
* **New PO**: PO number, customer, PO date and one line per item. Committed date defaults to PO date +
  15 days (editable). Item details are copied from the item master.
* **Dispatch → New dispatch**: choose the customer, add the PO line(s) on the vehicle. Everything is
  filled in — you enter only the quantity (boxes are suggested) and vehicle/invoice details. A PO is
  dispatched **batch by batch**; it stays open until all lines are fully dispatched.
* **Closing a PO**: when everything is dispatched the PO shows *Fully dispatched / awaiting closure*;
  an authorised user clicks *Close PO*. If the customer cancels the balance use *Short-close* with a
  reason.
* **PO book** shows the familiar po2 columns (PRODUCED, DISPATCHED, PENDING QTY, DELAY/EARLY BY, STOCK…)
  — all calculated.

## Production & quality
* **Record production**: date, shift, heat, item or PO line, quantity. Weight = qty × unit weight.
* **Monthly plan (AMS)**: plan quantities per item; actual and achievement update automatically.
* **Targets**: monthly/day targets used by dashboards and SQPDCM.
* **Safety log**: record accidents, incidents and near misses (feeds SQPDCM *S*).
* **Quality inspection**: pick the production entry, enter inspected quantity and rejections per
  defect (reason, root cause, corrective action). Rejected castings leave finished-goods stock and the
  PO's produced quantity (good basis).

## HR
* **Employees** (no pay data), **Attendance** (daily sheet; output for contract workers), **Salary
  structures** and **Wage estimate** (HR managers only). The wage estimate is not a payroll.

## IT
Assets, IP addresses, services (with automatic health checks), backups, licences, maintenance and the
application log.

## Notifications
*Alert centre* lists active alerts by department with severity; acknowledge or resolve them. Alerts
resolve automatically when the condition clears (e.g. stock replenished). *Preferences* lets you mute
categories or set a minimum severity.
