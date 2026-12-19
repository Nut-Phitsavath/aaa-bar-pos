// E. Empty tables: a table opened and walked away from, with nothing on it or
// every round voided, frees itself when staff tap back to the floor
// (lib/empty-bill). No cancel-table button: going back is the cancel.
// Prices: Tiger 55, Heineken 60.
import { test, expect, newNight, makeTable, openTab, sendRound, bill, expectStatus, menuItem, pickWaiter, MGR } from './kit.ts'
import type { APIRequestContext, Page } from '@playwright/test'

const openSessions = async (api: APIRequestContext, tableId: string) =>
    ((await expectStatus(await api.get('/api/tables'), 200)) as any[]).find(t => t.id === tableId).sessions

/** The arrow at the left of the till's table bar (session-banner). */
const backToFloor = async (till: Page) => {
    await till.getByRole('button', { name: /^(Floor|ຜັງໂຕະ)$/ }).first().tap()
    await till.waitForURL(/\/tables/)
}

const ticketShowing = async (till: Page, sessionId: string) => {
    await till.goto(`/pos?session=${sessionId}`)
    await expect(till.getByRole('button', { name: /^(Floor|ຜັງໂຕະ)$/ }).first()).toBeVisible()
    // The ticket has loaded the bill (its rounds or "no orders yet").
    await till.waitForLoadState('networkidle')
}

test('E1 a table opened and left with nothing ordered is free again after Back', async ({ api, till }) => {
    await newNight(api, till, '2027-02-01')
    const { tableId } = await makeTable(api, 'E1')
    const { sessionId } = await openTab(api, tableId)

    await ticketShowing(till, sessionId)
    await backToFloor(till)

    await expect.poll(async () => (await bill(api, sessionId)).status).toBe('CLOSED')
    expect(await openSessions(api, tableId)).toHaveLength(0)
    // Nothing was served, so there is nothing to clear away either.
    const t = ((await expectStatus(await api.get('/api/tables'), 200)) as any[]).find(x => x.id === tableId)
    expect(t.needsClearing).toBe(false)
})

test('E2 a counter walk-in opened and left with nothing is closed after Back', async ({ api, till }) => {
    await newNight(api, till, '2027-02-02')
    const s = await expectStatus(await api.post('/api/table-sessions', { data: { counter: true } }), 200)

    await ticketShowing(till, s.id)
    await backToFloor(till)

    await expect.poll(async () => (await bill(api, s.id)).status).toBe('CLOSED')
})

test('E3 every sent round voided, then Back: the table is free', async ({ api, till }) => {
    await newNight(api, till, '2027-02-03')
    const { tableId } = await makeTable(api, 'E3')
    const { sessionId } = await openTab(api, tableId)
    const r1 = await sendRound(api, sessionId, 'Ting', [{ item: 'Tiger', qty: 1 }])
    const r2 = await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 2 }])

    await ticketShowing(till, sessionId)
    for (const r of [r1, r2]) {
        await expectStatus(await api.post(`/api/orders/${r.orderId}/void`, { data: { reason: 'CUSTOMER_CHANGED', note: 'E3', ...MGR } }), 200)
    }
    await backToFloor(till)

    await expect.poll(async () => (await bill(api, sessionId)).status).toBe('CLOSED')
    expect(await openSessions(api, tableId)).toHaveLength(0)
})

test('E4 one round voided but another still live: Back keeps the table open', async ({ api, till }) => {
    await newNight(api, till, '2027-02-04')
    const { tableId } = await makeTable(api, 'E4')
    const { sessionId } = await openTab(api, tableId)
    const r1 = await sendRound(api, sessionId, 'Ting', [{ item: 'Tiger', qty: 1 }])
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 1 }])
    await expectStatus(await api.post(`/api/orders/${r1.orderId}/void`, { data: { reason: 'CUSTOMER_CHANGED', note: 'E4', ...MGR } }), 200)

    await ticketShowing(till, sessionId)
    await backToFloor(till)
    await till.waitForTimeout(1500)

    expect((await bill(api, sessionId)).status).not.toBe('CLOSED')
    expect(await openSessions(api, tableId)).toHaveLength(1)
})

test('E5 lines in the cart not yet sent: Back keeps the table for them', async ({ api, till }) => {
    await newNight(api, till, '2027-02-05')
    const { tableId } = await makeTable(api, 'E5')
    const { sessionId } = await openTab(api, tableId)
    const tiger = await menuItem(api, 'Tiger')
    await till.evaluate(([key, line]) => localStorage.setItem(key, JSON.stringify([line])), [
        `pos_cart-v2:${sessionId}`,
        { id: 'e5-line', menuId: tiger.id, name: tiger.name, price: tiger.price, quantity: 1 },
    ] as const)

    await ticketShowing(till, sessionId)
    await backToFloor(till)
    await till.waitForTimeout(1500)

    expect((await bill(api, sessionId)).status).not.toBe('CLOSED')
})

