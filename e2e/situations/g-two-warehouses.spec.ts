// G. Two warehouses (baht till): deliveries into Big, the manager moves stock to
// Small, sales come off Small, and Big never goes below zero.
// Spec: docs/superpowers/specs/2026-12-12-two-warehouses-design.md
import { test, expect, newNight, makeTable, openTab, sendRound, bill, stock, ingredient, expectStatus, newDevice, signIn, MANAGER, STAFF, MGR } from './kit.ts'
import { suggestMove } from '../../lib/stock-mode.ts'

const round3 = (n: number) => Math.round(n * 1000) / 1000
const setMode = (api: any, mode: string) => api.post('/api/settings', { data: { stock_mode: mode } })
// Rows carry real timestamps while the test clock is faked: read all time and compare before/after.
const stockOut = async (api: any, id: string) => {
    const { rows } = await expectStatus(await api.get('/api/reports/stock-out?startDate=2000-01-01T00:00:00.000Z&endDate=2100-01-01T00:00:00.000Z'), 200)
    const r = rows.find((x: any) => x.id === id)
    return r ?? { movedToSmall: 0, sold: 0, deducted: {}, countDiff: { small: 0, big: 0 } }
}

test('G1 a day on a two-warehouse till: deliver, move, sell, deduct, count', async ({ api, till }) => {
    await newNight(api, till, '2027-02-01')
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1 // base units per can

    // One figure: a move has nowhere to go.
    await expectStatus(await setMode(api, 'single'), 200)
    await expectStatus(await api.post('/api/inventory/move', { data: { ingredientId: rb.id, quantity: per, direction: 'TO_SMALL' } }), 409)
    await expectStatus(await setMode(api, 'TWO'), 400)

    await expectStatus(await setMode(api, 'two'), 200)
    try {
        // Start clean: Big 0, Small 0.
        await expectStatus(await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 0, store: 'MAIN', reason: 'OTHER' } }), 200)
        await expectStatus(await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 0, store: 'SUB', reason: 'OTHER' } }), 200)
        await expectStatus(await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 0, reason: 'free text' } }), 400)

        const before = await stockOut(api, rb.id)

        // A delivery of 10 lands in Big.
        await expectStatus(await api.post('/api/inventory/deposit', { data: { ingredientId: rb.id, quantity: 10 * per } }), 200)
        expect(await stock(api, 'Red Bull (can)', 'main')).toBe(10 * per)
        expect(await stock(api, 'Red Bull (can)')).toBe(0)

        // Big cannot go below zero; 4 moves over.
        const tooMuch = await api.post('/api/inventory/move', { data: { ingredientId: rb.id, quantity: 11 * per, direction: 'TO_SMALL' } })
        expect((await expectStatus(tooMuch, 400)).error).toBe('NOT_ENOUGH_BIG')
        await expectStatus(await api.post('/api/inventory/move', { data: { ingredientId: rb.id, quantity: 4 * per, direction: 'TO_SMALL' } }), 200)

        // A sale comes off Small only.
        const { sessionId } = await openTab(api, (await makeTable(api, 'G1')).tableId)
        await sendRound(api, sessionId, 'Nok', [{ item: 'Red Bull', qty: 1 }])
        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(3 * per)
        expect(await stock(api, 'Red Bull (can)', 'main')).toBe(6 * per)

        // Moving back more than Small holds is refused.
        const back = await api.post('/api/inventory/move', { data: { ingredientId: rb.id, quantity: 4 * per, direction: 'TO_BIG' } })
        expect((await expectStatus(back, 400)).error).toBe('NOT_ENOUGH_SMALL')

        // Personal use comes out of Big, at cost.
        const deduct = await expectStatus(await api.post('/api/inventory/deduct', { data: { ingredientId: rb.id, quantity: per, reason: 'PERSONAL_USE' } }), 200)
        expect(deduct.transaction.cost).toBeCloseTo(rb.cost, 2)
        expect(await stock(api, 'Red Bull (can)', 'main')).toBe(5 * per)
        await expectStatus(await api.post('/api/inventory/deduct', { data: { ingredientId: rb.id, quantity: per, reason: 'COUNT_DIFFERENCE' } }), 400)

        // Counting Small at 2 (one broken) changes Small only, and says which store.
        const count = await expectStatus(await api.post('/api/inventory/stock-count', {
            data: { store: 'SUB', counts: [{ ingredientId: rb.id, actualStock: 2 * per, reason: 'BROKEN' }] },
        }), 200)
        expect(count.discrepancies).toBe(1)
        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(2 * per)
        expect(await stock(api, 'Red Bull (can)', 'main')).toBe(5 * per)

        // Stock out shows the day: 4 moved, 1 sold, 1 personal use at cost, Small 1 short at the count.
        const after = await stockOut(api, rb.id)
        expect(round3(after.movedToSmall - before.movedToSmall)).toBe(4 * per)
        expect(round3(after.sold - before.sold)).toBe(per)
        expect(round3((after.deducted.PERSONAL_USE?.qty ?? 0) - (before.deducted.PERSONAL_USE?.qty ?? 0))).toBe(per)
        expect(round3(after.countDiff.small - before.countDiff.small)).toBe(-per)

        // Switching back to one figure is refused while Big holds stock.
        expect((await expectStatus(await setMode(api, 'single'), 400)).error).toBe('BIG_NOT_EMPTY')
    } finally {
        await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 0, store: 'MAIN', reason: 'OTHER' } })
        await expectStatus(await setMode(api, 'single'), 200)
    }
})

