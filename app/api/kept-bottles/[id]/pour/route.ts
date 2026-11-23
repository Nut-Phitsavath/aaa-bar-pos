import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { now as clockNow } from '@/lib/clock'

export const dynamic = 'force-dynamic'

const LEFT = [1, 0.75, 0.5, 0.25, 0]

/**
 * Pour from a kept bottle at a table.
 *
 * The drink lands as a ฿0 line in its own round on that table's bill, the way
 * the minimum-spend charge does: no menuId, so no stock moves (the bottle left
 * stock when its set was sold) and nothing enters the sales mix, but the
 * receipt and the bill history show what the table drank. Level 0 means the
 * bottle is finished and comes off the shelf.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        const user = await getSessionUser()
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { sessionId, level } = await request.json()
        if (!LEFT.includes(level)) return NextResponse.json({ error: 'INVALID_LEVEL' }, { status: 400 })

        const bottle = await prisma.keptBottle.findUnique({ where: { id } })
        if (!bottle || bottle.finishedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 })

        const session = await prisma.tableSession.findUnique({
            where: { id: String(sessionId) },
            select: { id: true, status: true, table: { select: { name: true } } },
        })
        if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })
        // A settled bill is what the customer was charged; nothing is added after.
        if (session.status === 'CLOSED') return NextResponse.json({ error: 'SESSION_ALREADY_CLOSED' }, { status: 409 })

        const openShift = await prisma.shift.findFirst({ where: { status: 'OPEN' } })

        await prisma.$transaction(async (tx) => {
            const at = clockNow()
            const todaysOrders = await tx.order.count({
                where: { createdAt: { gte: new Date(new Date(at).setHours(0, 0, 0, 0)) } },
            })
            const highest = await tx.order.aggregate({ where: { sessionId: session.id }, _max: { tableOrderNumber: true } })
            await tx.order.create({
                data: {
                    orderNumber: `No. ${String(todaysOrders + 1).padStart(2, '0')}`,
                    status: 'SENT',
                    total: 0,
                    subtotal: 0,
                    tax: 0,
                    discount: 0,
                    sessionId: session.id,
                    tableOrderNumber: (highest._max.tableOrderNumber ?? 0) + 1,
                    userId: user.id,
                    shiftId: openShift?.id ?? null,
                    items: { create: { name: bottle.name, note: bottle.tag, price: 0, quantity: 1, total: 0 } },
                },
            })
            await tx.keptBottle.update({
                where: { id },
                data: level === 0 ? { level: 0, finishedAt: at } : { level },
            })
        })

        return NextResponse.json({ poured: true, table: session.table.name, finished: level === 0 })
    } catch (error) {
        console.error('[kept-bottles] pour failed', error)
        return NextResponse.json({ error: 'Failed to pour' }, { status: 500 })
    }
}
