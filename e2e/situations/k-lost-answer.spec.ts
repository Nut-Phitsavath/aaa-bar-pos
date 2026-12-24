// K. The server saved it, the till never heard back, and staff press again.
import { test, expect, newNight, makeTable, openTab, sendRound, bill, stock, ingredient, expectStatus, newDevice, MANAGER, MGR, keypad, tap } from './kit.ts'

/** The next POST to url reaches the server; the till never gets the answer. */
async function loseOneAnswer(page: any, url: string) {
    let lost = false
    await page.route(url, async (r: any) => {
        if (lost || r.request().method() !== 'POST') return r.continue()
        lost = true
        await r.fetch()
        await r.abort()
    })
}
const failed = (page: any, part: string) =>
    page.waitForEvent('requestfailed', (r: any) => r.url().includes(part) && r.method() === 'POST')
const AGAIN = /Already recorded/
const amounts = async (api: any, id: string) => (await bill(api, id)).payments.map((p: any) => p.amount)

async function tableWith(api: any, id: string, date: string, lines: { item: string, qty: number }[]) {
    await newNight(api, null as any, date)
    const { tableId } = await makeTable(api, id)
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', lines)
    return { tableId, sessionId }
}

/** The till can't re-read the bill either, so only the server can catch the repeat. */
async function offline(page: any, sessionId: string) {
    const url = `**/api/table-sessions/${sessionId}`
    await page.route(url, (r: any) => r.abort())
    const reread = page.waitForEvent('requestfailed', (r: any) => r.url().endsWith(`/api/table-sessions/${sessionId}`))
    // Only back online once the till's own re-read has failed too.
    return async () => { await reread; await page.unroute(url) }
}

test('K1 cash: a repeated tap is recorded once, the next guest paying the same still counts', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K1', '2027-03-01', [{ item: 'Heineken', qty: 4 }])
    await till.goto(`/pos/settle?session=${sessionId}`)
    const cash = till.getByRole('button', { name: 'Cash', exact: true })
    await keypad(till, '60')
    await loseOneAnswer(till, '**/payments')
    const online = await offline(till, sessionId)
    const lost = failed(till, '/payments')
    await cash.tap()
    await lost
    await expect(cash).toBeEnabled()
    await online()
    await cash.tap()
    await expect.soft(till.getByText(AGAIN)).toBeVisible()
    expect(await amounts(api, sessionId)).toEqual([60])
    await keypad(till, '60')
    await cash.tap()
    await expect.poll(() => amounts(api, sessionId)).toEqual([60, 60])
})

test('K11 cash: a retry answered "signed out" does not make the next press a new payment', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K11', '2027-03-11', [{ item: 'Heineken', qty: 4 }])
    await till.goto(`/pos/settle?session=${sessionId}`)
    const cash = till.getByRole('button', { name: 'Cash', exact: true })
    await keypad(till, '60')
    let posts = 0
    await till.route('**/payments', async (r: any) => {
        if (r.request().method() !== 'POST') return r.continue()
        posts++
        if (posts === 1) { await r.fetch(); return r.abort() }
        if (posts === 2) return r.fulfill({ status: 401, json: { error: 'Not signed in' } })
        return r.continue()
    })
    const online = await offline(till, sessionId)
    await cash.tap()
    await online()
    await expect(cash).toBeEnabled()
    await cash.tap()
    await expect.poll(() => posts).toBe(2)
    await expect(cash).toBeEnabled()
    await cash.tap()
    await expect(till.getByText(AGAIN)).toBeVisible()
    expect(await amounts(api, sessionId)).toEqual([60])
})

test('K2 cash: after a lost answer the bill shows the payment, after a reload too', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K2', '2027-03-02', [{ item: 'Heineken', qty: 4 }])
    await till.goto(`/pos/settle?session=${sessionId}`)
    const cash = till.getByRole('button', { name: 'Cash', exact: true })
    await keypad(till, '60')
    await loseOneAnswer(till, '**/payments')
    const online = await offline(till, sessionId)
    const lost = failed(till, '/payments')
    await cash.tap()
    await lost
    await online()
    await till.reload()
    await expect.soft(till.getByText('The payment was saved')).toBeVisible()
    await keypad(till, '60')
    await cash.tap()
    await expect.poll(() => amounts(api, sessionId)).toEqual([60, 60])
})

