// Runs first (file order): opens every screen and route the situations use, so
// next dev has compiled them before any situation starts timing its checks.
import { test, newNight, makeTable, openTab, sendRound, pay, bill } from './kit.ts'

test('warm-up: compile the screens and routes', async ({ api, till }) => {
    test.setTimeout(600_000)
    await newNight(api, till, '2026-11-30')
    const { sessionId } = await openTab(api, (await makeTable(api, 'W')).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Coke', qty: 1 }])
    await bill(api, sessionId)
    for (const path of [`/pos?session=${sessionId}`, `/pos/settle?session=${sessionId}`, `/receipt?session=${sessionId}`,
        '/tables', '/reports', '/inventory', '/shifts', '/settings', '/users', '/dashboard']) {
        await till.goto(path, { timeout: 300_000 })
        await till.waitForLoadState('networkidle', { timeout: 300_000 }).catch(() => {})
    }
    for (const r of ['/api/reports/z', '/api/reports/servers', '/api/reports/voids', '/api/reports/variance?startDate=2026-11-30&endDate=2026-12-01',
        '/api/reports/analytics', '/api/stock-transactions', '/api/customers', '/api/inventory', '/api/recipes']) {
        await api.get(r, { timeout: 300_000 }).catch(() => {})
    }
    await pay(api, sessionId, [{ method: 'CASH', amount: 30 }])
})
