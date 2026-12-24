import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { holdsWholeBottle, nextTag, KEEP_DAYS } from '@/lib/kept-bottles'
import { now as clockNow } from '@/lib/clock'
import { componentIndex } from '@/lib/packages'
import { sellableMenus } from '@/lib/packages-db'
import { oneAtATime } from '@/lib/one-at-a-time'

export const dynamic = 'force-dynamic'

const LEVELS = [1, 0.75, 0.5, 0.25]

/** What is on the kept-bottles shelf: everything not finished yet. */
export async function GET() {
    try {
        const bottles = await prisma.keptBottle.findMany({
            where: { finishedAt: null },
            include: { customer: { select: { id: true, name: true, phone: true } } },
            orderBy: { keptAt: 'asc' },
        })
        return NextResponse.json(bottles)
    } catch (error) {
        console.error('[kept-bottles] GET failed', error)
        return NextResponse.json({ error: 'Failed to load kept bottles' }, { status: 500 })
    }
}

/**
 * Keep the rest of a set's bottle for a customer (D5).
 *
 * No stock moves: the bottle left stock when the set was sold. Refused for a
 * line that holds no whole bottle, was voided, or is already on the shelf, so
 * one bottle can never be kept twice.
 */
async function post(request: Request) {
    try {
        const user = await getSessionUser()
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { orderItemId, customerId, level } = await request.json()
        if (!LEVELS.includes(level)) return NextResponse.json({ error: 'INVALID_LEVEL' }, { status: 400 })

        const item = await prisma.orderItem.findUnique({
            where: { id: String(orderItemId) },
            include: {
                keptBottle: { select: { id: true } },
                menu: {
                    select: {
                        localName: true,
                        recipes: {
                            select: {
                                ingredientId: true, quantity: true,
                                ingredient: { select: { measureType: true, purchaseUnit: true, purchaseMultiplier: true, unit: true } },
                            },
                        },
                    },
                },
            },
        })
        if (!item || item.voidedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 })
        if (item.keptBottle) return NextResponse.json({ error: 'ALREADY_KEPT' }, { status: 409 })
        if (!holdsWholeBottle(item.menu?.recipes ?? [], componentIndex(await sellableMenus()))) return NextResponse.json({ error: 'NOT_A_BOTTLE' }, { status: 409 })

        const customer = await prisma.customer.findUnique({ where: { id: String(customerId) } })
        if (!customer) return NextResponse.json({ error: 'CUSTOMER_REQUIRED' }, { status: 400 })

        const kept = await prisma.$transaction(async (tx) => {
            const tags = await tx.keptBottle.findMany({ select: { tag: true } })
            const at = clockNow()
            return tx.keptBottle.create({
                data: {
                    tag: nextTag(tags.map((t) => t.tag)),
                    name: item.menu?.localName || item.name,
                    orderItemId: item.id,
                    customerId: customer.id,
                    level,
                    keptAt: at,
                    expiresAt: new Date(at.getTime() + KEEP_DAYS * 86400000),
                    keptById: user.id,
                },
            })
        })
        return NextResponse.json(kept)
    } catch (error) {
        console.error('[kept-bottles] POST failed', error)
        return NextResponse.json({ error: 'Failed to keep bottle' }, { status: 500 })
    }
}

export const POST = oneAtATime(post)
