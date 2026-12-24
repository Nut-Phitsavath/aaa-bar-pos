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

/** A table with Mai picked and the till on it: the start of every tap-to-order test. */
async function onTable(api: any, till: any, id: string, date: string, waiter: string | null = 'Mai') {
    await newNight(api, till, date)
    const { tableId } = await makeTable(api, id)
    const { sessionId } = await openTab(api, tableId)
    if (waiter) await pickWaiter(till, api, waiter)
    await till.goto(`/pos?session=${sessionId}`)
    return sessionId as string
}
const liveRounds = async (api: any, sessionId: string) =>
    (await bill(api, sessionId)).orders.filter((o: any) => o.status !== 'CANCELLED')

test('C4 Print Bill with new lines sends them first: no Send button, one round of 1 Tiger', async ({ api, till }) => {
    // Samba-style: a tap is the order; there is nothing to confirm.
    const sessionId = await onTable(api, till, 'C4', '2026-12-30')
    await till.getByText('Tiger', { exact: true }).first().tap()
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
    await expect(till.getByRole('button', { name: /^Send$/ })).toHaveCount(0)
    await till.getByRole('button', { name: 'Print Bill' }).tap()
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(55)
})

test('C4s Settle Bill with new lines sends them first, then opens the pay screen', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4s', '2026-12-30')
    await till.getByText('Tiger', { exact: true }).first().tap()
    await till.getByRole('button', { name: 'Settle Bill' }).tap()
    await expect(till).toHaveURL(/\/pos\/settle/)
    expect((await bill(api, sessionId)).total).toBe(55)
})

test('C4b Print Bill tapped twice fast: exactly one round goes out', async ({ api, till }) => {
    // TC-ORD-005, on Print now that Send is gone.
    const sessionId = await onTable(api, till, 'C4b', '2026-12-30')
    await till.getByText('Tiger', { exact: true }).first().tap()
    const print = till.getByRole('button', { name: 'Print Bill' })
    await expect(print).toBeEnabled()
    // Both forced: the second lands while the first send has the button busy.
    await Promise.all([print.tap({ force: true }), print.tap({ force: true })])
    await till.waitForTimeout(3000)
    const rounds = await liveRounds(api, sessionId)
    await soft(till, `C4b one round of 1 Tiger, not two (got ${rounds.length})`, async () => {
        expect(rounds.length).toBe(1)
        expect((await bill(api, sessionId)).total).toBe(55)
    })
})

const tapItem = async (till: any, name: string) => {
    await till.getByText(name, { exact: true }).first().tap()
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
}
const leave = (till: any) => till.getByRole('button', { name: 'Floor' }).tap()

test('C4c leaving with Floor sends the round, and the table stays open', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4c', '2026-12-30')
    await tapItem(till, 'Tiger')
    await tapItem(till, 'Tiger')
    await leave(till)
    await expect(till).toHaveURL(/\/tables/)
    // The floor shows the round as soon as it lands, not at its next 5 s poll.
    await expect(till.getByRole('button', { name: /^S-C4c, .*110/ })).toBeVisible({ timeout: 2500 })
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(110)
    expect((await liveRounds(api, sessionId)).length).toBe(1)
    expect((await bill(api, sessionId)).status).not.toBe('CLOSED')
    // Back on the table: the sent lines are not still waiting to go a second time.
    await till.getByRole('button', { name: /^S-C4c,/ }).tap()
    await expect(till.getByRole('button', { name: 'Floor' })).toBeVisible()
    await till.waitForTimeout(1500)
    await expect(till.getByText('NEW', { exact: true })).toHaveCount(0)
})

test('C4d no waiter picked: nothing is sent and the lines are still there on return', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4d', '2026-12-30', null)
    await tapItem(till, 'Tiger')
    await leave(till)
    await expect(till).toHaveURL(/\/tables/)
    await till.goto(`/pos?session=${sessionId}`)
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
    expect((await bill(api, sessionId)).total).toBe(0)
})

