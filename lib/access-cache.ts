import { accessFor, type Access, type RoleGrant } from './access.ts'

type Loaded = { role: string; grant: RoleGrant | null } | null

/**
 * Remembers each person's access for a short while, so the proxy does not read
 * the database on every page and API call.
 *
 * shortcut: the proxy and the route handlers may not share module state, so a
 * role change made on the roles screen reaches the proxy within ttlMs rather
 * than at once; upgrade to a version stamp in Settings if owners notice.
 */
export function makeAccessCache(load: (userId: string) => Promise<Loaded>, ttlMs = 15_000, now = Date.now) {
    const entries = new Map<string, { access: Access; until: number }>()
    return {
        async get(userId: string, _sessionRole: string): Promise<Access> {
            const hit = entries.get(userId)
            if (hit && hit.until > now()) return hit.access
            let row: Loaded
            try {
                row = await load(userId)
            } catch (e) {
                // A busy database must not throw the whole till out: keep what
                // this person could open a moment ago, if we know.
                if (hit) return hit.access
                throw e
            }
            // Gone or deactivated: a session that names nobody opens nothing.
            const access = row ? accessFor(row.role, row.grant) : accessFor('WAITER', null)
            entries.set(userId, { access, until: now() + ttlMs })
            return access
        },
        clear() {
            entries.clear()
        },
    }
}
