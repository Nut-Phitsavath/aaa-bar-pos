# Two Warehouses (Big / Small) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A per-till `stock_mode` setting that, when `two`, splits stock into a Big warehouse (`mainStock`) and a Small warehouse (`subStock`), with moves, deductions, counts and four report pieces; `single` stays exactly as today.

**Architecture:** One `Setting` row decides the mode. Sales keep deducting `subStock` through `lib/stock.ts`. New pure helpers in `lib/stock-mode.ts` and `lib/stock-out.ts` hold the rules and the report maths (tested with `node --test`); routes under `/api/inventory/*` and `/api/reports/*` inherit the existing `/inventory` access tick.

**Tech Stack:** Next.js (read `node_modules/next/dist/docs/` before route work), Prisma 5 + SQLite, `node:test`, Playwright situations.

**Spec:** `docs/superpowers/specs/2026-12-12-two-warehouses-design.md`

## Global Constraints

- `stock_mode` missing or `single` = today's behaviour, byte for byte on every screen and route.
- Names: **Big warehouse / ສາງໃຫຍ່**, **Small warehouse / ສາງນ້ອຍ** (Lao strings through the lao-ui skill).
- Stock in the database is in BASE units (ml, g, each); screens convert with the existing `toBase` / `fromBase`. Round with `STOCK_DP` from `lib/stock.ts`.
- Big (`mainStock`) never goes below 0. Small (`subStock`) may.
- Small target = `Ingredient.maxStockSub`. Big reorder level = `Ingredient.minStock`.
- Cost on a transaction = `quantity * (ingredient.cost / purchaseMultiplier)` (cost is per purchase unit), as in `app/api/reports/variance/route.ts:74`.
- Store codes in `StockTransaction.fromStore/toStore` and the new `StockCount.store`: `'MAIN'` (Big), `'SUB'` (Small).
- UI follows the AAA look (memory `aaa-look`); touch till has no keyboard, so number entry uses the existing on-screen keypad.
- Only schema change: nullable `StockCount.store` (spec said none; a count needs to say which store it counted for the variance column). Follow the pos-till-ops skill for the migration.

## Review Focus

1. Moving Small → Big more than Small holds: refuse (you cannot return what is not on the shelf), even though sales may push Small negative.
2. Switching `stock_mode` off while any `mainStock > 0`: refuse with a message; stock is never silently lost.
3. A "Stock out" date range that starts before the till switched to `two`: old `DEPOSIT` rows carry `toStore: 'MAIN'` while they went into `subStock`; the report must count deliveries by `type`, not by store, and must not show them as moves.
4. Kip till (setting absent) after update: dashboard, inventory, count, variance and export look and behave as today; the full e2e suite stays green.
5. Fractional quantities (2.4 bottles in ml): moves and suggestions round to `STOCK_DP` and never produce `-0` or `0.30000000004` on screen.

---

### Task 1: Mode, reasons and move rules (pure)

**Files:**
- Create: `lib/stock-mode.ts`
- Test: `lib/stock-mode.test.ts`

**Interfaces:**
- Produces:
  - `type StockMode = 'single' | 'two'`; `parseStockMode(value: string | null | undefined): StockMode` (anything but `'two'` → `'single'`)
  - `getStockMode(): Promise<StockMode>`: reads `Setting` key `stock_mode` via `@/lib/prisma` (same pattern as `lib/shop-currency.ts`). Keep it out of the pure test path (dynamic import or a separate tiny server file `lib/stock-mode-server.ts` if `node --test` cannot load Prisma).
  - `STOCK_REASONS = ['PERSONAL_USE','BROKEN','ACCIDENT','COUNT_DIFFERENCE','OTHER'] as const`, `type StockReason`, `isStockReason(v: unknown): v is StockReason`
  - `suggestMove(target: number, small: number, big: number): number` = `max(0, min(big, target - small))`, rounded to `STOCK_DP`
  - `checkMove(dir: 'TO_SMALL' | 'TO_BIG', qty: number, big: number, small: number): null | 'BAD_QTY' | 'NOT_ENOUGH_BIG' | 'NOT_ENOUGH_SMALL'`
  - `checkDeduct(qty: number, big: number): null | 'BAD_QTY' | 'NOT_ENOUGH_BIG'`
  - `canSwitchOff(totalBig: number): boolean` (true only when `totalBig <= 0`)

