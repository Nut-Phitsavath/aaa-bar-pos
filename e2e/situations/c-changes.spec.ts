// C. Changes and mistakes: things staff undo, do twice, or do on two devices at once.
// Prices: Heineken 60, Beer Lao 45, Tiger 55, Fried Squid 120, VIP Set 850 (Wine 1, Beer Lao 2, Heineken 2, ice).
import {
    test, expect, finding, soft, newNight, makeTable, openTab, sendRound, bill, pay, stock, expectStatus,
    newDevice, pickWaiter, menuItem, tap, MGR,
} from './kit.ts'

const lines = async (api: any, sessionId: string) => (await bill(api, sessionId)).orders.flatMap((o: any) => o.items)

test('C1 a line is voided, then the rest of the round: struck through, total drops, stock comes back', async ({ api, till }) => {
    // TC-ORD-003. Round: 2 Heineken + 1 Fried Squid = 240. Void the squid (-120), then the beers (-120).
    await newNight(api, till, '2026-12-27')
    const { tableId } = await makeTable(api, 'C1')
    const { sessionId } = await openTab(api, tableId)
    const r = await sendRound(api, sessionId, 'Nok', [{ item: 'Heineken', qty: 2 }, { item: 'Fried Squid', qty: 1 }])
    const squidBefore = await stock(api, 'Squid (kg)')
    const squid = (await lines(api, sessionId)).find((l: any) => l.name.includes('Squid'))
    await expectStatus(await api.post(`/api/orders/${r.orderId}/void`, { data: { itemIds: [squid.id], reason: 'CUSTOMER_CHANGED', note: 'C1', ...MGR } }), 200)

    const after1 = await bill(api, sessionId)
    await soft(till, 'C1 voiding the squid takes the bill from 240 to 120', async () => { expect(after1.total).toBe(120) })
    await soft(till, 'C1 the squid goes back on the shelf (+0.15 kg)', async () => {
        expect(Math.round(((await stock(api, 'Squid (kg)')) - squidBefore) * 1000) / 1000).toBe(0.15)
    })
    await till.goto(`/pos?session=${sessionId}`)
    await soft(till, 'C1 the voided line stays on the ticket, struck through', async () => {
        const struck = till.locator('.line-through, s, del').filter({ hasText: /Squid|ປາໝຶກ/ })
        await expect(struck.first()).toBeVisible({ timeout: 5000 })
    })
    // Owner's call (23 Nov): tickets keep the Lao name; staff read Lao, English is for testing.
    await finding('fine', 'C1 ticket lines show the Lao drink name', 'as the owner chose', till)

    const beer = (await lines(api, sessionId)).find((l: any) => l.name.includes('Heineken'))
    await expectStatus(await api.post(`/api/orders/${r.orderId}/void`, { data: { itemIds: [beer.id], reason: 'CUSTOMER_CHANGED', note: 'C1 all', ...MGR } }), 200)
    // Owner's call (2 Dec 2026): a bill with every round voided and nothing
    // paid closes itself, so the table stops reading "occupied" at 0.
    const emptied = await bill(api, sessionId)
    await soft(till, 'C1 the bill is now 0', async () => { expect(emptied.total).toBe(0) })
    await soft(till, 'C1 the emptied bill closes itself and frees the table', async () => { expect(emptied.status).toBe('CLOSED') })
})

test('C2 a VIP Set has its Heinekens swapped for Beer Lao, then the swap is reversed', async ({ api, till }) => {
    // TC-EXC-001/003. Out: 2 Heineken (120 on the menu). In: 2 Beer Lao (90). Trading down charges nothing.
    await newNight(api, till, '2026-12-28')
    const { tableId } = await makeTable(api, 'C2')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Mai', [{ item: 'VIP Set', qty: 1 }])
    const set = (await lines(api, sessionId)).find((l: any) => l.name.includes('VIP Set'))
    const [hk, bl] = [await menuItem(api, 'Heineken'), await menuItem(api, 'Beer Lao')]
    const before = { hk: await stock(api, 'Heineken (bottle)'), bl: await stock(api, 'Beer Lao (bottle)') }

    const swap = await expectStatus(await api.post(`/api/order-items/${set.id}/swap`, {
        data: { removing: [{ menuId: hk.id, quantity: 2 }], adding: [{ menuId: bl.id, quantity: 2 }] },
    }), 200)
    await soft(till, 'C2 trading down charges nothing and the bill stays 850', async () => {
        expect(swap.charged).toBe(0)
        expect((await bill(api, sessionId)).total).toBe(850)
    })
    await soft(till, 'C2 stock: 2 Heineken back on the shelf, 2 more Beer Lao out', async () => {
        expect({ hk: (await stock(api, 'Heineken (bottle)')) - before.hk, bl: (await stock(api, 'Beer Lao (bottle)')) - before.bl }).toEqual({ hk: 2, bl: -2 })
    })

    const swapId = swap.swap?.id ?? swap.id ?? (await expectStatus(await api.get(`/api/order-items/${set.id}/swap`), 200)).swaps?.[0]?.id
    const reversed = await api.post(`/api/package-swaps/${swapId}/reverse`)
    await soft(till, 'C2 the swap can be reversed', async () => { expect(reversed.status()).toBe(200) })
    await soft(till, 'C2 after reversing, stock is exactly where it started', async () => {
        expect({ hk: await stock(api, 'Heineken (bottle)'), bl: await stock(api, 'Beer Lao (bottle)') }).toEqual(before)
    })
    await till.goto(`/pos?session=${sessionId}`)
    await finding('fine', 'C2 ticket after swap and reverse', 'screenshot for a look', till)
})

