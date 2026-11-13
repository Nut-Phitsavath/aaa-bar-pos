# On-site Feedback (Baht Version) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the on-site feedback for the baht-main bar: change on the bill, readable thermal print, void instead of Return, one customer per bill, a QR choice when printing the bill, the booked-table check, one stock figure, Accounting permissions, debt on the dashboard, and no tax.

**Architecture:** Six parts, each on its own branch and shippable alone. The decisions go into small pure functions in `lib/` with `node:test` tests, and the screens and routes call them. Schema changes ship as Prisma migration files, which `npm run start` applies (`prestart` backs up, then runs `prisma migrate deploy`).

**Tech Stack:** Next.js (read `node_modules/next/dist/docs/` before touching routing or the proxy), Prisma + SQLite, Tailwind, `node --experimental-strip-types --test lib/*.test.ts` (`npm test`).

**Spec:** the on-site feedback notes (`feedback.md`, kept locally and not in git)

## Out of scope (decided 2026-11-13)

- **Kip as the main currency (feedback item 1).** The user chose to build a solid baht version first. The kip area gets its own plan later.
- **Lao names for warehouse items.** This is data entry by the owner, not code.

## Global Constraints

- Money is baht. Kip is only the rate in Settings plus the kip-total line on bills.
- Every new or changed Lao string follows the `lao-ui` skill: reuse existing terms from `lib/translations.ts`, add both `en` and `lo`, and list the strings for the user to review.
- The till is a touch screen with no keyboard. Any number entry uses `components/number-pad.tsx`.
- Schema changes are migration files (`prisma migrate dev --create-only`, then review the SQL). Never `db push` a till database. New columns are optional or have a default. Never drop a column that old bills read.
- Keep old database columns (tax, returns, `subStock`) so past bills and reports still load.
- Pop-ups and dialogs keep the page's scroll position and focus, and closing one returns to the same spot.
- Verify each task in the browser at the till's width (1512px) and at tablet width (1024px), plus `npx tsc --noEmit` and `npm test`.
- The user runs `git commit` and `git push`. A "Commit point" step means: stop, list the files, and suggest a message.

## Review Focus

1. **Two cash payments on one bill** (500 ฿, then 1,000 ฿ against a 1,320 ฿ balance). The change must be worked out per cash payment, not as "cash received − bill total". Test in Task 4.
2. **Reprinting a bill with a different QR.** The earlier pending OnePay payment must be cancelled, so only one live QR exists. Test in Task 7.
3. **A customer pays the printed OnePay QR, and staff also press Cash.** It must be refused, not booked twice. Test in Task 9.
4. **Stock merge on an item with a negative `subStock`** (oversold at the bar). The merged figure is the plain sum and can be negative. Test in Task 14.
5. **A waiter whose signed session cookie predates the change.** Their next request must be refused, not only their next sign-in. Test in Task 10 (`canOpen('WAITER', …)`), wired in Task 11.

---

## Part A: Quick fixes (branch `fix/on-site-quick`)

### Task 1: No English "s" on units

**Files:**
- Modify: `lib/units.ts` (the `plural` helper at ~line 97, and `counted` at ~line 206)
- Test: `lib/units.test.ts`

- [ ] **Step 1: Write the failing test.** `test('a unit is never pluralised with an English s')`: format `3` of an `EACH` item whose unit is `ຂວດ`, and also whose unit is `bottle`. Assert the results are `'3 ຂວດ'` and `'3 bottle'`. Run the same check on the hint text (the function that builds `counted`): it contains `ຂວດ`, not `ຂວດs`.
- [ ] **Step 2: Run `npm test` and confirm the new test fails.**
- [ ] **Step 3: Delete the plural rule in `lib/units.ts`.** `plural(n, unit)` returns `` `${n} ${unit}` ``, and `counted` uses `${unit}` with no `s`. Update the existing tests that expected "bottles".
- [ ] **Step 4: Run `npm test` and confirm everything passes.**

### Task 2: Ask before seating a booked table

**Files:**
- Modify: `app/tables/page.tsx` (`openTable` at ~line 292, the reservation clear at ~line 254)
- Modify: `lib/translations.ts`

