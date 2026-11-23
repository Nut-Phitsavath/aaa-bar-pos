# Bar POS situation tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** About 40 shift situations that a visible Chrome plays through the real bar POS, each ending in bug / your-call / fine findings that feed a findings page.

**Architecture:** Playwright `e2e/situations/*` against `next dev -p 3100` on a fresh `prisma/e2e.db`. The kit sets up state through the app's own API with a signed `pos_session` cookie, and the browser plays the part being tested. A guarded `lib/clock.ts` lets the test move the server's time.

**Tech Stack:** Next 16 (read `node_modules/next/dist/docs/` before touching routes), Prisma + SQLite, `@playwright/test`, `cross-env`, `node --test` for unit tests.

**Spec:** `docs/superpowers/specs/2026-11-23-bar-situation-tests-design.md`

## Global Constraints

- Never touch `prisma/dev.db`, port 3000, or a till. Test DB `prisma/e2e.db` only, built with `prisma migrate deploy` (never `db push`).
- `workers: 1`, viewport `1366×768`, `hasTouch: true`, headed, the till in English (`lang: 'en'`), with one Lao receipt check.
- The test clock works only when `SITUATIONS_CLOCK === '1'` **and** `NODE_ENV !== 'production'`. Otherwise the route answers 404 and `now()` is `new Date()`.
- `lib/session.ts` keeps real time.
- Shop time is Asia/Vientiane. Shift hours are about 18:00 to 02:00.
- Findings: `finding('bug'|'your-call'|'fine', title, detail, page?)`. Titles start with the situation id (`A6 …`). Expected numbers are written out by hand.
- Touch only: `tap`/`keypad`, never `fill()`, on till screens.
- Waiting: `locator.waitFor({timeout}).then(()=>true,()=>false)`, never `isVisible({timeout})`. Wait for the next screen before tapping.
- Timed steps get one minute more than the rule (e.g. lockout 60 s → move the clock 61 s).
- No catch-all 4xx allowances. Every expected error status is named.
- Git: work on branch `test/situations`. The owner commits; each "Commit" step means *suggest* a message and files. Never push.
- Seed sign-ins: `admin`/1675 ADMIN, `manager`/2468 MANAGER, `staff1`/3978 and `staff2`/2267 STAFF. Waiters are picked by name, not signed in.

## Review Focus

1. **A wrong env reaching `dev.db`.** If `DATABASE_URL` is unset or points at `dev.db`, `globalSetup` must throw before it deletes or migrates anything. Pinned in Task 1.
2. **The clock leaking into production.** A `next build` + `next start` with `SITUATIONS_CLOCK=1` set must still answer 404 on `/api/__test/clock`. Pinned in Task 2.
3. **A situation that fails halfway leaves the clock moved** and breaks every later one. `resetClock` runs in `finally` in a kit fixture, not in each test. Pinned in Task 3.
4. **Two situations using the same table** collide on shared state. Each situation takes its own table, `S-<id>`, created by the kit. Pinned in Task 3.
5. **A crash mid-situation hides the findings already recorded.** `soft` records the finding and carries on. The kit self-check proves a thrown check still produces the annotation. Pinned in Task 1.

---

### Task 1: Harness, test database and the reporting self-check

**Files:**
- Create: `playwright.config.ts`, `e2e/situations/global-setup.ts`, `e2e/situations/kit.ts` (findings part only), `e2e/situations/kit.spec.ts`, `scripts/print-findings.mjs`
- Modify: `package.json` (devDeps + scripts), `.gitignore`

**Interfaces:**
- Produces: `finding(kind: 'bug'|'your-call'|'fine', title: string, detail: string, page?: Page): Promise<void>` (a `test.info().annotations` entry `{type: kind, description: title + ' — ' + detail}` plus an attached screenshot when a page is given). `soft(page: Page, title: string, check: () => Promise<void>): Promise<boolean>` (catches, records a `bug` with the error message, returns false). The npm scripts `e2e:situations`, `e2e:situations:ui`, `e2e:findings`.

