import { expect } from '@playwright/test'
import type { APIRequestContext, APIResponse } from '@playwright/test'
import { test, newNight, currentShift, closeShift, makeTable, openTab, sendRound, bill, stock, ingredient, expectStatus, keypad, MANAGER, MGR } from './kit.ts'

/**
 * Two tills (or two phones) act on the same thing in the same instant. Each
 * case fires both requests together, several rounds, and checks the money and
 * the stock afterwards; the one who came second must be told why, never a 500.
 */

const ROUNDS = 4
const HK = 'Heineken (bottle)'
const BL = 'Beer Lao (bottle)'

type Answer = { status: number; body: any }
async function race(...calls: Promise<APIResponse>[]): Promise<Answer[]> {
    const res = await Promise.all(calls)
    return Promise.all(res.map(async (r) => ({ status: r.status(), body: await r.json().catch(() => null) })))
}
const said = (a: Answer[]) => a.map((x) => `${x.status}${x.status < 300 ? '' : ':' + x.body?.error}`).join(' / ')

/** Runs a case on ROUNDS fresh tables; it returns what went wrong, or null. */
async function rounds(api: APIRequestContext, name: string, one: (i: number, id: string) => Promise<string | null>) {
    const wrong: string[] = []
    for (let i = 0; i < ROUNDS; i++) {
        const got = await one(i, `${name}${i}`)
        if (got) wrong.push(`round ${i}: ${got}`)
    }
    console.log(`[two-tills] ${name}: ${wrong.length ? 'WRONG ' + wrong.join(' | ') : 'held'}`)
    expect(wrong).toEqual([])
}
const no500 = (a: Answer[]) => (a.some((x) => x.status >= 500) ? `500 (${said(a)})` : null)
/** The first thing that is off, with what both tills were told. */
const check = (a: Answer[], facts: Record<string, [unknown, unknown]>) => {
    const off = Object.entries(facts).filter(([, [got, want]]) => JSON.stringify(got) !== JSON.stringify(want))
    return off.length ? `${off.map(([k, [got, want]]) => `${k} ${JSON.stringify(got)} want ${JSON.stringify(want)}`).join(', ')} (${said(a)})` : no500(a)
}

async function tab(api: APIRequestContext, id: string, lines: { item: string; qty: number }[], table = id) {
    const { tableId } = await makeTable(api, table)
    const { sessionId } = await openTab(api, tableId)
    const { orderId } = await sendRound(api, sessionId, 'Nok', lines)
    return { tableId, sessionId, orderId }
}
const lineIds = async (api: APIRequestContext, sessionId: string): Promise<string[]> =>
    (await bill(api, sessionId)).orders.flatMap((o: any) => o.items.map((i: any) => i.id))
const units = async (api: APIRequestContext, ...sessionIds: string[]) => {
    let n = 0
    for (const id of sessionIds) n += (await bill(api, id)).orders.flatMap((o: any) => o.items).filter((i: any) => !i.voidedAt).reduce((s: number, i: any) => s + i.quantity, 0)
    return n
}
const paid = async (api: APIRequestContext, id: string): Promise<number> =>
    (await bill(api, id)).payments.filter((p: any) => !p.voidedAt).reduce((s: number, p: any) => s + p.amount, 0)
const drawer = async (api: APIRequestContext): Promise<number> => (await currentShift(api)).cashPayments

const post = (api: APIRequestContext, sessionId: string, what: string, data: object = {}) =>
    api.post(`/api/table-sessions/${sessionId}/${what}`, { data })
const cash = (api: APIRequestContext, id: string, amount: number) => post(api, id, 'payments', { method: 'CASH', amount })
const voidLines = (api: APIRequestContext, orderId: string, itemIds?: string[]) =>
    api.post(`/api/orders/${orderId}/void`, { data: { itemIds, reason: 'OTHER', ...MGR } })

test.describe.configure({ timeout: 300_000 })

// --- void and cancel ---

