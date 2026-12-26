/**
 * One item's stock over a shift: what was there at the start, what moved
 * between the warehouses, what was sold, what was left.
 *
 * Read backwards from today's figure through the StockTransaction rows, so
 * past shifts work without a snapshot having been taken at the time.
 * Deliveries, deductions and count corrections change start and left but are
 * not listed: the owner asked for these four figures only (Dec 2026).
 */
import { STOCK_DP } from './stock.ts'
import { SALE_TYPES } from './stock-out.ts'

export type ShiftStockTx = {
    type: string
    quantity: number
    fromStore: string | null
    toStore: string | null
    createdAt: Date
}
export type ShiftWindow = { id: string; startTime: Date; endTime: Date | null }
export type StockLine = { start: number; transfer: number; sold: number; left: number }
/** One move between the warehouses, oldest first; `small` is what it did to Small. */
export type StockMove = { at: Date | string; small: number }
export type ShiftStockRow = { small: StockLine; big: StockLine; moves: StockMove[] }

const r = (n: number) => Math.round(n * 10 ** STOCK_DP) / 10 ** STOCK_DP

/**
 * What a movement did to each warehouse. A one-figure till keeps everything in
 * Small, though its deliveries carry toStore 'MAIN'. A count sheet's signed
 * quantity comes with toStore set, so it needs no special case.
 */
function effect(t: ShiftStockTx, two: boolean) {
    const d = { small: 0, big: 0 }
    const where = (store: string) => (two && store === 'MAIN' ? 'big' : 'small')
    if (t.toStore) d[where(t.toStore)] += t.quantity
    if (t.fromStore) d[where(t.fromStore)] -= t.quantity
    return d
}

/**
 * `txs` is one item's movements from the end of the shift before the earliest
 * one until now. A move made while closed is never refused: it is the next
 * shift's transfer, so stocking up before opening still shows (Dec 2026).
 */
export function shiftStock(
    now: { mainStock: number; subStock: number },
    txs: ShiftStockTx[],
    shifts: ShiftWindow[],
    two: boolean,
): Record<string, ShiftStockRow> {
    const moves = [...txs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    const latestFirst = [...shifts].sort((a, b) => b.startTime.getTime() - a.startTime.getTime())
    let small = now.subStock
    let big = now.mainStock
    let i = 0
    const undo = () => {
        const t = moves[i++]
        const d = effect(t, two)
        small -= d.small
        big -= d.big
        return { t, d }
    }

    const out: Record<string, ShiftStockRow> = {}
    for (const [n, s] of latestFirst.entries()) {
        while (i < moves.length && s.endTime && moves[i].createdAt > s.endTime) undo()
        const left = { small, big }
        let sold = 0
        const transfer = { small: 0, big: 0 }
        const listed: StockMove[] = []
        const moved = (t: ShiftStockTx, d: { small: number; big: number }) => {
            transfer.small += d.small
            transfer.big += d.big
            if (two) listed.unshift({ at: t.createdAt, small: r(d.small) })
        }
        while (i < moves.length && moves[i].createdAt >= s.startTime) {
            const { t, d } = undo()
            if (SALE_TYPES.has(t.type)) sold -= d.small
            if (t.type === 'MOVE') moved(t, d)
        }
        const early = { small: 0, big: 0 }
        const older = latestFirst[n + 1]
        // A till whose clock was put back can hold a shift that ended before it began.
        const closedFrom = older && new Date(Math.max(+older.startTime, +(older.endTime ?? s.startTime)))
        while (i < moves.length && (!closedFrom || moves[i].createdAt > closedFrom)) {
            const { t, d } = undo()
            if (t.type === 'MOVE') moved(t, d)
            else { early.small += d.small; early.big += d.big }
        }
        out[s.id] = {
            small: { start: r(small + early.small), transfer: r(transfer.small), sold: r(sold), left: r(left.small) },
            big: { start: r(big + early.big), transfer: r(transfer.big), sold: 0, left: r(left.big) },
            moves: listed,
        }
    }
    return out
}

/** Several shifts as one: the first one's start, the last one's left. `lines` is oldest first. */
export function totalOf(lines: StockLine[]): StockLine | null {
    if (!lines.length) return null
    return {
        start: lines[0].start,
        transfer: r(lines.reduce((n, l) => n + l.transfer, 0)),
        sold: r(lines.reduce((n, l) => n + l.sold, 0)),
        left: lines[lines.length - 1].left,
    }
}
