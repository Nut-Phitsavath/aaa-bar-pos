/**
 * Who may open what, now that the owner makes the roles.
 *
 * A signed-in person is the owner (ADMIN: everything, always), a waiter (never
 * signed in, so nothing), or anyone else, whose access role says which screens
 * they may open and whether they may sign off voids and manage staff. One rule
 * for the proxy (pages and APIs alike), the API gates and the sidebar, so a
 * hidden link and a refused request can never disagree.
 *
 * Until Dec 2026 these were two fixed roles in lib/roles.ts: MANAGER (all of
 * this) and STAFF (none of it). The migration turned them into the "Manager"
 * and "Staff" roles below, so a shop that updates opens what it opened before.
 */

export const PAGE_KEYS = ['dashboard', 'orders', 'reports', 'menu', 'warehouse', 'promotions', 'settings'] as const
export type PageKey = (typeof PAGE_KEYS)[number]

export type RoleGrant = { pages: PageKey[]; canApprove: boolean; canManageStaff: boolean }
export type Access = { owner: boolean; signedIn: boolean } & RoleGrant

/** The migrated "Staff" role, and the fallback for anyone with no role. */
export const STAFF_DEFAULT: RoleGrant = { pages: ['dashboard'], canApprove: false, canManageStaff: false }
/** The migrated "Manager" role: what MANAGER could do before. */
export const MANAGER_DEFAULT: RoleGrant = { pages: [...PAGE_KEYS], canApprove: true, canManageStaff: true }

/**
 * What each tick opens: the page and the APIs behind it. The till's own APIs
 * (orders, tables, payments, customers, the Z at shift close) are not here, so
 * no tick can take selling away.
 */
const PAGE_PATHS: Record<PageKey, string[]> = {
    dashboard: ['/dashboard', '/shifts'],
    // Bill history. Taking orders is /pos and /api/orders, which no tick closes.
    orders: ['/orders', '/api/bills'],
    reports: ['/reports'],
    menu: ['/menu', '/api/menu'],
    warehouse: [
        '/inventory', '/api/inventory', '/api/reports/variance', '/api/reports/export-inventory',
        '/api/reports/stock-out', '/api/stock-transactions', '/api/recipes',
    ],
    promotions: ['/promotions', '/api/promotions'],
    settings: ['/settings', '/api/settings'],
}

/** The till reads these to sell, whatever the ticks; changing them needs the tick. */
const READ_OPEN = ['/api/menu', '/api/settings', '/api/promotions']

/** The people screens: staff, customers list, and the roles list for the picker. */
const PEOPLE_PATHS = ['/users', '/api/users', '/api/access-roles']

const NOTHING: RoleGrant = { pages: [], canApprove: false, canManageStaff: false }

export function accessFor(role: string, grant: RoleGrant | null): Access {
    if (role === 'ADMIN') return { owner: true, signedIn: true, ...MANAGER_DEFAULT }
    if (role === 'WAITER') return { owner: false, signedIn: false, ...NOTHING }
    return { owner: false, signedIn: true, ...(grant ?? STAFF_DEFAULT) }
}

export function canOpen(access: Access, path: string, method = 'GET'): boolean {
    if (!access.signedIn) return false
    if (access.owner) return true
    const under = (prefixes: string[]) => prefixes.some((p) => path.startsWith(p))
    if (under(PEOPLE_PATHS)) return access.canManageStaff
    if (method === 'GET' && under(READ_OPEN)) return true
    for (const key of PAGE_KEYS) {
        if (under(PAGE_PATHS[key]) && !access.pages.includes(key)) return false
    }
    return true
}

export function canEditFloorPlan(access: Access): boolean {
    return access.owner || access.pages.includes('settings')
}

export function canOverrideUnits(access: Access): boolean {
    return access.owner || (access.pages.includes('warehouse') && access.canApprove)
}

/**
 * May `actor` give someone this role (or edit someone who has it)?
 *
 * Only the owner hands out the owner, or a role with either action tick: a
 * staff manager who could give "approve" or "manage staff" could promote
 * themselves, and one promoted server owns the till by tomorrow.
 */
export function canAssignRole(actor: Access, target: { role: string; grant: RoleGrant | null }): boolean {
    if (actor.owner) return true
    if (!actor.canManageStaff) return false
    if (target.role === 'ADMIN') return false
    if (target.role === 'WAITER') return true
    const g = target.grant ?? STAFF_DEFAULT
    // Nor a screen they cannot open themselves: they could set that person's
    // PIN and sign in as them.
    return !g.canApprove && !g.canManageStaff && g.pages.every((p) => actor.pages.includes(p))
}

/** Reads AccessRole.pages: unknown keys are dropped, bad JSON is no pages. */
export function parsePages(json: string): PageKey[] {
    try {
        const v = JSON.parse(json)
        if (!Array.isArray(v)) return []
        return PAGE_KEYS.filter((k) => v.includes(k))
    } catch {
        return []
    }
}

/** An AccessRole row (or none) as the grant lib/access reads. */
export function grantFromRow(
    row: { pages: string; canApprove: boolean; canManageStaff: boolean } | null | undefined,
): RoleGrant | null {
    if (!row) return null
    return { pages: parsePages(row.pages), canApprove: row.canApprove, canManageStaff: row.canManageStaff }
}