**Interfaces:**
- Consumes: the existing table fields `reservedFor`, `reservedAt`, the `RESERVED` state, and the existing clear-reservation request at ~line 250.

- [ ] **Step 1: Add the confirm step.** In `openTable`, when the table's state is `RESERVED`, open an `AlertDialog` instead of opening the table. It shows who booked (`reservedFor`) and when (`reservedAt`, as `HH:mm`), and has two buttons: `guests_arrived` ("Guests arrived") and `cancel`.
- [ ] **Step 2: Wire the buttons.** "Guests arrived" clears the reservation (the same request as ~line 250), then continues the normal `openTable` flow. Cancel closes the dialog and leaves the booking alone.
- [ ] **Step 3: Add the strings.** Add `booked_by` ("Booked by {name} at {time}") and `guests_arrived`, in `en` and `lo`.
- [ ] **Step 4: Check in the browser.**
  - Book T1 for 19:00 and tap it. The dialog names the guest and the time.
  - Cancel: T1 is still booked.
  - Tap again and choose Guests arrived: the ticket opens and T1 is no longer booked.
- [ ] **Step 5: Commit point.**

### Task 3: Bold, black bill on the thermal printer

**Files:**
- Modify: `components/bill-receipt.tsx`

- [ ] **Step 1: Restyle the receipt for print.** Inside the receipt root, every text colour becomes `print:text-black`. Remove `opacity-*` and `italic` from the printed lines, or neutralise them with `print:opacity-100` and `print:not-italic`. Raise `text-[10px]`/`text-[11px]` to at least `print:text-[13px]` with `print:font-bold`. Leave the screen look unchanged.
- [ ] **Step 2: Print a test bill and compare.** Print T2's bill on the USB test printer, using the browser's print dialog (the app only sends dockets over the LAN, on port 9100). Compare it with a print from before the change. Ask the user to check the real print on site.
- [ ] **Step 3: Commit point.**

---

## Part B: Pay screen and bill (branch `feat/pay-screen-feedback`)

### Task 4: Record the cash handed over and print the change

**Files:**
- Modify: `prisma/schema.prisma` (model `Payment`: add `tendered Float?`, commented as "CASH only: what the customer handed over; `amount` is what the bill kept")
- Create: `prisma/migrations/<timestamp>_payment_tendered/migration.sql` (`ALTER TABLE "Payment" ADD COLUMN "tendered" REAL;`)
- Modify: `app/api/table-sessions/[id]/payments/route.ts` (~line 75: store `tendered: requested` when the method is `CASH`)
- Modify: `lib/payments.ts`, `app/receipt/page.tsx`, `components/bill-receipt.tsx`
- Test: `lib/payments.test.ts`

**Interfaces:**
- Produces: `cashChange(payments: { method: string; amount: number; tendered?: number | null; voidedAt?: unknown }[]): { received: number; change: number } | null`. It returns `null` when no non-voided CASH payment has a `tendered` value.

- [ ] **Step 1: Write the failing tests.**
  - `cashChange` of one payment `{CASH, amount 1320, tendered 1500}` is `{received: 1500, change: 180}`.
  - Two cash payments `{CASH, 500, 500}` and `{CASH, 820, 1000}` give `{received: 1500, change: 180}`.
  - A comp stored as CASH with no `tendered` gives `null`.
  - A voided cash payment is ignored.
- [ ] **Step 2: Run `npm test` and confirm the new tests fail.**
- [ ] **Step 3: Implement `cashChange` in `lib/payments.ts`.**
- [ ] **Step 4: Run `npm test` and confirm they pass.**
- [ ] **Step 5: Write the migration and save the tender.** Write the migration SQL, then run `prisma migrate dev` against the dev database. Stop the dev server before `prisma generate` (on Windows it fails with EPERM while the server runs). Save `tendered` in the payments route.
- [ ] **Step 6: Print the change on the bill.** In `app/receipt/page.tsx`, pass `cashChange(session.payments)` to the receipt. In `components/bill-receipt.tsx`, print Cash received / Change from it instead of `cashReceived - total`. Walk-in orders keep their existing `cashReceived` path.
- [ ] **Step 7: Check in the browser.** On a 1,320 ฿ bill, pay 1,500 cash. The receipt prints Cash received 1,500 and Change 180.
- [ ] **Step 8: Commit point.** Include the till runbook line: the migration is applied by `npm run start`, after `prestart` takes a backup.

