import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin, requireStaffManager } from '@/lib/auth'
import { parsePages } from '@/lib/access'
import { readRoleBody } from '@/lib/role-target'
import { clearAccessCache } from '@/lib/access-user'

export const dynamic = 'force-dynamic'

/**
 * The roles the owner makes (lib/access). Listing is for whoever runs the staff
 * screen, because the role picker needs it; changing a role is the owner's
 * alone, or a staff manager could tick themselves into everything.
 */
export async function GET() {
    const gate = await requireStaffManager()
    if (gate instanceof Response) return gate
    const rows = await prisma.accessRole.findMany({
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        include: { _count: { select: { users: true } } },
    })
    return NextResponse.json({
        roles: rows.map((r) => ({
            id: r.id, name: r.name, pages: parsePages(r.pages),
            canApprove: r.canApprove, canManageStaff: r.canManageStaff, isDefault: r.isDefault,
            userCount: r._count.users,
        })),
    })
}

const isUniqueClash = (e: unknown) => (e as { code?: string })?.code === 'P2002'

export async function POST(request: Request) {
    const gate = await requireAdmin()
    if (gate instanceof Response) return gate
    const data = readRoleBody(await request.json().catch(() => null))
    if (data instanceof Response) return data
    try {
        const role = await prisma.accessRole.create({ data })
        clearAccessCache()
        return NextResponse.json(role)
    } catch (e) {
        if (isUniqueClash(e)) return NextResponse.json({ error: 'NAME_TAKEN' }, { status: 409 })
        throw e
    }
}
