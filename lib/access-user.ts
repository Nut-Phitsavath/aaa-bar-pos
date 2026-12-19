import { prisma } from "@/lib/prisma"
import { grantFromRow } from "@/lib/access"
import { makeAccessCache } from "@/lib/access-cache"

/** The proxy's view of a signed-in person's access, from the database, cached briefly. */
const cache = makeAccessCache(async (userId) => {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, isActive: true, accessRole: { select: { pages: true, canApprove: true, canManageStaff: true } } },
    })
    if (!user || !user.isActive) return null
    return { role: user.role, grant: grantFromRow(user.accessRole) }
})

export const accessForUser = (userId: string, sessionRole: string) => cache.get(userId, sessionRole)
export const clearAccessCache = () => cache.clear()