### Task 5: One customer per bill on the Pay screen

**Files:**
- Modify: `app/api/table-sessions/[id]/pay-later/route.ts` (~line 39)
- Modify: `app/pos/settle/page.tsx` (the pay-later flow, and the customer dialog at ~line 884)

- [ ] **Step 1: Default to the bill's customer on the server.** In the pay-later route, `customerId` falls back to `session.customerId`. The 400 is returned only when both are missing. Fetch the session before that check.
- [ ] **Step 2: Show and use the bill's customer on the Pay screen.** When the bill has a customer, show their name on the Pay screen next to the balance. Pay later then skips the customer picker and goes straight to manager approval. The picker opens only when the bill has no customer, and a "Change" link on the name opens it on purpose.
- [ ] **Step 3: Check in the browser.**
  - A bill with customer Bee: Pay later never asks, and the debt lands on Bee.
  - A bill with no customer: the picker opens.
- [ ] **Step 4: Commit point.**

### Task 6: Remove Return, and void from the Pay screen

**Files:**
- Delete: `components/pos/returns-dialog.tsx`, `lib/returns.ts`, `lib/returns.test.ts`, `app/api/table-sessions/[id]/returns/`
- Modify: `app/pos/settle/page.tsx`, `app/orders/page.tsx` (remove the Return entry points)
- Modify: the reports page section that lists returns (find it with `grep -rn "return" app/reports components/reports`). Keep `app/api/reports/refunds`, because refunds of payments are a different feature.
- Modify: `app/pos/settle/page.tsx` (add void to each round line, reusing `components/pos/void-dialog.tsx`)

**Interfaces:**
- Consumes: `VoidDialog` with `target: VoidTarget | null`, `onClose`, `onVoided` (as used in `components/pos/ticket-panel.tsx`).

- [ ] **Step 1: Delete the Return files and entry points.** Delete the files and every import of them. Keep the database tables. Run `npx tsc --noEmit` and `npm test`, and fix every leftover reference.
- [ ] **Step 2: Add void to the Pay screen.** On the Pay screen's left list, each sent, non-voided line gets a void button that opens `VoidDialog`, the same way the ticket does. `onVoided` reloads the bill.
- [ ] **Step 3: Check in the browser.** Void one beer from the Pay screen. The balance drops by its price, and the void report lists it with its reason.
- [ ] **Step 4: Commit point.**

### Task 7: Choose the QR when printing the bill, and name the bank

**Files:**
- Modify: `lib/bank-qr.ts`, `lib/bank-qr.test.ts`
- Modify: `app/api/table-sessions/[id]/print/route.ts`
- Modify: `app/pos/settle/page.tsx` (`printBill` at ~line 372)
- Modify: `app/receipt/page.tsx`, `components/bill-receipt.tsx`, `app/settings/page.tsx`, `lib/translations.ts`

**Interfaces:**
- Produces: `billQrChoices(opts: { onepayReady: boolean; hasBankQr: boolean }): Array<'ONEPAY' | 'BANK'>`.
- Produces: the print route accepts the JSON body `{ qr?: 'ONEPAY' | 'BANK' | 'OFF' }`, which overrides the Settings mode for this one print.
- Produces: the receipt URL `/receipt?session=<id>&qr=<mode>`, which overrides the mode on the slip.
- Produces: the setting key `transfer_bank_label` (free text, e.g. "BCEL · AAA Co., Ltd · 010-12-00-xxxxxxx").

- [ ] **Step 1: Write the failing tests.**
  - `billQrChoices` with both available returns `['ONEPAY','BANK']`, with only the bank QR returns `['BANK']`, and with neither returns `[]`.
  - `billQrMode` respects an explicit override: a new optional third parameter `override?: BillQrMode`, which wins when valid.
