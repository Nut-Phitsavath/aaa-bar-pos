# Requirements — AAA Restaurant & Discotheque

Migrated from the project Google Sheet (`All_Requirements`). Bugs and change requests live in GitHub Issues.

## Index

| ID | Feature | Priority | Exists? |
|---|---|---|---|
| [REQ-TAB-001](#req-tab-001) | Visual Floor Plan & Table Maps | Must Have | Yes |
| [REQ-TAB-002](#req-tab-002) | Table Operations (Split/Merge/Transfer) | Must Have | Yes |
| [REQ-TAB-003](#req-tab-003) | Bill Timestamp Metadata | Must Have | Yes |
| [REQ-ORD-001](#req-ord-001) | Streamlined Web Menu & Modifiers | Must Have | TBD |
| [REQ-ORD-002](#req-ord-002) | Order Cancellation & Void Audit Log | Must Have | Yes |
| [REQ-ORD-003](#req-ord-003) | Assign each order to a waiter | Must Have | Yes |
| [REQ-ORD-004](#req-ord-004) | 1 table can have many Payment methods | Must Have | Yes |
| [REQ-EXC-001](#req-exc-001) | Package Item Exchange Engine | High | Yes |
| [REQ-EXC-002](#req-exc-002) | Item Exchange Audit Log | High | Yes |
| [REQ-REST-001](#req-rest-001) | Unconsumed Package Drink Restock | High | No |
| [REQ-DISC-001](#req-disc-001) | Per-Table Discount (% & Fixed Amount) | Must Have | Yes |
| [REQ-DISC-002](#req-disc-002) | Owner VIP / Eat Free Table Setting | Must Have | Yes |
| [REQ-PAY-001](#req-pay-001) | Main THB & Multi-Currency Bill Display | Must Have | Yes |
| [REQ-PAY-002](#req-pay-002) | Historical Exchange Rate Integrity | Must Have | Yes |
| [REQ-PAY-003](#req-pay-003) | Flexible Payment (Pay Front vs Pay Later) | Must Have | Yes |
| [REQ-PAY-004](#req-pay-004) | BCEL OnePay API Integration | Must Have | Yes |
| [REQ-PAY-005](#req-pay-005) | Bill setting, attached to user, so user can choose which currency is the main one for them | Must Have | No |
| [REQ-INV-001](#req-inv-001) | Recipe-Linked Inventory Deduction | Must Have | Yes |
| [REQ-INV-002](#req-inv-002) | Print Inventory Audit Sheet | High | Yes |
| [REQ-REP-001](#req-rep-001) | Individual Staff / Waiter Performance & Shift Report | High | TBD |
| [REQ-REP-002](#req-rep-002) | Cancelled Orders & Void Audit Report | Must Have | Yes |
| [REQ-REP-003](#req-rep-003) | Daily Z-Report & Cash Reconciliation | Must Have | Yes |
| [REQ-SHW-001](#req-shw-001) | Database must be able to use for 3 devices | Must Have | No |
| [REQ-TAB-004](#req-tab-004) | Booked table asks before opening | High | Yes |
| [REQ-ORD-005](#req-ord-005) | Void a line from the Pay screen | Must Have | Yes |
| [REQ-ORD-006](#req-ord-006) | Waiters never sign in | Must Have | Yes |
| [REQ-PAY-006](#req-pay-006) | Choose the QR when printing the bill | Must Have | Yes |
| [REQ-PAY-007](#req-pay-007) | Bank name on the bill | High | Yes |
| [REQ-PAY-008](#req-pay-008) | Printed OnePay QR confirms by itself | Must Have | No |
| [REQ-PAY-009](#req-pay-009) | Remove tax (VAT) | Must Have | Yes |
| [REQ-INV-003](#req-inv-003) | One stock figure (warehouse and shop merged) | Must Have | Yes |
| [REQ-INV-004](#req-inv-004) | Lao names for warehouse items | High | TBD |
| [REQ-REP-004](#req-rep-004) | Day's debt on Dashboard and Reports | Must Have | Yes |
| [REQ-REP-005](#req-rep-005) | Accounting role (ພະນັກງານບັນຊີ) | Must Have | Yes |
| [REQ-PAY-010](#req-pay-010) | Split a bill evenly | High | Yes |
| [REQ-PAY-011](#req-pay-011) | Refund a bill from an earlier night | High | Yes |
| [REQ-PAY-012](#req-pay-012) | Tabs page for desktop | High | Yes |
| [REQ-ORD-007](#req-ord-007) | Voids need a manager PIN | Must Have | Yes |
| [REQ-ORD-008](#req-ord-008) | Menu order without lag | High | Yes |
| [REQ-TAB-005](#req-tab-005) | Warning when a shift was left open | High | Yes |
| [REQ-TAB-006](#req-tab-006) | Floor plan editor for desktop | High | Yes |
| [REQ-INV-005](#req-inv-005) | Kept bottles (ຝາກຂວດ) | High | Yes |
| [REQ-REP-006](#req-rep-006) | Cost of each sale kept when it was rung up | High | Yes |
| [REQ-REP-007](#req-rep-007) | Report days run 06:00 to 05:59 | Must Have | Yes |
| [REQ-SHW-002](#req-shw-002) | Sign-in and staff safeguards | Must Have | Yes |

## Table Management

### REQ-TAB-001
**Visual Floor Plan & Table Maps**

- **Priority:** Must Have
- **Source:** SambaPOS4 Streamlined Core
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Interactive layout showing indoor, outdoor, VIP rooms with live status (Free, Occupied, Bill Requested).

### REQ-TAB-002
**Table Operations (Split/Merge/Transfer)**

- **Priority:** Must Have
- **Source:** SambaPOS4 Streamlined Core
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Ability to split bills by item, merge tables together, or transfer items/tables.

### REQ-TAB-003
**Bill Timestamp Metadata**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Print and display Table Name, Walk-in Open Timestamp, and Table Checkout Close Timestamp on every bill.

### REQ-TAB-004
**Booked table asks before opening**

- **Priority:** High
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Tapping a booked table shows who booked it and for what time, and asks staff to confirm the guests arrived. Confirming clears the booking and opens the bill.

### REQ-TAB-005
**Warning when a shift was left open**

- **Priority:** High
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

If the open shift is more than 12 hours old, the floor plan shows a warning with an End Shift button, so a new night does not run on yesterday's shift.

### REQ-TAB-006
**Floor plan editor for desktop**

- **Priority:** High
- **Source:** Desktop review (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Areas are listed down the left, the chosen area's tables show as tiles, and tapping a tile opens an edit panel beside them (a sheet on a phone). Seats use plus and minus buttons. Dragging a tile reorders it without lag; dropping it on another area moves the table there. A table with an open bill cannot be removed, and the panel says why.


## Order & Menu

### REQ-ORD-001
**Streamlined Web Menu & Modifiers**

- **Priority:** Must Have
- **Source:** SambaPOS4 Streamlined Core
- **Pricing & impact:** Included in Base Package
- **Already exists:** TBD

Touch-friendly categories, sub-items, portion sizes, and custom preparation notes (e.g., No MSG, Extra Spicy).

### REQ-ORD-002
**Order Cancellation & Void Audit Log**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Handling duplicate orders (e.g. 2 staff keying same table). Requires mandatory void reason selection. Keeps complete audit history of all cancelled orders.

> **Comment:** Just Cancel it in the cart?

### REQ-ORD-003
**Assign each order to a waiter**

- **Priority:** Must Have
- **Source:** SambaPOS4
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Instead of login, use assign to waiter as a way to make report of the waiter performance, how much he had sold, orders, etc. 
One table can have many waiter, if the waiter take order from any table assign them to that table for that set of order only, new order for the table can be for other waiter

### REQ-ORD-004
**1 table can have many Payment methods**

- **Priority:** Must Have
- **Source:** SambaPOS4 + BCEL OnePay
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Ex: pay cash first 500,000 kips
The test 1,000,000 pay using OnePay

### REQ-ORD-005
**Void a line from the Pay screen**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Staff can void any line straight from the Pay screen, with the same reason and restock as the order ticket. This replaces the Return feature: if a customer doesn't want something, void the line and re-order if needed. A package is voided whole and re-ordered smaller.

> **Comment:** Return feature removed

### REQ-ORD-006
**Waiters never sign in**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Waiters are named on orders (REQ-ORD-003) but cannot sign in: they are hidden from the PIN screen and the server refuses them.

### REQ-ORD-007
**Voids need a manager PIN**

- **Priority:** Must Have
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Voiding a line or a whole round asks for a manager PIN, and the void report records who approved it. Settings has a switch to turn this off (on by default).

### REQ-ORD-008
**Menu order without lag**

- **Priority:** High
- **Source:** Desktop review (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Reordering the menu keeps the two lists (categories, then the items of the chosen category). Dragging no longer stutters: only the held row moves and a gold line shows where it will land. Tapping an item shows up and down arrows for one-step moves on the touch screen. Each move saves at once.


## Item Exchange

### REQ-EXC-001
**Package Item Exchange Engine**

- **Priority:** High
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Dedicated button on Table View allowing staff to swap package items (e.g., 15 Winecooler, 2 beer lao, for 4 Water). If Src >= Target price, 0 extra charge & retain profit. If Src < Target price, charge customer price difference.

### REQ-EXC-002
**Item Exchange Audit Log**

- **Priority:** High
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** VIP Package Addition
- **Already exists:** Yes

Log all item swap events attached to that specific table session (Who exchanged, items, price difference, timestamp).

### REQ-REST-001
**Unconsumed Package Drink Restock**

- **Priority:** High
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** VIP Package Addition
- **Already exists:** No

Upon table cleanup, staff count unopened/unconsumed drinks left at table. Staff input count via Table View to restock physical inventory. Restock restricted ONLY to items ordered on that table's cart.

> **Comment:** Inventory can add / reduce the amount, but this is needed in cashier level
> 
> Removed Nov 2026 (on-site feedback): staff void the line instead, see REQ-ORD-005.


## Discounts & VIP

### REQ-DISC-001
**Per-Table Discount (% & Fixed Amount)**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Apply discount per table bill either by percentage (%) or fixed THB amount. Percentage discount rounds up (e.g. 2,499.5 THB -> 2,500 THB).

> **Comment:** Have to apply per table too

### REQ-DISC-002
**Owner VIP / Eat Free Table Setting**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Special Owner VIP mode. Deducts physical inventory stock for ordered items, but sets total bill payable amount to 0 THB (Logged under Owner VIP Comped Account).

> **Comment:** Have to apply to table


## Payment & Currency

### REQ-PAY-001
**Main THB & Multi-Currency Bill Display**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Main currency is THB. Bill displays total in THB, with converted LAK (Lao Kip) and Exchange Rate at bottom. Toggle in settings to display USD equivalent.

### REQ-PAY-002
**Historical Exchange Rate Integrity**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Exchange rates configured in settings. Changing rates today MUST NOT retroactively modify past closed bills or historical sales reports. Rates are locked per transaction.

### REQ-PAY-003
**Flexible Payment (Pay Front vs Pay Later)**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Support Pay-at-Front (immediate checkout via Cash/BCEL QR) and Pay-Later (VIP tab / House account deferred payment settled post-shift).

### REQ-PAY-004
**BCEL OnePay API Integration**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Generate dynamic BCEL OnePay QR code on screen for exact bill total. Webhook automatically verifies payment, completes ticket, and prints receipt.

> **Comment:** Need to let the owner finish the Bank API Docs

### REQ-PAY-005
**Bill setting, attached to user, so user can choose which currency is the main one for them**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** No

A setting for which currency is main, kip or baht; the other prints as the sub line on the bill. It works per device, because the two computers on site need different settings (one kip-main, one baht-main). Prices are stored in kip. Cash input, change, the customer display and the printed bill follow the main currency. Closed bills keep the rate they were settled at. Existing baht prices and history need a migration plan, with a database backup first.

> **Comment:** Deferred: baht version finished first. Fix the OnePay kip amount bug together with this.

### REQ-PAY-006
**Choose the QR when printing the bill**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Print bill asks which QR to print: BCEL OnePay dynamic QR (amount built in, the bank confirms it) or the bar's regular bank transfer QR (customer types the amount, staff check the slip). The QR set in Settings is highlighted as the default.

### REQ-PAY-007
**Bank name on the bill**

- **Priority:** High
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

A Settings field next to the Store Transfer QR upload for the bank name and account name/number. It prints above the bank QR and shows in the QR pop-up so staff can tell the customer. The OnePay QR is labelled BCEL OnePay.

### REQ-PAY-008
**Printed OnePay QR confirms by itself**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** No

When a customer pays the OnePay QR printed on the bill, the till checks with BCEL and closes the bill, so staff don't record it by hand (and risk recording it twice).

> **Comment:** Waiting for the BCEL API. Today only the QR open on the Pay screen is checked.

### REQ-PAY-009
**Remove tax (VAT)**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

No tax anywhere: the setting, order totals, the printed bill, the Z report and the report cards. Old bills still load.

### REQ-PAY-010
**Split a bill evenly**

- **Priority:** High
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

On the Pay screen, Split evenly asks how many people (2 to 10) and fills in each person's share of what is still owed. Each share is an ordinary payment by cash, QR or transfer. If the bill does not divide exactly, the first people pay 1 baht more; if someone pays more or less, the difference is spread over the people left.

### REQ-PAY-011
**Refund a bill from an earlier night**

- **Priority:** High
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

A manager can refund a bill from an earlier night. The cash goes out of tonight's drawer, the earlier night's Z report keeps its takings, and the old bill stays closed.

### REQ-PAY-012
**Tabs page for desktop**

- **Priority:** High
- **Source:** Desktop review (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Customers who owe are listed on the left, oldest debt first; the chosen customer's unpaid bills show on the right with Take Payment in the same place every time. The totals sit in the page header. On a phone the list and the bills are two steps.


## Inventory & Audit

### REQ-INV-001
**Recipe-Linked Inventory Deduction**

- **Priority:** Must Have
- **Source:** SambaPOS4 Streamlined Core
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Recipe link deducts raw ingredients and packaged goods (e.g. 1 Heineken Set = 50 bottles deducted) automatically upon order.

### REQ-INV-002
**Print Inventory Audit Sheet**

- **Priority:** High
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Provide a 'Print Inventory Audit Sheet' button for Head Inventory Manager to print physical stock checklist per shift to quickly spot unkeyed/missing items.

### REQ-INV-003
**One stock figure (warehouse and shop merged)**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Warehouse (main) and shop (sub) stock are merged into one figure. Sales, stock counts, the audit sheet, exports and the variance report all use it. Withdraw/transfer between the two is removed.

> **Comment:** Data migration: back up the till database before updating.

### REQ-INV-004
**Lao names for warehouse items**

- **Priority:** High
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** TBD

Each warehouse item carries its Lao name.

> **Comment:** Data entry by the owner, no code needed.

### REQ-INV-005
**Kept bottles (ຝາກຂວດ)**

- **Priority:** High
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

A set that holds a whole bottle of spirit can be kept for a named customer. Staff pick how much is left, the till gives a tag number to write on the bottle, and it is kept for 30 days. The Kept bottles page finds a bottle by name, phone or tag. Pouring puts a 0 baht line on that night's bill; Finished takes it off the shelf; an expired bottle can be kept 30 more days. No stock moves: the bottle left stock when the set was sold.

> **Comment:** New database table: back up the till database before updating.


## Reports & Performance

### REQ-REP-001
**Individual Staff / Waiter Performance & Shift Report**

- **Priority:** High
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** TBD

Detailed report per staff member per shift (Total sales processed, tables served, voids/cancellations count, discounts given).

> **Comment:** Current POS is not per shift I think

### REQ-REP-002
**Cancelled Orders & Void Audit Report**

- **Priority:** Must Have
- **Source:** Custom Lao VIP Requirement
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Dedicated manager report listing all cancelled/voided items, staff name, table, time, and void reason.

> **Comment:** Add Cancel data in the report

### REQ-REP-003
**Daily Z-Report & Cash Reconciliation**

- **Priority:** Must Have
- **Source:** SambaPOS4 Streamlined Core
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

End-of-day summary breaking down sales by payment method (Cash, BCEL QR, Pay Later VIP Tab, Owner VIP Comped).

### REQ-REP-004
**Day's debt on Dashboard and Reports**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Dashboard and Reports show the debt (ໜີ້) run up on customer tabs, using the same rule as the Z report so the three figures match.

### REQ-REP-005
**Accounting role (ພະນັກງານບັນຊີ)**

- **Priority:** Must Have
- **Source:** On-site feedback (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

The STAFF role becomes Accounting: Dashboard and Reports, no Warehouse pages and no stock reports, read-only menu, settings and promotions. Enforced on the server, not only by hiding links. Manager keeps everything, including the warehouse.

> **Comment:** Owner to confirm whether Accounting also takes payments at the till (it can today). Changed 23 Nov 2026 (owner's call): STAFF no longer opens Dashboard, Reports or Users; the report data stays reachable so closing a shift still shows the Z.

### REQ-REP-006
**Cost of each sale kept when it was rung up**

- **Priority:** High
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Each line stores what it cost to pour when it was sent (recipe times ingredient cost at the time), so a later recipe or price change does not rewrite a past night's cost of sales. Lines from before this change use today's recipe.

> **Comment:** New database column: back up the till database before updating.

### REQ-REP-007
**Report days run 06:00 to 05:59**

- **Priority:** Must Have
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

A report date covers the whole night, from 06:00 to 05:59 the next morning, so sales after midnight count toward the night they belong to.


## Server & Hardware

### REQ-SHW-001
**Database must be able to use for 3 devices**

- **Priority:** Must Have
- **Source:** SambaPOS4 Streamlined Core
- **Pricing & impact:** Included in Base Package
- **Already exists:** No

They have total of 3 devices, 1 use as main the rest access that one
Might need dedicated server for this

> **Comment:** Simple DB, forgot the name can't do multiple read & write

### REQ-SHW-002
**Sign-in and staff safeguards**

- **Priority:** Must Have
- **Source:** Situation tests (Nov 2026)
- **Pricing & impact:** Included in Base Package
- **Already exists:** Yes

Five wrong PINs at sign-in lock that name for a minute. A waiter who has been switched off can no longer have rounds sent under their name. The unused one-PIN-per-role sign-in route is removed.
