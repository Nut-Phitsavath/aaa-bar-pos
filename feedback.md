Here's the updated version as plain notes your team can hand to Claude. I've made both of your changes.

---

*Context for whoever runs this:* each item below is on-site feedback that I checked against the code. File paths are where to start looking. Claude should work out how to implement each one, but should ask before anything destructive (migrations, deleting features).

*1. Currency (setting for the main currency)*
- Prices are stored in *kip* from now on, not baht. Today everything is baht-based and kip is only a converted line (lib/currency.ts, prisma/schema.prisma).
- Add a setting for which currency is *main*: kip or baht. The other one becomes the *sub* line on the bill.
- The 2 computers on site need different settings (one kip-main, one baht-main), so the setting has to work per device or per install, not only globally.
- Closed bills must keep the exchange rate they were settled at (fxRateLAK). Changing the rate later must not change old bills.
- Cash input, change, the customer display and the printed bill all follow the main currency.
- Existing baht prices and history need a migration plan. Back up the database first.

*2. Pay screen and bill*
- *Change isn't printed.* The Pay screen caps cash at the balance and never saves how much the customer handed over (app/api/table-sessions/[id]/payments/route.ts ~line 75). The receipt can already show Cash received / Change (components/bill-receipt.tsx) but never gets the data. Walk-ins now use this flow too, so no bill prints change.
- *Thermal printing is too faint.* The bill uses grey colours, opacity, italics and 10–11px text. Make the print version pure black, bold and larger.
- *Remove the Return feature completely* (components/pos/returns-dialog.tsx, lib/returns.ts, app/api/table-sessions/[id]/returns/, and its report section). If a customer doesn't want something, staff void that line on the bill (void already restocks and needs a reason, in components/pos/void-dialog.tsx and app/api/orders/[id]/void/) and re-order if needed. A package gets voided whole and re-ordered smaller. Check whether void should also be reachable from the Pay screen, since right now it's only on the order ticket.
- *One customer per bill.* Each bill (including split bills T1-a / T1-b) already holds one customer. But "Pay later" on the Pay screen always asks for a customer again, even when the bill already has one, so a debt can land on the wrong person. Use the bill's customer by default and show it on the Pay screen.
- *Choose the QR when printing the bill.* Today "Print bill" on the Pay screen (app/pos/settle/page.tsx, printBill) prints whichever QR is set once in Settings -> "QR on bills" (lib/bank-qr.ts, app/api/table-sessions/[id]/print/route.ts). The usual flow at the bar is: print the bill, bring it to the customer, they pay, then the counter records it with Cash / BCEL / Transfer on the right of the Pay screen (those buttons record a payment now, they don't print). So when staff press Print bill, a pop-up should ask which QR to print: *BCEL OnePay dynamic QR* (amount built in, the bank confirms it) or *regular bank transfer* (the bar's static QR, the customer types the amount and staff check the slip). The Settings choice becomes the default that is highlighted, not the only option.
- *A printed OnePay QR never confirms by itself.* Printing with OnePay creates a pending payment, but the till only asks BCEL "is it paid?" while the BCEL button's QR is open on the Pay screen (app/pos/settle/page.tsx, the poll on pendingQr). Nothing checks the QR on a printed bill, so after the customer scans and pays, the bill stays open until staff record it by hand, and that risks recording it twice. Add a check for pending printed-bill payments (for example from the Tables screen, or on the server) that closes the bill when BCEL says paid. Only needed once the BCEL API is actually available.
- *Say which bank on the bill.* The printed bill should tell the customer which bank the QR belongs to, so they open the right app: "BCEL OnePay" for the dynamic QR, and for the regular transfer the bank name and account name/number. There's no setting for that yet, so add one next to the Store Transfer QR upload in Settings and print it under the QR. Also show it on the pop-up so staff can tell the customer.
- Before going live with OnePay, note the known blocker: the OnePay QR currently sends the baht figure as kip, and confirming doesn't check the amount. Fix this together with item 1 (currency).

*3. Tables*
- Tapping a *booked* table opens it immediately (app/tables/page.tsx, openTable). It should show who booked and when, and ask staff to confirm the guests arrived. Confirming clears the booking and opens the bill.

*4. Warehouse*
- Unit names get an English "s" added even in Lao (lib/units.ts ~lines 97 and 206). Remove it.
- Merge *main and sub stock* into one inventory (mainStock`/subStock` on InventoryItem, plus the withdraw/transfer and shop-adjust flows). Sales, counts, audit sheet, exports and the variance report all switch to the single figure. Needs a data migration.
- Warehouse items should have Lao names. This is mostly data entry, not code.

*5. Users and roles*
- Rename "ຜູ້ໃຊ້ເຄື່ອງ POS" (lib/translations.ts, till_users) and the STAFF role to *"ພະນັກງານບັນຊີ"* (Accounting).
- *Accounting* (Anna, Lee): can use Dashboard and Reports, *no* Warehouse/Inventory pages and *no* warehouse/stock reports. Today it's the reverse: STAFF can open /inventory but is blocked from /reports and /dashboard (components/sidebar.tsx, proxy.ts). Enforce this in the API routes too, not just by hiding links.
- *Manager* (Aiy Kai): everything, including warehouse.
- *Waiters never log in.* They already can't in practice (random PIN), but they still show in the login list (/api/auth/users) and pin-login doesn't check the role. Hide them and refuse them on the server.
- Confirm with the owner whether Accounting also takes payments at the till.

*6. Reports and dashboard*
- Show the *day's debt (ໜີ້)* on the Dashboard and the Reports page. Only the Z report counts it today (owed in lib/z-report.ts). Use the same rule so the figures match.
- *Remove tax completely*: the setting, the order calculations, the report cards, the Z report lines and the receipt line. Keep the old database columns so past bills still load.

*Order:* do 1 (currency) first, because it touches almost every money screen. Do 4 and 5 one after the other, since both change inventory permissions. The rest can run in parallel.