// Sets one store's figure directly (the adjust dialog's call), in base units.
const setStore = (api: any, id: string, store: 'MAIN' | 'SUB', actualStock: number) =>
    api.post('/api/inventory/shop-adjust', { data: { ingredientId: id, actualStock, store, reason: 'OTHER' } })
// The edit form writes every field, so send the whole item back with the new target.
const setTarget = (api: any, item: any, maxStockSub: number) =>
    api.put(`/api/inventory/${item.id}`, { data: { ...item, maxStockSub } })
// Leave Big empty and the till on one figure, whatever the test did.
const backToSingle = async (api: any, ids: string[]) => {
    for (const id of ids) await setStore(api, id, 'MAIN', 0)
    await expectStatus(await setMode(api, 'single'), 200)
}

test('G2 the manager refills Small from the suggested amounts, changing one', async ({ api, browser }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const tonic = await ingredient(api, 'Tonic water (bottle)')
    const rbPer = rb.purchaseMultiplier || 1
    const tPer = tonic.purchaseMultiplier || 1
    await expectStatus(await setMode(api, 'two'), 200)
    const office = await newDevice(browser, MANAGER)
    try {
        // Red Bull: target 10, Small 2, Big 5 -> suggest 5 (all Big holds).
        // Tonic: target 6, Small 1, Big 20 -> suggest 5; the manager sends 3.
        await expectStatus(await setTarget(api, rb, 10), 200)
        await expectStatus(await setTarget(api, tonic, 6), 200)
        await expectStatus(await setStore(api, rb.id, 'SUB', 2 * rbPer), 200)
        await expectStatus(await setStore(api, rb.id, 'MAIN', 5 * rbPer), 200)
        await expectStatus(await setStore(api, tonic.id, 'SUB', 1 * tPer), 200)
        await expectStatus(await setStore(api, tonic.id, 'MAIN', 20 * tPer), 200)

        await office.goto('/inventory')
        await office.getByRole('button', { name: /Refill Small warehouse|ເຕີມສາງນ້ອຍ/ }).click()
        const dialog = office.getByRole('dialog')
        // Only items below target with stock in Big are listed.
        await expect(dialog.locator('input')).toHaveCount(2)
        await expect(dialog.getByLabel('Red Bull (can)')).toHaveValue('5')
        await expect(dialog.getByLabel('Tonic water (bottle)')).toHaveValue('5')
        await dialog.getByLabel('Tonic water (bottle)').fill('3')
        await dialog.getByRole('button', { name: /\(2\)/ }).click()
        await expect(dialog).toBeHidden()

        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(7 * rbPer)
        expect(round3(await stock(api, 'Red Bull (can)', 'main'))).toBe(0)
        expect(round3(await stock(api, 'Tonic water (bottle)'))).toBe(4 * tPer)
        expect(round3(await stock(api, 'Tonic water (bottle)', 'main'))).toBe(17 * tPer)
    } finally {
        await office.context().close()
        await setTarget(api, rb, rb.maxStockSub)
        await setTarget(api, tonic, tonic.maxStockSub)
        await backToSingle(api, [rb.id, tonic.id])
    }
})

