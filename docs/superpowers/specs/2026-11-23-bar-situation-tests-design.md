# Bar POS situation tests — design

Date: 2026-11-23. Based on `docs/situation-testing-handover.md` and the Plugmood build (`plug-mood-shop-owner/e2e/situations`).

## 1. Why

The bar POS goes live on a touch till in a real bar. Its unit tests and `check:*` scripts test single rules, but none of them play through a whole night the way staff will: tabs left open past midnight, a waiter asking for a void, a payment cut off by a reload. The owner wants to **watch** a browser play those nights by itself, get a verdict for each one, decide the unclear cases, and then have the bugs fixed and the run repeated until it comes back clean.

## 2. Goals, non-goals, anti-goals

Goals
- About 40 situations in 4 themes (A money night, B people and rights, C changes and mistakes, D stock and pour cost), each told as a story from a shift.
- Each situation ends in findings, each marked **bug**, **your-call** or **fine**. A failed check becomes a bug finding and the situation carries on (`soft`).
- They run headed in Chrome at the till's size (1366×768), in English, with `--ui` mode for step-by-step viewing.
- An English findings page (claude.ai artifact with an answers database), one card per question, written in plain words with the options.

Non-goals (this round)
- Phone or tablet runs. Screenshots at three widths and in both languages come later, only for screens a fix changes.
- Kitchen dockets (the bar has no kitchen printer), sugar or shot options (not used), real printing (receipts are checked from the print HTML / preview), the OnePay QR flow (a known go-live blocker that would only report the same bug again).
- Fixing anything in this round. Fixes come after the owner answers.

Anti-goals
- Touching `prisma/dev.db`, the owner's running dev server, or any till.
- A test clock that can be switched on in a production build.
- Setup that writes rows the real till could never write. That is why setup goes through the API, not Prisma.
- Catch-all "any 4xx is fine" checks that hide unexpected errors.

## 3. Approaches

1. **Setup through the app's API with a signed-in session, actions in the visible browser.** Picked. The setup goes through the same write paths and validation the till uses, so a broken write path shows up as a finding.
2. Setup written straight into `e2e.db` with Prisma, actions in the browser. Faster setup, but it can create states the till never could, which leads to false bugs, and it skips the write paths most worth testing.
3. Everything through the browser, setup included. Rejected: most of each run would be the same opening clicks, and 40 situations would take more than 30 minutes.

## 4. How it works

### 4.1 Where it lives
- `e2e/situations/kit.ts`: the helpers. `e2e/situations/*.spec.ts`: one file per theme (`a-money.spec.ts`, `b-people.spec.ts`, `c-changes.spec.ts`, `d-stock.spec.ts`), plus `kit.spec.ts` for the kit's self-check.
- `playwright.config.ts`: `workers: 1`. `webServer` runs `next dev -p 3100` with `DATABASE_URL=file:./e2e.db`, `SITUATIONS_CLOCK=1`, a fixed test `SESSION_SECRET`, and `reuseExistingServer: false`. The viewport is `1366×768`, `hasTouch: true`.
- npm scripts: `e2e:situations` (headed), `e2e:situations:ui` (`--ui`), `e2e:findings` (prints the findings from the JSON report). Env vars are set with `cross-env` (new dev dependency, next to `@playwright/test`).
- `.gitignore`: `e2e.db*`, `test-results/`, `playwright-report/`, the findings JSON.

### 4.2 The test database
- A `globalSetup` deletes `prisma/e2e.db*`, runs `prisma migrate deploy`, then `seedBarData.js` and `seedDemoHistory.js`, all with `DATABASE_URL=file:./e2e.db`. Never `db push`.
- It refuses to run if `DATABASE_URL` points at `dev.db` or at a file it did not create, as a guard against a wrong env.
- Situations share the one database. Each one makes its own tables and tabs with unique names (e.g. `S-A6`), so the order the situations run in doesn't matter.

### 4.3 The kit
Modelled on Plugmood's kit, adjusted to this app:
- `signIn(request, user, pin)`: `POST /api/auth/pin-login` and keeps the `pos_session` cookie for API setup. `openTill(page, user, { lang })`: the same sign-in in the browser.
- `openShift`, `closeShift`, `openTab(table, waiter)`, `sendRound(session, lines)`, `pay(session, parts)`: thin calls to the existing routes (`/api/shifts`, `/api/table-sessions`, `send-lines`, payments).
- `tap(page, label)` and `keypad(page, digits)`: tap the on-screen keypads, never `fill()`, because the till has no keyboard.
- `setClock(at)` / `resetClock()`: moves the server clock and the browser's `page.clock` together, in shop time (Asia/Vientiane). Reset in `finally` after each test.
- `finding(kind, title, detail, page?)`: a test annotation plus a screenshot. `soft(page, title, check)`: a failed check becomes a bug finding.
- The kit's self-check (`kit.spec.ts`) always records one "demo" bug, so the reporting itself is proven to work.

