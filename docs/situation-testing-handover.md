# Handover: situation testing for the bar POS

Written 2026-11-23 from the Plugmood POS work. For the next Claude session in this repo, and for the owner.

## What the owner wants

"Situation testing": real-life shop situations driven through the real app in a **visible Chrome window that clicks and types by itself** (Playwright `--headed`). The owner watches it run. Each situation ends in a verdict, the owner answers the open questions, then the bugs get fixed and the run is repeated until it is clean.

What the owner liked, and expects again:

- A headed browser for every check they are meant to see. Never ask them to click. Offer `--ui` mode (pick a test, press play, step through each action) for slow viewing.
- Situations written like stories from a real shift ("the shift is left open overnight, then the first sale next morning"), not unit-test names.
- Every situation records a finding with one of three verdicts:
  - **bug**: the app is wrong.
  - **your-call**: the app did something; the owner decides whether it's right.
  - **fine**: works as it should.
- A findings page the owner can read and answer, one card per question. In Plugmood it was a claude.ai artifact with a shared answers database. Keep each question in plain words with the options.
- After the answers: fix bugs one by one, each with a failing test first; build the decisions; turn each decided "your-call" into a check of the new rule; rerun everything.
- Screenshots at phone, tablet and PC widths, in English and Lao, for every screen that changed.

## How it was built in Plugmood (reference)

The files live in `d:\projects\plug-mood-shop-owner` and `d:\projects\plug-mood-api`. Read them before building here.

| Piece | Where | What it does |
|---|---|---|
| Kit | `plug-mood-shop-owner/e2e/situations/kit.ts` | `makeShop` (shop from a small recipe), `openShift`, `sell` (order straight to the API), `person` (staff with PIN), `put`, `openTill` (signed in, optional `lang`), `scanCustomer`, `setClock` / `vt` (shop-local time), `visits` (orders 2 h apart), `finding(kind, title, detail, page)`, `soft(page, title, check)` (a failed check becomes a bug finding and the situation carries on) |
| Situations | `e2e/situations/*.spec.ts` | Grouped by theme (A money day, B people and rights, C changes mid-order, D time, E maths, F hands and mistakes, G stamps, H printing, I stock, J dashboard). 88 situations, about 9 minutes |
| Test clock | `plug-mood-api` `--test-clock` flag + `POST /__test/clock {at}` or `{reset: true}` | The server's "now" can be moved; the browser's moves with Playwright `page.clock`. The kit resets the clock after each test |
| Run | `npm run e2e:situations` (sets `SITUATIONS=1`; `playwright.config.ts` ignores `e2e/situations` otherwise) | Separate from the normal e2e suite |
| Findings out | Playwright JSON reporter (`PLAYWRIGHT_JSON_OUTPUT_NAME=…`); findings are test **annotations**, so the list reporter doesn't show them | A small node script reads the JSON and prints each test's bug and your-call findings |
| Design and plan | `plug-mood/docs/superpowers/specs/2026-11-22-pos-situation-tests-design.md` and `…/plans/2026-11-22-pos-situation-tests.md` | Copy the shape |

## What is different here (bar POS)

- **No Playwright yet.** Unit tests are `node --test lib/*.test.ts`; flows are checked by node scripts (`check:flows`, `check:receipts`, `check:reports`, …). Playwright (`@playwright/test`) is a new dev dependency; ask the owner before adding it.
- **SQLite through Prisma, migrations-based.** This is a till database. Follow the `pos-till-ops` skill:
  - Never point tests at `prisma/dev.db` or a real till.
  - Give the tests their own file, e.g. `DATABASE_URL=file:./e2e.db`, created with `prisma migrate deploy`. Never `db push` on a till database.
  - Seed it with the existing seed scripts (`seedBarData.js`, `seedDemoHistory.js`), and recreate it at the start of every run.
- **One server for everything** (a Next app with its own API routes). Let the Playwright `webServer` start `next dev` on a spare port (e.g. 3100) with the test `DATABASE_URL`, and `reuseExistingServer: false`, so the owner's running app is never touched.
- **Time.** `lib/*.ts` reads `new Date()` / `Date.now()` in about 33 places. For server-side time situations (a shift past midnight, happy hour, business day), the smallest route is one `now()` helper that returns a test time only when a test-only switch is on (an env flag that only the test server sets, plus a route like `POST /api/__test/clock`). Then replace the direct calls that matter. Agree the switch with the owner first; it must be impossible to turn on in a till's production build. Browser-side time only needs Playwright `page.clock`.
- **Existing test lists.** `test-case.md` and `test-case-checklist.md` (135 lines) already hold the owner's cases; start the situation list from them.
- **Bar situations worth covering:** a night shift over midnight (business day, numbering, reports); open tabs left overnight; splitting a tab; voids and comps with and without the right; happy hour starting or ending mid-tab; pour cost and stock after a recipe change; refunds on a later day; receipts in Lao at 58/80 mm; two devices on one tab; a reload or lost answer in the middle of payment; a staff PIN locked out; OnePay QR answers late or fails.

## Workflow (the owner's rules)

1. Brainstorm the situation list with the owner first (multiple-choice questions in batches), then write a spec and a plan, then build.
2. No subagents unless the owner asks.
3. Build the kit first, with a self-check test of its own (a "demo" finding that is always a bug, so the reporting itself is proven).
4. Run the situations headed; publish the findings page; wait for answers.
5. Fix bugs on a feature branch, failing test first; commit only when the owner asks; never push (the owner pushes).
6. Before merging: a headed run of the changed situations while the owner watches, plus screenshots at three widths in both languages.

## Gotchas learned the hard way

- `workers: 1`: the tests share one database.
- `locator.isVisible({ timeout })` does **not** wait. Use `locator.waitFor({ timeout }).then(() => true, () => false)`.
- Type only after the next screen is there (`await region.waitFor()`); keystrokes sent in the same instant as Enter arrive before the new screen mounts.
- A test clock keeps ticking after it is set: space timed steps a minute wider than the rule (2 h 1 min, not 2 h).
- Seeding several things "now" can trip time rules such as cooldowns or one stamp per visit. Seed them earlier with the test clock, and reset the clock in `finally`.
- Avoid a catch-all "4xx allowed" (`/./`) in situations; it hides unexpected errors.
- Windows: `set A=1&& …` in npm scripts works only in cmd; use `cross-env` if it must run anywhere.
- When a dev server answers 404 on every page after routes changed, delete `.next/dev` and restart it.
