// Run by hand after `next build`: proves a production server ignores the test clock,
// even when someone starts it with SITUATIONS_CLOCK=1.
//   npx cross-env DATABASE_URL=file:./e2e.db node e2e/situations/check-clock-prod.mjs
import { spawn } from 'node:child_process'

const BASE = 'http://localhost:3101'
const server = spawn('npx', ['next', 'start', '-p', '3101'], {
    env: { ...process.env, SITUATIONS_CLOCK: '1', SESSION_SECRET: 'situations-only-secret-0123456789abcdef' },
    shell: true, stdio: 'ignore',
})

try {
    let up = false
    for (let i = 0; i < 60 && !up; i++) {
        up = await fetch(`${BASE}/pin-login`).then(r => r.ok, () => false)
        if (!up) await new Promise(r => setTimeout(r, 1000))
    }
    if (!up) throw new Error('production server did not start on :3101')
    const login = await fetch(`${BASE}/api/auth/pin-login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'manager', pin: '2468' }),
    })
    const cookie = login.headers.get('set-cookie')?.split(';')[0]
    if (!cookie) throw new Error(`sign-in failed: ${login.status}`)
    const res = await fetch(`${BASE}/api/test-clock`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ at: '2030-01-01T00:00:00Z' }),
    })
    console.log(res.status === 404 ? 'PASS production answers 404 on /api/test-clock' : `FAIL production answered ${res.status}`)
    process.exitCode = res.status === 404 ? 0 : 1
} finally {
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(server.pid), '/T', '/F'])
    else server.kill()
}