- [ ] **Step 2: Run `npm test` and confirm they fail.** Then implement both functions and run it again to confirm they pass.
- [ ] **Step 3: Use the choice in the print route.** It uses `billQrMode(setting, hasBankQr, body.qr)`. It still cancels the earlier pending ONEPAY payment first (~line 55), so a reprint with a different QR leaves no live OnePay QR. The route's `onepayReady` is `onepayConfigured()`.
- [ ] **Step 4: Ask for the QR on Print bill.**
  - When `billQrChoices` returns two options, Print bill opens a dialog with one big button per option. The Settings mode is the highlighted default.
  - Each button shows its bank line: "BCEL OnePay" for the dynamic QR, and `transfer_bank_label` for the bank transfer.
  - With one or no options, it prints straight away, as it does today.
  - The chosen mode goes in the request body and in the receipt URL.
- [ ] **Step 5: Print the bank under the QR, and add the setting.**
  - The receipt prints the same bank line under the QR.
  - Settings gets a "Bank name and account" text field, next to the Store Transfer QR upload.
  - New strings: `bill_qr_pick` ("Which QR on this bill?"), `bank_account_label` ("Bank name and account"), in `en` and `lo`.
- [ ] **Step 6: Check in the browser.** With OnePay not configured, Print bill prints the bank QR without asking, and the slip shows the bank line under the QR. To test the dialog, temporarily set the OnePay env vars, then remove them again.
- [ ] **Step 7: Commit point.**

---

## Part C: OnePay (build only once the bar confirms BCEL's API, branch `feat/onepay-live`)

### Task 8: Send the QR amount in kip, and check it on confirm

**Files:**
- Modify: `lib/onepay.ts`, `app/api/table-sessions/[id]/print/route.ts`, `app/api/payments/onepay/session-generate/route.ts`, `app/api/payments/onepay/session-status/[paymentId]/route.ts`
- Test: `lib/onepay.test.ts` (create)

**Interfaces:**
- Produces: `onepayAmountLak(thb: number, rateLak: number): number`, which is `thbToLak(thb, rateLak)` from `lib/currency.ts`, rounded up to a whole kip.
- Produces: `paidAmountMatches(expectedLak: number, paidLak: number): boolean`, an exact match.

- [ ] **Step 1: Write the failing tests.** `onepayAmountLak(100, 680) === 68000`, and `paidAmountMatches(68000, 67000) === false`.
- [ ] **Step 2: Run `npm test` and confirm they fail.** Then implement, and run it again to confirm they pass.
- [ ] **Step 3: Send kip to BCEL.** Both generate paths pass `onepayAmountLak(balance, rate)` to `generateOnepayQR`, using the bill's own rate (`billRates` in `lib/currency.ts`).
- [ ] **Step 4: Check the paid amount on confirm.** `session-status` marks the payment PAID only when BCEL's reported amount matches. Read the field name from a real `checkOnepayStatus` response. On a mismatch it leaves the payment PENDING and returns `{ status: 'AMOUNT_MISMATCH' }`, and the Pay screen shows it.
- [ ] **Step 5: Commit point.**

### Task 9: A printed OnePay QR confirms itself

**Files:**
- Modify: `app/tables/page.tsx`, `app/pos/settle/page.tsx`, `app/api/table-sessions/[id]/payments/route.ts`

- [ ] **Step 1: Poll pending OnePay payments.**
  - While the Tables screen is open, it polls `session-status/[paymentId]` every 5 s for each open bill that has a PENDING ONEPAY payment with `qrCodeData`. These are already in the sessions it loads; add them to its query if they're missing.
  - The Pay screen does the same for its own bill, even when the BCEL button was never pressed.
  - When a payment comes back PAID, reload, and the bill closes as it does today.
- [ ] **Step 2: Refuse a second payment.** Before accepting CASH or TRANSFER, the payments route checks any PENDING ONEPAY payment on the bill once with `checkOnepayStatus`. If BCEL says it's paid, the route marks it PAID and returns 409 `already_paid_onepay` instead of booking the cash.
- [ ] **Step 3: Check against BCEL's sandbox, if one exists.** Otherwise ask the user to test on site, and say this was not verified.
- [ ] **Step 4: Commit point.**

---

## Part D: Users and roles (branch `feat/accounting-role`)

The role value stays `STAFF` in the database. Only its name changes, so no migration is needed.

### Task 10: Accounting access, one rule for the screens and the API

