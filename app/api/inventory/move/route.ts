import { NextResponse } from 'next/server'
import { requestIdOf } from '@/lib/once'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { getStockMode } from '@/lib/stock-mode-server'
import { checkMove, type MoveDirection } from '@/lib/stock-mode'

/**
 * Move stock between the Big warehouse (mainStock) and the Small one
 * (subStock), on a two-warehouse till. Quantities arrive in BASE units.
 *
 * Big never goes below zero. Small may (sales take it there), but a move back
 * cannot return what Small does not hold. Checked against the row read inside
 * the transaction, so two managers moving at once cannot both spend Big.
 */
export async function POST(request: Request) {
    const user = await getSessionUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if ((await getStockMode()) !== 'two') return NextResponse.json({ error: 'NOT_TWO_MODE' }, { status: 409 })

    const body = await request.json().catch(() => null)
    const ingredientId = body?.ingredientId
    const quantity = Number(body?.quantity)
    const direction = body?.direction as MoveDirection
    if (typeof ingredientId !== 'string' || (direction !== 'TO_SMALL' && direction !== 'TO_BIG')) {
        return NextResponse.json({ error: 'BAD_REQUEST' }, { status: 400 })
    }

    const requestId = requestIdOf(body)
    if (requestId && await prisma.stockTransaction.findUnique({ where: { id: requestId } })) {
        return NextResponse.json({ replayed: true })
    }

    try {
        const result = await prisma.$transaction(async (tx) => {
            const item = await tx.ingredient.findUnique({ where: { id: ingredientId } })
            if (!item) throw new Error('NOT_FOUND')
            const error = checkMove(direction, quantity, item.mainStock, item.subStock)
            if (error) throw new Error(error)

            const sign = direction === 'TO_SMALL' ? 1 : -1
            const ingredient = await tx.ingredient.update({
                where: { id: ingredientId },
                data: { mainStock: { decrement: sign * quantity }, subStock: { increment: sign * quantity } },
            })
            const transaction = await tx.stockTransaction.create({
                data: {
                    id: requestId,
                    ingredientId,
                    type: 'MOVE',
                    quantity,
                    fromStore: direction === 'TO_SMALL' ? 'MAIN' : 'SUB',
                    toStore: direction === 'TO_SMALL' ? 'SUB' : 'MAIN',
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
        if (['BAD_QTY', 'NOT_ENOUGH_BIG', 'NOT_ENOUGH_SMALL'].includes(code)) {
            return NextResponse.json({ error: code }, { status: 400 })
        }
        console.error('[inventory/move] failed', error)
        return NextResponse.json({ error: 'MOVE_FAILED' }, { status: 500 })
    }
}
