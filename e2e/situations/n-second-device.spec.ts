// N. A second device: a tablet or phone on the shop network, at http://<main PC>:3000.
// till2.lan is mapped to this PC inside the browser only, so nothing listens on the network; the
// browser still treats it as what it is in the shop: another origin, without https.
// Run against the production build with E2E_PROD=1 (npm run build first).
import { test as base, expect, type Browser, type Page } from '@playwright/test'
import {
    signIn, openTill, openShift, closeShift, currentShift, makeTable, openTab, sendRound, menuItem, pickWaiter,
    bill, expectStatus, noPrintDialog, keypad, MANAGER, MGR, STAFF,
} from './kit.ts'

const PORT = Number(process.env.E2E_PORT) || 3100
const LAN = `http://till2.lan:${PORT}`
base.use({ launchOptions: { args: ['--host-resolver-rules=MAP till2.lan 127.0.0.1'] } })

// Not kit's fixtures: its clock reset needs the test clock, which a production build does not have.
const test = base.extend<{ api: Awaited<ReturnType<typeof signIn>>; second: Page }>({
    api: async ({}, use) => {
        const ctx = await signIn(MANAGER.username, MANAGER.pin)
        await openShift(ctx)
        await use(ctx)
        await ctx.dispose()
    },
    second: async ({ browser }, use) => {
        const page = await device(browser)
        await use(page)
        await page.context().close()
    },
})

/** The second device, signed in, with every page error collected. */
async function device(browser: Browser, size = { width: 820, height: 1180 }): Promise<Page> {
    const ctx = await browser.newContext({ baseURL: LAN, viewport: size, hasTouch: true, locale: 'en-US', timezoneId: 'Asia/Vientiane' })
    await ctx.addInitScript(noPrintDialog)
    const page = await ctx.newPage()
    await openTill(page, STAFF)
    return page
}

/** A table with one round on it, open on the second device. */
async function tableOnSecond(api: Parameters<typeof makeTable>[0], page: Page, name: string) {
    const { tableId } = await makeTable(api, name)
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 2 }])
    await pickWaiter(page, api, 'Nok')
    return { tableId, sessionId }
}

const money = (n: number) => n.toLocaleString('en-US')
// Drink cards are headed with the Lao name whatever the screen's language.
const label = async (api: Parameters<typeof makeTable>[0], name: string) => ((await menuItem(api, name)) as unknown as { localName: string }).localName

test('N1 the plain-http address opens every till screen without errors, at phone, tablet and PC widths', async ({ api, second }) => {
    const errors: string[] = []
    second.on('pageerror', (e) => errors.push(e.message))
    expect(await second.evaluate(() => [window.isSecureContext, location.host])).toEqual([false, `till2.lan:${PORT}`])
    const { sessionId } = await tableOnSecond(api, second, 'N1')
    for (const [width, height] of [[390, 844], [820, 1180], [1366, 768]]) {
        await second.setViewportSize({ width, height })
        for (const path of ['/tables', `/pos?session=${sessionId}`, `/pos/settle?session=${sessionId}`, '/tabs', '/kept-bottles', '/orders']) {
            await second.goto(path)
            await second.waitForLoadState('networkidle')
            expect(new URL(second.url()).pathname, path).toBe(path.split('?')[0])
        }
        await second.goto(`/pos?session=${sessionId}`)
        await second.waitForLoadState('networkidle')
        expect(await second.evaluate(() => document.documentElement.scrollWidth - innerWidth), `sideways at ${width}`).toBeLessThanOrEqual(0)
    }
    expect(errors).toEqual([])
})

test('N2 the Pay screen follows a round added at the main till', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N2')
    await second.goto(`/pos/settle?session=${sessionId}`)
    const before = (await bill(api, sessionId)).balance
    await expect(second.getByText(money(before)).first()).toBeVisible()
    await sendRound(api, sessionId, 'Nok', [{ item: 'Chivas 12 Set', qty: 1 }])
    const after = (await bill(api, sessionId)).balance
    await expect(second.getByText(money(after)).first()).toBeVisible({ timeout: 12_000 })
})