- [ ] **Step 1:** `git checkout -b test/situations`. `npm i -D @playwright/test cross-env`, then `npx playwright install chromium`.
- [ ] **Step 2:** `global-setup.ts`: if `DATABASE_URL` isn't exactly `file:./e2e.db`, throw `refusing: DATABASE_URL must be file:./e2e.db`. Then delete `prisma/e2e.db*`, run `npx prisma migrate deploy`, `node prisma/seedBarData.js` and `node prisma/seedDemoHistory.js` with that env (`execSync`, `stdio: 'inherit'`). Add a unit check `e2e/situations/global-setup.test.ts` (run with `node --test`): a `DATABASE_URL` of `file:./dev.db` or unset rejects with `/refusing/`. Export the guard as `assertTestDb(url: string | undefined): void` so it can be tested without running the setup.
- [ ] **Step 3:** Run `node --experimental-strip-types --test e2e/situations/global-setup.test.ts`. It should fail (the module doesn't exist yet), then pass once `assertTestDb` is written.
- [ ] **Step 4:** `playwright.config.ts`:
  - `testDir: 'e2e/situations'`, `workers: 1`, `fullyParallel: false`, `globalSetup`
  - `use: { baseURL: 'http://localhost:3100', viewport: {width:1366,height:768}, hasTouch: true, headless: false, screenshot: 'only-on-failure', locale: 'en-US', timezoneId: 'Asia/Vientiane' }`
  - `reporter: [['list'], ['json', { outputFile: 'e2e/situations/findings.json' }]]`
  - `webServer: { command: 'npx cross-env DATABASE_URL=file:./e2e.db SITUATIONS_CLOCK=1 SESSION_SECRET=situations-only-secret-0123456789abcdef next dev -p 3100', url: 'http://localhost:3100/pin-login', reuseExistingServer: false, timeout: 180000 }`
  - `globalSetup` needs the same `DATABASE_URL`. Set it in the npm script, not the config.
- [ ] **Step 5:** Scripts:
  - `"e2e:situations": "cross-env DATABASE_URL=file:./e2e.db playwright test"`
  - `"e2e:situations:ui": "cross-env DATABASE_URL=file:./e2e.db playwright test --ui"`
  - `"e2e:findings": "node scripts/print-findings.mjs"`
  - `.gitignore`: `prisma/e2e.db*`, `test-results/`, `playwright-report/`, `e2e/situations/findings.json`.
- [ ] **Step 6:** `kit.spec.ts` test `kit: a demo bug is always reported`. It opens `/pin-login`, calls `finding('bug','KIT demo','always reported',page)`, then calls `soft(page,'KIT soft',async()=>{throw new Error('boom')})` and asserts it returned `false`.
- [ ] **Step 7:** `print-findings.mjs` reads the JSON, walks `suites → specs → tests → results`, and prints `<title>` followed by each `bug` / `your-call` annotation, with counts per kind at the end.
- [ ] **Step 8:** Run `npm run e2e:situations -- kit.spec.ts`, then `npm run e2e:findings`. Expected: a headed Chrome opens the PIN screen, the test passes, and the findings print `KIT demo` and `KIT soft — boom` under `bug: 2`. `git status` shows `dev.db` unchanged.
- [ ] **Step 9: Commit** (suggest): `test: Playwright situation harness with its own e2e.db`, covering the files above plus `package.json`, `package-lock.json`, `.gitignore`.

### Task 2: Guarded test clock

**Files:**
- Create: `lib/clock.ts`, `lib/clock.test.ts`, `app/api/__test/clock/route.ts`
- Modify (replace `new Date()` / `Date.now()` with `now()` / `now().getTime()` only where it means "the current time"): `app/api/shifts/route.ts`, `app/api/orders/route.ts`, `app/api/orders/[id]/void/route.ts`, `app/api/payments/[id]/refund/route.ts`, `app/api/table-sessions/[id]/{send-lines,split,pay-later,reopen,merge,status,min-spend}/route.ts`, `app/api/table-sessions/[id]/payments/route.ts`, `app/api/reports/{z,analytics,export,variance}/route.ts`, `app/api/inventory/stock-count/route.ts`, `app/api/dashboard/stats/route.ts`, `app/api/tables/[id]/clear/route.ts`, `lib/manager-auth.ts`, `lib/settle.ts`, `lib/table-ops.ts`, `lib/duplicates.ts`, `lib/swap-charge.ts`, `lib/promotions.ts`. **Not** `lib/session.ts`, `lib/image.ts`, `lib/printers.ts`, `lib/onepay.ts`.

**Interfaces:**
- Produces:
  - `now(): Date`, `setTestNow(at: Date | null): void` and `testClockEnabled(): boolean` in `lib/clock.ts`.
  - `POST /api/__test/clock` with `{at: string(ISO)}` or `{reset: true}`, answering `200 {now: ISO}`, or `404` when the clock is off.
  - The test offset is stored as `globalThis.__situationsOffsetMs`. It's an offset, so the clock keeps ticking after it is set (this matches the browser's `page.clock`), and it survives dev-mode module reloads.

