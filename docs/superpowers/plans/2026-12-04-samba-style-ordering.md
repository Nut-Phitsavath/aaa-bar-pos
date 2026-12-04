# Samba-style Ordering Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the Send button: lines tapped onto a table's bill are sent by themselves when staff leave the table, print, settle, open Table ops, or after 30 s with no taps.

**Architecture:** Till screen only. The unsent lines stay in the existing client cart (`cart` state + `localStorage` under `cartKey(sessionId)`). One send function replaces `performSend`/`sendToTable` and takes the bill and lines explicitly, so the "leaving" path (an effect cleanup that runs after the screen has moved on) sends the outgoing table's lines, not the incoming one's. API, schema and docket code untouched.

**Tech Stack:** Next.js 16 (App Router, client component), React, Playwright e2e (`e2e/situations`), `node --test` unit tests.

**Spec:** `docs/superpowers/specs/2026-12-04-samba-style-ordering-design.md`

## Global Constraints

- Idle delay: **30 seconds** after the last cart change (`SEND_AFTER_IDLE_MS = 30_000`).
- Exits that send first: Back to floor (banner `router.push("/tables")`), Print Bill, Settle Bill, Table ops, switching bill (banner `router.push("/pos?session=…")`), any other unmount of the table screen.
- A wrong tap stays free to remove until sent (no void).
- No database, API or Prisma change. No docket code change (blank printer addresses = no dockets).
- Every user-visible string in both `en` and `lo` in `lib/translations.ts` (`lib/translations.test.ts` enforces it). This plan adds no strings; it removes some.
- Work on branch `feat/samba-ordering`. Commit only when the user asks; never push.

## Review Focus

1. **Taps during an in-flight send** (idle timer fires, staff keep tapping): the lines tapped after the send started must stay under NEW, not be wiped by the success handler. → Task 2, test C4c.
2. **No waiter picked**: send is refused with `t.waiter_required`; the lines stay under NEW and in `localStorage`, and leaving the table does not lose them. → Task 2, test C4d.
3. **Send fails when leaving** (server error / network): the lines stay in `localStorage` for that table and show under NEW on return. → Task 2, test C4e.
4. **Two triggers at once** (Print tapped twice, or the timer firing during Print): exactly one round goes out. → Task 1, test C4b.
5. **Switching to another bill of the same table** (banner bill picker, no remount): the lines go to the bill they were tapped on, and the empty-table auto-close does not free a table whose round is still in flight. → Task 2, test C4f.

---

### Task 1: One send function; Print, Settle and Table ops send first; no Send button

**Files:**
- Modify: `app/pos/page.tsx` (`performSend` ~541-592, `sendToTable` ~601-611, `TicketPanel` props ~1544-1545)
- Modify: `components/pos/ticket-panel.tsx` (props ~89-101, `printable` ~129, footer ~372-418)
- Test: `e2e/situations/c-changes.spec.ts` (replace C4 at ~99-115)

**Interfaces:**
- Produces (page): `sendLines(sessionId: string, lines: CartItem[]): Promise<boolean>` — `true` when there was nothing to send or the round saved; `false` when refused (no waiter, already sending, server/network error; it toasts the reason as `performSend` does today). Body is today's POST `/api/orders` body with `subtotal = total = Math.round(Σ price × quantity)`, `tax: 0`, `discount: 0` (the server reprices; table mode has no promo/loyalty). Waiter read from a ref (`waiterRef.current`), not the closure. A `sendingRef` guard makes a second concurrent call return `false` without posting. On success: remove **only the sent line ids** from `cart` (`setCart(prev => prev.filter(l => !sent.has(l.id)))`), remove `localStorage[cartKey(sessionId)]` if that session is no longer on screen, `loadSession()`, `toast.success(t.order_sent)`, and keep today's docket-failure toasts.
- Produces (page): `flush(): Promise<boolean>` = `sendLines(sessionIdParam, cart)` for the bill on screen.
- Produces (panel): prop `flush: () => Promise<boolean>` replaces `onSend`. The panel's Print Bill, Settle Bill and Table buttons each `await flush()` and continue only on `true`.