test('N3 closing and opening the shift at the main till reaches the second device', async ({ api, second }) => {
    await second.goto('/tables')
    const openButton = second.getByRole('button', { name: 'Open shift' })
    await second.waitForLoadState('networkidle')
    await expect(openButton).toBeHidden()
    const shift = await currentShift(api)
    let res = await closeShift(api, shift.id, 0)
    if (res.status() === 409) {
        for (const t of (await res.json()).tables ?? []) {
            await api.post(`/api/table-sessions/${t.id}/comp`, { data: MGR })
            await api.post(`/api/table-sessions/${t.id}/close`)
        }
        res = await closeShift(api, shift.id, 0)
    }
    await expectStatus(res, 200)
    await expect(openButton).toBeVisible({ timeout: 15_000 })
    await openShift(api)
    await expect(openButton).toBeHidden({ timeout: 15_000 })
})

test('N4 unsent drinks are not dropped silently when the other device closes the bill', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N4')
    await second.goto(`/pos?session=${sessionId}`)
    const coke = await label(api, 'Coke')
    await second.getByRole('heading', { name: coke, exact: true }).tap()
    const total = (await bill(api, sessionId)).balance
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/payments`, { data: { method: 'CASH', amount: total } }), 200)
    await second.waitForURL(/\/tables/)
    await expect(second.getByText(new RegExp(`not sent.*1 x ${coke}`))).toBeVisible()
})

test('N4b sending to a bill the other device has closed says so in words', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N4b')
    // A phone has a Send button; wider screens send by themselves.
    await second.setViewportSize({ width: 390, height: 844 })
    await second.goto(`/pos?session=${sessionId}`)
    await second.getByRole('heading', { name: await label(api, 'Coke'), exact: true }).tap()
    // The send comes before this device's next look at the bill.
    await second.route('**/api/table-sessions/*', (r) => r.abort())
    const total = (await bill(api, sessionId)).balance
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/payments`, { data: { method: 'CASH', amount: total } }), 200)
    await second.getByRole('button', { name: 'Send', exact: true }).tap()
    await expect(second.getByText(/Another till got there first/)).toBeVisible()
})

test('N5 a drink switched off at the main till leaves the second device\'s menu', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N5')
    await second.goto(`/pos?session=${sessionId}`)
    const card = second.getByRole('heading', { name: await label(api, 'Coke'), exact: true })
    await expect(card).toBeVisible()
    const tiger = await menuItem(api, 'Coke')
    try {
        await expectStatus(await api.put(`/api/menu/${tiger.id}`, { data: { ...tiger, isAvailable: false } }), 200)
        await expect(card).toBeHidden({ timeout: 40_000 })
    } finally {
        await expectStatus(await api.put(`/api/menu/${tiger.id}`, { data: { ...tiger, isAvailable: true } }), 200)
    }
})

test('N6 a busy server does not throw the second device off its table', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N6')
    for (const path of [`/pos?session=${sessionId}`, `/pos/settle?session=${sessionId}`]) {
        await second.goto(path)
        await second.waitForLoadState('networkidle')
        const url = second.url()
        await second.route('**/api/table-sessions/*', (r) => r.fulfill({ status: 503, json: { error: 'Try again' } }))
        await second.waitForResponse((r) => r.status() === 503, { timeout: 12_000 })
        await second.waitForTimeout(1500)
        expect(second.url()).toBe(url)
        await second.unroute('**/api/table-sessions/*')
    }
})

test('N7 a lost connection does not show the shift as closed', async ({ second }) => {
    await second.goto('/tables')
    await second.waitForLoadState('networkidle')
    await second.route('**/api/shifts/status', (r) => r.abort())
    await second.waitForEvent('requestfailed', { predicate: (r) => r.url().includes('/api/shifts/status'), timeout: 20_000 })
    await expect(second.getByRole('button', { name: 'Open shift' })).toBeHidden()
})