- [ ] **Step 1: Write failing tests** in the style of `lib/voids.test.ts`:
  - `parseStockMode('two') === 'two'`, `parseStockMode(undefined) === 'single'`, `parseStockMode('TWO') === 'single'`
  - `isStockReason('PERSONAL_USE')` true, `isStockReason('DUPLICATE')` false
  - `suggestMove(12, 5, 20) === 7`; `suggestMove(12, -2, 20) === 14`; `suggestMove(12, 5, 3) === 3`; `suggestMove(12, 15, 20) === 0`; `suggestMove(1, 0.7, 5) === 0.3` (no float noise)
  - `checkMove('TO_SMALL', 5, 4, 0) === 'NOT_ENOUGH_BIG'`; `checkMove('TO_SMALL', 4, 4, -3) === null`; `checkMove('TO_BIG', 2, 0, 1) === 'NOT_ENOUGH_SMALL'`; `checkMove('TO_BIG', 1, 0, -1) === 'NOT_ENOUGH_SMALL'`; `checkMove('TO_SMALL', 0, 4, 0) === 'BAD_QTY'`; `checkMove('TO_SMALL', NaN, 4, 0) === 'BAD_QTY'`
  - `checkDeduct(3, 2) === 'NOT_ENOUGH_BIG'`, `checkDeduct(2, 2) === null`, `checkDeduct(-1, 2) === 'BAD_QTY'`
  - `canSwitchOff(0)` true, `canSwitchOff(0.001)` false
- [ ] **Step 2:** Run `node --experimental-strip-types --test lib/stock-mode.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `lib/stock-mode.ts`.
- [ ] **Step 4:** Run the same command. Expected: PASS. Then `npm test`: all pass.
- [ ] **Step 5: Commit** `feat(stock): two-warehouse mode rules`

### Task 2: Setting switch

**Files:**
- Modify: `app/api/settings/route.ts` (POST)
- Modify: `app/settings/page.tsx`
- Modify: `lib/translations.ts` (en + lo)

**Interfaces:**
- Consumes: `parseStockMode`, `canSwitchOff` (Task 1)
- Produces: `GET /api/settings` returns `stock_mode` when set; POST accepts `stock_mode: 'single' | 'two'`, returns 400 `{ error: 'BIG_NOT_EMPTY' }` when switching to `single` while `sum(mainStock) > 0`, 400 `BAD_STOCK_MODE` for any other value.

- [ ] **Step 1:** In POST, before the upsert loop: if `updates.stock_mode` is present, validate it, and for `'single'` aggregate `prisma.ingredient.aggregate({ _sum: { mainStock: true } })` and refuse when `!canSwitchOff(sum)`.
- [ ] **Step 2:** Settings page: one switch "Two warehouses (Big / Small)" with a one-line explanation, shown to whoever can open Settings. Show the `BIG_NOT_EMPTY` error as "Move or count the Big warehouse to 0 first."
- [ ] **Step 3: Verify:** `npm run build` passes; in the running app, switch on, reload, still on; put stock in Big (after Task 4) and switching off is refused.
- [ ] **Step 4: Commit** `feat(settings): two-warehouse switch`

### Task 3: Count store column, counts and adjust per store, deliveries into Big

**Files:**
- Modify: `prisma/schema.prisma` (`StockCount`: add `store String?` with a `///` comment)
- Create: `prisma/migrations/20261212120000_stock_count_store/migration.sql` (`ALTER TABLE "StockCount" ADD COLUMN "store" TEXT;`)
- Modify: `app/api/inventory/stock-count/route.ts`, `app/api/inventory/shop-adjust/route.ts`, `app/api/inventory/deposit/route.ts`