test('K10 cash: with the till still online, a lost answer is found at once and the bill is not re-read over and over', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K10', '2027-03-10', [{ item: 'Heineken', qty: 4 }])
    await till.goto(`/pos/settle?session=${sessionId}`)
    const cash = till.getByRole('button', { name: 'Cash', exact: true })
    await keypad(till, '60')
    await loseOneAnswer(till, '**/payments')
    await cash.tap()
    await expect(till.getByText('The payment was saved')).toBeVisible()
    let reads = 0
    till.on('request', (r: any) => { if (r.url().endsWith(`/api/table-sessions/${sessionId}`)) reads++ })
    await till.waitForTimeout(3000)
    expect(reads).toBeLessThan(3)
    await keypad(till, '60')
    await cash.tap()
    await expect.poll(() => amounts(api, sessionId)).toEqual([60, 60])
})

test('K3 transfer: a second "Transfer received" records it once', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K3', '2027-03-03', [{ item: 'Heineken', qty: 4 }])
    await till.goto(`/pos/settle?session=${sessionId}`)
    await keypad(till, '60')
    await tap(till, 'Bank transfer')
    await loseOneAnswer(till, '**/payments')
    const online = await offline(till, sessionId)
    const lost = failed(till, '/payments')
    await tap(till, 'Transfer received')
    await lost
    await online()
    await tap(till, 'Transfer received')
    await expect.soft(till.getByText(AGAIN)).toBeVisible()
    expect(await amounts(api, sessionId)).toEqual([60])
})