**Files:**
- Modify: `lib/roles.ts`, `lib/roles.test.ts`, `proxy.ts` (~line 70), `components/sidebar.tsx` (~line 137), `lib/translations.ts`
- Modify: `app/api/inventory/**`, `app/api/reports/export-inventory`, `app/api/reports/variance`, `app/api/dashboard/stats`, `app/api/reports/**` (guards)

**Interfaces:**
- Produces: `canOpen(role: string, path: string): boolean`, used by the proxy, the sidebar and the API guards.
  - STAFF (Accounting) is refused `/inventory`, `/menu`, `/settings`, `/promotions`, `/users`, `/api/inventory`, `/api/reports/export-inventory` and `/api/reports/variance`.
  - STAFF is allowed `/dashboard` and `/reports`.
  - ADMIN and MANAGER can open everything.
  - WAITER can open nothing.

- [ ] **Step 1: Write the failing tests.**
  - `canOpen('STAFF','/reports') === true` and `canOpen('STAFF','/dashboard') === true`.
  - `canOpen('STAFF','/inventory') === false` and `canOpen('STAFF','/api/inventory/withdraw') === false`.
  - `canOpen('MANAGER','/inventory') === true`.
  - `canOpen('WAITER','/tables') === false`.
- [ ] **Step 2: Run `npm test` and confirm they fail.** Then implement, and run it again to confirm they pass.
- [ ] **Step 3: Use `canOpen` everywhere.** `proxy.ts` replaces `staffRestrictedRoutes` with `canOpen`, the sidebar filters links with it, and each guarded API route returns 403 when `canOpen` is false.
- [ ] **Step 4: Hide warehouse sections from Accounting.** The Reports page hides the warehouse/stock sections for STAFF.
- [ ] **Step 5: Rename the role.** `till_users` and `role_staff_pos` become "Accounting" / "ພະນັກງານບັນຊີ". Update `role_staff_desc` to match.
- [ ] **Step 6: Check in the browser.** Sign in as a STAFF user. Dashboard and Reports open. /inventory redirects. `fetch('/api/inventory')` from the console returns 403.
- [ ] **Step 7: Commit point.**

### Task 11: Waiters never sign in

**Files:**
- Modify: `app/api/auth/users/route.ts` (~line 14), `app/api/auth/pin-login/route.ts`, `proxy.ts`

**Interfaces:**
- Consumes: `isTillRole(role: string): boolean` from `lib/roles.ts`.

- [ ] **Step 1: Keep waiters off the sign-in list.** `/api/auth/users` filters with `role: { in: TILL_ROLES }`.
- [ ] **Step 2: Refuse waiters at sign-in.** `pin-login` returns 403 when the user is found but `!isTillRole(user.role)`, and checks this before the PIN, so their PIN is never tried.
- [ ] **Step 3: Refuse old waiter sessions.** `proxy.ts` refuses a signed session whose role is not a till role (covers Review Focus 5, through `canOpen('WAITER', …) === false` in Task 10).
- [ ] **Step 4: Check in the browser.** No waiters appear on the PIN screen, and a POST to `pin-login` with a waiter's id returns 403.
- [ ] **Step 5: Commit point.**

---

## Part E: Reports and dashboard (branch `feat/reports-debt-no-tax`)

### Task 12: The day's debt on the Dashboard and Reports

**Files:**
- Modify: `lib/z-report.ts` (extract the rule at ~lines 95-118), `lib/z-report.test.ts`
- Modify: `app/api/dashboard/stats`, `app/api/reports/analytics`, the dashboard page and the reports page (one tile each)

**Interfaces:**
- Produces: `owedIn(sessions: ZSession[], start: Date, end: Date): { total: number; tabs: { table: string; customer: string; amount: number }[] }`. `buildZ` calls it, so all three screens share one rule.

- [ ] **Step 1: Write the failing test.** `owedIn` over the existing Z fixtures returns the same `total` and `tabs` that `buildZ` reports as `owed`.
- [ ] **Step 2: Run `npm test` and confirm it fails.** Then extract `owedIn`, and confirm both the existing Z tests and the new test pass.
- [ ] **Step 3: Show the debt.** Both APIs return `owed` for the requested day. The dashboard and the reports page each show a "Debt (ໜີ້)" tile, reusing the existing tile component. Follow the `dataviz` skill for tiles.
- [ ] **Step 4: Check in the browser.** Put one bill on a customer's tab. Its balance appears on the Dashboard, on Reports and on the Z for the same day, with the same figure.
- [ ] **Step 5: Commit point.**

