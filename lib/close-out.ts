import type { Prisma } from '@prisma/client'

/**
 * What every way of closing a bill does to the table, in one place.
 *
 * Paying and "pay later" both close a bill, but only paying used to mark the
 * table for clearing - a tab sent to a customer left its glasses on a table
 * the floor plan called free. Both now come through here.
 */
export async function closeOutTable(
    tx: Prisma.TransactionClient,
    sessionId: string,
    tableId: string,
    // False for a bill that never had a round (opened by mistake): nothing
    // was served, so there is nothing to clear.
    markDirty = true,
) {
    // A QR printed on the bill that nobody used would sit on a closed bill
    // looking unresolved. It never counted towards the balance, so retiring it
    // changes no money - only the reading.
    await tx.payment.updateMany({
        where: { sessionId, method: 'ONEPAY', paymentStatus: 'PENDING' },
        data: { paymentStatus: 'CANCELLED' },
    })

    // The party has left; the glasses have not. Only when the last bill goes:
    // a split table with one half still drinking is not ready to be cleared.
    const stillOpen = await tx.tableSession.count({
        where: { tableId, status: { not: 'CLOSED' } },
    })
    if (stillOpen === 0 && markDirty) {
        await tx.table.update({ where: { id: tableId }, data: { needsClearing: true } })
    }
}