test('L1 two tills void the same round: the stock comes back once', async ({ api }) => {
    await newNight(api, null, '2027-04-01')
    await rounds(api, 'L1', async (_, id) => {
        const before = await stock(api, HK)
        const t = await tab(api, id, [{ item: 'Heineken', qty: 2 }])
        const a = await race(voidLines(api, t.orderId), voidLines(api, t.orderId))
        return check(a, { stock: [await stock(api, HK), before], wins: [a.filter((x) => x.status === 200).length, 1] })
    })
})

test('L2 two tills void different drinks of one round: both count, once', async ({ api }) => {
    await newNight(api, null, '2027-04-02')
    await rounds(api, 'L2', async (_, id) => {
        const before = [await stock(api, HK), await stock(api, BL)]
        const t = await tab(api, id, [{ item: 'Heineken', qty: 2 }, { item: 'Beer Lao', qty: 1 }])
        const [x, y] = await lineIds(api, t.sessionId)
        const a = await race(voidLines(api, t.orderId, [x]), voidLines(api, t.orderId, [y]))
        return check(a, { stock: [[await stock(api, HK), await stock(api, BL)], before], total: [(await bill(api, t.sessionId)).total, 0] })
    })
})

test('L3 two tills cancel the same round the old way: the stock comes back once', async ({ api }) => {
    await newNight(api, null, '2027-04-03')
    await rounds(api, 'L3', async (_, id) => {
        const before = await stock(api, HK)
        const t = await tab(api, id, [{ item: 'Heineken', qty: 2 }])
        const items = (await bill(api, t.sessionId)).orders[0].items
        const cancel = () => api.post('/api/orders', { data: { id: t.orderId, items, total: 0, subtotal: 0, status: 'CANCELLED', cancellationReason: 'x' } })
        const a = await race(cancel(), cancel())
        return check(a, { stock: [await stock(api, HK), before] })
    })
})

test('L4 two tills take the money for the same held order: stock and drawer once', async ({ api }) => {
    await newNight(api, null, '2027-04-04')
    await rounds(api, 'L4', async () => {
        const menu = (await expectStatus(await api.get('/api/menu'), 200) as any[]).find((m) => m.name === 'Heineken')
        const items = [{ menuId: menu.id, name: menu.name, price: menu.price, quantity: 2 }]
        const money = { total: menu.price * 2, subtotal: menu.price * 2, tax: 0, discount: 0 }
        const held = await expectStatus(await api.post('/api/orders', { data: { items, ...money, status: 'HOLD' } }), 200)
        const [before, till] = [await stock(api, HK), await drawer(api)]
        const take = () => api.post('/api/orders', { data: { id: held.id, items, ...money, status: 'COMPLETED', paymentMethod: 'CASH' } })
        const a = await race(take(), take())
        return check(a, { stock: [await stock(api, HK), before - 2], drawer: [await drawer(api), till + money.total] })
    })
})

// --- money on a bill ---

async function money(api: APIRequestContext, date: string, name: string, one: (t: Awaited<ReturnType<typeof tab>>, total: number) => Promise<string | null>) {
    await newNight(api, null, date)
    await rounds(api, name, async (_, id) => {
        const t = await tab(api, id, [{ item: 'Heineken', qty: 2 }])
        return one(t, (await bill(api, t.sessionId)).total)
    })
}

test('L5 two tills take the whole bill in cash: taken once', async ({ api }) => {
    await money(api, '2027-04-05', 'L5', async (t, total) => {
        const till = await drawer(api)
        const a = await race(cash(api, t.sessionId, total), cash(api, t.sessionId, total))
        return check(a, { paid: [await paid(api, t.sessionId), total], drawer: [await drawer(api), till + total] })
    })
})

test('L6 two part payments together never go over the balance', async ({ api }) => {
    await money(api, '2027-04-06', 'L6', async (t, total) => {
        const till = await drawer(api)
        const part = Math.ceil(total * 0.6)
        const a = await race(cash(api, t.sessionId, part), cash(api, t.sessionId, part))
        return check(a, { paid: [await paid(api, t.sessionId), total], drawer: [await drawer(api), till + total] })
    })
})