**Interfaces:**
- Consumes: `getStockMode`, `isStockReason` (Task 1)
- Produces:
  - `POST /api/inventory/stock-count` body gains `store?: 'MAIN' | 'SUB'` (default `'SUB'`; `'MAIN'` only accepted in two mode, else 400 `BAD_STORE`). Reads/writes `mainStock` or `subStock` accordingly; `StockCount.store` saved; the adjustment transaction uses `fromStore`/`toStore` = that store and `reason: 'COUNT_DIFFERENCE'` in two mode (keep `'COUNTING_ERROR'` in single mode).
  - `POST /api/inventory/shop-adjust` body gains `store?` the same way; in two mode `reason` must pass `isStockReason` (400 `BAD_REASON`); single mode keeps free text.
  - `POST /api/inventory/deposit`: in two mode increments `mainStock`; single mode unchanged.

- [ ] **Step 1:** Schema + migration; run the migration on a COPY of dev.db per pos-till-ops, then `npx prisma generate`.
- [ ] **Step 2:** Route changes as above.
- [ ] **Step 3: Verify:** `npm run build`; with mode `single`, run `npm run e2e:situations`: same pass count as before the branch (record it first). With mode `two`, by hand: deposit 2 bottles → Big +2, Small unchanged; count Big → only `mainStock` changes and `StockCount.store = 'MAIN'`.
- [ ] **Step 4: Commit** `feat(stock): counts and adjustments per warehouse; deliveries into Big`

### Task 4: Move and deduct routes

**Files:**
- Create: `app/api/inventory/move/route.ts`
- Create: `app/api/inventory/deduct/route.ts`

