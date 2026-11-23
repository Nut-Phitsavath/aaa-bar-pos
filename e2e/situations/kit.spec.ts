import { expect } from '@playwright/test'
import { test, finding, soft, openShift, makeTable, openTab, sendRound, setClock, serverNow } from './kit.ts'

// Proves the reporting itself: these two bugs must always show in npm run e2e:findings.
test('kit: a demo bug is always reported', async ({ page }) => {
    await page.goto('/pin-login')
    await finding('bug', 'KIT demo', 'always reported', page)
    const ok = await soft(page, 'KIT soft', async () => { throw new Error('boom') })
    expect(ok).toBe(false)
})

test('kit: a round sent through the API shows on the till', async ({ api, till }) => {
    await openShift(api)
    const { tableId } = await makeTable(api, 'K1')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 2 }])
    await till.goto(`/pos?session=${sessionId}`)
    await expect(till.getByText('Beer Lao').first()).toBeVisible()
})

test('kit: the clock moves server and browser together', async ({ api, page }) => {
    await openShift(api)
    await page.goto('/pin-login')
    await setClock(api, page, '2026-11-24T00:30')
    const at = new Date('2026-11-24T00:30:00+07:00').getTime()
    expect(Math.abs((await serverNow(api)) - at)).toBeLessThan(120_000)
    const { tableId } = await makeTable(api, 'K2')
    const { sessionId } = await openTab(api, tableId)
    const { createdAt } = await sendRound(api, sessionId, 'Mai', [{ item: 'Tiger', qty: 1 }])
    expect(Math.abs(new Date(createdAt).getTime() - at)).toBeLessThan(120_000)
    const browserNow = await page.evaluate(() => Date.now())
    expect(Math.abs(browserNow - at)).toBeLessThan(120_000)
})

test('kit: the clock is back after a test', async ({ api }) => {
    expect(Math.abs((await serverNow(api)) - Date.now())).toBeLessThan(60_000)
})