test('C4e the send fails on leaving: the lines are still there on return', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4e', '2026-12-30')
    await tapItem(till, 'Tiger')
    await till.route('**/api/orders', (r: any) => r.request().method() === 'POST' ? r.abort() : r.continue())
    // The floor is on screen before the send has failed; unblocking then would let it through.
    const failed = till.waitForEvent('requestfailed', (r: any) => r.url().endsWith('/api/orders') && r.method() === 'POST')
    await leave(till)
    await expect(till).toHaveURL(/\/tables/)
    await failed
    await expect(till.getByText('Failed to send order')).toBeVisible()
    await till.unroute('**/api/orders')
    await till.goto(`/pos?session=${sessionId}`)
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
    expect((await bill(api, sessionId)).total).toBe(0)
})

test('C4f a tap made while a send is in flight stays NEW', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4f', '2026-12-30')
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    let posted = 0
    await till.route('**/api/orders', async (r: any) => {
        if (r.request().method() === 'POST') { posted++; await gate }
        await r.continue()
    })
    await tapItem(till, 'Tiger')
    await till.clock.runFor(30_000) // the idle send starts and is held at the gate
    await expect.poll(() => posted).toBe(1)
    await till.getByText('Heineken', { exact: true }).first().tap()
    release()
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(55)
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
    await expect(till.getByText('Heineken').first()).toBeVisible()
})

test('C4g lines tapped on one bill go to that bill when switching to the other bill of a split table', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4g', '2026-12-30')
    await sendRound(api, sessionId, 'Mai', [{ item: 'Beer Lao', qty: 2 }])
    const bl = (await lines(api, sessionId)).find((l: any) => l.name.includes('Beer Lao'))
    const split = await expectStatus(await api.post(`/api/table-sessions/${sessionId}/split`, { data: { items: [{ itemId: bl.id, quantity: 1 }] } }), 200)
    await till.goto(`/pos?session=${sessionId}`)
    await tapItem(till, 'Tiger')
    await till.getByRole('button', { name: /bills/ }).tap()
    await till.getByRole('dialog').locator('button.h-16:not([disabled])').first().tap()
    await expect(till).not.toHaveURL(new RegExp(sessionId))
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(45 + 55)
    const other = split.sessionId ?? split.newSessionId ?? split.id
    if (other) expect((await bill(api, other)).total).toBe(45)
})


/** Hold every POST /api/orders until release() is called. */
async function holdSends(till: any) {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const state = { posted: 0, release: () => release() }
    await till.route('**/api/orders', async (r: any) => {
        if (r.request().method() === 'POST') { state.posted++; await gate }
        await r.continue()
    })
    return state
}

test('C4h the same drink tapped again during a send: the extra one stays NEW and is billed', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4h', '2026-12-30')
    const hold = await holdSends(till)
    await tapItem(till, 'Tiger')
    await till.clock.runFor(30_000)
    await expect.poll(() => hold.posted).toBe(1)
    await till.getByText('Tiger', { exact: true }).first().tap() // the line goes to x2 mid-flight
    hold.release()
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(55)
    // The till is done with the send only when it says so; the 30 s timer refuses to fire before that.
    await till.clock.runFor(1_000)
    await expect(till.getByText('Order sent to table').first()).toBeVisible()
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
    await till.clock.runFor(30_000)
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(110)
})