test('N8 back from a network drop or from sleep, the Pay screen catches up at once', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N8')
    await second.goto(`/pos/settle?session=${sessionId}`)
    await second.waitForLoadState('networkidle')
    for (const seconds of [5, 60]) {
        await second.context().setOffline(true)
        await second.waitForTimeout(seconds * 1000)
        await sendRound(api, sessionId, 'Nok', [{ item: 'Coke', qty: 1 }])
        await second.context().setOffline(false)
        await expect(second.getByText(money((await bill(api, sessionId)).balance)).first()).toBeVisible({ timeout: 4000 })
    }
    // A timer in a sleeping tab may not fire for a minute, so waking itself has to ask.
    await second.clock.install()
    await second.reload()
    await second.waitForLoadState('networkidle')
    await second.clock.pauseAt(Date.now() + 1000)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Coke', qty: 1 }])
    await second.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(second.getByText(money((await bill(api, sessionId)).balance)).first()).toBeVisible({ timeout: 4000 })
})

test('N9 signing out on one device leaves the other signed in, even as the same person', async ({ browser, second }) => {
    const other = await device(browser)
    // From inside the page: only the browser knows the name till2.lan.
    expect(await other.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }).then((r) => r.status))).toBe(200)
    await second.goto('/tables')
    await expect(second).toHaveURL(/\/tables/)
    await other.context().close()
})

/** Closes the open shift, comping whatever earlier situations left owing. */
async function closeNight(api: Parameters<typeof makeTable>[0], actualCash = 0): Promise<string> {
    const shift = await currentShift(api)
    let res = await closeShift(api, shift.id, actualCash)
    if (res.status() === 409) {
        for (const t of (await res.json()).tables ?? []) {
            await api.post(`/api/table-sessions/${t.id}/comp`, { data: MGR })
            await api.post(`/api/table-sessions/${t.id}/close`)
        }
        res = await closeShift(api, shift.id, actualCash)
    }
    await expectStatus(res, 200)
    return shift.id
}

test('N10 a customer screen on a device nobody signed in to does not call the shop closed', async ({ api, browser }) => {
    const ctx = await browser.newContext({ baseURL: LAN })
    const page = await ctx.newPage()
    await page.goto('/customer-view')
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('Store is Currently Closed')).toBeHidden()
    await ctx.close()
})

test('N11 a shift already closed cannot be counted again from a screen that is behind', async ({ api }) => {
    const id = await closeNight(api, 500)
    const again = await closeShift(api, id, 999)
    expect(again.status()).toBe(409)
    const shifts = (await expectStatus(await api.get('/api/shifts'), 200)) as { id: string; actualCash: number }[]
    expect(shifts.find((s) => s.id === id)!.actualCash).toBe(500)
})

test('N11b the close dialog left open goes away when the other device has closed the shift', async ({ api, second }) => {
    await second.setViewportSize({ width: 1366, height: 768 })
    await second.goto('/tables')
    await second.getByRole('button', { name: /Shift Open/ }).tap()
    const dialog = second.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await closeNight(api)
    // Even with the next night already opened: the figures counted belong to the old one.
    await openShift(api)
    await expect(dialog).toBeHidden({ timeout: 15_000 })
    await expect(second.getByText(/Another till got there first/)).toBeVisible()
})

