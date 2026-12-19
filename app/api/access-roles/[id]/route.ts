import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'
import { clearAccessCache } from '@/lib/access-user'
import { readRoleBody } from '@/lib/role-target'

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
    const gate = await requireAdmin()
    if (gate instanceof Response) return gate
    const { id } = await params
    const data = readRoleBody(await request.json().catch(() => null))
    if (data instanceof Response) return data
    try {
        const role = await prisma.accessRole.update({ where: { id }, data })
        clearAccessCache()
        return NextResponse.json(role)
    } catch (e) {
        const code = (e as { code?: string })?.code
        if (code === 'P2002') return NextResponse.json({ error: 'NAME_TAKEN' }, { status: 409 })
        if (code === 'P2025') return NextResponse.json({ error: 'Not found' }, { status: 404 })
        throw e
    }
}

/** The default role, and any role someone still has, stay: nobody is left without a role. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
    const gate = await requireAdmin()
    if (gate instanceof Response) return gate
    const { id } = await params
    const role = await prisma.accessRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } })
    if (!role) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (role.isDefault) return NextResponse.json({ error: 'DEFAULT_ROLE' }, { status: 409 })
    if (role._count.users > 0) return NextResponse.json({ error: 'ROLE_IN_USE' }, { status: 409 })
    await prisma.accessRole.delete({ where: { id } })
    clearAccessCache()
    return NextResponse.json({ ok: true })
}