test('L7 cash on one till, comp on the other: the bill is settled once', async ({ api }) => {
    await money(api, '2027-04-07', 'L7', async (t, total) => {
        const a = await race(cash(api, t.sessionId, total), post(api, t.sessionId, 'comp', MGR))
        return check(a, { paid: [await paid(api, t.sessionId), total] })
    })
})

test('L8 two tills comp the same bill: comped once', async ({ api }) => {
    await money(api, '2027-04-08', 'L8', async (t, total) => {
        const a = await race(post(api, t.sessionId, 'comp', MGR), post(api, t.sessionId, 'comp', MGR))
        return check(a, { paid: [await paid(api, t.sessionId), total] })
    })
})

test('L9 two tills put the same bill on two different tabs: one of them is told no', async ({ api }) => {
    const names = ['L9 One', 'L9 Two']
    const guests: any[] = []
    for (const [i, name] of names.entries()) guests.push(await expectStatus(await api.post('/api/customers', { data: { name, phone: `0205550090${i}` } }), 201))
    await money(api, '2027-04-09', 'L9', async (t) => {
        const a = await race(...guests.map((g) => post(api, t.sessionId, 'pay-later', { customerId: g.id, ...MGR })))
        return check(a, { wins: [a.filter((x) => x.status === 200).length, 1] })
    })
})

test('L10 two tills collect the same tab: never more than is owed', async ({ api }) => {
    await newNight(api, null, '2027-04-10')
    await rounds(api, 'L10', async (i, id) => {
        const t = await tab(api, id, [{ item: 'Heineken', qty: 2 }])
        const total = (await bill(api, t.sessionId)).total
        const customer = await expectStatus(await api.post('/api/customers', { data: { name: id, phone: `0205551000${i}` } }), 201)
        await expectStatus(await post(api, t.sessionId, 'pay-later', { customerId: customer.id, ...MGR }), 200)
        const till = await drawer(api)
        const take = () => api.post(`/api/customers/${customer.id}/settle-tab`, { data: { amount: total } })
        const a = await race(take(), take())
        return check(a, { paid: [await paid(api, t.sessionId), total], drawer: [await drawer(api), till + total] })
    })
})

test('L11 two tills refund the same payment: the drawer gives it back once', async ({ api }) => {
    await money(api, '2027-04-11', 'L11', async (t, total) => {
        const till = await drawer(api)
        const { payment } = await expectStatus(await cash(api, t.sessionId, total), 200)
        const refund = () => api.post(`/api/payments/${payment.id}/refund`, { data: { reason: 'x', ...MGR } })
        const a = await race(refund(), refund())
        return check(a, { drawer: [await drawer(api), till], wins: [a.filter((x) => x.status === 200).length, 1] })
    })
})

test('L12 discount on one till, full payment on the other: never paid over the bill', async ({ api }) => {
    await money(api, '2027-04-12', 'L12', async (t, total) => {
        const a = await race(
            api.put(`/api/table-sessions/${t.sessionId}/discount`, { data: { discountType: 'PERCENT', discountValue: 50, ...MGR } }),
            cash(api, t.sessionId, total),
        )
        const b = await bill(api, t.sessionId)
        const got = await paid(api, t.sessionId)
        return check(a, { overpaid: [Math.max(0, got - b.total), 0] })
    })
})

