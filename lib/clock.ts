/**
 * The server's "now". Situation tests can move it (POST /api/__test/clock),
 * but only on a dev server started with SITUATIONS_CLOCK=1: a production build
 * (npm start on a till) always gets the real time, whatever its env says.
 * Stored as an offset so the clock keeps ticking, like the browser's page.clock;
 * on globalThis so it survives dev-mode module reloads.
 */
const g = globalThis as { __situationsOffsetMs?: number }

export function testClockEnabled(): boolean {
    return process.env.SITUATIONS_CLOCK === '1' && process.env.NODE_ENV !== 'production'
}

export function now(): Date {
    if (!testClockEnabled() || !g.__situationsOffsetMs) return new Date()
    return new Date(Date.now() + g.__situationsOffsetMs)
}

export function setTestNow(at: Date | null): void {
    if (!testClockEnabled()) return
    g.__situationsOffsetMs = at ? at.getTime() - Date.now() : 0
}