- [ ] **Step 1:** `lib/clock.test.ts`:
  - `now() is real time when the switch is off`: unset env, `setTestNow(new Date('2026-01-01'))`, then `now()` is within 1 s of `Date.now()`.
  - `now() follows the test time when on`: with `SITUATIONS_CLOCK=1` and `NODE_ENV=test`, after `setTestNow(new Date('2026-11-24T00:30:00+07:00'))`, `now()` is within 1 s of that time.
  - `production ignores the switch`: with `SITUATIONS_CLOCK=1` and `NODE_ENV=production`, `testClockEnabled()` is false and `now()` is real time.
  - `reset`: `setTestNow(null)` brings back real time.
- [ ] **Step 2:** Run `npm test`. Expected: the 4 new tests FAIL (no module).
- [ ] **Step 3:** Write `lib/clock.ts`. `setTestNow` is a no-op when the clock is off.
- [ ] **Step 4:** Run `npm test`. Expected: all PASS, old tests included.
- [ ] **Step 5:** Write the route. If `!testClockEnabled()` it returns `404` with an empty body. Read `node_modules/next/dist/docs/` on route handlers first. The proxy already requires a session for it, since it isn't in `isPublicApi`.
- [ ] **Step 6:** Replace the calls in the files listed. Leave date maths on stored rows (e.g. `new Date(row.createdAt)`) alone. Then `npx tsc --noEmit` and `npm test`. Expected: clean.
- [ ] **Step 7:** Production guard check (Review Focus 2): `npx cross-env DATABASE_URL=file:./e2e.db SITUATIONS_CLOCK=1 npx next build`, then `next start -p 3101`. A signed-in POST to `/api/__test/clock` must give `404`. Write it as `e2e/situations/check-clock-prod.mjs` and run it once by hand, because a build takes minutes and isn't part of every run. Also run `npm run check:flows` and `npm run check:reports` against `e2e.db` to show the replaced calls didn't change behaviour.
- [ ] **Step 8: Commit** (suggest): `feat: guarded test clock for situation tests (404 in production)`.

### Task 3: Kit helpers

**Files:**
- Modify: `e2e/situations/kit.ts`
- Test: `e2e/situations/kit.spec.ts`

**Interfaces:**
- Consumes: Task 1's `finding`/`soft`, Task 2's clock route.
- Produces (exported from `kit.ts`):
  - `test`: a Playwright `test.extend` with fixtures `api: APIRequestContext` (signed in as `manager`) and `till: Page` (signed in through the PIN screen as `staff1`, English). An auto fixture runs `resetClock()` in teardown.
  - `signIn(ctx: APIRequestContext, username: string, pin: string): Promise<void>`
  - `openTill(page: Page, opts?: {user?: string, pin?: string, lang?: 'en'|'lo'}): Promise<void>`
  - `openShift(api, {startCash?: number}): Promise<{id: string}>` and `closeShift(api, id: string, actualCash: number): Promise<unknown>`. Both pass `managerUsername:'manager', managerPin:'2468'`.
  - `makeTable(api, id: string): Promise<{tableId: string}>` makes `S-<id>`.
  - `openTab(api, tableId, waiter: string): Promise<{sessionId: string}>`
  - `sendRound(api, sessionId, waiter, lines: {item: string, qty: number}[]): Promise<{orderId: string}>`. Item names are resolved through `GET /api/menu`.
  - `pay(api, sessionId, parts: {method: 'CASH'|'TRANSFER', amount: number}[]): Promise<unknown>`
  - `tap(page, name: string|RegExp)` and `keypad(page, digits: string)`
  - `setClock(api, page, at: string /* 'YYYY-MM-DDTHH:mm' shop time */): Promise<void>` and `resetClock(api, page?): Promise<void>`
  - `stock(api, ingredient: string): Promise<number>` (base units)
  - `zReport(api, shiftId: string): Promise<any>`
  - `expectStatus(res: APIResponse, status: number)`

