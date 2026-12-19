/**
 * One stock figure, or two warehouses.
 *
 * Each till picks this in Settings (key `stock_mode`). With two, deliveries go
 * into the Big warehouse (`mainStock`), the manager moves stock to the Small
 * one (`subStock`), and sales come off Small as they always have. Absent or
 * anything else means one figure, the way the kip till runs.
 *
 * Pure on purpose, so the rules are tested without a database. The Settings
 * read is in stock-mode-server.ts.
 */
import { STOCK_DP } from './stock.ts'

export type StockMode = 'single' | 'two'

export function parseStockMode(value: string | null | undefined): StockMode {
    return value === 'two' ? 'two' : 'single'
}

/** Why stock left a warehouse outside a sale, or why a count moved it. */
export const STOCK_REASONS = [
    'PERSONAL_USE',
    'BROKEN',
    'ACCIDENT',
    'COUNT_DIFFERENCE',
    'OTHER',
] as const

export type StockReason = (typeof STOCK_REASONS)[number]

export function isStockReason(value: unknown): value is StockReason {
    return typeof value === 'string' && (STOCK_REASONS as readonly string[]).includes(value)
}

/** Why a counted or adjusted warehouse disagrees. Personal use is a Deduct from Big, never an adjust. */
export const ADJUST_REASONS: StockReason[] = ['COUNT_DIFFERENCE', 'BROKEN', 'ACCIDENT', 'OTHER']

export function isAdjustReason(value: unknown): value is StockReason {
    return typeof value === 'string' && (ADJUST_REASONS as string[]).includes(value)
}

const round = (n: number) => {
    const r = Math.round(n * 10 ** STOCK_DP) / 10 ** STOCK_DP
    return r === 0 ? 0 : r // no -0
}

/**
 * How much to move so Small reaches its target. A negative Small is covered
 * too: it means the bar sold stock nobody moved over.
 */
export function suggestMove(target: number, small: number, big: number): number {
    return round(Math.max(0, Math.min(big, target - small)))
}

export type MoveDirection = 'TO_SMALL' | 'TO_BIG'
export type MoveError = 'BAD_QTY' | 'NOT_ENOUGH_BIG' | 'NOT_ENOUGH_SMALL'

/** Big never goes below zero; a move back cannot return what Small does not hold. */
export function checkMove(dir: MoveDirection, qty: number, big: number, small: number): MoveError | null {
    if (!Number.isFinite(qty) || qty <= 0) return 'BAD_QTY'
    if (dir === 'TO_SMALL') return qty > big ? 'NOT_ENOUGH_BIG' : null
    return qty > small ? 'NOT_ENOUGH_SMALL' : null
}

export function checkDeduct(qty: number, big: number): 'BAD_QTY' | 'NOT_ENOUGH_BIG' | null {
    if (!Number.isFinite(qty) || qty <= 0) return 'BAD_QTY'
    return qty > big ? 'NOT_ENOUGH_BIG' : null
}

/**
 * Switching back to one figure would drop whatever Big still holds: every item's Big must be empty, not the total.
 * A till already on one figure has nothing to drop, so it is never blocked (the kip till may hold pre-Nov Big figures).
 */
export function canSwitchOff(current: StockMode, bigs: number[]): boolean {
    return current !== 'two' || bigs.every((b) => round(b) <= 0)
}
