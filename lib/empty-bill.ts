/**
 * A table opened and left with nothing on it.
 *
 * Staff tap a table (or the counter), look at the menu, and walk back to the
 * floor without ringing anything up - or every round they sent was voided.
 * That bill has nothing live on it, no money and no unsent lines in the cart,
 * so nobody is really sitting there. Leaving the order screen closes it
 * (app/pos/page.tsx), so the floor shows the table free.
 *
 * The server checks again (POST .../close with ifEmpty, lib/sessions
 * isEmptyBill), so a round another device sent a moment ago keeps the bill
 * open whatever this screen last saw.
 */

/** Fired on window when a bill was closed from outside the floor screen. */
export const TABLES_CHANGED_EVENT = 'tables:changed'

/**
 * Bills this till is closing as empty right now. The floor draws them free at
 * once instead of showing the table occupied until the close comes back.
 * Cleared when the close answers, and TABLES_CHANGED_EVENT re-reads the floor.
 */
export const freeingBills = new Set<string>()

type BillLike = { status: string; orders: { status: string }[]; total: number; balance: number }

/** `unsentCart` is the raw localStorage value of this bill's cart (lib/cart-storage). */
export function isLeftEmpty(bill: BillLike, unsentCart: string | null): boolean {
    if (bill.status !== 'OPEN') return false
    // Voided rounds do not count: a table whose every round was cancelled is
    // as empty as one that never ordered. A held round is still an order.
    if (bill.orders.some((o) => o.status !== 'CANCELLED')) return false
    if (bill.total !== 0 || bill.balance !== 0) return false
    if (!unsentCart) return true
    try {
        const lines = JSON.parse(unsentCart)
        return !Array.isArray(lines) || lines.length === 0
    } catch {
        return true
    }
}
