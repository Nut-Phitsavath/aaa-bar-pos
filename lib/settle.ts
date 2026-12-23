import { prisma } from './prisma'
import { sessionTotal, sessionBillTotal } from './sessions'
import { isFullySettled, isConfirmed } from './payments'
import { DEFAULT_RATE_LAK, usdRate } from './currency'
import { closeOutTable } from './close-out'
import { now as clockNow } from './clock'

/**
 * Server-side settlement. The one place a table bill becomes closed.
 *
 * Called after every payment lands and by the close endpoint, so a bill that
 * reaches zero balance settles itself whether the last leg was cash taken at
 * the table or a QR confirmed by a background poll. Idempotent: closing an
 * already-closed session is a no-op, not an error, because two devices can
 * both watch the same payment confirm.
 */
export async function closeSessionIfSettled(sessionId: string, opts: { markDirty?: boolean } = {}): Promise<{
    closed: boolean
    reason?: string
    total?: number
}> {
    const session = await prisma.tableSession.findUnique({
        where: { id: sessionId },
        include: {
            orders: { select: { id: true, status: true, total: true } },
            payments: true
        }
    })

    if (!session) return { closed: false, reason: 'SESSION_NOT_FOUND' }
    const total = sessionBillTotal(session)
    if (session.status === "CLOSED") return { closed: true, total }

    if (!isFullySettled(total, session.payments)) {
        return { closed: false, reason: 'BALANCE_OUTSTANDING', total }
    }

    // Stamp the rates this bill settles at; after this it never reads settings
    // again (req #18). VAT is stamped with them: an Order already stores its own
    // taxAmount, and without this a table bill reprints at whatever rate the
    // owner has since set.
    const rateRows = await prisma.setting.findMany({
        where: { key: { in: ['rate_lak', 'show_usd', 'rate_usd', 'taxRate', 'tax_rate'] } }
    })
    const valueOf = (key: string) => rateRows.find((r) => r.key === key)?.value
    const rateOf = (key: string, fallback: number) => {
        const parsed = Number(valueOf(key))
        return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
    }
    const fxRateLAK = rateOf('rate_lak', DEFAULT_RATE_LAK)
    const taxRate = 0 // VAT removed (Nov 2026); column kept for old bills

    const openShift = await prisma.shift.findFirst({ where: { status: 'OPEN' } })
    const closedAt = clockNow()

    // With split tender there is no single payment method. Orders record the
    // one that settled them when there was only one, and SPLIT otherwise - the
    // real per-method breakdown for the Z-report comes off the Payment rows.
    const methods = Array.from(
        new Set(session.payments.filter(isConfirmed).map((p) => p.method))
    )
    const orderMethod = methods.length === 1 ? methods[0] : methods.length === 0 ? 'CASH' : 'SPLIT'

    await prisma.$transaction(async (tx) => {
        // Book the revenue. Stock moved when each round was sent, so nothing
        // here touches inventory. The cash drawer was incremented as each cash
        // payment was taken, so nothing here touches the drawer either.
        await tx.order.updateMany({
            where: { sessionId, status: 'SENT' },
            data: {
                status: 'COMPLETED',
                paymentMethod: orderMethod,
                shiftId: openShift?.id ?? null,
                updatedAt: closedAt
            }
        })

        const closedSession = await tx.tableSession.update({
            where: { id: sessionId },
            data: { status: 'CLOSED', closedAt, fxRateLAK, billRateUSD: usdRate(valueOf('show_usd'), valueOf('rate_usd')), taxRate }
        })

        // Retire an unused printed QR and leave the table to be cleared.
        await closeOutTable(tx, sessionId, closedSession.tableId, opts.markDirty ?? true)
    })

    return { closed: true, total }
}