test('L13 a round sent while the other till takes the money is not lost on a closed bill', async ({ api }) => {
    await money(api, '2027-04-13', 'L13', async (t, total) => {
        const menu = (await expectStatus(await api.get('/api/menu'), 200) as any[]).find((m) => m.name === 'Heineken')
        const waiter = (await expectStatus(await api.get('/api/waiters'), 200) as any[]).find((w) => w.name === 'Nok')
        const send = api.post('/api/orders', { data: { sessionId: t.sessionId, waiterId: waiter.id, status: 'SENT', items: [{ menuId: menu.id, name: menu.name, price: menu.price, quantity: 1 }], total: menu.price, subtotal: menu.price, tax: 0, discount: 0 } })
        const a = await race(cash(api, t.sessionId, total), send)
        const b = await bill(api, t.sessionId)
        const closed = (b.status ?? b.session?.status) === 'CLOSED'
        return check(a, { owingOnClosed: [closed ? Math.max(0, b.total - await paid(api, t.sessionId)) : 0, 0] })
    })
})

test('L14 two tills charge the room minimum: charged once', async ({ api }) => {
    await newNight(api, null, '2027-04-14')
    await rounds(api, 'L14', async (_, id) => {
        const made = await expectStatus(await api.post('/api/tables', { data: { name: `S-${id}`, area: 'INDOOR', seats: 4, displayOrder: 901, minSpend: 500 } }), 200)
        const { sessionId } = await openTab(api, made.id ?? made.table.id)
        await sendRound(api, sessionId, 'Nok', [{ item: 'Heineken', qty: 1 }])
        const a = await race(post(api, sessionId, 'min-spend'), post(api, sessionId, 'min-spend'))
        return check(a, { total: [(await bill(api, sessionId)).total, 500] })
    })
})

// --- tables ---

test('L15 two tills merge the same two tables into each other: one bill is left open', async ({ api }) => {
    await newNight(api, null, '2027-04-15')
    await rounds(api, 'L15', async (_, id) => {
        const x = await tab(api, `${id}x`, [{ item: 'Heineken', qty: 1 }])
        const y = await tab(api, `${id}y`, [{ item: 'Heineken', qty: 2 }])
        const a = await race(post(api, x.sessionId, 'merge', { fromSessionId: y.sessionId }), post(api, y.sessionId, 'merge', { fromSessionId: x.sessionId }))
        const open = []
        for (const s of [x.sessionId, y.sessionId]) {
            const b = await bill(api, s)
            if ((b.status ?? b.session?.status) !== 'CLOSED') open.push(await units(api, s))
        }
        return check(a, { openBills: [open, [3]] })
    })
})

test('L16 merge on one till, payment on the other: no money stays on a merged bill', async ({ api }) => {
    await newNight(api, null, '2027-04-16')
    await rounds(api, 'L16', async (_, id) => {
        const x = await tab(api, `${id}x`, [{ item: 'Heineken', qty: 1 }])
        const y = await tab(api, `${id}y`, [{ item: 'Heineken', qty: 2 }])
        const total = (await bill(api, y.sessionId)).total
        const a = await race(post(api, x.sessionId, 'merge', { fromSessionId: y.sessionId }), cash(api, y.sessionId, total))
        const [got, left] = [await paid(api, y.sessionId), await units(api, y.sessionId)]
        return check(a, { paidAndDrinks: [[got, left], got ? [total, 2] : [0, 0]] })
    })
})

test('L17 two tills move two parties to the same free table: one gets it', async ({ api }) => {
    await newNight(api, null, '2027-04-17')
    await rounds(api, 'L17', async (_, id) => {
        const x = await tab(api, `${id}x`, [{ item: 'Heineken', qty: 1 }])
        const y = await tab(api, `${id}y`, [{ item: 'Heineken', qty: 1 }])
        const { tableId } = await makeTable(api, `${id}z`)
        const a = await race(post(api, x.sessionId, 'move', { tableId }), post(api, y.sessionId, 'move', { tableId }))
        const there = (await expectStatus(await api.get('/api/tables'), 200) as any[]).find((t) => t.id === tableId).sessions.length
        return check(a, { billsOnTable: [there, 1] })
    })
})