test('E6 the server refuses an ifEmpty close once a live round is on the bill', async ({ api, till }) => {
    await newNight(api, till, '2027-02-06')
    const { tableId } = await makeTable(api, 'E6')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Tiger', qty: 1 }])

    const res = await api.post(`/api/table-sessions/${sessionId}/close`, { data: { ifEmpty: true } })
    expect(res.status()).toBe(409)
    expect((await res.json()).error).toBe('NOT_EMPTY')
    expect((await bill(api, sessionId)).status).not.toBe('CLOSED')
})
// --- Split tables ------------------------------------------------------------

const splitTable = async (api: APIRequestContext, id: string) => {
    const { tableId } = await makeTable(api, id)
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Tiger', qty: 1 }, { item: 'Heineken', qty: 1 }])
    const heineken = (await bill(api, sessionId)).orders.flatMap((o: any) => o.items).find((l: any) => l.name.includes('Heineken'))
    const split = await expectStatus(await api.post(`/api/table-sessions/${sessionId}/split`, { data: { items: [{ itemId: heineken.id, quantity: 1 }] } }), 200)
    const childId = split.sessionId ?? split.split?.id
    return { tableId, a: sessionId as string, b: childId as string }
}
const voidAllOn = async (api: APIRequestContext, sessionId: string, byLine = false) => {
    for (const o of (await bill(api, sessionId)).orders.filter((o: any) => o.status !== 'CANCELLED')) {
        const data: any = { reason: 'CUSTOMER_CHANGED', note: 'E', ...MGR }
        if (byLine) data.itemIds = o.items.filter((l: any) => !l.voidedAt).map((l: any) => l.id)
        await expectStatus(await api.post(`/api/orders/${o.id}/void`, { data }), 200)
    }
}
const tableRow = async (api: APIRequestContext, tableId: string) =>
    ((await expectStatus(await api.get('/api/tables'), 200)) as any[]).find(t => t.id === tableId)

test('E7 split table: every round on both bills voided, the table is free', async ({ api, till }) => {
    await newNight(api, till, '2027-02-07')
    const { tableId, a, b } = await splitTable(api, 'E7')
    expect((await tableRow(api, tableId)).sessions).toHaveLength(2)
    await voidAllOn(api, b)
    await voidAllOn(api, a)
    const t = await tableRow(api, tableId)
    expect(t.sessions.map((s: any) => ({ id: s.id, status: s.status, orderCount: s.orderCount, total: s.total }))).toEqual([])
})

test('E8 split table: lines voided one by one on both bills, the table is free', async ({ api, till }) => {
    await newNight(api, till, '2027-02-08')
    const { tableId, a, b } = await splitTable(api, 'E8')
    await voidAllOn(api, a, true)
    await voidAllOn(api, b, true)
    const t = await tableRow(api, tableId)
    expect(t.sessions.map((s: any) => ({ id: s.id, status: s.status, orderCount: s.orderCount, total: s.total }))).toEqual([])
})

test('E9 split table: one half voided, Back from it, the other half keeps the table', async ({ api, till }) => {
    await newNight(api, till, '2027-02-09')
    const { tableId, a, b } = await splitTable(api, 'E9')
    await ticketShowing(till, b)
    await voidAllOn(api, b)
    await till.goto('/tables')
    await expect.poll(async () => (await tableRow(api, tableId)).sessions.map((s: any) => s.id)).toEqual([a])
})

test('E10 split table on the till: open bill B, void it on the till, then back', async ({ api, till }) => {
    await newNight(api, till, '2027-02-10')
    const { tableId, a, b } = await splitTable(api, 'E10')
    await pickWaiter(till, api, 'Ting')
    await till.goto('/tables')
    await till.getByRole('button', { name: /S-E10/ }).first().tap()
    // the bill picker: pick the second bill
    await till.getByRole('button', { name: /S-E10-b/ }).first().tap()
    await till.waitForURL(new RegExp(b))
    await till.getByRole('button', { name: /void item/i }).first().tap()
    await till.getByRole('button', { name: /changed/i }).first().tap()
    await till.getByRole('button', { name: /^void$/i }).last().tap()
    await till.waitForTimeout(1500)
    await till.screenshot({ path: test.info().outputPath('e10-after-void.png') })
    test.info().annotations.push({ type: 'url-after-void', description: till.url() })
    if (!/\/tables/.test(till.url())) await backToFloor(till)
    await expect.poll(async () => (await tableRow(api, tableId)).sessions.map((s: any) => s.id)).toEqual([a])
    await till.screenshot({ path: test.info().outputPath('e10-floor.png') })
})

test('E11 an empty table shows free on the floor at once, not after the close comes back', async ({ api, till }) => {
    await newNight(api, till, '2027-02-11')
    const { tableId } = await makeTable(api, 'E11')
    const { sessionId } = await openTab(api, tableId)
    // Hold the close so the floor cannot learn the table is free from the server.
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    await till.route('**/api/table-sessions/*/close', async (r) => { await gate; await r.continue() })

    await ticketShowing(till, sessionId)
    await backToFloor(till)
    await expect(till.getByRole('button', { name: /^S-E11, Free$/ })).toBeVisible({ timeout: 3000 })

    release()
    await expect.poll(async () => (await bill(api, sessionId)).status).toBe('CLOSED')
    expect(await openSessions(api, tableId)).toHaveLength(0)
})
