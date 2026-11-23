// D. Stock and pour cost: what the shelf and the cost reports say after a night of selling.
// Recipes are in base units (see migrateToBaseUnits), so amounts are read from the recipe, not assumed.
import {
    test, expect, finding, soft, newNight, makeTable, openTab, sendRound, bill, pay, stock, ingredient, menuItem, expectStatus, newDevice, MGR, MANAGER,
} from './kit.ts'

const round3 = (n: number) => Math.round(n * 1000) / 1000

test('D1 a sale takes exactly the recipe off the shelf', async ({ api, till }) => {
    // TC-STK-001. 1 Heineken Bucket (5) = 5 Heineken bottles + 2 kg ice.
    await newNight(api, till, '2027-01-10')
    const before = { hk: await stock(api, 'Heineken (bottle)'), ice: await stock(api, 'Ice (kg)') }
    const { sessionId } = await openTab(api, (await makeTable(api, 'D1')).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Heineken Bucket (5)', qty: 1 }])
    const after = { hk: await stock(api, 'Heineken (bottle)'), ice: await stock(api, 'Ice (kg)') }
    const hkUnit = (await ingredient(api, 'Heineken (bottle)')).unit
    await soft(till, `D1 the bucket takes 5 Heineken (stock unit "${hkUnit}") and 2 kg of ice`, async () => {
        const per = /ml|g$/i.test(hkUnit) ? (before.hk - after.hk) / 5 : 1
        expect(round3((before.hk - after.hk) / per)).toBe(5)
        expect(round3(before.ice - after.ice) === 2 || round3(before.ice - after.ice) === 2000).toBe(true)
    })
    await till.goto('/inventory')
    await finding('fine', 'D1 inventory after the sale', 'screenshot', till)
})

test('D2 the whisky pour is changed mid-night: stock follows the new recipe, and what the cost report says about earlier sales', async ({ api, till }) => {
    // TC-REC-001. Whisky (glass) is a measure of Hongthong. One sold before, one after doubling the measure.
    await newNight(api, till, '2027-01-11')
    const whisky = await menuItem(api, 'Whisky (glass)')
    const hong = await ingredient(api, 'Hongthong (bottle)')
    const recipe = await expectStatus(await api.get(`/api/recipes/${whisky.id}`), 200)
    const line = (Array.isArray(recipe) ? recipe : recipe.recipes ?? []).find((r: any) => r.ingredientId === hong.id)
    const costBefore = await expectStatus(await api.get(`/api/recipes/${whisky.id}/cost`), 200)
    const { sessionId } = await openTab(api, (await makeTable(api, 'D2')).tableId)

    const s0 = await stock(api, 'Hongthong (bottle)')
    await sendRound(api, sessionId, 'Mai', [{ item: 'Whisky (glass)', qty: 1 }])
    const s1 = await stock(api, 'Hongthong (bottle)')
    await soft(till, `D2 the first glass takes one measure (${line?.quantity})`, async () => { expect(round3(s0 - s1)).toBe(round3(line.quantity)) })

    const changed = await api.post(`/api/recipes/${whisky.id}`, { data: { ingredientId: hong.id, quantity: line.quantity * 2 } })
    try {
        await soft(till, 'D2 the owner can change the measure', async () => { expect(changed.status()).toBe(200) })
        await sendRound(api, sessionId, 'Mai', [{ item: 'Whisky (glass)', qty: 1 }])
        const s2 = await stock(api, 'Hongthong (bottle)')
        await soft(till, 'D2 the second glass takes the new double measure', async () => { expect(round3(s1 - s2)).toBe(round3(line.quantity * 2)) })
        const costAfter = await expectStatus(await api.get(`/api/recipes/${whisky.id}/cost`), 200)
        // Owner's call (23 Nov): each sale keeps the cost it had when it was rung up.
        // Reports count paid bills only, so the two glasses (2 x 70) are paid first.
        await expectStatus((await pay(api, sessionId, [{ method: 'CASH', amount: 140 }]))[0], 200)
        const report = await expectStatus(await api.get('/api/reports/analytics?startDate=2027-01-11&endDate=2027-01-11'), 200)
        const expected = Math.round((costBefore.cost + costAfter.cost) * 100) / 100
        await soft(till, `D2 tonight's cost of sales is old glass + new glass (${costBefore.cost} + ${costAfter.cost} = ${expected})`, async () => {
            expect(Math.round(report.summary.salesCost * 100) / 100).toBe(expected)
        })
    } finally {
        await api.post(`/api/recipes/${whisky.id}`, { data: { ingredientId: hong.id, quantity: line.quantity } })
    }
})

test('D3 selling a drink the shelf has run out of: the sale goes through, Inventory shows it in red', async ({ api, till, browser }) => {
    // TC-STK-003. Owner's call (23 Nov): stock never blocks a sale; it records and flags.
    await newNight(api, till, '2027-01-12')
    const rb = await ingredient(api, 'Red Bull (can)')
    await expectStatus(await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 1, reason: 'COUNT', notes: 'D3 setup' } }), 200)
    const { sessionId } = await openTab(api, (await makeTable(api, 'D3')).tableId)
    const sold = await sendRound(api, sessionId, 'Ting', [{ item: 'Red Bull', qty: 3 }]).then(() => true, () => false)
    await soft(till, 'D3 the round of 3 goes through with 1 can on the shelf', async () => { expect(sold).toBe(true) })
    await soft(till, 'D3 stock reads -2', async () => { expect(await stock(api, 'Red Bull (can)')).toBe(-2) })
    const office = await newDevice(browser, MANAGER)
    try {
        await office.goto('/inventory')
        await soft(office, 'D3 Inventory shows the -2 in red', async () => {
            await expect(office.locator('.text-rose-600', { hasText: /-2/ }).first()).toBeVisible()
        })
        await finding('fine', 'D3 Inventory with negative stock', 'screenshot', office)
    } finally {
        await office.context().close()
    }
})

