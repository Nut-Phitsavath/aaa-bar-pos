// H. The two Relay tasks as staff see them: the Z slip and the warehouse screens.
import { test, expect, newNight, makeTable, openTab, sendRound, bill, stock, ingredient, expectStatus, newDevice, signIn, MANAGER, STAFF, MGR } from './kit.ts'

test('H1 the Z slip shows no voided or refunded rows and its totals still add up', async ({ api, till }) => {
    const shift = await newNight(api, till, '2027-03-01', 500)
    // 2 Heineken paid then refunded, 1 Tiger voided, 1 Beer Lao paid and kept.
    const paidTab = async (table: string, item: string, qty: number) => {
        const { sessionId } = await openTab(api, (await makeTable(api, table)).tableId)
        await sendRound(api, sessionId, 'Nok', [{ item, qty }])
        const { total } = await bill(api, sessionId)
        await expectStatus(await api.post(`/api/table-sessions/${sessionId}/payments`, { data: { method: 'CASH', amount: total } }), 200)
        return (await bill(api, sessionId)).payments[0].id as string
    }
    const refunded = await paidTab('H1a', 'Heineken', 2)
    await expectStatus(await api.post(`/api/payments/${refunded}/refund`, { data: { reason: 'charged twice', ...MGR } }), 200)
    await paidTab('H1b', 'Beer Lao', 1)
    const voided = await openTab(api, (await makeTable(api, 'H1c')).tableId)
    const round = await sendRound(api, voided.sessionId, 'Nok', [{ item: 'Tiger', qty: 1 }])
    const line = (await bill(api, voided.sessionId)).orders[0].items[0].id
    await expectStatus(await api.post(`/api/orders/${round.orderId}/void`, {
        data: { itemIds: [line], reason: 'CUSTOMER_CHANGED', ...MGR },
    }), 200)

    const z = await expectStatus(await api.get(`/api/reports/z?shift=${shift.id}`), 200)
    expect({ net: z.net, received: z.received, expected: z.expectedCash, voids: z.voids.count, refunds: z.refunds.count })
        .toEqual({ net: 45, received: 45, expected: 545, voids: 1, refunds: 1 })

    await till.goto(`/receipt/z?shift=${shift.id}`)
    const slip = till.locator('#printable-receipt')
    await expect(slip).toContainText('Net Sales45')
    await expect(slip).toContainText('545')
    await expect(slip).not.toContainText(/void|refund/i)
    await till.screenshot({ path: 'test-results/h1-z-slip.png', fullPage: true })
})

test('H3 on an upright tablet the settle keypad keeps finger-sized keys', async ({ api, till }) => {
    await newNight(api, till, '2027-03-02')
    const { sessionId } = await openTab(api, (await makeTable(api, 'H3')).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 1 }])
    await till.setViewportSize({ width: 820, height: 1180 })
    await till.goto(`/pos/settle?session=${sessionId}`)
    const key = till.getByRole('button', { name: '7', exact: true })
    await expect.poll(async () => (await key.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(64)
    expect(await till.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820)
})