test('C4i switching bills mid-send: the same drink tapped on the new bill stays, and the old bill does not come back on screen', async ({ api, till }) => {
    // Banner bill switch: the screen does not remount, so the old bill's send finishes inside it.
    const a = await onTable(api, till, 'C4i', '2026-12-30')
    await sendRound(api, a, 'Mai', [{ item: 'Beer Lao', qty: 2 }])
    const bl = (await lines(api, a)).find((l: any) => l.name.includes('Beer Lao'))
    await expectStatus(await api.post(`/api/table-sessions/${a}/split`, { data: { items: [{ itemId: bl.id, quantity: 1 }] } }), 200)
    await till.goto(`/pos?session=${a}`)
    const hold = await holdSends(till)
    await tapItem(till, 'Tiger')
    await till.getByRole('button', { name: /bills/ }).tap()
    await till.getByRole('dialog').locator('button.h-16:not([disabled])').first().tap()
    await expect(till).not.toHaveURL(new RegExp(a))
    await expect.poll(() => hold.posted).toBe(1) // A's send, held
    await expect(till.getByText('S-C4i-b', { exact: true }).first()).toBeVisible()
    await tapItem(till, 'Tiger') // same drink, same line id, on bill B
    hold.release()
    await expect.poll(async () => (await bill(api, a)).total).toBe(100)
    await till.waitForTimeout(1500) // inside the 5 s poll
    await expect(till.getByText('S-C4i-a', { exact: true })).toHaveCount(0)
    await expect(till.getByText('NEW', { exact: true }).first()).toBeVisible()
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

test('C8 a tap left alone is sent after 30 seconds, and each tap restarts the wait', async ({ api, till }) => {
    // Samba-style: nobody presses Send, so a round must not sit unsent when staff walk away.
    const sessionId = await onTable(api, till, 'C8', '2027-01-03')
    await tapItem(till, 'Heineken')
    await till.clock.runFor(20_000)
    await till.getByText('Heineken', { exact: true }).first().tap()
    await till.clock.runFor(20_000)
    expect((await bill(api, sessionId)).total).toBe(0) // 20 s since the last tap: not yet
    await till.clock.runFor(10_000)
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(120)
    expect((await liveRounds(api, sessionId)).length).toBe(1)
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

test('C11 Table > Send and Merge name each half of a split table (S-C11a-a, S-C11a-b), not the table twice', async ({ api, till }) => {
    await newNight(api, till, '2027-01-08')
    const a = await makeTable(api, 'C11a')
    const b = await makeTable(api, 'C11b')
    const { sessionId: aId } = await openTab(api, a.tableId)
    await sendRound(api, aId, 'Mai', [{ item: 'Beer Lao', qty: 2 }])
    const bl = (await lines(api, aId)).find((l: any) => l.name.includes('Beer Lao'))
    await expectStatus(await api.post(`/api/table-sessions/${aId}/split`, { data: { items: [{ itemId: bl.id, quantity: 1 }] } }), 200)
    const { sessionId: bId } = await openTab(api, b.tableId)
    await sendRound(api, bId, 'Mai', [{ item: 'Tiger', qty: 1 }])

    await till.goto(`/pos?session=${bId}`)
    await till.getByRole('button', { name: 'Table', exact: true }).tap()
    for (const tab of ['Send', 'Merge']) {
        await till.getByRole('dialog').getByRole('button', { name: tab, exact: true }).tap()
        await expect(till.getByRole('dialog').getByText('S-C11a-a', { exact: true })).toBeVisible()
        await expect(till.getByRole('dialog').getByText('S-C11a-b', { exact: true })).toBeVisible()
    }
})

/** The next send reaches the server, and the till never hears back. */
async function loseOneAnswer(till: any) {
    let lost = false
    await till.route('**/api/orders', async (r: any) => {
        if (lost || r.request().method() !== 'POST') return r.continue()
        lost = true
        await r.fetch()
        await r.abort()
    })
}

test('C4j a round saved without an answer is not sent again on return', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4j', '2026-12-30')
    await tapItem(till, 'Tiger')
    await loseOneAnswer(till)
    await leave(till)
    await expect(till.getByText('Failed to send order')).toBeVisible()
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(55)
    await till.goto(`/pos?session=${sessionId}`)
    await expect(till.getByRole('button', { name: /Settle/ })).toBeEnabled() // the bill has loaded
    await expect(till.getByText('NEW', { exact: true })).toHaveCount(0)
    await till.clock.runFor(30_000)
    await till.waitForTimeout(1500)
    expect((await liveRounds(api, sessionId)).length).toBe(1)
    expect((await bill(api, sessionId)).total).toBe(55)
})

test('C4k a tap after a lost answer sends only the new drink', async ({ api, till }) => {
    const sessionId = await onTable(api, till, 'C4k', '2026-12-30')
    await tapItem(till, 'Tiger')
    await loseOneAnswer(till)
    // Leave before the till has re-read the bill, so the send itself has to notice.
    await till.route('**/api/table-sessions/*', (r: any) => r.abort())
    await till.clock.runFor(30_000)
    await expect(till.getByText('Failed to send order')).toBeVisible()
    await till.unroute('**/api/table-sessions/*')
    await tapItem(till, 'Tiger')
    await leave(till)
    await expect.poll(async () => (await bill(api, sessionId)).total).toBe(110)
    await till.waitForTimeout(1500)
    expect((await bill(api, sessionId)).total).toBe(110)
    expect((await liveRounds(api, sessionId)).length).toBe(2)
})
