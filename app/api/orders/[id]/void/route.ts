import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { decrementStock } from '@/lib/stock'
import { reverseSwap } from '@/lib/swap-charge'
import { isVoidReason, canVoid, totalsFrom, allVoided, voidNeedsManager } from '@/lib/voids'
import { verifyManager } from '@/lib/manager-auth'
// Striking a line can take a bill back under a deal's minimum.
import { refreshSessionPromo } from '@/lib/session-promo'
import { now as clockNow } from '@/lib/clock'
import { isEmptyBill } from '@/lib/sessions'
import { closeSessionIfSettled } from '@/lib/settle'
import { oneAtATime } from '@/lib/one-at-a-time'

export const dynamic = 'force-dynamic'

/**
 * Void a whole round, or single lines out of one (req #5).
 *
 * Pass `itemIds` to strike specific lines; omit it to strike the round. Both
 * write the same thing - a stamp on each line saying who, when and why - so
 * the void report has one source rather than an order flag and a line flag
 * that can tell different stories about the same night.
 *
 * The requirement's headline case is two staff keying the same table, so the
 * common path is voiding a whole duplicate round; single lines exist because
 * one of five beers coming back is the other half of the same job.
 *
 * A manager's PIN is asked for too, unless the shop switched that off in
 * Settings (lib/voids voidNeedsManager). Either way every void carries the name
 * of who struck it, which is what makes the report worth reading.
 */
async function post(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        const { itemIds, reason, note, managerUsername, managerPin } = await request.json()

        const user = await getSessionUser()
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        // Checked before anything is written: a void with no reason is exactly
        // the audit hole this feature exists to close.
        if (!isVoidReason(reason)) {
            return NextResponse.json({ error: 'VOID_REASON_REQUIRED' }, { status: 400 })
        }

        const setting = await prisma.setting.findUnique({ where: { key: 'void_needs_manager' } })
        if (voidNeedsManager(setting?.value)) {
            const approval = await verifyManager(managerUsername, managerPin)
            if (!approval.ok) {
                return NextResponse.json(
                    { error: approval.reason, retryInMs: approval.retryInMs },
                    { status: approval.reason === 'TOO_MANY_ATTEMPTS' ? 429 : 403 }
                )
            }
        }

        const order = await prisma.order.findUnique({
            where: { id },
            include: { items: true },
        })
        if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

        const openShift = await prisma.shift.findFirst({ where: { status: 'OPEN' } })
        const check = canVoid(order, openShift?.id ?? null)
        if (!check.ok) {
            return NextResponse.json({ error: check.reason }, { status: 409 })
        }

        // Only lines that are still standing. Re-voiding a struck line would
        // return its stock a second time and invent inventory.
        const targets = order.items.filter(
            (i) => !i.voidedAt && (!Array.isArray(itemIds) || itemIds.includes(i.id))
        )
        if (targets.length === 0) {
            return NextResponse.json({ error: 'NOTHING_TO_VOID' }, { status: 409 })
        }

        const voidedAt = clockNow()

        const updated = await prisma.$transaction(async (tx) => {
            await tx.orderItem.updateMany({
                where: { id: { in: targets.map((i) => i.id) } },
                data: {
                    voidedAt,
                    voidedById: user.id,
                    voidReason: reason,
                    voidNote: typeof note === 'string' && note.trim() ? note.trim() : null,
                },
            })

            // Stock goes back for what was struck, and only for what was struck.
            // A negative decrement is the same path a sale takes, so the value
            // lands rounded rather than as accumulated float noise.
            for (const item of targets) {
                // Delete this line and voiding one line credits stock the bar
                // never sold: an undefined menuId filters nothing, so findMany
                // returns every recipe. Not defensive - load-bearing.
                if (!item.menuId) continue

                const recipes = await tx.recipe.findMany({
                    where: { menuId: item.menuId },
                })
                for (const recipe of recipes) {
                    await decrementStock(tx, recipe.ingredientId, -(recipe.quantity * item.quantity), {
                        type: 'SALE_VOID', userId: user.id, notes: `void order ${id}`,
                        reason: item.menuId,
                    })
                }
            }

            // A struck package takes its exchanges down with it. Reversing only
            // the recipe would put back Heinekens a swap had already returned
            // and leave the Beer Lao that replaced them off the shelf - the
            // count ends the night wrong in two directions at once - and would
            // leave the customer charged for the difference on a round that no
            // longer exists.
            const swaps = await tx.packageSwap.findMany({
                where: { orderItemId: { in: targets.map((i) => i.id) }, reversedAt: null },
                include: { lines: true },
            })
            for (const swap of swaps) {
                await reverseSwap(tx, swap, user.id, decrementStock)
            }

            // What the round is worth now that those lines have stopped
            // counting. Re-read rather than patched in memory: striking a
            // package also strikes the exchange charges underneath it, and
            // those are rows this handler never targeted - computing from the
            // list it started with would leave the customer paying them.
            const after = await tx.orderItem.findMany({ where: { orderId: id } })
            const totals = totalsFrom(after)

            const round = await tx.order.update({
                where: { id },
                data: {
                    subtotal: totals.subtotal,
                    total: totals.total,
                    // A round with nothing left standing is a cancelled round.
                    // Flipping the status keeps every existing query that filters
                    // on it - the bill, the Z-report, the ticket - correct without
                    // any of them having to learn about line-level voids.
                    ...(allVoided(after)
                        ? { status: 'CANCELLED', cancellationReason: reason }
                        : {}),
                },
                include: { items: true },
            })

            // Striking a line can drop the bill back under a deal's minimum.
            // Without this the discount would survive the drinks that earned it.
            if (order.sessionId) await refreshSessionPromo(tx as any, order.sessionId)

            return round
        })

        // Voiding the last live round left a bill at 0 that kept the table
        // "occupied" with nothing to settle and no way to free it.
        let tableFreed = false
        if (order.sessionId && updated.status === 'CANCELLED') {
            const session = await prisma.tableSession.findUnique({
                where: { id: order.sessionId },
                include: { orders: { select: { status: true, total: true } }, payments: true },
            })
            if (session && session.status !== 'CLOSED' && isEmptyBill(session.orders, session.payments)) {
                tableFreed = (await closeSessionIfSettled(session.id)).closed
            }
        }

        return NextResponse.json({
            order: updated,
            voidedCount: targets.length,
            roundCancelled: updated.status === 'CANCELLED',
            tableFreed,
        })
    } catch (error) {
        console.error('[orders void] POST failed', error)
        return NextResponse.json({ error: 'Failed to void' }, { status: 500 })
    }
}

export const POST = oneAtATime(post)
