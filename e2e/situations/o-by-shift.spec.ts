// O. The owner's users, 25 Dec 2026: stock, reports and dashboard read shift by
// shift, a count stays on Inventory, and Bill history is a tick Staff does not have.
import type { Page } from '@playwright/test'
import {
    test, expect, newNight, currentShift, closeShift, makeTable, openTab, sendRound, bill, pay, ingredient, expectStatus,
    newDevice, openTill, signIn, setClock, setLanguage, MANAGER, STAFF,
} from './kit.ts'

const mode = async (api: any, stock_mode: string) => expectStatus(await api.post('/api/settings', { data: { stock_mode } }), 200)
const setStore = async (api: any, id: string, store: 'MAIN' | 'SUB', actualStock: number) =>
    expectStatus(await api.post('/api/inventory/shop-adjust', { data: { ingredientId: id, actualStock, store, reason: 'OTHER' } }), 200)
const move = async (api: any, id: string, quantity: number, direction = 'TO_SMALL') =>
    expectStatus(await api.post('/api/inventory/move', { data: { ingredientId: id, quantity, direction } }), 200)
/** A table served and paid in cash, so nothing holds the shift open. */
async function sell(api: any, name: string, item: string, qty: number) {
    const { sessionId } = await openTab(api, (await makeTable(api, name)).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item, qty }])
    const { balance } = await bill(api, sessionId)
    for (const r of await pay(api, sessionId, [{ method: 'CASH', amount: balance }])) await expectStatus(r, 200)
}
const endShift = async (api: any) => expectStatus(await closeShift(api, (await currentShift(api)).id, 0), 200)
const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) })
const figures = async (r: ReturnType<typeof row>) => (await r.getByRole('cell').allInnerTexts()).slice(1).map((s) => s.replace(/[^\d+−-]/g, ''))

test.use({ actionTimeout: 20_000 })

