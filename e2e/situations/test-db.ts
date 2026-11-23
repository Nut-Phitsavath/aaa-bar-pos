// The situations wipe and reseed their database on every run, so anything but
// their own file (dev.db, a till's db, an unset env falling back to .env) is refused.
export const TEST_DB_URL = 'file:./e2e.db'

export function assertTestDb(url: string | undefined): void {
    if (url !== TEST_DB_URL) {
        throw new Error(`refusing: DATABASE_URL must be ${TEST_DB_URL} (got ${url ?? 'nothing'})`)
    }
}
