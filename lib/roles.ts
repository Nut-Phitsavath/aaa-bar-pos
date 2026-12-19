/**
 * The fixed roles stored on User.role.
 *
 * Since Dec 2026 a signed-in non-owner is stored as STAFF and what they may do
 * comes from the owner's roles (lib/access); MANAGER is kept only so rows from
 * before the migration still read as a till role. ADMIN is the owner, WAITER
 * is the list the table screen picks a server from.
 */

export const ROLES = ['ADMIN', 'MANAGER', 'STAFF', 'WAITER'] as const
export type Role = (typeof ROLES)[number]

export function isRole(value: unknown): value is Role {
    return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

/**
 * Roles that sign in at a till, and therefore need a username and a PIN.
 *
 * A WAITER is deliberately not one of them: they are recorded as the server on
 * a round, never authenticated, so they have no credential to hand around or
 * leave written on the bar. Their PIN is a random hash nobody knows.
 */
export const TILL_ROLES: readonly Role[] = ['ADMIN', 'MANAGER', 'STAFF']

export function isTillRole(role: string): boolean {
    return (TILL_ROLES as readonly string[]).includes(role)
}

/**
 * A username for someone who will never type one.
 *
 * Latin letters and digits only: a Lao name would otherwise produce a username
 * nobody can type at the login screen if the role is ever changed to a till
 * role. Falls back to "server" so a fully Lao name still gets a handle.
 */
export function usernameFrom(name: string): string {
    const base = (name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .slice(0, 20)
    return base || 'server'
}

/**
 * Would this edit leave the till with no active Owner? Nobody could then
 * bring one back from the screen, since a manager may not edit or create an
 * admin. `otherActiveOwners` counts active admins besides this one.
 */
export function removesLastOwner(
    target: { role: string; isActive: boolean },
    next: { role: string; isActive?: boolean },
    otherActiveOwners: number,
): boolean {
    if (target.role !== 'ADMIN' || !target.isActive || otherActiveOwners > 0) return false
    return next.role !== 'ADMIN' || next.isActive === false
}