test('G3 a voided round goes back to Small, not Big', async ({ api, till }) => {
    await newNight(api, till, '2027-02-02')
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    await expectStatus(await setMode(api, 'two'), 200)
    try {
        await expectStatus(await setStore(api, rb.id, 'SUB', 5 * per), 200)
        await expectStatus(await setStore(api, rb.id, 'MAIN', 3 * per), 200)
        const { sessionId } = await openTab(api, (await makeTable(api, 'G3')).tableId)
        const r = await sendRound(api, sessionId, 'Nok', [{ item: 'Red Bull', qty: 2 }])
        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(3 * per)
        const line = (await bill(api, sessionId)).orders[0].items[0]
        await expectStatus(await api.post(`/api/orders/${r.orderId}/void`, { data: { itemIds: [line.id], reason: 'CUSTOMER_CHANGED', note: 'G3', ...MGR } }), 200)
        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(5 * per)
        expect(round3(await stock(api, 'Red Bull (can)', 'main'))).toBe(3 * per)
    } finally {
        await backToSingle(api, [rb.id])
    }
})

test('G4 counting Big changes Big only, and Variance says it was Big', async ({ api }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    // One figure has no Big to count.
    const single = await api.post('/api/inventory/stock-count', { data: { store: 'MAIN', counts: [{ ingredientId: rb.id, actualStock: 0 }] } })
    expect((await expectStatus(single, 400)).error).toBe('BAD_STORE')

    await expectStatus(await setMode(api, 'two'), 200)
    try {
        await expectStatus(await setStore(api, rb.id, 'MAIN', 6 * per), 200)
        await expectStatus(await setStore(api, rb.id, 'SUB', 2 * per), 200)
        await expectStatus(await api.post('/api/inventory/stock-count', {
            data: { store: 'MAIN', counts: [{ ingredientId: rb.id, actualStock: 4 * per, reason: 'BROKEN' }] },
        }), 200)
        expect(round3(await stock(api, 'Red Bull (can)', 'main'))).toBe(4 * per)
        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(2 * per)

        const { rows } = await expectStatus(await api.get('/api/reports/variance?startDate=2000-01-01T00:00:00.000Z&endDate=2100-01-01T00:00:00.000Z'), 200)
        // Rows sort by the faked clock (G1 counted in 2027), so find this count rather than take the newest.
        const mine = rows.filter((x: any) => x.ingredient === 'Red Bull (can)' && round3(x.difference) === -2 * per)
        expect(mine.map((x: any) => x.store)).toContain('MAIN')
    } finally {
        await backToSingle(api, [rb.id])
    }
})

test('G5 a role without the inventory tick cannot move, deduct or read Stock out', async () => {
    const staff = await signIn(STAFF.username, STAFF.pin)
    try {
        const rb = { ingredientId: 'any', quantity: 1 }
        await expectStatus(await staff.post('/api/inventory/move', { data: { ...rb, direction: 'TO_SMALL' } }), 403)
        await expectStatus(await staff.post('/api/inventory/deduct', { data: { ...rb, reason: 'PERSONAL_USE' } }), 403)
        await expectStatus(await staff.get('/api/reports/stock-out'), 403)
    } finally {
        await staff.dispose()
    }
})

