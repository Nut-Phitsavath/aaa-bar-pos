import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { now as clockNow } from '@/lib/clock'

export const dynamic = 'force-dynamic'

const SELECT = { id: true, startTime: true, endTime: true, status: true, responsiblePerson: true } as const

/**
 * GET /api/shifts/range?startDate=&endDate=
 * The shifts that began in the period, oldest first, and the one to show by
 * default: the open shift, or the last one closed.
 */
export async function GET(request: Request) {
    const { searchParams } = new URL(request.url)
    const start = new Date(searchParams.get('startDate') ?? '')
    const end = new Date(searchParams.get('endDate') ?? '')
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
    }
    try {
        const [rows, open, latest] = await Promise.all([
            prisma.shift.findMany({ where: { startTime: { gte: start, lte: end } }, orderBy: { startTime: 'asc' }, select: SELECT }),
            prisma.shift.findFirst({ where: { status: 'OPEN' }, orderBy: { startTime: 'desc' }, select: SELECT }),
            prisma.shift.findFirst({ orderBy: { startTime: 'desc' }, select: SELECT }),
        ])
        const last = rows[rows.length - 1]
        const next = last && await prisma.shift.findFirst({
            where: { startTime: { gt: last.startTime } }, orderBy: { startTime: 'asc' }, select: SELECT,
        })
        const now = clockNow()
        const shape = (s: NonNullable<typeof latest>, following?: { startTime: Date } | null) => ({
            ...s,
            until: s.endTime ?? now,
            // A stock count is often sent just after closing; it belongs to the shift that just ended.
            countsUntil: following ? new Date(following.startTime.getTime() - 1) : now,
        })
        const current = open ?? latest
        return NextResponse.json({
            shifts: rows.map((s, i) => shape(s, rows[i + 1] ?? next)),
            current: current ? shape(current) : null,
        })
    } catch (error) {
        console.error('Shift range error:', error)
        return NextResponse.json({ error: 'Error fetching shifts' }, { status: 500 })
    }
}
