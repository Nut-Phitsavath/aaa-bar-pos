import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireStaffManager } from "@/lib/auth"

export const dynamic = 'force-dynamic'

/**
 * Save the order of the PIN screen's staff list.
 *
 * Managers and the Owner only, like the rest of the staff screen. The whole
 * list arrives at once, as /api/menu/order does, so the database holds exactly
 * the order on the screen.
 */
export async function PUT(request: Request) {
    const gate = await requireStaffManager()
    if (gate instanceof Response) return gate

    try {
        const { ids } = await request.json()
        if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== 'string')) {
            return NextResponse.json({ error: 'INVALID_ORDER' }, { status: 400 })
        }
        if (new Set(ids).size !== ids.length) {
            return NextResponse.json({ error: 'DUPLICATE_ID' }, { status: 400 })
        }

        await prisma.$transaction(
            ids.map((id: string, index: number) =>
                prisma.user.update({ where: { id }, data: { displayOrder: index } }),
            ),
        )

        return NextResponse.json({ saved: ids.length })
    } catch (error) {
        console.error('[staff order] PUT failed', error)
        return NextResponse.json({ error: 'Failed to save order' }, { status: 500 })
    }
}