- [ ] **Step 1:** Read each route the kit wraps (`shifts`, `table-sessions`, `send-lines`, `orders`, `table-sessions/[id]/payments`, `tables`, `menu`, `reports/z`, `inventory`) and the PIN screen `app/pin-login`, and note the exact payloads in a comment above each helper.
- [ ] **Step 2:** Add kit tests:
  - `kit: a round sent through the API shows on the till`: open a shift, make table `S-K1`, open a tab, send 2 of a seeded beer, then open the till. The table shows the 2 beers.
  - `kit: the clock moves server and browser together`: `setClock(...'2026-11-24T00:30')`, then the new order's `createdAt` and the browser's `new Date()` are both within 2 min of it.
  - `kit: the clock is back after a test` (runs after the one above): server time is within 1 min of real time.
- [ ] **Step 3:** Run `npm run e2e:situations -- kit.spec.ts`. Expected: FAIL, the helpers are missing.
- [ ] **Step 4:** Write the helpers.
- [ ] **Step 5:** Run again. Expected: PASS, and the reporting test still shows its 2 demo bugs.
- [ ] **Step 6: Commit** (suggest): `test: situation kit (API setup, touch taps, clock)`.

### Tasks 4–7: The four themes

One task per file. They share the same steps, and each situation is one `test('A6 shift past midnight: 00:30 sales land in the same night', …)`.

| Task | File | Situations (spec §5) | Target |
|---|---|---|---|
| 4 | `e2e/situations/a-money.spec.ts` | A1–A9 plus checklist rows (min-spend, merge, reopen) | ~12 |
| 5 | `e2e/situations/b-people.spec.ts` | B1–B5 plus checklist rows (cashier blocked pages, PIN change) | ~8 |
| 6 | `e2e/situations/c-changes.spec.ts` | C1–C8 plus checklist rows (duplicate-order warning, move table) | ~12 |
| 7 | `e2e/situations/d-stock.spec.ts` | D1–D5 plus checklist rows (shop adjust, void stock in report) | ~8 |

Rules that apply to every situation:
- Before writing it, find the matching row in `test-case-checklist.md` / `test-case.md` and put its TC id in the test's first comment.
- Every check is a `soft(...)`, so the situation runs to the end. The situation ends with `finding('fine', …)` if every soft passed.
- Where the spec writes "(likely your-call)", or the app makes a choice with more than one fair answer, record `finding('your-call', '<id> <question in plain words>', 'Now: <what it did>. Options: a) … b) …', page)`.
- Numbers are hand-written. For example, for A3 with a 2-beer bill paid 100 cash + the rest by transfer, write the bill total from the seeded price as a constant, with a comment giving the price it comes from.
- Time situations: `setClock` to the story's times (A6: shift at 2026-11-23T18:00, sale at 23:50, sale at 2026-11-24T00:30, Z at 02:00). Space steps one minute wider than any rule.
- Two devices (C3, C6): a second `browser.newContext()` signed in as `staff2`. Close it in `finally`.
- The Lao receipt (A1): `openTill(page, {lang:'lo'})` in a second context. Check the receipt preview at 58 and 80 mm for clipped text with `soft`, attach both screenshots, then switch back.

Steps per task:
- [ ] **Step 1:** Write the situations in the file as `test.fixme` with their full story comment, then run it. Expected: listed as skipped. This is the owner-readable list.
- [ ] **Step 2:** Fill in situations one at a time. After each, run `npm run e2e:situations -- <file> -g "<id>"` headed. Expected: it completes (pass), and its findings are what the app really did. A bug finding is a result, not a failure. A hard failure is only allowed for the kit itself breaking.
- [ ] **Step 3:** Run the whole file. Expected: every test completes, then `npm run e2e:findings` lists that theme's findings.
- [ ] **Step 4: Commit** (suggest): `test: situations <theme>`.

### Task 8: Full headed run and the findings page

**Files:**
- Create: the findings artifact (in the scratchpad, published with the Artifact tool, with the `db` capability for answers)

- [ ] **Step 1:** Delete `.next/dev` if the dev server served 404s after route changes. Run `npm run e2e:situations` headed and note the total time. Expected: every test completes.
- [ ] **Step 2:** Run `npm run e2e:findings`, then sort the findings into bugs (with the steps to reproduce and the screenshot name) and your-call questions.
- [ ] **Step 3:** Load the `artifact-design` and `artifact-capabilities` skills, then build the English findings page: one card per your-call question (plain words, the options, a note box) and a bug list. Answers are saved to the artifact db collection `answers`. Publish it.
- [ ] **Step 4:** Tell the owner how to rerun (`npm run e2e:situations`, and `:ui` for step-through) and give the link. Wait for the answers. Fixes are a separate plan.
