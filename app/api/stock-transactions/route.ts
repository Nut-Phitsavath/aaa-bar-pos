import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url)
        const ingredientId = searchParams.get('ingredientId')
        // The ingredient form only needs to know whether ANY row exists, and
        // pulling seventy of them to answer a boolean is waste on a till.
        const limit = Number(searchParams.get('limit'))

        const where: any = {}
        if (ingredientId) where.ingredientId = ingredientId

        const transactions = await prisma.stockTransaction.findMany({
            where,
            include: {
                ingredient: { select: { name: true, unit: true } },
                user: { select: { name: true } }
            },
            orderBy: { createdAt: 'desc' },
            ...(Number.isFinite(limit) && limit > 0 ? { take: limit } : {})
        })

        return NextResponse.json(transactions)
    } catch (error) {
        return NextResponse.json({ error: 'Failed' }, { status: 500 })
    }
}