**Interfaces:**
- Consumes: `getStockMode`, `checkMove`, `checkDeduct`, `isStockReason` (Task 1)
- Produces:
  - `POST /api/inventory/move` `{ ingredientId, quantity (base units), direction: 'TO_SMALL' | 'TO_BIG' }` → 200 `{ ingredient, transaction }`; 400 with the `checkMove` code; 409 `NOT_TWO_MODE` when mode is `single`. Transaction: `type: 'MOVE'`, `fromStore`/`toStore` MAIN/SUB, `cost` per Global Constraints, `userId` from `getSessionUser()`.
  - `POST /api/inventory/deduct` `{ ingredientId, quantity, reason, notes? }` → decrements `mainStock`; `type: 'DEDUCT'`, `fromStore: 'MAIN'`, `reason`, `cost`. Same error shape.
  - Both read the ingredient and write inside one `prisma.$transaction(async tx => …)`, checking against the fresh row (the old route at `git show ab6d6d6^:app/api/stock-transactions/route.ts` is the shape to restore, minus its Small-can't-go-negative check).

- [ ] **Step 1:** Implement both routes. `/api/inventory/*` is already behind the `/inventory` tick (`lib/access.ts:36`, prefix match); confirm a role without it gets 403 on both.
- [ ] **Step 2: Verify** with curl against the running app (signed-in cookie): move 3 to Small with Big 2 → 400 `NOT_ENOUGH_BIG`; move 2 → Big 0, Small +2; deduct with `reason: 'PERSONAL_USE'` → `cost` filled.
- [ ] **Step 3: Commit** `feat(stock): move between warehouses and deduct from Big`

### Task 5: Inventory screens in two mode

Use the impeccable skill (AAA look) and lao-ui for every new string.

**Files:**
- Modify: `app/inventory/page.tsx` (it still has a `SUB`/`MAIN` tab state at line 86 and `minStockSub`/`maxStockSub` form fields from before the merge: reuse them, don't add parallel ones)
- Create: `components/inventory/move-sheet.tsx`, `components/inventory/deduct-dialog.tsx`
- Modify: `components/inventory/shop-adjust-dialog.tsx`, `app/inventory/count/page.tsx`, `lib/translations.ts`

**Interfaces:**
- Consumes: Task 2 setting via `GET /api/settings`; Task 3/4 routes; `suggestMove`, `STOCK_REASONS`.
- Produces: no exports used elsewhere.

- [ ] **Step 1:** List in two mode: columns Big, Small, Small target (`maxStockSub`); item form shows "Small target" (`maxStockSub`) and "Reorder at (Big)" (`minStock`). Single mode renders exactly as now.
- [ ] **Step 2:** Move sheet: opened from a page button ("Move to Small") listing every item with `suggestMove(...) > 0` pre-filled and editable on the keypad, submitting one `/move` call per changed row; plus a per-row Move action with a direction toggle. Keeps scroll position on close.
- [ ] **Step 3:** Deduct dialog (Big): quantity on keypad + reason chips from `STOCK_REASONS` (no `COUNT_DIFFERENCE`). Shop-adjust and count page: reason chips instead of free text in two mode; count page gets a Big / Small switch at the top that sets `store`.
- [ ] **Step 4: Verify** at phone, tablet and desktop widths (ask the user for `/efficient-browser full` for sign-off): two mode full flow (deliver → move → sell on the till → count Small with a reason); single mode screens unchanged; Lao labels not clipped.
- [ ] **Step 5: Commit** `feat(inventory): Big and Small warehouse screens`

### Task 6: Reports

**Files:**
- Create: `lib/stock-out.ts`, `lib/stock-out.test.ts`, `app/api/reports/stock-out/route.ts`, `components/reports/stock-out.tsx`
- Modify: `app/api/dashboard/stats/route.ts:48`, `app/dashboard/page.tsx` (tile), `app/api/reports/variance/route.ts` + `components/reports/variance.tsx` (store column), `app/api/reports/export-inventory/route.ts` (two columns), `app/reports/page.tsx` (new tab next to Variance, same `!isStaff` guard), `lib/translations.ts`

**Interfaces:**
- Consumes: `getStockMode`, `STOCK_REASONS`
- Produces: `stockOutRows(txs: { ingredientId: string; type: string; quantity: number; fromStore: string | null; toStore: string | null; reason: string | null; cost: number | null }[], counts: { ingredientId: string; difference: number; store: string | null }[]): Record<string, { movedToSmall: number; movedToBig: number; sold: number; deducted: Partial<Record<StockReason, { qty: number; cost: number }>>; countDiff: { big: number; small: number } }>`. `sold` = SALE − SALE_VOID − RETURN_UNOPENED_STOCK, ± EXCHANGE/EXCHANGE_REVERSE (check sign conventions in `lib/stock.ts` callers); `DEPOSIT` rows are ignored.

- [ ] **Step 1: Failing tests** for `stockOutRows`: a MOVE MAIN→SUB of 48 → `movedToSmall 48`; SALE 45 + SALE_VOID 1 → `sold 44`; DEDUCT PERSONAL_USE qty 0.5 cost 450 → `deducted.PERSONAL_USE = { qty: 0.5, cost: 450 }`; a `DEPOSIT` with `toStore 'MAIN'` changes nothing; a count `{ difference: -2, store: 'SUB' }` → `countDiff.small === -2`; a count with `store: null` counts as Small.
- [ ] **Step 2:** `node --experimental-strip-types --test lib/stock-out.test.ts` → FAIL; implement; → PASS.
- [ ] **Step 3:** Route `GET /api/reports/stock-out?startDate&endDate` (same date handling as the variance route) and the table component (quantities in purchase units via `formatStock`, cost in the till currency). Dashboard tile split, variance store column, export columns: all only in two mode.
- [ ] **Step 4: Verify:** `npm test`, `npm run build`; by hand in two mode, numbers in Stock out match the moves/sales/deducts done in Task 5's check; single mode dashboard/reports unchanged.
- [ ] **Step 5: Commit** `feat(reports): warehouse split on dashboard, variance, export and Stock out`

### Task 7: Situation test and release check

**Files:**
- Create: `e2e/situations/two-warehouses.spec.ts` (follow the existing situation files' setup)

- [ ] **Step 1:** One situation: set `stock_mode=two`, deliver 10 into Big, move 4 to Small, sell 1 on the till, deduct 1 personal use from Big, count Small at 2 with reason BROKEN; assert Big 5, Small 2, Stock out row shows moved 4, sold 1, personal 1, count −1. Reset the setting after.
- [ ] **Step 2:** `npm run e2e:situations`: all pass (previous count + 1).
- [ ] **Step 3:** Run `UPDATE-SHOP` against the local baht till (`D:\projects\aaa-bar-pos-baht`, memory `local-baht-till`) from this branch's pushed state, or rehearse with a copy per pos-till-ops: the `stock_count_store` migration applies cleanly and stock figures are unchanged.
- [ ] **Step 4: Commit** `test(e2e): two-warehouse situation`
