// M. Who may do what: every API route as nobody and as each role, and who a saved record names.
import { readdirSync, readFileSync } from 'node:fs'
import { request as pwRequest, type APIRequestContext } from '@playwright/test'
import { test, expect, signIn, expectStatus, currentShift, closeShift, openShift, makeTable, openTab, sendRound, MANAGER, MGR, STAFF } from './kit.ts'
import { signSession, SESSION_COOKIE } from '../../lib/session.ts'
import config from '../../playwright.config.ts'

const BASE = `http://localhost:${Number(process.env.E2E_PORT) || 3100}`
const WHO = ['nobody', 'waiter', 'staff', 'manager', 'owner'] as const
type Who = (typeof WHO)[number]

// Who is let past the door. A waiter is a name on a round, never a sign-in.
const LEVEL = {
    anyone: ['nobody', 'waiter', 'staff', 'manager', 'owner'],
    till: ['staff', 'manager', 'owner'],
    // Needs a tick on the person's role; the seeded Manager role has all of them, Staff has none of these.
    manager: ['manager', 'owner'],
    owner: ['owner'],
} satisfies Record<string, Who[]>
type Level = keyof typeof LEVEL

// Every route: "METHOD path": level. "PIN" = also needs a manager's PIN in the body.
// A new route fails the test until it is added here.
const ROUTES: Record<string, Level> = {
    // Roles and people
    'GET /access-roles': 'manager',
    'POST /access-roles': 'owner',
    'PUT /access-roles/[id]': 'owner',
    'DELETE /access-roles/[id]': 'owner',
    'GET /users': 'manager',
    'POST /users': 'manager',
    'PUT /users/[id]': 'manager',
    'PUT /users/order': 'manager',
    'POST /admin/wipe': 'owner', // deletes orders and shifts
    // Sign-in
    'GET /auth/users': 'anyone',
    'POST /auth/pin-login': 'anyone',
    'POST /auth/logout': 'anyone',
    'GET /auth/me': 'till',
    'GET /auth/managers': 'till',
    'GET /waiters': 'till',
    // The till: orders, bills, tables. Person on the record = the session, except waiterId (picked on the till).
    'GET /orders': 'till',
    'POST /orders': 'till', // money, stock; waiterId from the request
    'GET /orders/[id]': 'till',
    'POST /orders/[id]/void': 'till', // money, stock; PIN
    'GET /order-items/[id]/swap': 'till',
    'POST /order-items/[id]/swap': 'till', // stock
    'POST /package-swaps/[id]/reverse': 'till', // stock
    'GET /packages/components': 'till',
    'GET /bills': 'till', // ?waiterId= only filters
    'GET /tables': 'till',
    'POST /tables': 'manager',
    'PUT /tables/[id]': 'manager',
    'DELETE /tables/[id]': 'manager',
    'POST /tables/[id]/clear': 'till',
    'POST /tables/[id]/reserve': 'till',
    'DELETE /tables/[id]/reserve': 'till',
    'POST /table-sessions': 'till',
    'GET /table-sessions/[id]': 'till',
    'POST /table-sessions/[id]/close': 'till',
    'POST /table-sessions/[id]/comp': 'till', // money; PIN
    'PUT /table-sessions/[id]/customer': 'till',
    'PUT /table-sessions/[id]/discount': 'till', // money; PIN
    'POST /table-sessions/[id]/merge': 'till',
    'POST /table-sessions/[id]/min-spend': 'till', // money
    'POST /table-sessions/[id]/move': 'till',
    'POST /table-sessions/[id]/pay-later': 'till', // money; PIN
    'GET /table-sessions/[id]/payments': 'till',
    'POST /table-sessions/[id]/payments': 'till', // money
    'POST /table-sessions/[id]/print': 'till',
    'POST /table-sessions/[id]/promo': 'till', // money
    'DELETE /table-sessions/[id]/promo': 'till', // money
    'POST /table-sessions/[id]/reopen': 'till', // money; PIN
    'POST /table-sessions/[id]/send-lines': 'till',
    'POST /table-sessions/[id]/split': 'till',
    'PUT /table-sessions/[id]/status': 'till',
    'POST /payments/[id]/refund': 'till', // money; PIN
    'GET /payments/onepay/configured': 'till',
    'POST /payments/onepay/generate': 'till',
    'POST /payments/onepay/session-generate': 'till',
    'GET /payments/onepay/session-status/[paymentId]': 'till',
    'GET /payments/onepay/status/[orderId]': 'till',
    'POST /webhooks/onepay': 'anyone', // the bank's callback, checked with the bank
    'GET /tabs': 'till',
    'GET /customers': 'till',
    'POST /customers': 'till',
    'PUT /customers/[id]': 'till',
    'POST /customers/[id]/settle-tab': 'till', // money
    'GET /kept-bottles': 'till',
    'POST /kept-bottles': 'till',
    'PUT /kept-bottles/[id]': 'till',
    'POST /kept-bottles/[id]/pour': 'till',
    // Shifts. Opening and closing need a PIN; the opener's name comes from the session.
    'GET /shifts': 'till',
    'POST /shifts': 'till', // money; PIN
    'PUT /shifts': 'till', // money; PIN
    'GET /shifts/status': 'till',
    // Menu, promotions, settings
    'GET /menu': 'till',
    'POST /menu': 'manager', // prices
    'PUT /menu/[id]': 'manager', // prices
    'DELETE /menu/[id]': 'manager',
    'PUT /menu/order': 'manager',
    'GET /menu/categories': 'till',
    'POST /menu/categories': 'manager',
    'PUT /menu/categories/[id]': 'manager',
    'DELETE /menu/categories/[id]': 'manager',
    'GET /promotions': 'till',
    'POST /promotions': 'manager',
    'PUT /promotions/[id]': 'manager',
    'GET /settings': 'anyone',
    'POST /settings': 'manager',
    'POST /upload': 'till', // only the Menu screen uses it
    'GET /uploads/[filename]': 'anyone',
    // Stock (Warehouse tick)
    'GET /inventory': 'manager',
    'POST /inventory': 'manager',
    'PUT /inventory/[id]': 'manager',
    'DELETE /inventory/[id]': 'manager',
    'POST /inventory/deduct': 'manager',
    'POST /inventory/deposit': 'manager',
    'POST /inventory/move': 'manager',
    'POST /inventory/shop-adjust': 'manager',
    'GET /inventory/stock-count': 'manager',
    'POST /inventory/stock-count': 'manager',
    'GET /inventory-categories': 'manager',
    'POST /inventory-categories': 'manager',
    'PUT /inventory-categories/[id]': 'manager',
    'DELETE /inventory-categories/[id]': 'manager',
    'GET /stock-transactions': 'manager',
    'GET /recipes': 'manager',
    'GET /recipes/[productId]': 'manager',
    'POST /recipes/[productId]': 'manager',
    'DELETE /recipes/[productId]': 'manager',
    'GET /recipes/[productId]/cost': 'manager',
    // Reports. The APIs without "manager" are readable without the Reports tick (kept as is).
    'GET /dashboard/stats': 'till',
    'GET /reports/analytics': 'till',
    'GET /reports/exchanges': 'till',
    'GET /reports/export': 'till',
    'GET /reports/export-inventory': 'manager',
    'GET /reports/notes': 'till',
    'GET /reports/refunds': 'till',
    'GET /reports/servers': 'till',
    'GET /reports/stock-out': 'manager',
    'GET /reports/variance': 'manager',
    'GET /reports/voids': 'till',
    'GET /reports/z': 'till',
    // Situation tests only; 404 in a real build.
    'GET /test-clock': 'till',
    'POST /test-clock': 'till',
}