test('L18 two tills split the same drinks off: no drink is doubled', async ({ api }) => {
    await newNight(api, null, '2027-04-18')
    await rounds(api, 'L18', async (_, id) => {
        const t = await tab(api, id, [{ item: 'Heineken', qty: 4 }])
        const [line] = await lineIds(api, t.sessionId)
        const split = () => post(api, t.sessionId, 'split', { items: [{ itemId: line, quantity: 3 }] })
        const a = await race(split(), split())
        const bills = (await expectStatus(await api.get('/api/tables'), 200) as any[]).find((x) => x.id === t.tableId).sessions
        return check(a, { drinks: [await units(api, ...bills.map((s: any) => s.id)), 4] })
    })
})

test('L19 two tills send the same drinks to two tables: no drink is doubled', async ({ api }) => {
    await newNight(api, null, '2027-04-19')
    await rounds(api, 'L19', async (_, id) => {
        const t = await tab(api, id, [{ item: 'Heineken', qty: 4 }])
        const x = await tab(api, `${id}x`, [{ item: 'Tiger', qty: 1 }])
        const y = await tab(api, `${id}y`, [{ item: 'Tiger', qty: 1 }])
        const [line] = await lineIds(api, t.sessionId)
        const send = (to: string) => post(api, t.sessionId, 'send-lines', { toSessionId: to, items: [{ itemId: line, quantity: 3 }] })
        const a = await race(send(x.sessionId), send(y.sessionId))
        return check(a, { drinks: [await units(api, t.sessionId, x.sessionId, y.sessionId), 6] })
    })
})

test('L20 split on one till, payment on the other: a paid bill keeps its drinks', async ({ api }) => {
    await newNight(api, null, '2027-04-20')
    await rounds(api, 'L20', async (_, id) => {
        const t = await tab(api, id, [{ item: 'Heineken', qty: 4 }])
        const total = (await bill(api, t.sessionId)).total
        const [line] = await lineIds(api, t.sessionId)
        const a = await race(post(api, t.sessionId, 'split', { items: [{ itemId: line, quantity: 3 }] }), cash(api, t.sessionId, total))
        const now = (await bill(api, t.sessionId)).total
        return check(a, { overpaid: [Math.max(0, await paid(api, t.sessionId) - now), 0] })
    })
})

test('L21 two tills open the same table: one bill', async ({ api }) => {
    await newNight(api, null, '2027-04-21')
    await rounds(api, 'L21', async (_, id) => {
        const { tableId } = await makeTable(api, id)
        const open = () => api.post('/api/table-sessions', { data: { tableId } })
        const a = await race(open(), open())
        const n = (await expectStatus(await api.get('/api/tables'), 200) as any[]).find((t) => t.id === tableId).sessions.length
        return check(a, { bills: [n, 1] })
    })
})

// --- exchange ---

async function bucket(api: APIRequestContext, id: string) {
    const before = [await stock(api, HK), await stock(api, BL)]
    const t = await tab(api, id, [{ item: 'Heineken Bucket (5)', qty: 1 }])
    const [line] = await lineIds(api, t.sessionId)
    const menu = await expectStatus(await api.get('/api/menu'), 200) as any[]
    const of = (n: string) => menu.find((m) => m.name === n).id
    const swap = (n: number) => api.post(`/api/order-items/${line}/swap`, { data: { removing: [{ menuId: of('Heineken'), quantity: n }], adding: [{ menuId: of('Beer Lao'), quantity: n }] } })
    const now = async () => [await stock(api, HK), await stock(api, BL)]
    const swapId = async () => (await expectStatus(await api.get(`/api/order-items/${line}/swap`), 200)).swaps[0].id
    return { ...t, line, before, sent: await now(), now, swap, swapId }
}
const reverse = (api: APIRequestContext, id: string) => api.post(`/api/package-swaps/${id}/reverse`)

test('L22 two tills swap the last bottles of one bucket: swapped once', async ({ api }) => {
    await newNight(api, null, '2027-04-22')
    await rounds(api, 'L22', async (_, id) => {
        const b = await bucket(api, id)
        const a = await race(b.swap(5), b.swap(5))
        return check(a, { stock: [await b.now(), [b.sent[0] + 5, b.sent[1] - 5]] })
    })
})

