# Owner-made Roles + Dashboard Payment Split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The dashboard shows cash / transfer / BCEL One live, and the owner makes roles with screen ticks instead of the fixed MANAGER/STAFF rules.

**Architecture:** One pure module `lib/access.ts` decides everything (which paths an `Access` opens, who may give which role); the proxy, API gates, sidebar and pages all read it, as `canOpen` is read today. An `AccessRole` table holds the ticks; `User.accessRoleId` points at it; ADMIN and WAITER keep their fixed meanings.

**Tech Stack:** Next.js 16 (proxy.ts on Node runtime), Prisma + SQLite, node:test unit tests, Playwright e2e (`e2e/situations`).

**Spec:** `docs/superpowers/specs/2026-12-09-custom-roles-design.md`

## Global Constraints

- A shop that updates must open exactly what it opened before, plus Dashboard (and `/shifts`) for the "Staff" role.
- ADMIN: everything, always. WAITER: nothing, never signed in (unchanged).
- Only ADMIN opens the roles screen, writes roles, or gives the ADMIN role.
- A `canManageStaff` holder may only give/edit roles with neither action tick on, and may not edit ADMINs.
- "Staff" is the default role, cannot be deleted; a role in use cannot be deleted.
- The till keeps reading menu, settings and promotions (GET), the report APIs (Z at shift close) and customer writes (tab settling) whatever the ticks say.
- Every new string in English and Lao (`lib/translations.ts`, lao-ui skill); UI follows the AAA look.
- The schema change is a migration that goes through `UPDATE-SHOP.bat` cleanly (pos-till-ops skill).
- Never pass a Lao locale to Intl; money via `formatMoney`.

## Review Focus

- A user whose `accessRoleId` points at a deleted/missing row → treated as "Staff", never as open-everything. (Task 2 test)
- A former MANAGER after migration can still approve a void and edit the floor plan. (Task 4 test + Task 8 e2e)
- A `canManageStaff` user tries to PUT themselves into "Manager" through the API, bypassing the UI → 403. (Task 2 test on `canAssignRole`, Task 4 route uses it)
- Owner removes a tick while a staff member has that page open → their next navigation or API call is refused within the cache window. (Task 5 test on cache TTL)
- Role names typed in Lao render without clipped tone marks in the picker and on the PIN screen badge. (Task 7 manual check)

---

### Task 1: Dashboard cash / transfer / BCEL One split

**Files:**
- Modify: `app/dashboard/page.tsx` (cash card, ~lines 290-310; `useShift()` destructure at line 32)

**Interfaces:**
- Consumes: `useShift()` fields `cashPayments`, `onePayPayments`, `onePayCount`, `transferPayments`, `transferCount` (already used by `components/close-shift-dialog.tsx:33`).

- [ ] **Step 1:** Under the existing start-cash / cash-sales rows in the cash card, add a "Transfer" row (`t.transfer_total`, `formatMoney(transferPayments || 0)`) always, and a "BCEL One" row (`t.onepay_total`, with count) only when `(onePayCount || 0) > 0`. Same row markup as the existing ones.
- [ ] **Step 2:** Run the app (`npm run dev`, or the run skill), take a cash, a transfer and a OnePay-free shift; confirm BCEL One row is hidden, then shows after a OnePay payment (or seeded one). Check phone, tablet, desktop widths.
- [ ] **Step 3: Commit** `feat(dashboard): show transfer and BCEL One takings for the open shift`

### Task 2: Pure access rules (`lib/access.ts`)

