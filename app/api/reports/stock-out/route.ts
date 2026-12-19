import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { now as clockNow } from '@/lib/clock'
import { stockOutRows } from '@/lib/stock-out'

export const dynamic = 'force-dynamic'

/**
 * Stock out on a two-warehouse till: per item, moved to Small, sold, deducted
 * per reason (personal use at cost) and corrected at a count, for a date
 * range. Dates as the variance route takes them.
 */
export async function GET(request: Request) {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    try {
        const { searchParams } = new URL(request.url)
        const today = clockNow().toISOString().split('T')[0]
        const start = new Date(searchParams.get('startDate') ?? `${today}T00:00:00.000Z`)
        const end = new Date(searchParams.get('endDate') ?? `${today}T23:59:59.999Z`)
        if (isNaN(start.getTime()) || isNaN(end.getTime())) {
            return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
        }

        const [txs, items] = await Promise.all([
            prisma.stockTransaction.findMany({
                where: { createdAt: { gte: start, lte: end } },
                select: { ingredientId: true, type: true, quantity: true, fromStore: true, toStore: true, reason: true, cost: true },
            }),
            prisma.ingredient.findMany({
                select: { id: true, name: true, measureType: true, purchaseUnit: true, purchaseMultiplier: true },
                orderBy: { name: 'asc' },
            }),
        ])

        const byItem = stockOutRows(txs)
        const rows = items.filter((i) => byItem[i.id]).map((i) => ({ ...i, ...byItem[i.id] }))
        return NextResponse.json({ rows })
    } catch (error) {
        console.error('[stock-out] GET failed', error)
        return NextResponse.json({ error: 'Failed to load stock out' }, { status: 500 })
    }
}