test('K4 tab: a repeated part payment is taken once', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K4', '2027-03-04', [{ item: 'Heineken', qty: 4 }])
    const customer = await expectStatus(await api.post('/api/customers', { data: { name: 'K4 Guest', phone: '02055500004' } }), 201)
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/pay-later`, { data: { customerId: customer.id, ...MGR } }), 200)
    await till.goto('/tabs')
    await till.getByText('K4 Guest').first().click()
    await till.getByRole('button', { name: /Take Payment/ }).click()
    const dialog = till.getByRole('dialog')
    await dialog.locator('input').fill('60')
    await loseOneAnswer(till, '**/settle-tab')
    const take = dialog.getByRole('button', { name: 'Take Payment' })
    const lost = failed(till, '/settle-tab')
    await take.click()
    await lost
    await take.click()
    await expect.soft(till.getByText(AGAIN)).toBeVisible()
    expect(await amounts(api, sessionId)).toEqual([60])
})

test('K5 delivery, move and deduct are each booked once', async ({ api, browser }) => {
    test.setTimeout(300_000)
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    const figures = async () => [await stock(api, rb.name, 'main'), await stock(api, rb.name)]
    const set = (store: string, actualStock: number) =>
        api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock, store, reason: 'OTHER' } })
    await expectStatus(await api.post('/api/settings', { data: { stock_mode: 'two' } }), 200)
    const office = await newDevice(browser, MANAGER)
    office.setDefaultTimeout(30_000)
    try {
        await set('MAIN', 0); await set('SUB', 0)
        await office.goto('/inventory')
        await office.getByRole('tab', { name: 'Big warehouse' }).click()
        const row = office.getByRole('row').filter({ hasText: rb.name })
        const dialog = office.getByRole('dialog')
        const twice = async (url: string, button: any) => {
            await loseOneAnswer(office, `**/api/inventory/${url}`)
            const lost = failed(office, url)
            await button.click()
            await lost
            await button.click()
            await expect.soft(office.getByText(AGAIN).first()).toBeVisible()
            await expect(dialog).toBeHidden()
        }

        await row.getByRole('button', { name: 'In', exact: true }).click()
        await dialog.locator('input').first().fill('10')
        await twice('deposit', dialog.getByRole('button', { name: 'Deposit Stock' }))
        expect(await figures()).toEqual([10 * per, 0])

        await row.getByRole('button', { name: 'Move', exact: true }).click()
        await dialog.getByLabel(`Quantity ${rb.name}`).fill('4')
        await twice('move', dialog.getByRole('button', { name: 'Move', exact: true }))
        expect(await figures()).toEqual([6 * per, 4 * per])

        await row.getByRole('button', { name: 'Deduct', exact: true }).click()
        await dialog.locator('input').first().fill('2')
        await dialog.getByRole('button', { name: 'Broken' }).click()
        await twice('deduct', dialog.getByRole('button', { name: /^Deduct/ }))
        expect(await figures()).toEqual([4 * per, 4 * per])
    } finally {
        await office.context().close()
        await set('MAIN', 0)
        await expectStatus(await api.post('/api/settings', { data: { stock_mode: 'single' } }), 200)
    }
})

test('K6 a count sheet sent again neither undoes a later delivery nor is filed twice', async ({ api, browser }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    const counts = async () => (await expectStatus(await api.get('/api/inventory/stock-count'), 200) as any[]).filter((c) => c.ingredientId === rb.id).length
    const office = await newDevice(browser, MANAGER)
    try {
        const before = await counts()
        await office.goto('/inventory/count')
        await office.getByLabel(new RegExp('^Red Bull \\(can\\) — Counted')).first().fill('7')
        await office.getByRole('button', { name: 'Submit count' }).click()
        await loseOneAnswer(office, '**/api/inventory/stock-count')
        const confirm = office.getByRole('alertdialog').getByRole('button', { name: 'Confirm' })
        const lost = failed(office, 'stock-count')
        await confirm.click()
        await lost
        await expectStatus(await api.post('/api/inventory/deposit', { data: { ingredientId: rb.id, quantity: per } }), 200)
        await office.getByRole('button', { name: 'Submit count' }).click()
        await confirm.click()
        await expect.soft(office.getByText(AGAIN).first()).toBeVisible()
        expect(await stock(api, rb.name)).toBe(8 * per)
        expect(await counts()).toBe(before + 1)
    } finally { await office.context().close() }
})

async function tableOps(till: any, sessionId: string, tab: 'Split' | 'Send') {
    await till.goto(`/pos?session=${sessionId}`)
    await till.getByRole('button', { name: 'Table', exact: true }).click()
    const dialog = till.getByRole('dialog')
    await dialog.getByRole('button', { name: tab }).first().click()
    await dialog.locator('button[aria-pressed]').first().click()
    await dialog.getByRole('button', { name: 'Take one fewer' }).click()
    await dialog.getByRole('button', { name: 'Take one fewer' }).click()
    return dialog
}

test('K7 split: pressing Split again does not move another drink', async ({ api, till }) => {
    const { tableId, sessionId } = await tableWith(api, 'K7', '2027-03-07', [{ item: 'Heineken', qty: 3 }])
    const dialog = await tableOps(till, sessionId, 'Split')
    const split = dialog.getByRole('button', { name: 'Split', exact: true }).last()
    await loseOneAnswer(till, '**/split')
    const lost = failed(till, '/split')
    await split.click()
    await lost
    await split.click()
    await expect.soft(till.getByText(AGAIN)).toBeVisible()
    expect((await bill(api, sessionId)).total).toBe(120)
    const tables = await expectStatus(await api.get('/api/tables'), 200) as any[]
    expect(tables.find((t) => t.id === tableId).sessions.length).toBe(2)
})

test('K8 send: tapping the other table again does not send another drink', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K8', '2027-03-08', [{ item: 'Heineken', qty: 3 }])
    const other = await openTab(api, (await makeTable(api, 'K8b')).tableId)
    await sendRound(api, other.sessionId, 'Nok', [{ item: 'Tiger', qty: 1 }])
    const dialog = await tableOps(till, sessionId, 'Send')
    const target = dialog.getByRole('button', { name: /S-K8b/ })
    await loseOneAnswer(till, '**/send-lines')
    const lost = failed(till, '/send-lines')
    await target.click()
    await lost
    await target.click()
    await expect.soft(till.getByText(AGAIN)).toBeVisible()
    expect((await bill(api, sessionId)).total).toBe(120)
    expect((await bill(api, other.sessionId)).total).toBe(115)
})

test('K9 exchange: pressing Exchange again swaps one bottle, not two', async ({ api, till }) => {
    const { sessionId } = await tableWith(api, 'K9', '2027-03-09', [{ item: 'Heineken Bucket (5)', qty: 1 }])
    await till.goto(`/pos?session=${sessionId}`)
    await till.getByRole('button', { name: 'Exchange', exact: true }).click()
    const dialog = till.getByRole('dialog')
    await dialog.getByRole('button', { name: /^Taking out Heineken/ }).click()
    await dialog.getByRole('button', { name: 'Add Beer Lao', exact: true }).click()
    const go = dialog.getByRole('button', { name: 'Confirm' })
    await loseOneAnswer(till, '**/swap')
    const lost = failed(till, '/swap')
    await go.click()
    await lost
    await go.click()
    await expect.soft(till.getByText(AGAIN)).toBeVisible()
    const line = (await bill(api, sessionId)).orders[0].items[0]
    const held = await expectStatus(await api.get(`/api/order-items/${line.id}/swap`), 200)
    expect(held.swaps.length).toBe(1)
})
