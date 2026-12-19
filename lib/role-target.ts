import { prisma } from "@/lib/prisma"
import { NextResponse } from "next/server"
import { grantFromRow, parsePages, type RoleGrant } from "@/lib/access"

export type RoleTarget = { role: 'ADMIN' | 'STAFF' | 'WAITER'; accessRoleId: string | null; grant: RoleGrant | null }

/**
 * What the staff form asked for, checked against the database: the owner, a
 * waiter, or a till user with one of the owner's roles (none given means the
 * default "Staff"). Null when the role or the access role does not exist.
 */
export async function resolveRoleTarget(role: unknown, accessRoleId: unknown): Promise<RoleTarget | null> {
    if (role === 'ADMIN' || role === 'WAITER') return { role, accessRoleId: null, grant: null }
    if (role !== 'STAFF') return null
    const row = typeof accessRoleId === 'string' && accessRoleId
        ? await prisma.accessRole.findUnique({ where: { id: accessRoleId } })
        : await prisma.accessRole.findFirst({ where: { isDefault: true } })
    if (!row) return null
    return { role, accessRoleId: row.id, grant: grantFromRow(row) }
}

/** A role from the request body, or an error Response. For the roles API. */
export function readRoleBody(body: any): { name: string; pages: string; canApprove: boolean; canManageStaff: boolean } | Response {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    if (!name || name.length > 40) return NextResponse.json({ error: 'NAME_REQUIRED' }, { status: 400 })
    return {
        name,
        pages: JSON.stringify(parsePages(JSON.stringify(Array.isArray(body.pages) ? body.pages : []))),
        canApprove: body.canApprove === true,
        canManageStaff: body.canManageStaff === true,
    }
}

