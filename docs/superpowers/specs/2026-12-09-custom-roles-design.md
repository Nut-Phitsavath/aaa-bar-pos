# Owner-made roles, and the dashboard's cash / transfer split

## Why

The shop will keep asking "let this staff member also see X". With roles fixed in
code (`lib/roles.ts`), every such request is a code change we do unpaid. The
owner should make that change themselves, from a screen, without calling us.

The first request of that kind is already here: regular staff should see the
dashboard and the shift history (`/shifts`).

## Part 1: dashboard shows cash, transfer and BCEL One (small, ships first)

- The dashboard's money card shows, live for the open shift: cash, bank
  transfer, and BCEL One. "Ahead of time" = during the shift, before the Z.
- The BCEL One line shows only when the shift has taken at least one OnePay
  payment (`onePayCount > 0`). Transfer shows always, like cash.
- The data is already there: `useShift()` gives `cashPayments`,
  `onePayPayments/onePayCount`, `transferPayments/transferCount` (the close
  shift dialog uses them). No new API.
- Labels reuse `t.onepay_total` and `t.transfer_total`.

## Part 2: roles the owner makes

### Goals
- The owner creates roles (e.g. "Senior staff"), ticks which screens each role
  may open, and gives a role to each person.
- "This person may also see X" is done by the owner in under a minute.
- A change applies on the person's next page load, not after a re-install.

### Non-goals
- Per-person ticks (approach B, rejected: unreadable after a few months).
- Ticks for individual buttons inside a screen (e.g. hide one column).
- Changing what WAITER means: waiters still never sign in.

### Anti-goals (a failure even if it works)
- The owner can lock themselves out, or a non-owner can give themselves more.
- A screen hidden in the sidebar but its API still open (or the reverse):
  the sidebar and the proxy must keep reading one rule, as `canOpen` does now.
- A shop that updates and finds its managers or staff can open less, or more,
  than the day before.

### Approaches considered
- **A. Ticks per fixed role.** Cheapest; cannot give one person more than
  their colleagues. Rejected.
- **B. Ticks per person.** Most flexible; messy with 10+ staff. Rejected.
- **C. Owner-made roles with ticks.** Chosen by the user. Same model as
  SambaPOS, which the bar used before.

### The model
- New table `AccessRole`: `id`, `name`, `pages` (list of screen keys),
  `canApprove` (sign off voids, comps, discounts: what MANAGER does today),
  `canManageStaff` (add/edit people: what MANAGER does today), `createdAt`.
- `User.accessRoleId` (nullable). `User.role` stays, with these meanings:
  - `ADMIN`: the owner. Everything, always; ignores any access role.
  - `WAITER`: unchanged; never signed in.
  - Anyone else who signs in at the till uses their access role.
- `User.role` values MANAGER and STAFF are retired: every signed-in non-owner
  is stored as `STAFF` and every check reads their access role, never
  `User.role`, so moving someone to a lesser role really takes powers away.
- A till user with no access role (seed, setup, SambaPOS import, old rows)
  uses the "Staff" role. "Staff" is the default role and cannot be deleted;
  setup and seed scripts give new people it explicitly.
- Migration (keeps every shop exactly as it is today, plus the new request):
  - Create "Manager": today's MANAGER access, `canApprove` and
    `canManageStaff` on. Every MANAGER user gets it.
  - Create "Staff": today's STAFF access **plus Dashboard (which includes
    shift history)**, both action ticks off. Every STAFF user gets it.

### Screen keys (what a tick opens)
One tick = the page and the APIs behind it, taken from today's `STAFF_DENIED`:

| Tick | Pages | APIs |
|---|---|---|
| Dashboard (and shift history) | `/dashboard`, `/shifts` | dashboard stats |
| Reports | `/reports` | report APIs not needed at shift close |
| Menu | `/menu` | menu writes |
| Warehouse | `/inventory` | inventory, stock, recipes, variance, export-inventory |
| Promotions | `/promotions` | promotion writes |
| Settings | `/settings` | settings writes |
| Tables, bill history, tabs, kept bottles | as today: open to every till role |

`canManageStaff` is also the People screen: it opens `/users` (staff and
customers tabs) and allows editing people. There is no separate People tick.
Customer writes (`/api/customers`, settle-tab) stay open to every till role
as today, because the till settles tabs through them.

Other manager powers today, and what they follow (my call, so the "Manager"
role keeps them and a new role only gets them on purpose):
- Editing the floor plan (`canManageTables`): the Settings tick.
- Changing an ingredient's units after stock moved (`OVERRIDE_ROLES` in
  `lib/ingredient-form.ts`): Warehouse tick **and** `canApprove`.
- The STAFF checks in `components/sidebar.tsx` and `customers-tab.tsx` read
  the ticks above instead.

The till keeps reading what it needs to sell (menu, settings, promotions GET,
the Z at shift close), whatever the ticks say.

Data inside a screen follows the ticks: stock alerts on the dashboard and stock
parts of reports show only to a role with Warehouse (today: `role === 'STAFF'`
checks in `dashboard/stats`, `reports/analytics`, `dashboard/page`, `reports/page`).

### Rules that protect the owner
- Only ADMIN opens the role screen and creates/edits/deletes roles.
- Only ADMIN gives someone the ADMIN role.
- Someone with `canManageStaff` may add/edit people, but only give them a role
  that has neither action tick on (today: a manager cannot mint a manager), and
  may not edit ADMINs or people whose role has an action tick.
- A role in use cannot be deleted; move its people first.
- Manager sign-off (`lib/manager-auth.ts`, `/api/auth/managers`) accepts ADMIN
  and anyone whose role has `canApprove`.

### Where it shows
- A "Roles" tab on the People screen (`/users`), owner only: list of roles,
  each with its name, the ticks, and how many people have it.
- The staff form's role picker lists Owner (admin only), the access roles,
  and Waiter.
- Lao and English labels for every new string (lao-ui skill).

### Left to the builder
- How the proxy reads a role's ticks without a slow DB hit per request (the
  proxy runs on Node in Next 16, so Prisma works; a small in-process cache
  cleared on role save is fine). The session cookie keeps carrying `role`.
- Exact layout of the Roles tab, following the AAA look (aaa-look memory) and
  the touch-till rule: no keyboard-only inputs where a tap would do.
- The schema change goes through a migration and must update cleanly through
  `UPDATE-SHOP.bat` (pos-till-ops skill; check-update-shop memory).
- Tests: `lib/roles.test.ts` style unit tests for the new `canOpen`, the
  "who may give which role" rule, and the migration mapping; one e2e that the
  owner ticks Reports on Staff and a staff sign-in can then open it.