test('O1 Inventory by shift: start, transfer, sold, left; a range adds them up and opens into its shifts', async ({ api, page }) => {
    test.setTimeout(300_000)
    await newNight(api, page, '2028-03-01')
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    await mode(api, 'two')
    // What the first shift opened with, before this test sets its own.
    const startOfFirst = String(Math.round((rb.subStock / per) * 100) / 100).replace('.', '')
    try {
        await setStore(api, rb.id, 'MAIN', 40 * per)
        await setStore(api, rb.id, 'SUB', 10 * per)
        await sell(api, 'O1a', 'Red Bull', 3)
        await endShift(api)

        // Moved while closed: the next shift's first move.
        await setClock(api, page, '2028-03-02T15:00')
        await move(api, rb.id, 5 * per)
        await newNight(api, page, '2028-03-02')
        await move(api, rb.id, 4 * per)
        await move(api, rb.id, per, 'TO_BIG')
        await sell(api, 'O1b', 'Red Bull', 2)
        // A delivery is in what is left, but is not one of the figures.
        await expectStatus(await api.post('/api/inventory/deposit', { data: { ingredientId: rb.id, quantity: 6 * per } }), 200)

        await openTill(page, MANAGER)
        await page.setViewportSize({ width: 1366, height: 768 })
        await page.goto('/inventory')
        await page.getByRole('button', { name: 'By shift', exact: true }).tap()
        await expect(row(page, 'Red Bull (can)')).toBeVisible()
        expect(await figures(row(page, 'Red Bull (can)'))).toEqual(['7', '+8', '−2', '13'])
        const moves = page.getByRole('row', { name: / → / })
        await expect(moves).toHaveText([/^15:00 · Big warehouse → Small warehouse\+5 /, /Big warehouse → Small warehouse\+4 /, /Small warehouse → Big warehouse−1 /])
        await page.screenshot({ path: 'test-results/o1-shift.png' })

        await page.getByRole('tab', { name: 'Big warehouse' }).tap()
        await expect(page.getByRole('columnheader', { name: 'To Small warehouse' })).toBeVisible()
        expect(await figures(row(page, 'Red Bull (can)'))).toEqual(['40', '−8', '38'])
        await page.getByRole('tab', { name: 'Small warehouse' }).tap()

        // Both nights.
        await page.getByRole('button', { name: 'Select Date Range' }).tap()
        await page.getByRole('button', { name: /March 1st, 2028/ }).tap()
        await page.keyboard.press('Escape')
        const total = row(page, 'Red Bull (can)')
        await expect(total.getByRole('button')).toBeVisible()
        expect(await figures(total)).toEqual([startOfFirst, '+8', '−5', '13'])
        await total.getByRole('button').tap()
        expect(await figures(page.getByRole('row', { name: /^01\/03/ }))).toEqual([startOfFirst, '-', '−3', '7'])
        expect(await figures(page.getByRole('row', { name: /^02\/03/ }))).toEqual(['7', '+8', '−2', '13'])
        await expect(moves).toHaveCount(3)

        // One of them, from the list.
        await page.getByRole('group', { name: 'Shift' }).getByRole('button', { name: /^01\/03/ }).tap()
        await expect(row(page, 'Red Bull (can)')).toBeVisible()
        await expect(row(page, 'Red Bull (can)').getByRole('button')).toHaveCount(0)
        expect((await figures(row(page, 'Red Bull (can)')))[2]).toBe('−3')

        // In Lao there is no MAIN or SUB left, also under an item in the current list.
        await setLanguage(api, 'lo')
        await page.goto('/inventory')
        await page.getByRole('button', { name: 'ປະຫວັດສິນຄ້າ' }).first().tap()
        await expect(page.getByRole('columnheader', { name: 'ໂອນຈາກສາງໃຫຍ່' })).toBeVisible()
        // One item opens on the shift that is open; the older ones are a tap away.
        const itemShifts = page.getByRole('region', { name: /^ປະຫວັດສິນຄ້າ/ }).getByRole('row', { name: /^\d\d\/\d\d/ })
        await expect(itemShifts).toHaveCount(1)
        await expect(itemShifts).toContainText('– ປັດຈຸບັນ')
        const left = (await itemShifts.getByRole('cell').last().boundingBox())!
        expect(left.x + left.width, 'the last figure is on the screen').toBeLessThanOrEqual(1366)
        await page.screenshot({ path: 'test-results/o1-item.png' })
        await page.getByRole('button', { name: '30 ມື້' }).tap()
        expect(await itemShifts.count()).toBeGreaterThan(1)
        await expect(page.getByText(/\b(MAIN|SUB)\b/)).toHaveCount(0)
        for (const [width, height] of [[1366, 768], [820, 1180], [390, 844]]) {
            await page.setViewportSize({ width, height })
            await page.goto('/inventory')
            await page.getByRole('button', { name: 'ຍ້ອນຫຼັງຕາມກະ' }).tap()
            await expect(page.getByRole('columnheader', { name: 'ຕອນເປີດກະ' })).toBeVisible()
            await page.screenshot({ path: `test-results/o1-lao-${width}.png` })
        }
    } finally {
        await setLanguage(api, 'en')
        await setStore(api, rb.id, 'MAIN', 0)
        await mode(api, 'single')
    }
})

test('O2 a submitted count stays on Inventory', async ({ api, page }) => {
    await newNight(api, page, '2028-03-04')
    await openTill(page, MANAGER)
    await page.goto('/inventory/count')
    await page.getByLabel(/^Red Bull \(can\) — Counted/).first().fill('7')
    await page.getByRole('button', { name: 'Submit count' }).tap()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Confirm' }).tap()
    await expect(page).toHaveURL(/\/inventory$/)
})