test('L23 two tills undo the same exchange: undone once', async ({ api }) => {
    await newNight(api, null, '2027-04-23')
    await rounds(api, 'L23', async (_, id) => {
        const b = await bucket(api, id)
        await expectStatus(await b.swap(2), 200)
        const swapId = await b.swapId()
        const a = await race(reverse(api, swapId), reverse(api, swapId))
        return check(a, { stock: [await b.now(), b.sent] })
    })
})

test('L24 void the bucket on one till, undo its exchange on the other', async ({ api }) => {
    await newNight(api, null, '2027-04-24')
    await rounds(api, 'L24', async (_, id) => {
        const b = await bucket(api, id)
        await expectStatus(await b.swap(2), 200)
        const swapId = await b.swapId()
        const a = await race(voidLines(api, b.orderId), reverse(api, swapId))
        return check(a, { stock: [await b.now(), b.before] })
    })
})

test('L25 void the bucket on one till, exchange from it on the other', async ({ api }) => {
    await newNight(api, null, '2027-04-25')
    await rounds(api, 'L25', async (_, id) => {
        const b = await bucket(api, id)
        const a = await race(voidLines(api, b.orderId), b.swap(2))
        return check(a, { stock: [await b.now(), b.before] })
    })
})

// --- stock ---

test('L26 stock: two tills deduct, move, count and adjust at once', async ({ api }) => {
    const rb = await ingredient(api, 'Red Bull (can)')
    const per = rb.purchaseMultiplier || 1
    const figures = async () => [await stock(api, rb.name, 'main'), await stock(api, rb.name)]
    const set = async (store: string, actualStock: number) => expectStatus(await api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock, store, reason: 'OTHER' } }), 200)
    const rows = async (): Promise<any[]> => {
        const body = await expectStatus(await api.get('/api/stock-transactions'), 200) as any
        return (Array.isArray(body) ? body : body.transactions).filter((r: any) => r.ingredientId === rb.id)
    }
    /** What the ledger says the bar shelf changed by in the rows added since `seen`. */
    const ledger = async (seen: Set<string>) => (await rows()).filter((r) => !seen.has(r.id))
        .reduce((n, r) => n + (r.toStore === 'SUB' ? r.quantity : 0) - (r.fromStore === 'SUB' ? r.quantity : 0), 0)
    await expectStatus(await api.post('/api/settings', { data: { stock_mode: 'two' } }), 200)
    try {
        const all = async (name: string, start: [number, number], end: [number, number], call: () => Promise<APIResponse>) => rounds(api, name, async () => {
            await set('MAIN', start[0]); await set('SUB', start[1])
            const a = await race(call(), call())
            return check(a, { shelves: [await figures(), end] })
        })
        await all('L26-deduct', [6 * per, 0], [0, 0], () => api.post('/api/inventory/deduct', { data: { ingredientId: rb.id, quantity: 6 * per, reason: 'BROKEN' } }))
        await all('L26-move', [6 * per, 0], [0, 6 * per], () => api.post('/api/inventory/move', { data: { ingredientId: rb.id, quantity: 6 * per, direction: 'TO_SMALL' } }))
        for (const [name, call] of [
            ['L26-count', () => api.post('/api/inventory/stock-count', { data: { counts: [{ ingredientId: rb.id, actualStock: 7 * per }] } })],
            ['L26-adjust', () => api.post('/api/inventory/shop-adjust', { data: { ingredientId: rb.id, actualStock: 7 * per, store: 'SUB', reason: 'OTHER' } })],
        ] as const) {
            await rounds(api, name, async () => {
                await set('SUB', 10 * per)
                const seen = new Set((await rows()).map((r) => r.id))
                const a = await race(call(), call())
                return check(a, { shelf: [(await figures())[1], 7 * per], ledger: [await ledger(seen), -3 * per] })
            })
        }
    } finally {
        await set('MAIN', 0)
        await expectStatus(await api.post('/api/settings', { data: { stock_mode: 'single' } }), 200)
    }
})

