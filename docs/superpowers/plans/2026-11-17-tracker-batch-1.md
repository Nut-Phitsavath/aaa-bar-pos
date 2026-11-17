# Tracker batch 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close ISS-021, 023, 025, 026, 027, 028 and 031 from the Issues_Bug_Tracker sheet.

**Architecture:** Screen-level changes only: no schema, no API behaviour change apart from two dropped export columns. Reuse `billLabel` from `lib/table-ops.ts` (already unit-tested) for the split letters.

**Tech Stack:** Next.js 16 app router, React client pages, lucide-react icons, xlsx export.

**Spec:** `docs/superpowers/specs/2026-11-17-bug-tracker-fixes-design.md` (Batch 1)

## Global Constraints

- Branch `fix/tracker-batch-1` off `main`. The user commits; leave work uncommitted and suggest message + files.
- Minimal diffs: remove what the issue names, no refactors around it. Leave now-unused translation keys alone.
- The till is touch-only: no new control may need a keyboard.
- Verification is `npm test`, `npm run build`, and a browser pass of each screen. These changes are UI removals with no lib logic, so there is no new unit test; the one lib function used (`billLabel`) is already covered in `lib/table-ops.test.ts`.

## Review Focus

- Pay screen, nothing typed: Cash / OnePay / Transfer must stay refused with "enter amount received" showing; it must never charge the balance silently (Task 1 browser check).
- Split table where the other half has already paid and closed: the remaining bill still reads `T1-b` (saved `splitIndex`), not plain `T1` (Task 1 browser check).
- Accounting (STAFF) on Customers: still sees Eye and a read-only dialog (Task 2 browser check).
- Manager adding a Server: role is WAITER and the save succeeds without a username/PIN (Task 2 browser check).
- Menu card "No recipe" tap: opens that item's edit dialog and does not start a drag (Task 3 browser check).

---

### Task 1: Pay screen (ISS-021, ISS-023, ISS-025)

**Files:**
- Modify: `app/pos/settle/page.tsx`

**Interfaces:**
- Consumes: `billLabel(tableName: string, siblings: BillIdentity[], sessionId: string): string` from `@/lib/table-ops`. `GET /api/table-sessions/[id]` already returns `table.sessions: { id, status, openedAt, createdAt, splitIndex }[]`.

- [ ] **Step 1:** ISS-021. Delete `QUICK_NOTES` (line 51) and the `QUICK_NOTES.map(...)` buttons (~line 567). Keep the "Pay all" button; it fills the side column alone. Update the comment above that column to match.
- [ ] **Step 2:** ISS-023. Delete `selected` state, `toggle`, `selectedTotal`, the `selected.size` round-count hint (~line 627) and every `setSelected(new Set())` call. New rules:
  - `tendering = entry !== "" ? typed : bill.balance`
  - `untouched = entry === ""`
  - Round rows become plain `<div>`s: drop `role="button"`, `tabIndex`, `aria-pressed`, `onClick`, `onKeyDown`, the checkbox span and the `on` styling (use the unselected classes). The per-line void button stays; its `e.stopPropagation()` can stay.
  - Fix the "Typing beats a selection" and "Nothing typed and nothing selected" comments to drop the selection wording.
  - Drop `Check` from the lucide import only if nothing else uses it.
- [ ] **Step 3:** ISS-025. Add `sessions: BillIdentity[]` to the `table` field of the bill type (~line 35). Header (~line 420) shows `billLabel(bill.table.name, bill.table.sessions ?? [], bill.id)` instead of `bill.table.name`.
- [ ] **Step 4:** Run `npm test` and `npm run build`. Expected: all tests pass, build succeeds with no type errors.
- [ ] **Step 5:** Browser check at tablet and desktop widths: open a table bill, confirm no 100/500/1000 buttons, rounds don't tick, Cash refused until an amount is typed or Pay all is tapped. Split a table and open each half: headers read `T#-a` and `T#-b`.

### Task 2: Users (ISS-026, ISS-027)

**Files:**
- Modify: `app/users/staff-tab.tsx`, `app/users/customers-tab.tsx`

- [ ] **Step 1:** ISS-026. `staff-tab.tsx:172`: `Eye` -> `Pencil` (fix the import). `customers-tab.tsx:250`: show `Eye` when `user?.role === 'STAFF'` (view only, same test as the dialog title at line 146), `Pencil` otherwise.
- [ ] **Step 2:** ISS-027. Add `const [roleLocked, setRoleLocked] = useState(false)`. `openNew(role: string, lockRole = false)` sets it; `openEdit` sets it false. The section Add button calls `openNew(addRole, addRole === "WAITER")`. When `roleLocked`, render the role as text (`roleLabel(formData.role)` plus the existing `roleDescription` line) in place of the `<Select>`.
- [ ] **Step 3:** Run `npm run build`. Expected: succeeds.
- [ ] **Step 4:** Browser check as Manager: Servers > Add shows "Server" with no picker and saves; Till users > Add and top "Add person" still show the picker; staff Edit shows a pencil. As Accounting: Customers rows show Eye.

### Task 3: Menu and Reports (ISS-028, ISS-031)

**Files:**
- Delete: `app/menu/recipes/` (whole folder)
- Modify: `app/menu/page.tsx`, `app/reports/page.tsx`, `app/api/reports/export-inventory/route.ts`

- [ ] **Step 1:** ISS-028. Delete `app/menu/recipes/`. In `app/menu/page.tsx` remove the Recipes `<Link>`/button block (~lines 363-382) and the `missingRecipes` memo (~line 196) if nothing else reads it. Turn the per-card "No recipe" `<Link>` (~line 802) into a `<button type="button">` with the same classes, `title` and `onPointerDown` stopPropagation, and `onClick={(e) => { e.stopPropagation(); handleEdit(item) }}`. Drop `ClipboardList` and `Link` imports if unused. Update the marker's comment ("opens this item's recipe directly" -> opens the item's edit dialog).
- [ ] **Step 2:** `grep -rn "menu/recipes" app components lib` returns nothing.
- [ ] **Step 3:** ISS-031. `app/reports/page.tsx` ~1243-1244 and ~1260-1261: remove the From / To `<th>` and `<td>`; empty-row `colSpan={9}` -> `7`. Export route: remove `fromStore`, `toStore` and their two `wch` entries.
- [ ] **Step 4:** Run `npm test` and `npm run build`. Expected: pass, and `/menu/recipes` no longer in the build route list.
- [ ] **Step 5:** Browser check: menu has no Recipes button; tapping "No recipe" on a card opens that item's edit dialog with the recipe editor; Reports > Inventory history has no From/To; the Excel export opens without those columns.

### Task 4: Finish

- [ ] **Step 1:** Phone, tablet and desktop screenshots of the pay screen, staff tab and menu: no horizontal scroll, no console errors.
- [ ] **Step 2:** Suggest the commit (message + files) and the tracker updates for ISS-021, 023, 025, 026, 027, 028, 031.