### 4.4 Time
- New `lib/clock.ts`: `now()` returns the test time only when `process.env.SITUATIONS_CLOCK === '1'` **and** `NODE_ENV !== 'production'`. Otherwise it returns `new Date()`.
- New route `app/api/__test/clock/route.ts` (`POST {at}` / `{reset:true}`). It answers 404 unless the same two conditions hold. `isPublicApi` doesn't list it, so it also needs a session.
- The direct `new Date()` / `Date.now()` calls are replaced only where a situation needs time to move: shifts, orders / send-lines, void, refund, pay-later, reopen, the Z / analytics / export / variance reports, the stock count, `manager-auth` (lockout wait), `settle`, `table-ops`. `lib/session.ts` stays on real time, so moving the clock forward a day doesn't sign the kit out.
- The rule for timed steps: allow a minute more than the rule itself (the clock keeps ticking).
- Night hours: shifts open about 18:00 and close about 02:00 shop time.

### 4.5 Output to the owner
- Playwright list reporter on screen, plus the JSON reporter to `e2e/situations/findings.json`. `e2e:findings` prints, per situation, its bug and your-call findings.
- After the first full run, the findings are published as an English artifact page: one card per your-call question (plain words, options, a free-text note) and a list of bugs, with answers saved in the artifact's database.

## 5. Situations (first round)

Times are shop time. "Manager" means a manager PIN was asked for and given.

### A. Money night
1. Open the shift at 18:00, first tab, pay cash. The receipt total and the kip line are correct, and so is the receipt preview in Lao at 58 and 80 mm.
2. A 4-person tab split evenly, then another split by item. The parts add up to the bill exactly, with no satang lost.
3. Mixed payment, part cash and part transfer. Change is right, and the Z shows each method.
4. A manager discount and a comped drink. The bill, receipt and Z all agree.
5. A customer tab is put on pay-later and settled the next night. Which night's Z does it count in? (likely your-call)
6. The shift runs past midnight. Sales at 00:30 land in the same night's Z, not a new day's.
7. The shift is left open overnight, then a sale at 11:00 next morning. What does the till do? (likely your-call)
8. A paid bill is refunded the next night. Both nights' reports show the right numbers.
9. Closing the shift: the Z matches every sale, void, comp and refund of the night (a ledger built up across the run).
10. Other cases from `test-case-checklist.md` filled in up to about 12 (min-spend, merge tables, reopen a closed bill).

### B. People and rights
1. A waiter tries to void, comp and refund. A manager PIN is asked for each time, and the action names the manager.
2. A wrong manager PIN 5 times: it locks, says how long, and unlocks after the wait (test clock).
3. A deactivated waiter can't be picked. Their old rounds still show their name.
4. Send with no waiter picked is refused with a clear message.
5. The servers report credits each waiter only with their own rounds.
6. Up to about 8 from the checklist (role pages a cashier must not open, PIN change).

### C. Changes and mistakes
1. Void one line, then a whole round. They're struck through, the total drops by exactly that amount, stock comes back, and a fully voided round reads as cancelled.
2. Swap a package item, then reverse the swap. The charge and stock are right both ways.
3. Two devices on one table (two browser contexts). The rounds are numbered #1 and #2, each under its waiter, and device A shows B's round within about 5 seconds.
4. Double-tap Send: exactly one round is created.
5. Reload in the middle of payment: no lost payment and no double payment.
6. Pay a bill that was already paid on another device.
7. Split, then send a new round to the same table (regression check for 732fd0f).
8. Hold an order and resume it later.
9. Up to about 12 from the checklist (duplicate-order warning, move table).

### D. Stock and pour cost
1. A sale takes stock down by exactly the recipe amount (in base units).
2. A recipe changes mid-night. Earlier sales keep the old cost, new sales use the new one, and the pour-cost report shows both.
3. Selling past zero stock: what happens? (likely your-call)
4. A stock count against the night's sales: the variance report shows the gap.
5. A customer's bottle is kept as a deposit, then poured from on a later night.
6. Up to about 8 from the checklist (shop adjust, a void's stock return in the report).

Expected numbers are written out by hand in each situation, never computed by the same code they check.

## 6. Decided by the owner
- Playwright added as a dev dependency. Approach 1.
- A test clock behind a guard that is impossible to switch on in production.
- All four themes in round 1. Till size only (1366×768 is Claude's guess, to be corrected if the till differs).
- Shift hours about 18:00 to 02:00. The findings page is in English. The till runs in English, plus one Lao receipt check.

## 7. Claude's calls (the owner may override)
- `cross-env` for the npm scripts (Windows-safe).
- `hasTouch: true` and keypad taps instead of `fill()`.
- `lib/session.ts` stays on real time.
- The test DB file is `prisma/e2e.db`, next to the schema, the same as `dev.db`.
- Situation ids are `A1…D8`, used in titles, table names and findings.

## 8. Left to the builder
- The exact route payloads for the kit (read each route before wrapping it).
- Which checklist rows fill out each theme to its target count.
- Selectors: prefer roles and visible text. Add `data-testid` only where text is ambiguous, and list every one added.
