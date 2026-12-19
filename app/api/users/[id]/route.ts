import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { requireStaffManager } from "@/lib/auth"
import { isTillRole, removesLastOwner } from '@/lib/roles'
import { accessFor, canAssignRole, grantFromRow } from '@/lib/access'
import { resolveRoleTarget } from '@/lib/role-target'

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
    // Same hole as POST /api/users: role and pin came from the body, so this
    // could promote any account to ADMIN or reset anyone's PIN.
    const gate = await requireStaffManager()
    if (gate instanceof Response) return gate

    try {
        const body = await request.json()
        const { name, role, pin, isActive } = body
        const { id } = await params

        const next = await resolveRoleTarget(role, body.accessRoleId)
        if (!name || !next) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
        }

        const target = await prisma.user.findUnique({ where: { id }, select: { role: true, username: true, isActive: true, accessRole: true } })
        if (!target) return NextResponse.json({ error: 'Not found' }, { status: 404 })

        // Both ends are checked: a manager may not edit an admin, and may not
        // turn someone they CAN edit into someone they could not.
        const current = { role: target.role, grant: grantFromRow(target.accessRole) }
        if (!canAssignRole(gate.access, current) || !canAssignRole(gate.access, next)) {
            return NextResponse.json({ error: 'ROLE_NOT_ALLOWED' }, { status: 403 })
        }

        const otherOwners = await prisma.user.count({ where: { role: 'ADMIN', isActive: true, id: { not: id } } })
        if (removesLastOwner(target, { role: next.role, isActive }, otherOwners)) {
            return NextResponse.json({ error: 'LAST_OWNER' }, { status: 400 })
        }

        const isTill = isTillRole(next.role)
        // A server's username is generated and never shown, so an edit leaves
        // it alone rather than blanking it.
        const username = isTill ? String(body.username || '').trim() : target.username

        if (isTill && !username) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
        }

        const existing = await prisma.user.findUnique({ where: { username } })
        if (existing && existing.id !== id) {
            return NextResponse.json({ error: 'Username already taken' }, { status: 400 })
        }

        const updateData: any = { name: String(name).trim(), username, role: next.role, accessRoleId: next.accessRoleId, isActive }
        if (isTill && pin && pin.length >= 4) {
            updateData.pin = await bcrypt.hash(pin, 10)
        }
        // Demoted to a server: the PIN they used to sign in with stops working
        // the moment the role says they no longer sign in.
        if (!isTill && isTillRole(target.role)) {
            updateData.pin = await bcrypt.hash(crypto.randomUUID(), 10)
        }

        const user = await prisma.user.update({
            where: { id },
            data: updateData,
            select: { id: true, name: true, username: true, role: true, accessRoleId: true, isActive: true }
        })

        return NextResponse.json(user)

    } catch (error) {
        console.error('User PUT Error:', error)
        return NextResponse.json({ error: 'Failed to update user' }, { status: 500 })
    }
}
