# Bug tracker fixes (ISS-020 to ISS-031) - design

Open issues assigned to NUTED in the Issues_Bug_Tracker sheet, 17/11/2026.
Three branches, in this order. Each issue below says what changes and where.

## Batch 1 - pay screen, users, menu, reports (`fix/tracker-batch-1`)

| Issue | Change |
|---|---|
| ISS-021 | Remove `QUICK_NOTES` (100/500/1000) and its buttons in `app/pos/settle/page.tsx`. "Pay all" stays and fills the side column. |
| ISS-023 | Remove ticking rounds to pay on the same screen: `selected`, `toggle`, `selectedTotal` and the round count hint go. The amount is what is typed or "Pay all"; nothing typed still refuses a tender. Rounds stay listed, the per-line void button stays. Paying for part of a table is done with Split. |
| ISS-025 | The settle header shows `billLabel(table, siblings, id)` (T1-a / T1-b) like the banner and floor plan. The siblings come from `GET /api/table-sessions/[id]`. |
| ISS-026 | Staff "Edit" button: Eye -> Pencil. Customers: Pencil for those who can edit, Eye stays for Accounting, who only view. |
| ISS-027 | Add in the Servers section fixes the role to Server and shows it as text instead of the role picker. The Till users section (Admin / Manager / Accounting) and the top "Add person" button keep the picker. Editing someone is unchanged. |
| ISS-028 | Delete `app/menu/recipes/` and the Recipes button on the menu page. The existing "No recipe" marker on each menu card stays and opens that item's edit dialog (which holds the recipe editor) instead of linking to the deleted page. |
| ISS-031 | Remove the From / To columns from Warehouse history on Reports and from the inventory Excel export. They name the warehouse and shop stores, which became one figure in `ab6d6d6`. |

## Batch 2 - split and send (`fix/split-send`)

- **ISS-024 (blank order after split):** reproduce first. Suspected cause:
  when every line of a round moves, `placeLinesOnOrder` reparents them and the
  source round stays behind with no lines and a 0 total. Fix once in the shared
  path used by both split and send-lines, with a test.
- **ISS-022 (where items were sent from):** new nullable `Order.sentFromTable`
  (table name, like `TableSessionEvent.fromTable`), set by send-lines on the
  round it creates. Shown on the ticket and pay screen round heading as
  "Round #3 - from T5". Not printed on the customer's bill.
  - Approaches: (a) new column - picked, one write, one read; (b) derive from
    the TRANSFER event log - no schema change, but the event doesn't record
    which round it created, so it would match by time and can guess wrong.
  - Schema change: needs a migration and the till update steps (pos-till-ops).

## Batch 3 - OnePay amount (`fix/onepay-lak`), ISS-020

Built from the BCEL API PDF already in the repo; checked against the real
service once the bar's OnePay account arrives.

- Every QR (table print, session-generate, order generate) converts the baht
  amount to kip at the Settings rate and stores the kip amount and the rate on
  the payment.
- Webhook and both status routes mark a payment PAID only when the bank's
  LAKAMOUNT equals the stored kip amount; otherwise it stays pending and the
  till says why.
- Tests: exact pay, underpay, overpay, rate change between QR and payment.

## Not doing

- No new "no recipe" filter or count; the per-card marker is the replacement.
- ISS-031 does not touch stock data, only the two columns.