**Files:**
- Create: `lib/access.ts`, `lib/access.test.ts`
- Modify: `lib/roles.ts` (remove `canOpen`, `canManageStaff`, `canManageTables`, `canManageUser`, `STAFF_DENIED`, `STAFF_READ_ONLY` once Task 4/6 callers move; keep `ROLES`, `isRole`, `TILL_ROLES`, `isTillRole`, `usernameFrom`, `removesLastOwner`), `lib/roles.test.ts` (move the moved tests' intent into access tests)

**Interfaces — Produces:**
```ts
export const PAGE_KEYS = ['dashboard', 'reports', 'menu', 'warehouse', 'promotions', 'settings'] as const
export type PageKey = (typeof PAGE_KEYS)[number]
export type RoleGrant = { pages: PageKey[]; canApprove: boolean; canManageStaff: boolean }
export type Access = { owner: boolean; signedIn: boolean } & RoleGrant
export const STAFF_DEFAULT: RoleGrant   // ['dashboard'], false, false  (the migrated Staff role)
export const MANAGER_DEFAULT: RoleGrant // every PAGE_KEY, true, true
export function accessFor(role: string, grant: RoleGrant | null): Access
export function canOpen(access: Access, path: string, method?: string): boolean
export function canEditFloorPlan(access: Access): boolean   // owner || pages has 'settings'
export function canOverrideUnits(access: Access): boolean   // owner || (warehouse && canApprove)
export function canAssignRole(actor: Access, target: { role: string; grant: RoleGrant | null }): boolean
export function parsePages(json: string): PageKey[]          // drops unknown keys, never throws
```
`PAGE_PATHS: Record<PageKey, string[]>` maps each key to page and API prefixes, taken from today's `STAFF_DENIED`: dashboard → `/dashboard`, `/shifts`, `/api/dashboard`; reports → `/reports`; menu → `/menu`; warehouse → `/inventory`, `/api/inventory`, `/api/reports/variance`, `/api/reports/export-inventory`, `/api/stock-transactions`, `/api/recipes`; promotions → `/promotions`; settings → `/settings`. `/users`, `/api/users`, `/api/access-roles` writes need `canManageStaff` (role writes need `owner`, enforced in Task 6). GET on `/api/settings`, `/api/menu`, `/api/promotions` is open to every signed-in user; writes need the key.

- [ ] **Step 1: Write failing tests** in `lib/access.test.ts` (header comment `// Run: node --experimental-strip-types --test lib/access.test.ts`), including:
```ts
test('owner opens everything, waiter nothing', ...)  // accessFor('ADMIN', null) opens '/settings' POST; accessFor('WAITER', MANAGER_DEFAULT) opens nothing
test('missing grant falls back to Staff, never to everything', ...) // accessFor('STAFF', null) opens '/dashboard', '/shifts'; not '/reports', '/inventory', '/users'
test('Manager default opens exactly what MANAGER opened before', ...) // loop over every old STAFF_DENIED path: true
test('Staff default opens what STAFF opened before, plus dashboard and shifts', ...) // old STAFF_DENIED minus /dashboard: false; /tables, /orders, /tabs: true
test('the till keeps reading what it sells with', ...) // STAFF GET /api/menu, /api/settings, /api/promotions true; PUT false; GET /api/reports/z true
test('a ticked page opens its API too', ...) // grant {pages:['warehouse']} opens '/api/recipes' POST
test('canAssignRole: staff manager cannot give an action tick or touch an owner', ...)
  // actor MANAGER_DEFAULT: target {role:'STAFF', grant: STAFF_DEFAULT} true; grant MANAGER_DEFAULT false; {role:'ADMIN'} false; {role:'WAITER', grant:null} true
  // actor STAFF_DEFAULT: everything false; actor owner: everything true
test('parsePages drops junk', ...) // parsePages('["menu","nope"]') -> ['menu']; parsePages('garbage') -> []
test('floor plan and unit override follow their ticks', ...)
```
- [ ] **Step 2:** `node --experimental-strip-types --test lib/access.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `lib/access.ts`. `canOpen`: `!signedIn` → false; `owner` → true; path in a `PAGE_PATHS[key]` the grant lacks → false (except the read-only GETs above); `/users`/`/api/users` → `canManageStaff`; else true.
- [ ] **Step 4:** Run → PASS. `npm test` → all pass.
- [ ] **Step 5: Commit** `feat(access): one rule for owner-made roles`

### Task 3: Schema, migration, seed and setup scripts

**Files:**
- Modify: `prisma/schema.prisma` (new model, `User.accessRoleId`)
- Create: `prisma/migrations/20261209120000_access_roles/migration.sql`
- Modify: `prisma/setupFirstInstall.js`, `prisma/seedBarData.js` (create the two roles if missing; new users get one)

**Interfaces — Produces:**
```prisma
model AccessRole {
  id             String   @id @default(uuid())
  name           String   @unique
  pages          String   @default("[]") // JSON PageKey[], read with parsePages
  canApprove     Boolean  @default(false)
  canManageStaff Boolean  @default(false)
  isDefault      Boolean  @default(false) // the "Staff" role: fallback, not deletable
  createdAt      DateTime @default(now())
  users          User[]
}
// User: accessRoleId String?  accessRole AccessRole? @relation(fields: [accessRoleId], references: [id])
```
Fixed ids `role-manager`, `role-staff` so scripts and tests can name them.

- [ ] **Step 1:** Write the migration SQL: create table; insert `('role-manager','Manager','["dashboard","reports","menu","warehouse","promotions","settings"]',1,1,0)` and `('role-staff','Staff','["dashboard"]',0,0,1)`; add `accessRoleId` to User; `UPDATE User SET accessRoleId='role-manager', role='STAFF' WHERE role='MANAGER'`; `UPDATE User SET accessRoleId='role-staff' WHERE role='STAFF' AND accessRoleId IS NULL`. Comment the why in one line like `20261203120000_user_display_order`.
- [ ] **Step 2:** Follow pos-till-ops: back up `dev.db`, run the migration on a **copy**, check `SELECT role, accessRoleId, count(*) FROM User GROUP BY 1,2` shows no MANAGER left and every STAFF has a role; then apply to dev.
- [ ] **Step 3:** Update setup/seed scripts so a fresh install has both roles and its staff users carry `role-staff` (managers `role-manager`, stored role `STAFF`). Run `prisma/setupFirstInstall.js` against a throwaway db and check the same query.
- [ ] **Step 4:** Run `update-shop.ps1` against the local baht till copy (`D:\projects\aaa-bar-pos-baht`, port 3001) or its rehearsal mode; it must migrate without prompts.
- [ ] **Step 5: Commit** `feat(db): access roles table; managers and staff move onto it unchanged`

### Task 4: Server gates read `Access`

**Files:**
- Modify: `lib/auth.ts` (`SessionUser` gains `access: Access`; `getSessionUser` selects `accessRole`; `requireManager` → `requireStaffManager` (canManageStaff) and new `requireFloorPlanEditor` (canEditFloorPlan); `requireAdmin` unchanged)
- Modify: `lib/manager-auth.ts` (drop `MANAGER_ROLES`; `verifyManager` accepts ADMIN or a role with `canApprove`), `app/api/auth/managers/route.ts` (list the same people)
- Modify: `lib/ingredient-form.ts` (`OVERRIDE_ROLES` → `canOverrideUnits(access)`; adjust its callers and `lib/ingredient-form.test.ts`)
- Modify: `app/api/users/route.ts`, `app/api/users/[id]/route.ts`, `app/api/users/order/route.ts` (gate `requireStaffManager`; `canManageUser` → `canAssignRole` for both current and requested role; accept `accessRoleId` in body; stored `role` is `ADMIN` | `STAFF` | `WAITER`)
- Modify: `app/api/tables/route.ts`, `app/api/tables/[id]/route.ts` (`requireFloorPlanEditor`)
- Modify: `app/api/settings/route.ts:26` (write needs `settings` page or owner), `app/api/dashboard/stats/route.ts:12` and `app/api/reports/analytics/route.ts:760` (`isStaff` → `!canOpen(access, '/inventory')`)
- Modify: `app/api/auth/me/route.ts` (return `access` with the user)

**Interfaces:**
- Consumes: Task 2 `accessFor`, `canOpen`, `canAssignRole`, `canEditFloorPlan`, `canOverrideUnits`, `parsePages`; Task 3 schema.
- Produces: `getSessionUser(): Promise<SessionUser | null>` with `access`; `/api/auth/me` → `{ user: { id, name, username, role, access } }`; `requireStaffManager()`, `requireFloorPlanEditor()`.

- [ ] **Step 1:** Extend `lib/access.test.ts` / `lib/ingredient-form.test.ts` for the new override rule; run → FAIL.
- [ ] **Step 2:** Make the edits above. `grep -rnE "'MANAGER'|=== 'STAFF'|MANAGER_ROLES|canManageStaff\(|canManageUser|canManageTables" app lib components` returns only `lib/roles.ts` constants and tests.
- [ ] **Step 3:** `npm test` and `npx tsc --noEmit` → pass.
- [ ] **Step 4: Commit** `feat(auth): every server gate reads the person's role ticks`

### Task 5: Proxy reads ticks, with a short cache

**Files:**
- Create: `lib/access-cache.ts`, `lib/access-cache.test.ts`
- Modify: `proxy.ts` (lines ~40-90: replace `canOpen(session.role, ...)` with `canOpen(await accessForUser(session.id, session.role), ...)`; make `proxy` async)

**Interfaces — Produces:**
```ts
export function makeAccessCache(load: (userId: string) => Promise<{ role: string; grant: RoleGrant | null } | null>, ttlMs = 15_000, now = Date.now):
  { get(userId: string, sessionRole: string): Promise<Access>; clear(): void }
export const accessForUser: (userId: string, sessionRole: string) => Promise<Access> // backed by prisma
export function clearAccessCache(): void
```
`shortcut:` comment: proxy and route handlers may not share module state, so a role change reaches the proxy within `ttlMs` rather than instantly; upgrade to a version stamp in Settings if owners notice. A user row missing or inactive → `accessFor('WAITER', null)` (opens nothing).

- [ ] **Step 1: Failing tests** with a fake `load` and fake `now`: second `get` within TTL does not call `load`; after TTL it does; `clear()` forces a reload; missing user → `signedIn` access that opens nothing.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; wire proxy. **Step 4:** `npm test` pass; `npm run build` passes (proves Prisma loads in proxy).
- [ ] **Step 5: Commit** `feat(proxy): page access follows role ticks`

### Task 6: Roles API

**Files:**
- Create: `app/api/access-roles/route.ts` (GET: staff managers and owner, list with `userCount`; POST: owner), `app/api/access-roles/[id]/route.ts` (PUT, DELETE: owner)

**Interfaces:**
- Produces: `GET /api/access-roles` → `{ roles: { id, name, pages: PageKey[], canApprove, canManageStaff, isDefault, userCount }[] }`; POST/PUT body `{ name, pages, canApprove, canManageStaff }`, `pages` filtered through `parsePages(JSON.stringify(...))`; DELETE refuses `isDefault` (409) and `userCount > 0` (409). Every write calls `clearAccessCache()`. Non-owner write → 404 (as `requireAdmin`).

- [ ] **Step 1:** Exercise with the e2e `api` fixture in Task 8 (no unit test: thin Prisma wrapper over Task 2 rules).
- [ ] **Step 2:** Implement; check by hand with curl as owner and as staff: staff POST → 404; DELETE Staff → 409; empty name → 400; duplicate name → 409.
- [ ] **Step 3: Commit** `feat(api): owner manages access roles`

### Task 7: Roles tab, role picker, client checks

**Files:**
- Modify: `app/users/page.tsx` (new "Roles" tab, owner only), create `app/users/roles-tab.tsx`
- Modify: `app/users/staff-tab.tsx` (role picker: Owner (owner only) / each access role / Waiter; sends `role` + `accessRoleId`; rows show the access role name)
- Modify: `components/sidebar.tsx:140-160` (`canOpen(user.access, item.href)` for everyone; drop `managerAllowed`/`isSpecialRole`), `app/dashboard/page.tsx:189,337`, `app/reports/page.tsx:64`, `app/tables/page.tsx:101`, `app/tables/manage/page.tsx`, `app/users/customers-tab.tsx` (read `access` instead of role strings)
- Modify: `lib/translations.ts` (EN + LO: roles tab, tick labels for each PageKey, "Can approve voids, comps and discounts", "Can manage staff", "Default role", "Role in use", delete confirm)

- [ ] **Step 1:** Invoke `impeccable` for the Roles tab layout and `lao-ui` for the strings. Roles tab: list of roles (name, tick summary, people count); tap → edit sheet with name, one toggle per page key, two action toggles; owner only. On-screen keypad/keyboard rule for the touch till: name input uses the app's existing on-screen text entry if one exists.
- [ ] **Step 2:** Client edits. `grep -rnE "role ?(===|!==) ?'(MANAGER|STAFF)'" app components` → empty.
- [ ] **Step 3:** In the browser at phone, tablet, desktop: owner creates "Senior staff" with Reports, gives it to a staff member; that person's sidebar shows Reports after reload. Lao on: no clipped tone marks in toggles or picker.
- [ ] **Step 4: Commit** `feat(users): roles tab and role picker`

### Task 8: End-to-end check and update path

**Files:**
- Create: `e2e/situations/f-roles.spec.ts` (using `kit.ts` fixtures as the other situation specs do)

- [ ] **Step 1:** Specs:
  - `F1 staff opens the dashboard and shift history out of the box` (staff sign-in → `/dashboard`, `/shifts` load; `/reports` redirects to `/tables`).
  - `F2 owner ticks Reports on Staff, and staff can open it` (PUT via `api`, staff navigates to `/reports` within 15s).
  - `F3 a migrated manager still approves a void and edits the floor plan`.
  - `F4 a staff manager cannot give themselves Manager` (PUT `/api/users/:self` with `accessRoleId: 'role-manager'` → 403).
- [ ] **Step 2:** Run the full situations suite (`watch-tests-in-playwright-ui` memory: headless unless the user asks to watch) → all pass, including old 55.
- [ ] **Step 3:** Run UPDATE-SHOP against the local baht till (memory `check-update-shop-after-features`) → migrates, starts, staff sign-in works.
- [ ] **Step 4: Commit** `test(e2e): roles situations`
