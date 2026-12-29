import { NextResponse } from 'next/server'
import { requestIdOf } from '@/lib/once'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { outstandingForCustomer } from '@/lib/customer-tabs'
import { allocateOldestFirst } from '@/lib/tabs'
import { requireOpenShift } from '@/lib/shift-guard'
import { oneAtATime } from '@/lib/one-at-a-time'

export const dynamic = 'force-dynamic'

/**
 * Take a payment against a customer's tab (requirement #19).
 *
 * Against the CUSTOMER, not a bill. Cash arrives as a lump - "here's ten
 * thousand toward it" - not as a decision about which night to clear, so the
 * amount is spread across their open bills oldest first. Settling bill by bill
 * made staff do that arithmetic at the counter with the customer waiting.
 *
 * Only cash for now. A QR has to be minted for one exact amount against one
 * payment row, and a tab payment spanning four bills is four rows; that is
 * worth doing, but it is a different shape and not what is being asked for.
 */
async function post(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        const body = await request.json()
        const { amount } = body

        const user = await getSessionUser()
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const requested = Math.round(Number(amount) || 0)
        if (requested <= 0) {
            return NextResponse.json({ error: 'AMOUNT_REQUIRED' }, { status: 400 })
        }

        const customer = await prisma.customer.findUnique({ where: { id } })
        if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 })

        // Sent again after a lost answer: each bill's share carries the till's id.
        const requestId = requestIdOf(body)
        if (requestId) {
            const earlier = await prisma.payment.findMany({
                where: { id: { startsWith: `${requestId}_` }, session: { customerId: id } },
            })
            if (earlier.length) {
                return NextResponse.json({
                    applied: earlier.reduce((sum, p) => sum + p.amount, 0),
                    outstanding: (await outstandingForCustomer(id)).total,
                    customer: customer.name,
                    replayed: true,
                })
            }
        }

        // Money taken outside a shift lands in no drawer count.
        const openShift = await prisma.shift.findFirst({ where: { status: 'OPEN' } })
        const shiftCheck = requireOpenShift(openShift)
        if (!shiftCheck.ok) {
            return NextResponse.json({ error: shiftCheck.reason }, { status: 409 })
        }

        const { total, bills } = await outstandingForCustomer(id)
        if (total <= 0) {
            return NextResponse.json({ error: 'NOTHING_OUTSTANDING' }, { status: 409 })
        }

        const plan = allocateOldestFirst(requested, bills)

        await prisma.$transaction(async (tx) => {
            for (const [i, part] of plan.parts.entries()) {
                await tx.payment.create({
                    data: {
                        id: requestId ? `${requestId}_${i}` : undefined,
                        session: { connect: { id: part.sessionId } },
                        method: 'CASH',
                        amount: part.amount,
                        paymentStatus: 'PAID',
                        user: { connect: { id: user.id } },
                        // Same as a tender at the table: the refund screen reads
                        // this to tell tonight's money from an earlier night's.
                        ...(openShift ? { shift: { connect: { id: openShift.id } } } : {}),
                    },
                })
            }

            // The drawer takes what was applied, not what was handed over: the
            // excess goes back across the counter as change.
            if (openShift && plan.applied > 0) {
                await tx.shift.update({
                    where: { id: openShift.id },
                    data: { cashPayments: { increment: plan.applied } },
                })
            }
        })

        const after = await outstandingForCustomer(id)

        return NextResponse.json({
            applied: plan.applied,
            change: plan.unapplied,
            billsCleared: plan.parts.filter((p) => {
                const bill = bills.find((b) => b.id === p.sessionId)
                return bill && p.amount >= bill.balance
            }).length,
            outstanding: after.total,
            customer: customer.name,
        })
    } catch (error) {
        console.error('[settle tab] POST failed', error)
        return NextResponse.json({ error: 'Failed to take payment' }, { status: 500 })
    }
}

export const POST = oneAtATime(post)
