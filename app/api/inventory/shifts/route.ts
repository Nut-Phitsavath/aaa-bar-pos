import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getStockMode } from '@/lib/stock-mode-server'
import { shiftStock, type ShiftStockTx } from '@/lib/shift-stock'

export const dynamic = 'force-dynamic'

/**
 * GET /api/inventory/shifts?startDate=&endDate=&ingredientId=
 * Start, transfer, sold, left and each move for each item in each shift that began in the period.
 */
export async function GET(request: Request) {
    const { searchParams } = new URL(request.url)
    const start = new Date(searchParams.get('startDate') ?? '')
    const end = new Date(searchParams.get('endDate') ?? '')
    const ingredientId = searchParams.get('ingredientId')
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
    }
    try {
        const shifts = await prisma.shift.findMany({
            where: { startTime: { gte: start, lte: end } },
            orderBy: { startTime: 'asc' },
            select: { id: true, startTime: true, endTime: true, status: true, responsiblePerson: true },
        })
        if (!shifts.length) return NextResponse.json({ shifts, items: {} })

        // The last time the bar closed before these shifts, whatever the clock did in between.
        const { _max: before } = await prisma.shift.aggregate({
            where: { startTime: { lt: shifts[0].startTime }, endTime: { lte: shifts[0].startTime } },
            _max: { startTime: true, endTime: true },
        })
        const since = before.endTime && before.startTime ? new Date(Math.max(+before.startTime, +before.endTime)) : undefined
        const two = (await getStockMode()) === 'two'
        // Together, so a sale between the two reads cannot be in one and not the other.
        const [items, txs] = await prisma.$transaction([
            prisma.ingredient.findMany({
                where: ingredientId ? { id: ingredientId } : {},
                select: { id: true, mainStock: true, subStock: true },
            }),
            prisma.stockTransaction.findMany({
                where: { createdAt: { gt: since }, ...(ingredientId ? { ingredientId } : {}) },
                select: { ingredientId: true, type: true, quantity: true, fromStore: true, toStore: true, createdAt: true },
            }),
        ])
        const byItem = new Map<string, ShiftStockTx[]>()
        for (const t of txs) {
            const list = byItem.get(t.ingredientId)
            if (list) list.push(t)
            else byItem.set(t.ingredientId, [t])
        }
        return NextResponse.json({
            shifts,
            items: Object.fromEntries(items.map((i) => [i.id, shiftStock(i, byItem.get(i.id) ?? [], shifts, two)])),
        })
    } catch (error) {
        console.error('Shift stock error:', error)
        return NextResponse.json({ error: 'Failed to read shift stock' }, { status: 500 })
    }
}
