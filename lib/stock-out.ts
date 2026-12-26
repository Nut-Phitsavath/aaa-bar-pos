/**
 * The "Stock out" report on a two-warehouse till: per item, what was handed
 * from Big to Small, what the bar sold, what was deducted and why, and what a
 * count corrected. Read straight from StockTransaction rows, no new tables.
 *
 * Deliveries (DEPOSIT) are not stock out. Older rows from before two
 * warehouses carry toStore 'MAIN' though they went into subStock, so nothing
 * here reads a delivery's store.
 */
import { STOCK_DP } from './stock.ts'
import type { StockReason } from './stock-mode.ts'

export type StockOutTx = {
    ingredientId: string
    type: string
    quantity: number
    fromStore: string | null
    toStore: string | null
    reason: string | null
    cost: number | null
}

export type StockOutRow = {
    movedToSmall: number
    movedToBig: number
    sold: number
    deducted: Partial<Record<StockReason, { qty: number; cost: number }>>
    countDiff: { big: number; small: number }
}

/** Till movements (lib/stock.ts): positive quantity, direction in from/to. */
export const SALE_TYPES = new Set(['SALE', 'SALE_VOID', 'EXCHANGE', 'EXCHANGE_REVERSE', 'RETURN_UNOPENED_STOCK'])

const r = (n: number) => Math.round(n * 10 ** STOCK_DP) / 10 ** STOCK_DP

/**
 * What a SHOP_ADJUST did to stock, signed. The count sheet writes a signed
 * quantity with toStore set; the Adjust dialog a positive one with the
 * direction in from/to. Both have been written that way since before Dec 2026.
 */
export const adjustDelta = (t: Pick<StockOutTx, 'quantity' | 'toStore'>) => (t.toStore ? t.quantity : -t.quantity)

export function stockOutRows(txs: StockOutTx[]): Record<string, StockOutRow> {
    const out: Record<string, StockOutRow> = {}
    const row = (id: string) =>
        (out[id] ??= { movedToSmall: 0, movedToBig: 0, sold: 0, deducted: {}, countDiff: { big: 0, small: 0 } })

    for (const t of txs) {
        if (t.type === 'MOVE') {
            const x = row(t.ingredientId)
            if (t.toStore === 'SUB') x.movedToSmall = r(x.movedToSmall + t.quantity)
            else x.movedToBig = r(x.movedToBig + t.quantity)
        } else if (SALE_TYPES.has(t.type)) {
            const x = row(t.ingredientId)
            const signed = t.fromStore === 'SUB' ? t.quantity : t.toStore === 'SUB' ? -t.quantity : 0
            x.sold = r(x.sold + signed)
        } else if (t.type === 'DEDUCT' && t.reason) {
            const x = row(t.ingredientId)
            const d = (x.deducted[t.reason as StockReason] ??= { qty: 0, cost: 0 })
            d.qty = r(d.qty + t.quantity)
            d.cost = Math.round((d.cost + (t.cost ?? 0)) * 100) / 100
        } else if (t.type === 'SHOP_ADJUST') {
            const x = row(t.ingredientId)
            const delta = adjustDelta(t)
            const store = t.toStore ?? t.fromStore
            if (store === 'MAIN') x.countDiff.big = r(x.countDiff.big + delta)
            else x.countDiff.small = r(x.countDiff.small + delta)
        }
    }
    return out
}