test('N12 the Pay screen leaves a bill the other device has already settled', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N12')
    await second.goto(`/pos/settle?session=${sessionId}`)
    await second.waitForLoadState('networkidle')
    const total = (await bill(api, sessionId)).balance
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/payments`, { data: { method: 'CASH', amount: total } }), 200)
    await second.waitForURL(/\/tables/, { timeout: 12_000 })
    await expect(second.getByText(/Another till got there first/)).toBeVisible()
})

test('N13 a slow answer to a payment is not announced as a lost one', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N13')
    await second.goto(`/pos/settle?session=${sessionId}`)
    await second.getByRole('button', { name: '5', exact: true }).tap()
    await second.route('**/payments', async (route) => {
        // Node does not know till2.lan; the server saves now and the device hears of it later.
        const response = await route.fetch({ url: route.request().url().replace('till2.lan', 'localhost') })
        await new Promise((r) => setTimeout(r, 8000))
        await route.fulfill({ response })
    })
    await second.getByRole('button', { name: 'Cash', exact: true }).tap()
    await expect(second.getByText('Payment received')).toBeVisible({ timeout: 15_000 })
    await expect(second.getByText('The payment was saved')).toBeHidden()
    expect((await bill(api, sessionId)).payments.length).toBe(1)
})

test('N14 the refreshes leave a typed amount, an open dialog and the scroll position alone', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N14')
    await second.goto(`/pos/settle?session=${sessionId}`)
    for (const d of '777') await second.getByRole('button', { name: d, exact: true }).tap()
    await second.getByRole('button', { name: 'Apply Discount' }).tap()
    const input = second.getByRole('dialog').locator('input')
    await input.fill('12')
    await sendRound(api, sessionId, 'Nok', [{ item: 'Coke', qty: 1 }])
    await second.waitForTimeout(11_000)
    await expect(input).toHaveValue('12')
    await expect(input).toBeFocused()
    await second.keyboard.press('Escape')
    await expect(second.getByText('777', { exact: false }).first()).toBeVisible()

    await second.setViewportSize({ width: 390, height: 700 })
    await second.goto(`/pos?session=${sessionId}`)
    await second.locator('h3:visible').last().scrollIntoViewIfNeeded()
    const top = () => second.locator('h3').first().evaluate((h) => h.closest('.overflow-y-auto')!.scrollTop)
    const before = await top()
    expect(before).toBeGreaterThan(0)
    await second.waitForTimeout(32_000) // past the menu, shift and bill refreshes
    expect(await top()).toBe(before)
})

test('N15 a device with a slow clock in another time zone takes the money, and the server dates it', async ({ api, browser }) => {
    const ctx = await browser.newContext({ baseURL: LAN, viewport: { width: 820, height: 1180 }, hasTouch: true, locale: 'en-US', timezoneId: 'Europe/London' })
    await ctx.addInitScript(noPrintDialog)
    const page = await ctx.newPage()
    await page.clock.install({ time: new Date(Date.now() - 10 * 60_000) })
    await openTill(page, STAFF)
    const { sessionId } = await tableOnSecond(api, page, 'N15')
    await page.goto('/tables')
    await expect(page.getByRole('button', { name: /S-N15/ })).toContainText('0m')
    await page.goto(`/pos/settle?session=${sessionId}`)
    await page.getByRole('button', { name: 'Full balance' }).tap()
    await page.getByRole('button', { name: 'Cash', exact: true }).tap()
    await expect.poll(async () => (await bill(api, sessionId)).status).toBe('CLOSED')
    const paid = (await bill(api, sessionId)).payments[0]
    expect(Math.abs(Date.now() - new Date(paid.createdAt).getTime())).toBeLessThan(60_000)
    await ctx.close()
})

test('N16 a bill its own bank QR has just closed gets its receipt, not "another till"', async ({ api, second }) => {
    const { sessionId } = await tableOnSecond(api, second, 'N16')
    await second.goto(`/pos/settle?session=${sessionId}`)
    // No bank is called: the code and its answers are made up here.
    let paid = false
    await second.route('**/api/payments/onepay/session-generate', (r) => r.fulfill({ json: { qrCode: 'made-up' } }))
    await second.route('**/api/payments/onepay/session-status/*', (r) => r.fulfill({ json: paid ? { status: 'PAID', closed: true } : { status: 'PENDING' } }))
    await keypad(second, String((await bill(api, sessionId)).balance))
    await second.getByRole('button', { name: 'BCEL QR' }).tap()
    await expect(second.getByRole('dialog')).toBeVisible()
    // The bill reads as closed before the till has heard from the bank.
    const closed = { ...(await bill(api, sessionId)), status: 'CLOSED', balance: 0 }
    await second.route(`**/api/table-sessions/${sessionId}`, (r) => r.fulfill({ json: closed }))
    await second.waitForTimeout(7000)
    expect(new URL(second.url()).pathname).toBe('/pos/settle')
    paid = true
    await expect(second.locator('iframe[src*="/receipt?session="]').first()).toBeAttached({ timeout: 10_000 })
    await expect(second.getByText(/Another till got there first/)).toBeHidden()
})