- [ ] **Step 1: Replace C4 with two tests**

```ts
test('C4 tapping Print Bill with new lines sends them first: one round, then the bill', async ({ api, till }) => {
    // 1 Tiger = 55. No Send button any more.
    await newNight(api, till, '2026-12-30')
    const { tableId } = await makeTable(api, 'C4')
    const { sessionId } = await openTab(api, tableId)
    await pickWaiter(till, api, 'Mai')
    await till.goto(`/pos?session=${sessionId}`)
    await till.getByText('Tiger', { exact: true }).first().tap()
    await expect(till.getByRole('button', { name: /^Send$/ })).toHaveCount(0)
    await till.getByRole('button', { name: 'Print Bill' }).tap()
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(55)
})

test('C4b Print Bill tapped twice fast: exactly one round goes out', async ({ api, till }) => {
    // TC-ORD-005, now on Print instead of Send.
    // ...same setup on table 'C4b', date '2026-12-30'...
    const print = till.getByRole('button', { name: 'Print Bill' })
    await Promise.all([print.tap(), print.tap({ force: true })])
    await till.waitForTimeout(3000)
    const rounds = (await bill(api, sessionId)).orders.filter((o: any) => o.status !== 'CANCELLED')
    expect(rounds.length).toBe(1)
    expect((await bill(api, sessionId)).total).toBe(55)
})
```

A QR picker may open after Print (`billQr.shouldAsk`); the assertions are on the bill, so close it or ignore it.

- [ ] **Step 2: Run, expect FAIL** (Send button still present / Print disabled with unsent lines)

Run: `npm run e2e:situations -- -g "C4"`

- [ ] **Step 3: Implement `sendLines` / `flush` in `app/pos/page.tsx`**, delete `performSend` and `sendToTable`, pass `flush` to `TicketPanel`. Leave the old cafe-cart Send at ~1984 alone (it is the `!session` layout, not the table screen) except to point its `onClick` at `flush`.

- [ ] **Step 4: Change `components/pos/ticket-panel.tsx`**
  - Remove the Send button; Settle Bill always shows, enabled when `!busy && bill.balance + pendingTotal > 0`, and does `await flush()` then `router.push(\`/pos/settle?session=${bill.id}\`)`.
  - `printable = hasPending ? { ok: true } : canPrintBill({ rounds, unsentLines: 0 })`; Print does `await flush()` then `onPrint()`.
  - Table button: `disabled={busy || (rounds.length === 0 && !hasPending)}`, does `await flush()` then `setOpsOpen(true)`.
  - Delete the `print_bill_send_first` branch of the hint (UNSENT_ITEMS can no longer reach it); keep `print_bill_nothing_sent`.

- [ ] **Step 5: Run, expect PASS**: `npm run e2e:situations -- -g "C4"`, then `npm test` (unit) green.

- [ ] **Step 6: Commit** (only if the user asks): `feat(pos): print, settle and table ops send new lines first; drop Send button`

---

### Task 2: Send on leaving the table and after 30 s idle

**Files:**
- Modify: `app/pos/page.tsx` (after the empty-close effect at ~221-234)
- Test: `e2e/situations/c-changes.spec.ts` (new tests C4c–C4f, plus C8 replacement below)

**Interfaces:**
- Consumes: `sendLines(sessionId, lines)` from Task 1.
- Produces: nothing new for other tasks.