// --- shift, kept bottle ---

test('L27 two tills start the night: one open shift', async ({ api }) => {
    await rounds(api, 'L27', async (i) => {
        await newNight(api, null, `2027-05-0${i + 1}`)
        await expectStatus(await closeShift(api, (await currentShift(api)).id, 0), 200)
        const start = () => api.post('/api/shifts', { data: { managerUsername: MANAGER.username, managerPin: MANAGER.pin, startCash: 100 } })
        const a = await race(start(), start())
        const open = (await expectStatus(await api.get('/api/shifts?status=OPEN'), 200) as any[])
        for (const s of open.slice(1)) await closeShift(api, s.id, 0)
        return check(a, { openShifts: [open.length, 1] })
    })
})

test('L28 tab money taken while the other till closes the night is in the count', async ({ api }) => {
    // The tab money is sent a little later each round, to land inside the close.
    await rounds(api, 'L28', async (i, id) => {
        const night = await newNight(api, null, `2027-05-1${i}`, 100)
        const t = await tab(api, id, [{ item: 'Heineken', qty: 2 }])
        const total = (await bill(api, t.sessionId)).total
        const customer = await expectStatus(await api.post('/api/customers', { data: { name: id, phone: `0205552800${i}` } }), 201)
        await expectStatus(await post(api, t.sessionId, 'pay-later', { customerId: customer.id, ...MGR }), 200)
        const a = await race(closeShift(api, night.id, 0), new Promise<void>((r) => setTimeout(r, i * 25)).then(() => api.post(`/api/customers/${customer.id}/settle-tab`, { data: { amount: total } })))
        const s = (await expectStatus(await api.get('/api/shifts'), 200) as any[]).find((x) => x.id === night.id)
        return check(a, { expected: [s.endCash, s.startCash + s.cashPayments] })
    })
})

test('L29 two tills keep the same bottle: kept once', async ({ api }) => {
    await newNight(api, null, '2027-04-29')
    const customer = await expectStatus(await api.post('/api/customers', { data: { name: 'L29 Guest', phone: '02055500029' } }), 201)
    await rounds(api, 'L29', async (_, id) => {
        const t = await tab(api, id, [{ item: 'Chivas 12 Set', qty: 1 }])
        const [line] = await lineIds(api, t.sessionId)
        const keep = () => api.post('/api/kept-bottles', { data: { orderItemId: line, customerId: customer.id, level: 1 } })
        const a = await race(keep(), keep())
        return check(a, { wins: [a.filter((x) => x.status === 200).length, 1] })
    })
})

// --- the other till is already past its check ---

test('L30 a drink voided on one till while the other takes the money: never paid over the bill', async ({ api }) => {
    await money(api, '2027-04-26', 'L30', async (t, total) => {
        const a = await race(voidLines(api, t.orderId), cash(api, t.sessionId, total))
        const [got, now] = [await paid(api, t.sessionId), (await bill(api, t.sessionId)).total]
        return check(a, { overpaid: [Math.max(0, got - now), 0] })
    })
})

test('L31 the bill asked for on one till while the other takes the money: it stays closed', async ({ api }) => {
    await money(api, '2027-04-27', 'L31', async (t, total) => {
        const a = await race(cash(api, t.sessionId, total), api.put(`/api/table-sessions/${t.sessionId}/status`, { data: { status: 'BILL_REQUESTED' } }))
        const b = await bill(api, t.sessionId)
        return check(a, { status: [b.status ?? b.session?.status, 'CLOSED'] })
    })
})

