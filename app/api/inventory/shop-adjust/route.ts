import { NextResponse } from 'next/server'
import { requestIdOf } from '@/lib/once'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { getStockMode } from '@/lib/stock-mode-server'
import { isAdjustReason } from '@/lib/stock-mode'
import { oneAtATime } from '@/lib/one-at-a-time'

async function post(request: Request) {
    try {
        const body = await request.json()
        const { ingredientId, actualStock, reason, notes } = body

        if (!ingredientId || actualStock === undefined || actualStock === null) {
            return NextResponse.json({ error: 'Invalid ingredient ID or actual stock' }, { status: 400 })
        }

        if (!reason) {
            return NextResponse.json({ error: 'Reason is required for adjustment' }, { status: 400 })
        }

        // Sent again after a lost answer: setting the figure again would undo
        // whatever has sold or arrived since.
        const requestId = requestIdOf(body)
        if (requestId && await prisma.stockTransaction.findUnique({ where: { id: requestId } })) {
            return NextResponse.json({ replayed: true })
        }

        // A two-warehouse till corrects Big or Small, with a reason from the fixed list.
        const mode = await getStockMode()
        const store = body.store ?? 'SUB'
        if (store !== 'SUB' && !(store === 'MAIN' && mode === 'two')) {
            return NextResponse.json({ error: 'BAD_STORE' }, { status: 400 })
        }
        if (mode === 'two' && !isAdjustReason(reason)) {
            return NextResponse.json({ error: 'BAD_REASON' }, { status: 400 })
        }
        // Big never goes below zero (Small may, from sales), and a negative Big would hide stock from the switch-off check.
        if (store === 'MAIN' && !(Number(actualStock) >= 0)) {
            return NextResponse.json({ error: 'BAD_QTY' }, { status: 400 })
        }
        const field = store === 'MAIN' ? 'mainStock' : 'subStock'

        // Get current user
        // The signed-in user as the database sees them (lib/auth), not a cookie's say-so.
        const userId = (await getSessionUser())?.id ?? null

        // Get current ingredient
        const ingredient = await prisma.ingredient.findUnique({
            where: { id: ingredientId }
        })

        if (!ingredient) {
            return NextResponse.json({ error: 'Ingredient not found' }, { status: 404 })
        }

        const discrepancy = actualStock - ingredient[field]

        // Update ingredient stock and create transaction
        const [updatedIngredient, transaction] = await prisma.$transaction([
            prisma.ingredient.update({
                where: { id: ingredientId },
                data: {
                    [field]: actualStock
                }
            }),
            prisma.stockTransaction.create({
                data: {
                    id: requestId,
                    ingredientId,
                    type: 'SHOP_ADJUST',
                    quantity: Math.abs(discrepancy),
                    fromStore: discrepancy < 0 ? store : null,
                    toStore: discrepancy > 0 ? store : null,
                    reason,
                    notes: notes ? `${notes} | Discrepancy: ${discrepancy > 0 ? '+' : ''}${discrepancy.toFixed(2)} ${ingredient.unit}` : `Discrepancy: ${discrepancy > 0 ? '+' : ''}${discrepancy.toFixed(2)} ${ingredient.unit}`,
                    userId: userId
                }
            })
        ])

        return NextResponse.json({
            ingredient: updatedIngredient,
            transaction,
            discrepancy
        }, { status: 200 })
    } catch (error) {
        console.error('Shop adjust error:', error)
        return NextResponse.json({ error: 'Failed to adjust shop stock' }, { status: 500 })
    }
}

export const POST = oneAtATime(post)