test('G6 the dashboard splits low stock into Reorder (Big) and To move (Small)', async ({ api }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    const tiles = async () => (await expectStatus(await api.get('/api/dashboard/stats'), 200)).summary as any[]
    const tile = (list: any[], title: string) => list.find((x) => x.title === title)
    await expectStatus(await setMode(api, 'two'), 200)
    try {
        // Red Bull: Small 1 under a target of 3, so it needs moving.
        await expectStatus(await setTarget(api, rb, 3 * per), 200)
        await expectStatus(await setStore(api, rb.id, 'SUB', 1 * per), 200)
        // With Big empty there is nothing to move (Reorder (Big) says buy); with Big stocked it counts.
        await expectStatus(await setStore(api, rb.id, 'MAIN', 0), 200)
        const empty = tile(await tiles(), 'To move (Small)')?.value
        await expectStatus(await setStore(api, rb.id, 'MAIN', 5 * per), 200)
        const items = await expectStatus(await api.get('/api/inventory'), 200) as any[]
        const two = await tiles()
        expect(tile(two, 'Reorder (Big)')?.value).toBe(items.filter((i) => i.mainStock <= i.minStock).length)
        // Same rule as the Refill list: something Big can actually send.
        expect(tile(two, 'To move (Small)')?.value).toBe(items.filter((i) => suggestMove(i.maxStockSub, i.subStock, i.mainStock) > 0).length)
        expect(tile(two, 'To move (Small)').value).toBe(empty + 1)
        expect(tile(two, 'Low Stock Items')).toBeUndefined()

        await expectStatus(await setStore(api, rb.id, 'MAIN', 0), 200) // switch-off needs Big empty
        await expectStatus(await setMode(api, 'single'), 200)
        const one = await tiles()
        expect(tile(one, 'Low Stock Items')?.value).toBe(items.filter((i) => i.subStock <= i.minStock).length)
        expect(tile(one, 'Reorder (Big)')).toBeUndefined()
        expect(tile(one, 'To move (Small)')).toBeUndefined()
    } finally {
        await setTarget(api, rb, rb.maxStockSub)
        await backToSingle(api, [rb.id])
    }
})

test('G7 with Big empty the till switches back to one figure', async ({ api, browser }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    await expectStatus(await setMode(api, 'two'), 200)
    try {
        await expectStatus(await setStore(api, rb.id, 'MAIN', 2 * per), 200)
        expect((await expectStatus(await setMode(api, 'single'), 400)).error).toBe('BIG_NOT_EMPTY')
        await expectStatus(await setStore(api, rb.id, 'MAIN', 0), 200)
        await expectStatus(await setMode(api, 'single'), 200)

        // A delivery goes straight onto the one figure again.
        const small = await stock(api, 'Red Bull (can)')
        await expectStatus(await api.post('/api/inventory/deposit', { data: { ingredientId: rb.id, quantity: per } }), 200)
        expect(round3(await stock(api, 'Red Bull (can)'))).toBe(round3(small + per))
        expect(await stock(api, 'Red Bull (can)', 'main')).toBe(0)

        // The screen has no Big/Small tabs.
        const office = await newDevice(browser, MANAGER)
        try {
            await office.goto('/inventory')
            await expect(office.getByText('Red Bull (can)').first()).toBeVisible()
            await expect(office.getByRole('tab', { name: /Big warehouse|ສາງໃຫຍ່/ })).toHaveCount(0)
            await expect(office.getByRole('button', { name: /Refill Small warehouse|ເຕີມສາງນ້ອຍ/ })).toHaveCount(0)
        } finally {
            await office.context().close()
        }
    } finally {
        await backToSingle(api, [rb.id])
    }
})