test('L32 a deal put on by one till while the other takes the money: never paid over the bill', async ({ api }) => {
    const promo = await expectStatus(await api.post('/api/promotions', { data: { name: 'L32 half', code: 'L32HALF', discountType: 'percentage', discountValue: 50, isActive: true, staffPickable: true, startDate: '2027-01-01', endDate: '2027-12-31' } }), 200)
    await money(api, '2027-04-28', 'L32', async (t, total) => {
        const a = await race(post(api, t.sessionId, 'promo', { promoId: promo.id }), cash(api, t.sessionId, total))
        const [got, now] = [await paid(api, t.sessionId), (await bill(api, t.sessionId)).total]
        return check(a, { overpaid: [Math.max(0, got - now), 0] })
    })
})

test('L33 a deal taken off by one till while the other takes the discounted money: nothing left owing', async ({ api }) => {
    const promo = await expectStatus(await api.post('/api/promotions', { data: { name: 'L33 half', code: 'L33HALF', discountType: 'percentage', discountValue: 50, isActive: true, staffPickable: true, startDate: '2027-01-01', endDate: '2027-12-31' } }), 200)
    await money(api, '2027-05-20', 'L33', async (t) => {
        const half = (await expectStatus(await post(api, t.sessionId, 'promo', { promoId: promo.id }), 200)).balance
        const a = await race(cash(api, t.sessionId, half), api.delete(`/api/table-sessions/${t.sessionId}/promo`))
        const b = await bill(api, t.sessionId)
        const closed = (b.status ?? b.session?.status) === 'CLOSED'
        return check(a, { owingOnClosed: [closed ? Math.max(0, b.total - await paid(api, t.sessionId)) : 0, 0] })
    })
})

test('L34 an empty table freed on one till while the other sends a round: the round is not lost', async ({ api }) => {
    await newNight(api, null, '2027-05-21')
    const menu = (await expectStatus(await api.get('/api/menu'), 200) as any[]).find((m) => m.name === 'Heineken')
    const waiter = (await expectStatus(await api.get('/api/waiters'), 200) as any[]).find((w) => w.name === 'Nok')
    await rounds(api, 'L34', async (i, id) => {
        const { sessionId } = await openTab(api, (await makeTable(api, id)).tableId)
        const send = () => api.post('/api/orders', { data: { sessionId, waiterId: waiter.id, status: 'SENT', items: [{ menuId: menu.id, name: menu.name, price: menu.price, quantity: 1 }], total: menu.price, subtotal: menu.price, tax: 0, discount: 0 } })
        const a = await race(post(api, sessionId, 'close', { ifEmpty: true }), new Promise<void>((r) => setTimeout(r, i * 10)).then(send))
        const b = await bill(api, sessionId)
        const closed = (b.status ?? b.session?.status) === 'CLOSED'
        return check(a, { owingOnClosed: [closed ? b.total : 0, 0] })
    })
})

test('L35 the till that was second is told another till got there first', async ({ api, till }) => {
    await newNight(api, till, '2027-05-22')
    const t = await tab(api, 'L35', [{ item: 'Heineken', qty: 2 }])
    await till.goto(`/pos/settle?session=${t.sessionId}`)
    const button = till.getByRole('button', { name: 'Cash', exact: true })
    await expect(button).toBeVisible()
    await keypad(till, '120')
    await expectStatus(await cash(api, t.sessionId, 120), 200)
    await button.tap()
    await expect(till.getByText(/another till/i)).toBeVisible()
})

test('L36 cancelling a round with one drink already voided gives back only the rest', async ({ api }) => {
    await newNight(api, null, '2027-05-23')
    const before = [await stock(api, HK), await stock(api, BL)]
    const t = await tab(api, 'L36', [{ item: 'Heineken', qty: 2 }, { item: 'Beer Lao', qty: 1 }])
    const items = (await bill(api, t.sessionId)).orders[0].items
    await expectStatus(await voidLines(api, t.orderId, [items[0].id]), 200)
    await expectStatus(await api.post('/api/orders', { data: { id: t.orderId, items, total: 0, subtotal: 0, status: 'CANCELLED', cancellationReason: 'x' } }), 200)
    expect([await stock(api, HK), await stock(api, BL)]).toEqual(before)
})
