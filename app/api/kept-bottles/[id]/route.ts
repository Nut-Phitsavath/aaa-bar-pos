import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { KEEP_DAYS } from '@/lib/kept-bottles'
import { now as clockNow } from '@/lib/clock'

export const dynamic = 'force-dynamic'

/** Take a bottle off the shelf ("finish") or keep it 30 more days ("extend"). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
    try {
        const { id } = await params
        const user = await getSessionUser()
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { action } = await request.json()
        const bottle = await prisma.keptBottle.findUnique({ where: { id } })
        if (!bottle || bottle.finishedAt) return NextResponse.json({ error: 'Not found' }, { status: 404 })

        const at = clockNow()
        if (action === 'finish') {
            return NextResponse.json(await prisma.keptBottle.update({ where: { id }, data: { finishedAt: at } }))
        }
        if (action === 'extend') {
            const expiresAt = new Date(at.getTime() + KEEP_DAYS * 86400000)
            return NextResponse.json(await prisma.keptBottle.update({ where: { id }, data: { expiresAt } }))
        }
        return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400 })
    } catch (error) {
        console.error('[kept-bottles] PUT failed', error)
        return NextResponse.json({ error: 'Failed to update kept bottle' }, { status: 500 })
    }
}