test('H4 changing the kip rate leaves a closed bill at the rate it was paid at, and staff cannot change it', async ({ api, till }) => {
    await newNight(api, till, '2027-03-03')
    const { sessionId } = await openTab(api, (await makeTable(api, 'H4')).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 1 }])
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/payments`, { data: { method: 'CASH', amount: 45 } }), 200)
    const closed = await bill(api, sessionId)
    const staff = await signIn(STAFF.username, STAFF.pin)
    await expectStatus(await staff.post('/api/settings', { data: { rate_lak: '900' } }), 403)
    try {
        await expectStatus(await api.post('/api/settings', { data: { rate_lak: '900' } }), 200)
        expect((await bill(api, sessionId)).fxRateLAK).toBe(closed.fxRateLAK)
        expect(closed.fxRateLAK).not.toBe(900)
    } finally {
        await api.post('/api/settings', { data: { rate_lak: String(closed.fxRateLAK) } })
        await staff.dispose()
    }
})

test('H5 USD on the bill: off by default, nothing without a rate, and a closed bill keeps the rate it was paid at', async ({ api, till }) => {
    await newNight(api, till, '2027-03-04')
    const open = async (name: string) => {
        const { sessionId } = await openTab(api, (await makeTable(api, name)).tableId)
        await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 1 }]) // 45 baht
        return sessionId
    }
    const set = (data: Record<string, string>) => api.post('/api/settings', { data }).then(r => expectStatus(r, 200))
    const receipt = async (id: string) => {
        await till.goto(`/receipt?session=${id}`)
        await expect(till.locator('#printable-receipt')).toContainText('45 ฿')
        return till.locator('#printable-receipt')
    }
    const id = await open('H5a')
    try {
        await expect(await receipt(id)).not.toContainText('$')
        await set({ show_usd: 'true', rate_usd: '' })
        await expect(await receipt(id)).not.toContainText('$')

        await set({ rate_usd: '35' }) // 45 / 35 = 1.2857
        await expect(await receipt(id)).toContainText('$1.29')
        await till.goto(`/pos/settle?session=${id}`)
        await expect(till.getByText('1 $ = 35 ฿')).toBeVisible()
        await expect(till.getByText('$1.29', { exact: true })).toBeVisible()
        await till.screenshot({ path: 'test-results/h5-settle.png' })

        await expectStatus(await api.post(`/api/table-sessions/${id}/payments`, { data: { method: 'CASH', amount: 45 } }), 200)
        await set({ rate_usd: '40' })
        await expect(await receipt(id)).toContainText('$1.29')
        await till.screenshot({ path: 'test-results/h5-receipt.png' })
        await set({ show_usd: 'false' })
        await expect(await receipt(id)).toContainText('$1.29')

        // Paid with the switch off: no dollars then, and none after it is turned on.
        const off = await open('H5b')
        await expectStatus(await api.post(`/api/table-sessions/${off}/payments`, { data: { method: 'CASH', amount: 45 } }), 200)
        await set({ show_usd: 'true' })
        await expect(await receipt(off)).not.toContainText('$')
    } finally {
        await set({ show_usd: 'false', rate_usd: '' })
    }
})

test('H6 the manager turns USD on and types the rate in Settings', async ({ api, browser }) => {
    const office = await newDevice(browser, MANAGER)
    try {
        await office.goto('/settings')
        await office.getByRole('switch', { name: 'Show USD on bills' }).click()
        await office.getByLabel('1 USD = ? THB').fill('35.5')
        await office.getByRole('button', { name: /Save Global Settings/ }).click()
        await expect.poll(async () => {
            const s = await expectStatus(await api.get('/api/settings'), 200)
            return [s.show_usd, s.rate_usd]
        }).toEqual(['true', '35.5'])
        await office.screenshot({ path: 'test-results/h6-settings.png', fullPage: true })
    } finally {
        await office.context().close()
        await api.post('/api/settings', { data: { show_usd: 'false', rate_usd: '' } })
    }
})

test('H2 the manager receives into Big, is refused moving too much, moves, and a sale comes off Small', async ({ api, browser }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    const set = (store: 'MAIN' | 'SUB', actualStock: number) =>
        api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock, store, reason: 'OTHER' } })
    const mode = (stock_mode: string) => api.post('/api/settings', { data: { stock_mode } })
    const figures = async () => ({ big: (await stock(api, rb.name, 'main')) / per, small: (await stock(api, rb.name)) / per })
    await expectStatus(await mode('two'), 200)
    const office = await newDevice(browser, MANAGER)
    try {
        await expectStatus(await set('MAIN', 0), 200)
        await expectStatus(await set('SUB', 0), 200)
        await office.goto('/inventory')
        await office.getByRole('tab', { name: /Big warehouse/ }).click()
        const row = office.getByRole('row').filter({ hasText: rb.name })

        await row.getByRole('button', { name: 'In', exact: true }).click()
        const receive = office.getByRole('dialog')
        await receive.locator('input').first().fill('10')
        await receive.getByRole('button', { name: 'Deposit Stock' }).click()
        await expect(receive).toBeHidden()
        await expect.poll(figures).toEqual({ big: 10, small: 0 })

        await row.getByRole('button', { name: 'Move', exact: true }).click()
        const move = office.getByRole('dialog')
        const qty = move.getByLabel(`Quantity ${rb.name}`)
        const send = move.getByRole('button', { name: 'Move', exact: true })
        await qty.fill('11')
        await expect(send).toBeDisabled()
        await office.screenshot({ path: 'test-results/h2-move-refused.png' })
        await qty.fill('4')
        await send.click()
        await expect(move).toBeHidden()
        await expect.poll(figures).toEqual({ big: 6, small: 4 })

        const { sessionId } = await openTab(api, (await makeTable(api, 'H2')).tableId)
        await sendRound(api, sessionId, 'Nok', [{ item: 'Red Bull', qty: 1 }])
        await expect.poll(figures).toEqual({ big: 6, small: 3 })
    } finally {
        await office.context().close()
        await set('MAIN', 0)
        await mode('single')
    }
})
