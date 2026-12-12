// G. Two warehouses (baht till): deliveries into Big, the manager moves stock to
// Small, sales come off Small, and Big never goes below zero.
// Spec: docs/superpowers/specs/2026-12-12-two-warehouses-design.md
import { test, expect, newNight, makeTable, openTab, sendRound, stock, ingredient, expectStatus } from './kit.ts'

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