### Task 13: Remove tax

**Files:**
- Modify: `lib/currency.ts` (`taxRateOf`, `calculateTax`, `calculateInclusiveTax`, `billRates`), `lib/currency.test.ts`, `lib/settle.ts`
- Modify: `app/api/orders/route.ts`, `app/api/table-sessions/[id]/route.ts`, `app/api/table-sessions/[id]/pay-later/route.ts`, `app/pos/page.tsx`, `app/receipt/page.tsx`, `components/bill-receipt.tsx`, `app/settings/page.tsx`, the Z report and the report cards

- [ ] **Step 1: Write the failing test.** `billRates` returns `tax: 0` whatever the setting says, and a bill total equals its subtotal minus its discount.
- [ ] **Step 2: Run `npm test` and confirm it fails.** Then make `billRates` and the order paths always use tax 0, and delete the tax helpers that are now unused. New rows still write `tax: 0` / `taxAmount: 0`, so the columns stay filled.
- [ ] **Step 3: Remove tax from every screen.** That means the Settings field, the receipt tax line, the Z tax lines and the report tax cards. Old bills still load, because the columns stay.
- [ ] **Step 4: Run every check.** Run `npx tsc --noEmit` and `npm test`. Open an old bill that had tax: it loads and shows its total.
- [ ] **Step 5: Commit point.**

---

## Part F: One stock figure (branch `feat/single-stock`; back up the database first)

### Task 14: Merge main and sub stock

**Files:**
- Create: `prisma/migrations/<timestamp>_merge_stock/migration.sql`
- Create: `lib/stock-merge.ts` (`mergedStock(main: number, sub: number): number`), `lib/stock-merge.test.ts`
- Modify: every file that reads `subStock` or `minStockSub`/`maxStockSub` (16 files, 62 references: `grep -rn "subStock\|StockSub" app lib components`)
- Delete: `app/api/inventory/withdraw`, the transfer flow and the shop-adjust flow (`app/api/inventory/shop-adjust`), with their UI on `app/inventory/page.tsx`
- Test: `lib/*.test.ts` that cover stock (update them), plus one new migration check

**Interfaces:**
- Produces: `InventoryItem.mainStock` is the only stock figure. `subStock` stays in the schema, marked `/// unused since <date>, kept so old rows load`.

- [ ] **Step 1: Write the merge test.** In `lib/stock-merge.test.ts`, test `mergedStock(main, sub)`: `(10, 4)` gives `14`, and `(10, -3)` gives `7`, because negative bar stock is real and kept. The migration SQL does the same sum.
- [ ] **Step 2: Write the migration.** `UPDATE "InventoryItem" SET "mainStock" = "mainStock" + "subStock", "subStock" = 0;` No column drops.
- [ ] **Step 3: Switch everything to `mainStock`.**
  - Sales deduction, counts, the audit sheet, the exports and the variance report now read and write `mainStock` only.
  - Delete the withdraw, transfer and shop-adjust flows.
  - The low-stock alert uses `minStock` only.
- [ ] **Step 4: Run every check.** Run `npx tsc --noEmit` and `npm test`, and grep that no code outside the schema reads `subStock`.
- [ ] **Step 5: Check against a copy of the dev database.** Note an item's main and sub figures, run the migration, and confirm its stock equals the sum. Sell one: stock drops by one. The variance report loads.
- [ ] **Step 6: Commit point, plus a till runbook.**
  - Stop the POS, copy `prisma/dev.db` with its `-wal`/`-shm` files, and note the order count with `which-db.js`.
  - Pull, run `scripts\build.bat`, then `npm run start`, which runs `migrate deploy`.
  - Confirm the order count is unchanged and one item's stock equals main + sub.
  - Undo: stop the POS and restore the copied files.

---

## Suggested order

A → B (Task 4 first: it carries a migration) → D → E → F. C waits for the BCEL decision. D and F both touch inventory permissions, so run them one after the other, not in parallel.