test('C3 two tills on one table: both rounds show, numbered, each under its waiter, without a reload', async ({ api, till, browser }) => {
    // TC-ORD-002. Till A keys 2 Beer Lao for Nok; till B keys 1 Fried Squid for Ting. A is left open on the bill.
    await newNight(api, till, '2026-12-29')
    const { tableId } = await makeTable(api, 'C3')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 2 }])
    await till.goto(`/pos?session=${sessionId}`)
    const tillB = await newDevice(browser)
    try {
        await tillB.goto(`/pos?session=${sessionId}`)
        await sendRound(api, sessionId, 'Ting', [{ item: 'Fried Squid', qty: 1 }]) // keyed on till B
        await soft(till, 'C3 till A shows B\'s round within about 5 seconds, no reload', async () => {
            await expect(till.getByText('Fried Squid').first()).toBeVisible({ timeout: 8000 })
        })
        await soft(till, 'C3 the rounds are numbered #1 and #2 and name Nok and Ting', async () => {
            await expect(till.getByText(/#\s?1/).first()).toBeVisible()
            await expect(till.getByText(/#\s?2/).first()).toBeVisible()
            await expect(till.getByText('Nok').first()).toBeVisible()
            await expect(till.getByText('Ting').first()).toBeVisible()
        })
        await soft(till, 'C3 the running total covers both: 210', async () => { expect((await bill(api, sessionId)).total).toBe(210) })
    } finally {
        await tillB.context().close()
    }
})

test('C4 an impatient double tap on Send: exactly one round goes out', async ({ api, till }) => {
    // TC-ORD-005. 1 Tiger keyed on the till, Send tapped twice in a row.
    await newNight(api, till, '2026-12-30')
    const { tableId } = await makeTable(api, 'C4')
    const { sessionId } = await openTab(api, tableId)
    await pickWaiter(till, api, 'Mai')
    await till.goto(`/pos?session=${sessionId}`)
    await till.getByText('Tiger', { exact: true }).first().tap()
    const send = till.getByRole('button', { name: /^Send$/ }).first()
    await Promise.all([send.tap(), send.tap({ force: true })])
    await till.waitForTimeout(3000)
    const rounds = (await bill(api, sessionId)).orders.filter((o: any) => o.status !== 'CANCELLED')
    await soft(till, `C4 one round of 1 Tiger, not two (got ${rounds.length})`, async () => {
        expect(rounds.length).toBe(1)
        expect((await bill(api, sessionId)).total).toBe(55)
    })
})

test('C5 the till is reloaded in the middle of taking cash', async ({ api, till }) => {
    // TC-PAY-005. 2 Heineken = 120. Cash tapped, page reloaded at once.
    await newNight(api, till, '2026-12-31')
    const { tableId } = await makeTable(api, 'C5')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Bee', [{ item: 'Heineken', qty: 2 }])
    await till.goto(`/pos/settle?session=${sessionId}`)
    await tap(till, 'Full balance')
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    await till.reload()
    await till.waitForTimeout(2000)
    const b = await bill(api, sessionId)
    const paid = (b.payments ?? []).filter((p: any) => !p.voidedAt).reduce((s: number, p: any) => s + p.amount, 0)
    await soft(till, `C5 after the reload the money is taken once: 120 paid, nothing owing (paid ${paid}, balance ${b.balance})`, async () => {
        expect(paid === 120 && b.balance === 0 || paid === 0 && b.balance === 120).toBe(true)
    })
    if (paid === 0) await finding('your-call', 'C5 cash tapped then a reload: the payment was lost', 'Now: nothing recorded; staff must take it again. Options: a) fine (they see 120 owing) b) keep the tap until the answer comes', till)
})

test('C6 a bill is paid on till A while till B still has it open, and B takes cash again', async ({ api, till, browser }) => {
    // TC-PAY-006. 1 Mojito = 150.
    await newNight(api, till, '2027-01-01')
    const { tableId } = await makeTable(api, 'C6')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Mojito', qty: 1 }])
    const tillB = await newDevice(browser)
    try {
        await tillB.goto(`/pos/settle?session=${sessionId}`)
        await tap(tillB, 'Full balance')
        await expectStatus((await pay(api, sessionId, [{ method: 'CASH', amount: 150 }]))[0], 200) // till A
        await tillB.getByRole('button', { name: 'Cash', exact: true }).tap()
        await tillB.waitForTimeout(2000)
        const b = await bill(api, sessionId)
        const paid = (b.payments ?? []).filter((p: any) => !p.voidedAt).reduce((s: number, p: any) => s + p.amount, 0)
        await soft(tillB, `C6 the bill is paid once (150), not twice (paid ${paid})`, async () => { expect(paid).toBe(150) })
        await finding('fine', 'C6 what till B shows after its late Cash tap', 'screenshot', tillB)
    } finally {
        await tillB.context().close()
    }
})

test('C7 a table is split, then a new round is sent to the same table', async ({ api, till }) => {
    // Regression for 732fd0f. 2 Heineken + 2 Beer Lao; 2 Beer Lao split off; then 1 Tiger sent to the original bill.
    await newNight(api, till, '2027-01-02')
    const { tableId } = await makeTable(api, 'C7')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 2 }, { item: 'Beer Lao', qty: 2 }])
    const bl = (await lines(api, sessionId)).find((l: any) => l.name.includes('Beer Lao'))
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/split`, { data: { items: [{ itemId: bl.id, quantity: 2 }] } }), 200)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Tiger', qty: 1 }])
    await till.goto(`/pos?session=${sessionId}`)
    await soft(till, 'C7 the new round shows on the original bill (not blank)', async () => {
        await expect(till.getByText('Tiger').first()).toBeVisible({ timeout: 5000 })
    })
    await soft(till, 'C7 the original bill is 2 Heineken + 1 Tiger = 175', async () => { expect((await bill(api, sessionId)).total).toBe(175) })
})

test('C8 the same drinks are sent twice to one table within a few minutes', async ({ api, till }) => {
    // TC-ORD-004. Nok sends 2 Heineken; a minute later Mai keys 2 Heineken on the till.
    await newNight(api, till, '2027-01-03')
    const { tableId } = await makeTable(api, 'C8')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Heineken', qty: 2 }])
    await pickWaiter(till, api, 'Mai')
    await till.goto(`/pos?session=${sessionId}`)
    await till.getByText('Heineken', { exact: true }).first().tap()
    await till.getByText('Heineken', { exact: true }).first().tap()
    await till.getByRole('button', { name: /^Send$/ }).first().tap()
    await soft(till, 'C8 the till warns "This table was already served this"', async () => {
        await expect(till.getByText(/already served this/i).first()).toBeVisible({ timeout: 5000 })
    })
    const anyway = till.getByRole('button', { name: /send anyway/i }).first()
    if (await anyway.waitFor({ timeout: 2000 }).then(() => true, () => false)) await anyway.tap()
    await till.waitForTimeout(2000)
    await soft(till, 'C8 "Send anyway" still sends it (4 Heineken, 240)', async () => { expect((await bill(api, sessionId)).total).toBe(240) })
})

test('C9 a table moves to another table mid-night', async ({ api, till }) => {
    // TC-MOV-001. 1 Gin Tonic on S-C9a moves to free S-C9b.
    await newNight(api, till, '2027-01-04')
    const a = await makeTable(api, 'C9a')
    const b = await makeTable(api, 'C9b')
    const { sessionId } = await openTab(api, a.tableId)
    await sendRound(api, sessionId, 'Bee', [{ item: 'Gin Tonic', qty: 1 }])
    const moved = await api.post(`/api/table-sessions/${sessionId}/move`, { data: { tableId: b.tableId } })
    await soft(till, 'C9 the move goes through', async () => { expect(moved.status()).toBe(200) })
    const tables = await expectStatus(await api.get('/api/tables'), 200)
    const byName = (n: string) => (tables as any[]).find(t => t.name === n)
    await soft(till, 'C9 the bill is on S-C9b and S-C9a is free', async () => {
        expect(JSON.stringify(byName('S-C9b'))).toContain(sessionId)
        expect(JSON.stringify(byName('S-C9a'))).not.toContain(sessionId)
    })
})

test('C10 a round is sent to a bill that another till has just closed', async ({ api, till }) => {
    // TC-ORD-006. 1 Coke paid 30 cash; then 1 more Coke sent to the same bill.
    await newNight(api, till, '2027-01-05')
    const { tableId } = await makeTable(api, 'C10')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Mai', [{ item: 'Coke', qty: 1 }])
    await pay(api, sessionId, [{ method: 'CASH', amount: 30 }])
    const coke = await menuItem(api, 'Coke')
    const late = await api.post('/api/orders', { data: { sessionId, waiterId: undefined, status: 'SENT', items: [{ menuId: coke.id, name: 'Coke', price: 30, quantity: 1 }], total: 30, subtotal: 30, tax: 0, discount: 0 } })
    await soft(till, 'C10 the late round is refused, not added to a paid bill', async () => { expect(late.status()).toBeGreaterThanOrEqual(400) })
    await pickWaiter(till, api, 'Mai')
    await till.goto(`/pos?session=${sessionId}`)
    await finding('fine', 'C10 what the till shows when opening a settled bill', 'screenshot', till)
})

test('C11 part of a bill is sent over to another table\'s bill', async ({ api, till }) => {
    // TC-SND-001. S-C11a has 2 Tiger + 1 Mixed Nuts; the nuts go to S-C11b's bill.
    await newNight(api, till, '2027-01-06')
    const a = (await openTab(api, (await makeTable(api, 'C11a')).tableId)).sessionId
    const b = (await openTab(api, (await makeTable(api, 'C11b')).tableId)).sessionId
    await sendRound(api, a, 'Nok', [{ item: 'Tiger', qty: 2 }, { item: 'Mixed Nuts', qty: 1 }])
    await sendRound(api, b, 'Nok', [{ item: 'Coke', qty: 1 }])
    const nuts = (await lines(api, a)).find((l: any) => l.name.includes('Nuts'))
    const sent = await api.post(`/api/table-sessions/${a}/send-lines`, { data: { toSessionId: b, items: [{ itemId: nuts.id, quantity: 1 }] } })
    await soft(till, 'C11 the nuts move: A 110, B 110', async () => {
        expect(sent.status()).toBe(200)
        expect([(await bill(api, a)).total, (await bill(api, b)).total]).toEqual([110, 110])
    })
    await till.goto(`/pos?session=${b}`)
    await soft(till, 'C11 B\'s ticket says where the nuts came from (S-C11a)', async () => {
        await expect(till.getByText(/S-C11a/).first()).toBeVisible({ timeout: 5000 })
    })
})

test('C12 on the till, the only round on a table is voided: the till goes back to Tables and the table is free', async ({ api, till }) => {
    // Owner's call (2 Dec 2026): an emptied bill closes itself. C1 checks the
    // server; this is the tap a bartender actually makes. 1 Tiger = 55.
    await newNight(api, till, '2027-01-17')
    const { tableId } = await makeTable(api, 'C12')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Tiger', qty: 1 }])

    await till.goto(`/pos?session=${sessionId}`)
    await till.getByRole('button', { name: /void item/i }).first().tap()
    await till.getByRole('button', { name: /changed/i }).first().tap()
    await till.getByRole('button', { name: /^void$/i }).last().tap()

    await soft(till, 'C12 the till says the table was closed and goes back to Tables', async () => {
        await expect(till.getByText(/table closed|ປິດໂຕະແລ້ວ/i).first()).toBeVisible()
        await expect(till).toHaveURL(/\/tables/)
    })
    await soft(till, 'C12 the bill is closed', async () => { expect((await bill(api, sessionId)).status).toBe('CLOSED') })
    const t = ((await expectStatus(await api.get('/api/tables'), 200)) as any[]).find(x => x.id === tableId)
    await soft(till, 'C12 the table has no open bill, so the floor plan shows it free', async () => { expect(t.sessions).toHaveLength(0) })
    // A round was served, so its glass is still on the table.
    await soft(till, 'C12 the table is marked for clearing (a drink was served)', async () => { expect(t.needsClearing).toBe(true) })
})
