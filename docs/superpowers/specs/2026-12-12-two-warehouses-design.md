# Two warehouses (Big / Small) for the baht till

## Why

AAA runs two tills, each its own install with its own database. The kip till
keeps one stock figure (merged in Nov 2026, migration
`20261113130000_merge_stock`). The baht till, open 24 hours, wants stock split
in two: everything delivered goes into a locked **Big warehouse**, and each day
the manager moves what the bar will sell into the **Small warehouse**. Sales
come off the Small warehouse. At the end of the day the manager counts the
Small warehouse and moves more stock over.

Requirements come from the owner's brother (Dec 2026).

## Goals

- One setting per till turns two warehouses on. The baht till has it on, the kip till has it off.
- Names: **Big warehouse / ສາງໃຫຍ່** and **Small warehouse / ສາງນ້ອຍ**.
- Big warehouse (manager only, through the existing inventory screen tick):
  - receive delivery (with cost), into Big
  - move Big → Small, and Small → Big
  - deduct with a reason from a fixed list: personal use, broken, accident, other
  - count / correct
- Small warehouse:
  - sales deduct from it (as today) and it **may go below zero**
  - it never goes up on its own: only by a move from Big or by a count correction
  - end-of-day count with a reason for each difference
  - a target amount per item, used to suggest "move N from Big"
- Units stay as they are today: recipes deduct in base units (ml), stock shows in purchase units.

## Non-goals

- No kept-bottles changes (they say they won't use it).
- No shot items or unit conversion screen.
- No general "locations" model, no third store.
- No PIN for moves or deductions: opening the page already needs manager rights.

## Anti-goals

- The kip till must look and behave exactly as today with the setting off.
- No update may change either till's stock numbers.

## Approaches

- **A. Bring back the two columns behind a per-till setting (picked).**
  Big = `Ingredient.mainStock` (still in the schema, 0 on every row),
  Small = `Ingredient.subStock` (what sales already take from). Smallest
  change; the kip till is untouched.
- B. A general locations table. Works for any layout, but rewrites stock,
  counts and reports and moves both tills' stock in a migration. Nobody asked
  for a third store.
- C. A separate copy of the code for the baht till. Rejected: fixes stop
  reaching both tills.

## Design

### Setting

- `Setting` row `stock_mode` = `single` (default when missing) or `two`, read on the
  server like `currency` (`lib/shop-currency.ts`).
- Owner switches it in Settings. Switching on moves nothing: current stock is now called Small,
  Big starts at 0, and the manager does a first count of the Big warehouse. Switching off
  while Big holds stock is refused (or asks to move it to Small first), so stock is never lost.
- `mainStock`, `minStockSub`, `maxStockSub` and `StockTransaction.fromStore/toStore/reason`
  already exist. One schema change: nullable `StockCount.store` ('MAIN' / 'SUB'), so the
  variance report can say which store a count was in. Small target = `maxStockSub`.

### Stock rules

- `lib/stock.ts` `decrementStock` stays on `subStock` in both modes. Sales code is untouched.
- In two mode, a delivery (`/api/inventory/deposit`) adds to `mainStock`; in single mode to `subStock` as today.
- Move: new route bringing back the old `/api/stock-transactions` (see git `ab6d6d6^`),
  with one change: Big may not go below zero, Small may. Logged as a
  `StockTransaction` with `fromStore`/`toStore` `MAIN`/`SUB`.
- Deduct from Big: a fixed reason list in a small module like `lib/voids.ts`
  (`PERSONAL_USE`, `BROKEN`, `ACCIDENT`, `OTHER`), logged with cost so reports can show personal use at cost.
- Count: the existing count and `shop-adjust` paths gain a store (Big or Small). A count changes
  only the store it counts; it never touches the other. Both stores' counts use the same fixed
  reason list instead of free text, plus `COUNT_DIFFERENCE`.
- Suggested move = `target − Small`, capped at Big and never below 0. A negative Small is
  covered too, since it means stock was sold that the books never handed out.
- Sales never block on stock today (checked: no route compares `subStock` before a sale), so
  Small going below zero needs no change.
- Cost on deducts and moves goes in the existing `StockTransaction.cost` (item cost at that time).
- Access: Move, Deduct and both counts sit behind the existing `/inventory` screen tick
  (`lib/access.ts`). A role without it sees neither store.

### Screens (two mode only)

- Inventory list shows two columns, Big and Small, plus the Small target.
- A "Move to Small" sheet: suggested amounts (target − Small, capped at Big), editable on a keypad.
- Item row actions: Move, Deduct (Big), Count.
- Single mode: no visible change.

### Reports

All two-mode only; single mode reports stay as today. Same `/inventory` tick as the stats API uses now.

1. Dashboard: the "Low stock" tile splits into **Reorder (Big)**: Big below `minStock`, and
   **To move (Small)**: Small below its target.
2. Variance report (`/api/reports/variance`): a Big/Small column on each count difference.
3. Inventory export (`/api/reports/export-inventory`): Big and Small columns instead of one.
4. New Reports tab **Stock out**, for the chosen date range, one row per item:
   moved to Small, moved back to Big, sold (net of `SALE`, `SALE_VOID`, `EXCHANGE*`, `RETURN_UNOPENED_STOCK`
   rows, which `decrementStock` already logs), deducted per reason, and the count difference.
   Personal use shows its cost. Built from `StockTransaction` (plus `StockCount` for differences), no new tables.

   ```text
   Item         Moved  Sold  Broken  Personal   Short at count
   Beerlao       48     45     1        0          −2
   Johnnie Red    3   2.4     0     1 (฿450)        0
   ```

## Left to the builder

- Exact layout of the move sheet and list columns, following the AAA look and Impeccable.
- Lao wording beyond the two names (use the lao-ui skill).
- Which existing reports need a store column.
- Tests: setting off = today's behaviour; move rules; Small below zero; switching off with stock in Big.