/** The routes the app really has. */
function routesOnDisk(): string[] {
    const files = (readdirSync('app/api', { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('route.ts'))
    return files.flatMap((f) => {
        const src = readFileSync(`app/api/${f}`, 'utf8')
        const methods = [...src.matchAll(/^export (?:async function|function|const) (GET|POST|PUT|PATCH|DELETE)\b/gm)]
        return methods.map((m) => `${m[1]} /${f.replace(/\/route\.ts$/, '')}`)
    })
}

async function people(api: APIRequestContext): Promise<Record<Who, APIRequestContext>> {
    const waiter = ((await expectStatus(await api.get('/api/waiters'), 200)) as { id: string }[])[0]
    const secret = /SESSION_SECRET=(\S+)/.exec((config.webServer as { command: string }).command)![1]
    const cookie = signSession({ id: waiter.id, role: 'WAITER' }, secret)
    return {
        nobody: await pwRequest.newContext({ baseURL: BASE }),
        // A waiter cannot sign in; this is a signed cookie naming one, as left after a role change.
        waiter: await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { cookie: `${SESSION_COOKIE}=${cookie}` } }),
        staff: await signIn(STAFF.username, STAFF.pin),
        manager: await signIn(MANAGER.username, MANAGER.pin),
        owner: await signIn('admin', '1675'),
    }
}