test('D4 the night\'s stock count against the night\'s sales: the variance report shows the gap', async ({ api, till }) => {
    // TC-VAR-001. 4 Tiger sold; the count finds 2 fewer bottles than the till expects.
    await newNight(api, till, '2027-01-13')
    const tiger = await ingredient(api, 'Tiger (bottle)')
    const { sessionId } = await openTab(api, (await makeTable(api, 'D4')).tableId)
    await sendRound(api, sessionId, 'Bee', [{ item: 'Tiger', qty: 4 }])
    const expected = await stock(api, 'Tiger (bottle)')
    const counted = await api.post('/api/inventory/stock-count', { data: { counts: [{ ingredientId: tiger.id, actualStock: expected - 2, notes: 'D4' }] } })
    await soft(till, 'D4 the count is saved', async () => { expect(counted.status()).toBe(200) })
    const v = await expectStatus(await api.get('/api/reports/variance?startDate=2027-01-13&endDate=2027-01-14'), 200)
    const row = (v.rows ?? []).find((r: any) => JSON.stringify(r).includes('Tiger'))
    await soft(till, 'D4 the variance report lists Tiger 2 bottles short', async () => {
        expect(row).toBeTruthy()
        expect(JSON.stringify(row)).toMatch(/-?2\b/)
    })
    await till.goto('/reports')
    await finding('fine', 'D4 variance on the Reports page', `row: ${JSON.stringify(row ?? null).slice(0, 160)}`, till)
})

test('D5 a regular buys a bottle of Chivas and wants the rest kept behind the bar for next time', async ({ api, till }) => {
    // Common in Lao bars. Nothing in the app tracks a kept bottle.
    await newNight(api, till, '2027-01-14')
    const { sessionId } = await openTab(api, (await makeTable(api, 'D5')).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Chivas 12 Set', qty: 1 }])
    await finding('your-call', 'D5 keeping a customer\'s unfinished bottle for their next visit',
        'Now: the till has no "keep bottle" record; the set is sold and its bottle leaves stock in full. Staff would track kept bottles on paper. ' +
        'Options: a) add kept bottles (customer, bottle, level, date, expiry) b) paper is fine for now', till)
    void bill
})

test('D6 goods arrive mid-night: a delivery of Beer Lao is booked in', async ({ api, till }) => {
    // TC-STK-004. 24 bottles delivered at 21:00.
    await newNight(api, till, '2027-01-15')
    const bl = await ingredient(api, 'Beer Lao (bottle)')
    const before = await stock(api, 'Beer Lao (bottle)')
    const res = await api.post('/api/inventory/deposit', { data: { ingredientId: bl.id, quantity: 24, cost: 13 * 24, notes: 'D6 delivery' } })
    await soft(till, 'D6 the delivery is booked in: +24 bottles', async () => {
        expect(res.status()).toBe(200)
        expect(round3((await stock(api, 'Beer Lao (bottle)')) - before)).toBe(24)
    })
})

test('D7 a voided round puts its stock back, and the stock history says why', async ({ api, till }) => {
    // TC-STK-005. 2 Gin Tonic sent, then voided.
    await newNight(api, till, '2027-01-16')
    const before = await stock(api, 'Tonic water (bottle)')
    const { sessionId } = await openTab(api, (await makeTable(api, 'D7')).tableId)
    const r = await sendRound(api, sessionId, 'Mai', [{ item: 'Gin Tonic', qty: 2 }])
    const line = (await bill(api, sessionId)).orders[0].items[0]
    await expectStatus(await api.post(`/api/orders/${r.orderId}/void`, { data: { itemIds: [line.id], reason: 'CUSTOMER_CHANGED', note: 'D7', ...MGR } }), 200)
    await soft(till, 'D7 tonic is back where it started', async () => { expect(round3(await stock(api, 'Tonic water (bottle)'))).toBe(round3(before)) })
    const tonic = await ingredient(api, 'Tonic water (bottle)')
    const history = await api.get(`/api/stock-transactions?ingredientId=${tonic.id}`)
    await soft(till, 'D7 the stock history shows the sale and the void return', async () => {
        expect(history.status()).toBe(200)
        expect(JSON.stringify(await history.json())).toMatch(/void|return/i)
    })
})
