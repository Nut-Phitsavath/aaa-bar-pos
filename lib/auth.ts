import { cookies } from "next/headers"
import { prisma } from "@/lib/prisma"
import { accessFor, canEditFloorPlan, grantFromRow, type Access } from "@/lib/access"
import { SESSION_COOKIE, readSession, sessionSecret } from "@/lib/session"

/**
 * Server-side session checks for API routes.
 *
 * proxy.ts turns away any API call without a valid session (see lib/session),
 * but that is the quick check; this is the one next to the data. The cookie is
 * signed by this server, so it really does name the user who signed in - and
 * the role and its ticks are still re-read from the database, so a demoted or
 * deactivated member of staff loses access at once rather than when the cookie
 * expires.
 */

export type SessionUser = { id: string; name: string; username: string; role: string; roleName: string; access: Access }

/** The signed-in user as the database sees them, or null. */
export async function getSessionUser(): Promise<SessionUser | null> {
    try {
        const claimed = readSession((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret())
        if (!claimed) return null

        const user = await prisma.user.findUnique({
            where: { id: claimed.id },
            select: {
                id: true, name: true, username: true, role: true, isActive: true,
                accessRole: { select: { name: true, pages: true, canApprove: true, canManageStaff: true } },
            },
        })
        if (!user || !user.isActive) return null
        return {
            id: user.id, name: user.name, username: user.username, role: user.role,
            // What the badge shows: the owner's role name for a till user, else the fixed role.
            roleName: user.role === 'STAFF' ? (user.accessRole?.name ?? 'Staff') : user.role,
            access: accessFor(user.role, grantFromRow(user.accessRole)),
        }
    } catch {
        return null
    }
}

/**
 * Returns the user, or a Response to return straight from the handler:
 *
 *   const gate = await requireAdmin()
 *   if (gate instanceof Response) return gate
 *
 * 404 rather than 403 for someone not allowed, so an unauthenticated scan of
 * the API cannot use the status code to map which endpoints exist.
 */
async function requireAccess(allowed: (a: Access) => boolean): Promise<SessionUser | Response> {
    const user = await getSessionUser()
    if (!user) return Response.json({ error: "Not signed in" }, { status: 401 })
    if (!allowed(user.access)) return Response.json({ error: "Not found" }, { status: 404 })
    return user
}

export const requireAdmin = () => requireAccess((a) => a.owner)

/** The staff list: the owner, or a role with "manage staff". Who may edit *whom* is canAssignRole. */
export const requireStaffManager = () => requireAccess((a) => a.owner || a.canManageStaff)

/** The floor plan editor follows the Settings tick. */
export const requireFloorPlanEditor = () => requireAccess(canEditFloorPlan)