test('M1 every route answers only the roles in the table', async ({ api }) => {
    test.setTimeout(600_000) // next dev compiles each route the first time
    expect(routesOnDisk().sort()).toEqual(Object.keys(ROUTES).sort())

    const who = await people(api)
    // Logout last: it drops the caller's cookie.
    const keys = Object.keys(ROUTES).sort((a, b) => Number(a.includes('logout')) - Number(b.includes('logout')))
    const wrong: string[] = []
    for (const key of keys) {
        const [method, path] = key.split(' ')
        // A role that is in use, so nothing can happen to it: a made-up one is "Not found" to the owner too.
        const url = '/api' + path.replace(/\[\w+\]/g, path.startsWith('/access-roles/') ? 'role-staff' : 'none')
        // Only these routes' own gates answer 404 to the wrong role; elsewhere 404 is about the made-up id.
        const gated = /require(Admin|StaffManager|FloorPlanEditor)\(/.test(readFileSync(`app/api${path}/route.ts`, 'utf8'))
        const let_in: Who[] = []
        for (const w of WHO) {
            // The owner's wipe would empty the run's database, so only the refusals are called.
            if (key === 'POST /admin/wipe' && w === 'owner') { let_in.push(w); continue }
            // Empty bodies and made-up ids: an allowed call is turned away by the route's own checks.
            const res = await who[w].fetch(url, { method, ...(method === 'GET' ? {} : { data: {} }) })
            const error = (await res.json().catch(() => null))?.error
            const refused = res.status() === 401 || (res.status() === 403 && error === 'Forbidden') || (gated && res.status() === 404 && error === 'Not found')
            if (!refused) let_in.push(w)
        }
        if (let_in.join() !== LEVEL[ROUTES[key]].join()) wrong.push(`${key}: expected ${ROUTES[key]}, let in ${let_in.join(' ') || 'nobody'}`)
    }
    for (const ctx of Object.values(who)) await ctx.dispose()
    expect(wrong).toEqual([])
})

test('M2 a shift names the person signed in, not the one in the request', async ({ api }) => {
    const users = (await expectStatus(await api.get('/api/users'), 200)) as { id: string; username: string }[]
    const id = (username: string) => users.find((u) => u.username === username)!.id
    const open = await currentShift(api).catch(() => null)
    if (open) {
        let res = await closeShift(api, open.id, 0)
        // Tables an earlier situation left open block the close, paid up or not.
        if (res.status() === 409) {
            for (const t of (await res.json()).tables ?? []) {
                if (t.balance > 0) await api.post(`/api/table-sessions/${t.id}/comp`, { data: MGR })
                await api.post(`/api/table-sessions/${t.id}/close`)
            }
            res = await closeShift(api, open.id, 0)
        }
        await expectStatus(res, 200)
    }

    const till = await signIn(STAFF.username, STAFF.pin)
    const opened = await expectStatus(await till.post('/api/shifts', {
        data: { ...MGR, startCash: 0, userId: id('admin'), responsiblePerson: 'Johnny' },
    }), 200)
    expect([opened.userId, opened.responsiblePerson]).toEqual([id(STAFF.username), 'Kee'])

    const closed = await expectStatus(await till.put('/api/shifts', { data: { ...MGR, id: opened.id, actualCash: 0, responsiblePerson: 'Johnny' } }), 200)
    expect(closed.responsiblePerson).toBe('Kee')
    await till.dispose()
})

test('M3 no route outside Void takes a round off a bill or brings one back', async ({ api }) => {
    await openShift(api)
    const { sessionId } = await openTab(api, (await makeTable(api, 'M3')).tableId)
    const { orderId } = await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 2 }])
    const till = await signIn(STAFF.username, STAFF.pin)
    const total = async () => (await expectStatus(await till.get(`/api/table-sessions/${sessionId}`), 200)).total
    const before = await total()

    // Cancelling is Void's job, which asks a manager's PIN and returns the stock.
    for (const [route, data] of [['status', { status: 'CANCELLED' }], ['hold', {}], ['resume', {}]] as const) {
        expect((await till.put(`/api/orders/${orderId}/${route}`, { data })).status(), route).toBe(404)
    }
    expect(await total()).toBe(before)
    await till.dispose()
})