test('O3 Reports open on today, one tap shows the open shift, dates list their shifts, and a count sent after closing belongs to the shift that closed', async ({ api, page }) => {
    const first = await newNight(api, page, '2028-03-06')
    await sell(api, 'O3a', 'Tiger', 2)
    await endShift(api)
    const tiger = await ingredient(api, 'Tiger (bottle)').catch(async () => ingredient(api, 'Red Bull (can)'))
    await setClock(api, page, '2028-03-07T02:00')
    await expectStatus(await api.post('/api/inventory/stock-count', { data: { counts: [{ ingredientId: tiger.id, actualStock: 3 }] } }), 200)
    const second = await newNight(api, page, '2028-03-07')
    await sell(api, 'O3b', 'Tiger', 1)

    await openTill(page, MANAGER)
    const asked = page.waitForRequest((r) => r.url().includes('/api/reports/analytics'))
    await page.goto('/reports')
    const range = await (await page.request.get('/api/shifts/range?startDate=2028-03-06T00:00:00.000Z&endDate=2028-03-08T00:00:00.000Z')).json()
    expect(range.shifts.map((s: any) => s.id)).toEqual([first.id, second.id])
    expect(range.current.id).toBe(second.id)
    expect(new URL((await asked).url()).searchParams.get('startDate')).toBe(range.current.startTime)
    await expect(page.getByRole('button', { name: /TODAY/i })).toHaveAttribute('aria-pressed', 'true')
    const now = page.getByRole('button', { name: /^Open shift/ })
    await now.tap()
    await expect(now).toHaveAttribute('aria-pressed', 'true')
    await expect(now).toContainText(/\d\d:\d\d – now$/)
    await expect(page.getByText('Shift sales')).toBeVisible()
    await page.screenshot({ path: 'test-results/o3-reports.png' })

    await page.getByRole('tab', { name: 'Stock variance' }).tap()
    const counted = page.getByRole('row').filter({ hasText: tiger.name })
    await expect(page.getByText(/No counts/i)).toBeVisible()
    await expect(counted).toHaveCount(0)
    await page.getByRole('button', { name: 'Select Date Range' }).tap()
    await page.getByRole('button', { name: /March 6th, 2028/ }).tap()
    await page.keyboard.press('Escape')
    const shifts = page.getByRole('group', { name: 'Shift' }).getByRole('button')
    await expect(shifts).toHaveText([/All shifts/, /^07\/03/, /^06\/03/])
    await shifts.nth(2).tap()
    await expect(counted).toHaveCount(1)
    // Looking never closes it.
    expect((await currentShift(api)).id).toBe(second.id)
    for (const [width, height] of [[820, 1180], [390, 844]]) {
        await page.setViewportSize({ width, height })
        // Loaded at this size, as a phone would: the side menu starts as a rail.
        await page.reload()
        const box = (await now.boundingBox())!
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width, 'the open shift button ends inside the screen').toBeLessThanOrEqual(width)
        await page.screenshot({ path: `test-results/o3-reports-${width}.png` })
    }
})

test('O4 the Dashboard counts this shift only, and lists every product it sold', async ({ api, page }) => {
    await newNight(api, page, '2028-03-09')
    await sell(api, 'O4a', 'Heineken', 5)
    await endShift(api)
    // The same calendar day: by date the two shifts would have been one.
    await setClock(api, page, '2028-03-09T21:00')
    await expectStatus(await api.post('/api/shifts', { data: { startCash: 0, managerUsername: MANAGER.username, managerPin: MANAGER.pin } }), 200)
    await sell(api, 'O4b', 'Tiger', 2)
    const stats = await expectStatus(await api.get('/api/dashboard/stats'), 200)
    expect(stats.topItems).toEqual([{ name: 'Tiger', sold: 2, revenue: 110 }])
    expect(stats.summary[0].value).toBe(110)

    await openTill(page, MANAGER)
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { name: 'Products sold' })).toBeVisible()
    await expect(page.getByRole('listitem').filter({ hasText: 'Tiger' })).toContainText('2')
    await expect(page.getByRole('listitem').filter({ hasText: 'Heineken' })).toHaveCount(0)
    for (const [width, height] of [[1366, 768], [820, 1180], [390, 844]]) {
        await page.setViewportSize({ width, height })
        await page.screenshot({ path: `test-results/o4-dashboard-${width}.png`, fullPage: true })
    }
})

