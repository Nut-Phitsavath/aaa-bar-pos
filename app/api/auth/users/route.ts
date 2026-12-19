import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { TILL_ROLES } from '@/lib/roles'

/**
 * Who can sign in, for the PIN screen - the one staff list served before
 * anyone has signed in (see isPublicApi). It gives out what the screen shows
 * and the username it signs in with, and not the user ids: those are what a
 * session names, and handing them to anyone who asked is how a forged cookie
 * would have found the owner's.
 */
export async function GET() {
    try {
        const users = await prisma.user.findMany({
            // Waiters are named on rounds, never signed in: not on the PIN screen.
            where: { isActive: true, role: { in: [...TILL_ROLES] } },
            // Role sorts ADMIN, MANAGER, STAFF by plain A-Z, so before anyone
            // reorders, the Owner is on top.
            orderBy: [{ displayOrder: 'asc' }, { role: 'asc' }, { name: 'asc' }],
            select: {
                username: true,
                name: true,
                role: true,
                accessRole: { select: { name: true } },
            }
        })
        // `role` is what the screen shows next to the name: the owner's role
        // name for a till user ("Manager", "Senior staff"), else ADMIN.
        return NextResponse.json({
            users: users.map((u) => ({
                username: u.username,
                name: u.name,
                role: u.role === 'STAFF' ? (u.accessRole?.name ?? 'Staff') : u.role,
            })),
        })
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch users' }, { status: 500 })
    }
}