Implementation decisions:
- `cartRef` mirrors `cart` in an effect (`useEffect(() => { cartRef.current = cart }, [cart])`). On a bill switch the cleanup below runs before the new bill's cart loads, so `cartRef` still holds the outgoing lines.
- Leave effect, keyed on `[sessionIdParam]`, **declared after** the empty-close effect: React runs cleanups in declaration order, so the empty-close check still sees the lines in `localStorage` and does not schedule a close (the server's `ifEmpty` check is the second net). Its cleanup: `if (cartRef.current.length) void sendLines(sessionIdParam, cartRef.current)`. Do not touch `localStorage` before the send; `sendLines` removes it on success (Task 1), and on failure it stays for next time.
- Dev StrictMode mounts/cleans/remounts once; on first mount `cartRef.current` is `[]`, so the fake cleanup sends nothing.
- Idle: `useEffect(() => { if (!cart.length || !sessionIdParam) return; const id = setTimeout(() => void flush(), SEND_AFTER_IDLE_MS); return () => clearTimeout(id) }, [cart, sessionIdParam])`. Every cart change resets it.

- [ ] **Step 1: Write the failing tests** in `c-changes.spec.ts` (setup as C4: `newNight`, `makeTable`, `openTab`, `pickWaiter`, `goto`; `newNight(api, till, …)` already installs `till.clock`)

```ts
test('C4c leaving with Floor sends one round and keeps the table open', ...)
    // tap Tiger twice → getByRole('button', { name: 'Floor' }).tap()
    // expect.poll(bill.total) === 110; rounds.length === 1; session status not CLOSED

test('C8 a tap left alone is sent after 30 seconds', ...)   // replaces the duplicate-warning C8
    // tap Heineken → expect bill.total 0 → till.clock.runFor(30_000) → expect.poll(bill.total) === 60
    // tap Heineken again at 20 s, runFor(20_000) → still one round (timer reset), runFor(10_000) → second round

test('C4d no waiter picked: nothing is sent and the lines survive leaving', ...)
    // no pickWaiter; tap Tiger → Floor → goto table again → getByText('NEW') visible, bill.total 0

test('C4e the send fails on leaving: the lines are still there on return', ...)
    // till.route('**/api/orders', r => r.abort()) ; tap Tiger → Floor → unroute → goto table → 'NEW' visible

test('C4f taps during an in-flight send are kept', ...)
    // till.route('**/api/orders', async r => { await gate; await r.continue() })
    // tap Tiger → runFor(30_000) (send starts, held) → tap Heineken → release gate
    // expect Tiger round on bill (55) and Heineken still under NEW
```

C4f also covers the bill-switch case only if a split bill exists; add one check to C7 (split table): tap Tiger on the original bill, switch to the split bill via the banner picker, expect the Tiger round on the **original** bill.

- [ ] **Step 2: Run, expect FAIL**: `npm run e2e:situations -- -g "C4|C7|C8"`
- [ ] **Step 3: Implement** `cartRef`, the leave effect and the idle effect as decided above.
- [ ] **Step 4: Run, expect PASS**, then the whole suite: `npm run e2e:situations` (55 tests before this change; count changes by the tests added/removed here) and `npm test`.
- [ ] **Step 5: Commit** (only if asked): `feat(pos): send new lines when leaving the table or after 30s idle`

---

### Task 3: Remove the duplicate-order warning

**Files:**
- Delete: `lib/duplicates.ts`, `lib/duplicates.test.ts`
- Modify: `app/pos/page.tsx` (import ~30, `duplicateWarnings` state ~198, dialog ~1719-1745)
- Modify: `lib/translations.ts` — remove `duplicate_order_title`, `duplicate_order_desc`, `send_anyway`, `print_bill_send_first` from both `en` and `lo` (grep first; remove only keys with no other user)

- [ ] **Step 1: Remove** the code and keys above.
- [ ] **Step 2: Verify**: `npm test` green (translations test included), `npx tsc --noEmit` clean, `npm run build` succeeds, `grep -rn "recentDuplicates\|send_anyway" app lib components e2e` returns nothing.
- [ ] **Step 3: Commit** (only if asked): `chore(pos): drop the duplicate-order popup (void with reason still covers it)`

---

### Finish

- Watch it once on the dev server at tablet width: tap items, wait, leave, print, settle.
- Tell the user: the AAA checklist row "duplicate-order warning" is gone; docket printer addresses must stay blank on the till.