test('G8 refilling a part bottle moves exactly what Big holds, no ml left behind', async ({ api, browser }) => {
    // Review finding: 300 ml showed as 0.429 bottle and went back as 300.3 ml, more than Big.
    // The seed counts everything in whole units, so make a 700 ml bottle: target 1 bottle, Big 300 ml.
    await expectStatus(await setMode(api, 'two'), 200)
    const ch = await expectStatus(await api.post('/api/inventory', { data: {
        name: 'G8 Rum (bottle)', unit: 'bottle', measureType: 'VOLUME', purchaseUnit: 'bottle', purchaseMultiplier: 700,
        mainStock: 0, minStock: 0, maxStock: 0, minStockSub: 0, maxStockSub: 700, cost: 700,
    } }), 201)
    const office = await newDevice(browser, MANAGER)
    try {
        await expectStatus(await setStore(api, ch.id, 'MAIN', 300), 200)

        await office.goto('/inventory')
        await office.getByRole('button', { name: /Refill Small warehouse|ເຕີມສາງນ້ອຍ/ }).click()
        const dialog = office.getByRole('dialog')
        await expect(dialog.getByLabel('G8 Rum (bottle)')).toHaveValue('0.429')
        await dialog.getByRole('button', { name: /\(\d+\)/ }).click({ timeout: 5_000 })
        await expect(dialog).toBeHidden()

        expect(await stock(api, 'G8 Rum (bottle)', 'main')).toBe(0)
        expect(round3(await stock(api, 'G8 Rum (bottle)'))).toBe(300)
    } finally {
        await office.context().close()
        await backToSingle(api, [ch.id])
    }
})

test('G9 an adjust cannot set a warehouse below zero', async ({ api }) => {
    // Review finding: a negative Big could cancel another item's Big in the switch-off sum.
    const rb = await ingredient(api, 'Red Bull (can)')
    await expectStatus(await setMode(api, 'two'), 200)
    try {
        await expectStatus(await setStore(api, rb.id, 'MAIN', -1), 400)
    } finally {
        await backToSingle(api, [rb.id])
    }
})

test('G10 personal use is a Deduct from Big only, not an adjust or a count', async ({ api }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    await expectStatus(await setMode(api, 'two'), 200)
    try {
        for (const store of ['SUB', 'MAIN']) {
            const res = await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 0, store, reason: 'PERSONAL_USE' } })
            expect((await expectStatus(res, 400)).error).toBe('BAD_REASON')
        }
        // The count sheet books an unknown reason as a count difference. Small 5 counted at
        // 1.234 leaves a row of 3.766 nobody else writes (rows sort by the faked clock, so find it).
        await expectStatus(await setStore(api, rb.id, 'SUB', 5), 200)
        await expectStatus(await api.post('/api/inventory/stock-count', {
            data: { store: 'SUB', counts: [{ ingredientId: rb.id, actualStock: 1.234, reason: 'PERSONAL_USE' }] },
        }), 200)
        const history = await expectStatus(await api.get(`/api/stock-transactions?ingredientId=${rb.id}`), 200)
        const rows = (Array.isArray(history) ? history : history.transactions ?? history.rows) as any[]
        const mine = rows.find((t: any) => t.type === 'SHOP_ADJUST' && round3(Math.abs(t.quantity)) === 3.766)
        expect(mine?.reason).toBe('COUNT_DIFFERENCE')
    } finally {
        await backToSingle(api, [rb.id])
    }
})

test('G11 a refused switch-off leaves the switch showing on', async ({ api, browser }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    await expectStatus(await setMode(api, 'two'), 200)
    const office = await newDevice(browser, { username: 'admin', pin: '1675' })
    try {
        await expectStatus(await setStore(api, rb.id, 'MAIN', 2), 200)
        await office.goto('/settings')
        const sw = office.getByRole('switch', { name: /Big and Small warehouse|ສາງໃຫຍ່ ແລະ ສາງນ້ອຍ/ })
        await expect(sw).toBeChecked()
        await sw.click()
        await expect(sw).not.toBeChecked()
        await office.getByRole('button', { name: /Save Global Settings|ບັນທຶກການຕັ້ງຄ່າ/ }).click()
        // Big still holds 2 cans, so the till stays on two warehouses and the screen says so.
        await expect(sw).toBeChecked()
    } finally {
        await office.context().close()
        await backToSingle(api, [rb.id])
    }
})