test('O6 Reports: each product once, and a stock move says which warehouse it left; a one-warehouse till has no such column', async ({ api, page }) => {
    await newNight(api, page, '2028-03-11')
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    await sell(api, 'O6a', 'Tiger', 3)
    await sell(api, 'O6b', 'Heineken', 1)
    await mode(api, 'two')
    try {
        await setStore(api, rb.id, 'MAIN', 40 * per)
        await move(api, rb.id, 5 * per)
        await move(api, rb.id, 2 * per, 'TO_BIG')

        await openTill(page, MANAGER)
        await page.setViewportSize({ width: 1366, height: 768 })
        await page.goto('/reports')
        await page.getByRole('tab', { name: 'Product Performance' }).tap()
        const list = page.getByRole('row').filter({ hasText: /Tiger|Heineken/ })
        await expect(list).toHaveText([/^Tiger[^]*\s3\s+165 ฿\s+73\.3%$/, /^Heineken[^]*\s1\s+60 ฿\s+26\.7%$/], { useInnerText: true })
        await page.getByRole('button', { name: 'Low Performance' }).tap()
        await expect(list).toHaveText([/^Heineken/, /^Tiger/])
        await page.getByRole('button', { name: /^Trash Items/ }).tap()
        const mojito = page.getByRole('listitem').filter({ hasText: 'Mojito' })
        await expect(mojito).toContainText('150')
        await expect(page.getByRole('listitem').filter({ hasText: 'Tiger' })).toHaveCount(0)

        await page.getByRole('tab', { name: 'Inventory' }).tap()
        const cans = page.getByRole('row').filter({ hasText: 'Red Bull (can)' })
        await expect(cans.filter({ hasText: 'Small warehouse → Big warehouse' })).toHaveCount(1)
        await expect(cans.filter({ hasText: 'Big warehouse → Small warehouse' })).toHaveCount(1)
        await expect(page.getByRole('table').getByText(/^(MOVE|SALE|SHOP_ADJUST)$|order [0-9a-f]{8}-/)).toHaveCount(0)
    } finally {
        await setStore(api, rb.id, 'MAIN', 0)
        await mode(api, 'single')
    }
    await page.reload()
    await page.getByRole('tab', { name: 'Inventory' }).tap()
    await expect(page.getByRole('row').filter({ hasText: 'Tiger' }).first()).toBeVisible()
    await expect(page.getByRole('columnheader', { name: 'Warehouse' })).toHaveCount(0)
})

test('O5 Staff has no Bill history until the owner ticks it on the roles page', async ({ page, browser }) => {
    const owner = await signIn('admin', '1675')
    const staff = await signIn(STAFF.username, STAFF.pin)
    const { roles } = await expectStatus(await owner.get('/api/access-roles'), 200)
    const role = roles.find((r: any) => r.isDefault)
    expect(role.pages).not.toContain('orders')
    expect(roles.find((r: any) => r.id === 'role-manager').pages).toContain('orders')
    await openTill(page)
    await expect(page.getByRole('link', { name: 'Tables' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Bill history' })).toHaveCount(0)
    await page.goto('/orders')
    await expect(page).toHaveURL(/\/tables/)
    expect((await staff.get('/api/bills')).status()).toBe(403)

    const office = await newDevice(browser, { username: 'admin', pin: '1675' })
    try {
        await office.goto('/users')
        await office.getByRole('tab', { name: /roles/i }).tap()
        await office.locator('div.border-b', { has: office.getByRole('heading', { name: 'Staff', exact: true }) }).getByRole('button', { name: 'Edit' }).tap()
        const tick = office.getByRole('switch', { name: 'Bill history' })
        await expect(tick).not.toBeChecked()
        await office.screenshot({ path: 'test-results/o5-roles.png' })
        await tick.tap()
        await office.getByRole('dialog').getByRole('button', { name: 'Save' }).tap()
        // The proxy may hold the old ticks for up to 15 s.
        await expect(async () => {
            await page.goto('/orders')
            await expect(page).toHaveURL(/\/orders/, { timeout: 2_000 })
        }).toPass({ timeout: 30_000, intervals: [3_000] })
    } finally {
        await expectStatus(await owner.put(`/api/access-roles/${role.id}`, { data: { name: role.name, pages: role.pages, canApprove: false, canManageStaff: false } }), 200)
        await office.context().close()
        await owner.dispose()
        await staff.dispose()
    }
})
