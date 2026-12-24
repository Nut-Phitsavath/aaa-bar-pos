import { NextResponse } from 'next/server'
import { requestIdOf } from '@/lib/once'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { getStockMode } from '@/lib/stock-mode-server'
import { checkDeduct, isStockReason } from '@/lib/stock-mode'

/**
 * Take stock out of the Big warehouse for a reason: personal use, broken,
 * an accident. Only roles with the inventory tick reach this (lib/access.ts).
 * Logged at cost so reports can show what personal use cost the bar.
 */
export async function POST(request: Request) {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if ((await getStockMode()) !== 'two') return NextResponse.json({ error: 'NOT_TWO_MODE' }, { status: 409 })

    const body = await request.json().catch(() => null)
    const ingredientId = body?.ingredientId
    const quantity = Number(body?.quantity)
    const reason = body?.reason
    const notes = typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null
    if (typeof ingredientId !== 'string') return NextResponse.json({ error: 'BAD_REQUEST' }, { status: 400 })
    if (!isStockReason(reason) || reason === 'COUNT_DIFFERENCE') {
        return NextResponse.json({ error: 'BAD_REASON' }, { status: 400 })
    }

    const requestId = requestIdOf(body)
    if (requestId && await prisma.stockTransaction.findUnique({ where: { id: requestId } })) {
        return NextResponse.json({ replayed: true })
    }

    try {
        const result = await prisma.$transaction(async (tx) => {
            const item = await tx.ingredient.findUnique({ where: { id: ingredientId } })
            if (!item) throw new Error('NOT_FOUND')
            const error = checkDeduct(quantity, item.mainStock)
            if (error) throw new Error(error)

            const ingredient = await tx.ingredient.update({
                where: { id: ingredientId },
                data: { mainStock: { decrement: quantity } },
            })
            const transaction = await tx.stockTransaction.create({
                data: {
                    id: requestId,
                    ingredientId,
                    type: 'DEDUCT',
                    quantity,
                    fromStore: 'MAIN',
                    reason,
                    notes,
                    // cost is per purchase unit; quantity is in base units.
                    cost: quantity * (item.cost / (item.purchaseMultiplier || 1)),
                    userId: user.id,
                },
            })
            return { ingredient, transaction }
        })
        return NextResponse.json(result)
    } catch (error: any) {
        const code = error?.message
        if (code === 'NOT_FOUND') return NextResponse.json({ error: code }, { status: 404 })
        if (code === 'BAD_QTY' || code === 'NOT_ENOUGH_BIG') return NextResponse.json({ error: code }, { status: 400 })
        console.error('[inventory/deduct] failed', error)
        return NextResponse.json({ error: 'DEDUCT_FAILED' }, { status: 500 })
    }
}
