# Copy the menu from the kip till to a new baht till (design)

## Why

Staff have already entered the bar's menu, categories, stock items and recipes on
the kip till. The baht till is a fresh install, and they don't want to type it all
in again. This is a one-time copy when the baht till is set up, not a sync: after
it the two tills are separate.

## Approaches

- **Two command-line scripts, export then import (picked).** Run once by whoever
  installs the till, like `npm run setup`. No screens, Lao text or permissions to
  maintain for a job done once.
- Export/Import buttons in Settings. Rejected for now: the extra UI is used on
  day one only. It can come later if staff need to do it without help.
- Copying straight from one database to the other over the network. Rejected:
  needs both PCs reachable at once and touches the live kip database.

Prices: **convert at a rate** (picked, option B), staff check afterwards.
Rejected: leaving prices empty (option A). It is safer, because an unpriced item
can't be sold, but staff would have to type every price.

## What it does

`npm run menu:export` (kip till):

- Reads only and changes nothing, so it is safe while the bar is open.
- Writes `menu-export/menu.json` and `menu-export/photos/`.
- `menu.json` holds:
  - menu categories: name, station, order
  - menu items: name, local name, description, available, order, price, photo
  - stock item categories
  - stock items: name, units, min/max levels, cost
  - recipes, linked by menu-item and stock-item **name**, never by id
- Not exported: stock amounts, sales, staff, tables, customers, promotions, settings.

`npm run menu:import <folder>` (baht till):

- **Refuses** unless the till is empty: no orders, no menu items, no stock items.
  It changes nothing in that case.
- Asks for the rate: kip per 1 baht, such as 690. If `rate_lak` is already set on
  the till, that value is the default. Then it prints three sample conversions
  and asks to confirm. `--rate 690 --yes` skips both questions.
- Backs up the database to `backups/` before writing.
- Writes everything in one transaction: all of it lands, or none of it does.
- Menu price → baht, rounded to the nearest 5 ฿, never below 5 ฿. An item priced
  0 on the kip till stays 0 (unpriced).
- Stock cost → baht at the same rate, rounded to whole baht (no decimals). A cost
  above 0 never becomes 0: at least 1 ฿, so a cheap item doesn't look free.
- Min/max levels copied as they are. The Small target (`maxStockSub`) starts at 0.
  Stock starts at 0 in both warehouses.
- Photos copied into `public/uploads/`, keeping their file names.
- Saves `price-check.csv` (item, kip price, baht price): a list to open in Excel or
  print. Staff fix prices on the Menu screen as usual; there is no "not checked" mark
  in the app (the user's call). Also prints a summary with counts.

## Constraints

- The kip till must be unaffected: the export only reads.
- Bar POS rules: never seed a till; back up before writing.
- Runs from a git clone on Windows (`node`, no extra packages).

## Left to the builder

- File layout inside `menu.json`.
- Duplicate names inside one export: the import stops and lists them, rather
  than guessing which recipe meant which item.
- Exact wording of the prompts.
