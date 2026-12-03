export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { methodTakings } from '@/lib/reporting'

export async function GET() {
    try {
        const activeShift = await prisma.shift.findFirst({
            where: { status: 'OPEN' },
            select: {
                id: true,
                startCash: true,
                cashPayments: true,
                startTime: true
            }
        })

        if (!activeShift) {
            return NextResponse.json({ activeShift: null })
        }

        // Calculate other payment methods since shift started (Total = Completed - Cancelled)
        const completions = await prisma.order.groupBy({
            by: ['paymentMethod'],
            where: {
                createdAt: { gte: activeShift.startTime },
                status: 'COMPLETED',
                isReportable: true,
                // Table bills record their money as Payment rows (below); only
                // the old sessionless walk-in orders carry it on the order.
                sessionId: null
            },
            _sum: { total: true },
            _count: { id: true }
        })

        const cancellations = await prisma.order.groupBy({
            by: ['paymentMethod'],
            where: {
                createdAt: { gte: activeShift.startTime },
                status: 'CANCELLED',
                isReportable: true,
                sessionId: null
            },
            _sum: { total: true },
            _count: { id: true }
        })

        // Before this, OnePay and transfer read 0 at close for every table
        // bill. Same rules as the reports' payment split.
        const now = new Date()
        const payments = await prisma.payment.findMany({
            where: { OR: [{ createdAt: { gte: activeShift.startTime } }, { voidedAt: { gte: activeShift.startTime } }] },
            select: { method: true, amount: true, paymentStatus: true, createdAt: true, voidedAt: true }
        })
        const takings = methodTakings(payments, activeShift.startTime, now)

        const getNetValue = (method: string) => {
            const comp = completions.find(p => p.paymentMethod === method)?._sum.total || 0
            const canc = cancellations.find(p => p.paymentMethod === method)?._sum.total || 0
            return comp - canc + (takings.find(r => r.method === method)?.amount || 0)
        }

        const getNetCount = (method: string) => {
            const comp = completions.find(p => p.paymentMethod === method)?._count.id || 0
            const canc = cancellations.find(p => p.paymentMethod === method)?._count.id || 0
            return comp - canc + (takings.find(r => r.method === method)?.count || 0)
        }

        return NextResponse.json({
            activeShift: {
                ...activeShift,
                onePayPayments: getNetValue('ONEPAY'),
                onePayCount: getNetCount('ONEPAY'),
                transferPayments: getNetValue('TRANSFER'),
                transferCount: getNetCount('TRANSFER')
            }
        })
    } catch (error) {
        console.error('Shift Status API error:', error)
        return NextResponse.json({ error: "Error checking shift status" }, { status: 500 })
    }
}
