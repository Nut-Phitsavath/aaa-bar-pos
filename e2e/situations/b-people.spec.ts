// B. People and rights: who may do what, and what the till says when they may not.
// Waiters (Nok, Mai, Ting, Bee) never sign in; the till is run by staff (staff1/staff2)
// and anything that gives money away needs a manager's PIN.
import {
    test, expect, finding, soft, newNight, makeTable, openTab, sendRound, bill, pay, signIn, setClock,
    expectStatus, openTill, waiterId, keypad, MGR, STAFF,
} from './kit.ts'

test('B1 a staff member tries to void, comp and refund without a manager, then with one', async ({ api, till }) => {
    // TC-RGT-001. Staff1 runs the till. 2 Heineken on a table.
    await newNight(api, till, '2026-12-20')
    const staff = await signIn(STAFF.username, STAFF.pin)
    const { tableId } = await makeTable(api, 'B1')
    const { sessionId } = await openTab(api, tableId)
    const round = await sendRound(api, sessionId, 'Nok', [{ item: 'Heineken', qty: 2 }])
    const line = (await bill(api, sessionId)).orders[0].items[0]

    const compNoMgr = await staff.post(`/api/table-sessions/${sessionId}/comp`, { data: {} })
    const wrongMgr = await staff.post(`/api/table-sessions/${sessionId}/comp`, { data: { managerUsername: 'manager', managerPin: '0000' } })
    await soft(till, 'B1 comp without a manager PIN is refused', async () => { expect(compNoMgr.status()).toBeGreaterThanOrEqual(400) })
    await soft(till, 'B1 comp with a wrong manager PIN is refused', async () => { expect(wrongMgr.status()).toBeGreaterThanOrEqual(400) })
    await soft(till, 'B1 nothing was comped by the refused tries', async () => {
        expect((await bill(api, sessionId)).balance).toBe(120)
    })

    // Owner's call (2 Dec 2026): staff void at the table with a reason only;
    // refunds still need a manager. Settings can switch the PIN back on.
    // A second round first: voiding a table's only round closes the bill.
    const r2 = await sendRound(api, sessionId, 'Nok', [{ item: 'Coke', qty: 1 }])
    const coke = (await bill(api, sessionId)).orders.find((o: any) => o.id === r2.orderId).items[0]
    const voidNoMgr = await staff.post(`/api/orders/${round.orderId}/void`, { data: { itemIds: [line.id], reason: 'CUSTOMER_CHANGED', note: 'B1' } })
    await soft(till, 'B1 staff void a line with a reason only, no manager PIN', async () => { expect(voidNoMgr.status()).toBe(200) })
    const voids = await expectStatus(await api.get('/api/reports/voids?startDate=2026-12-20T00:00:00%2B07:00&endDate=2026-12-21T06:00:00%2B07:00'), 200)
    await soft(till, 'B1 the void report still names who struck it (Kee)', async () => { expect(JSON.stringify(voids)).toMatch(/Kee/) })

    // The Settings switch puts the PIN back for a shop that wants it.
    await expectStatus(await api.post('/api/settings', { data: { void_needs_manager: 'true' } }), 200)
    try {
        const before = (await bill(api, sessionId)).balance
        const on = await staff.post(`/api/orders/${r2.orderId}/void`, { data: { itemIds: [coke.id], reason: 'CUSTOMER_CHANGED', note: 'B1 on' } })
        await soft(till, 'B1 with the switch on, void without a manager PIN is refused (403)', async () => { expect(on.status()).toBe(403) })
        await soft(till, 'B1 the refused void struck nothing', async () => { expect((await bill(api, sessionId)).balance).toBe(before) })

        await till.goto(`/pos?session=${sessionId}`)
        await till.getByRole('button', { name: /void item/i }).first().tap()
        await till.getByRole('button', { name: /changed/i }).first().tap()
        await till.getByRole('button', { name: /^void$/i }).last().tap()
        await soft(till, 'B1 with the switch on, Void on the till asks for a manager first', async () => {
            await expect(till.getByText(/manager approval required/i).first()).toBeVisible()
        })
        await till.keyboard.press('Escape')

        const voided = await staff.post(`/api/orders/${r2.orderId}/void`, { data: { itemIds: [coke.id], reason: 'CUSTOMER_CHANGED', note: 'B1 on', ...MGR } })
        await soft(till, 'B1 with the manager\'s PIN the void goes through', async () => { expect(voided.status()).toBe(200) })
    } finally {
        await api.post('/api/settings', { data: { void_needs_manager: 'false' } })
    }

    // Refund: pay the (now zero or remaining) bill, then try to refund as staff.
    const b = await bill(api, sessionId)
    if (b.balance > 0) await pay(api, sessionId, [{ method: 'CASH', amount: b.balance }])
    const payment = (await bill(api, sessionId)).payments?.[0]
    if (payment) {
        const refundNoMgr = await staff.post(`/api/payments/${payment.id}/refund`, { data: { reason: 'test' } })
        await soft(till, 'B1 refund without a manager PIN is refused', async () => { expect(refundNoMgr.status()).toBeGreaterThanOrEqual(400) })
    }
    await staff.dispose()
})

test('B2 a wrong manager PIN five times locks approvals for a minute, says so, then unlocks', async ({ api, till }) => {
    // TC-RGT-002. Locks the "admin" approver, so the "manager" every other situation uses stays free.
    await newNight(api, till, '2026-12-21')
    const { tableId } = await makeTable(api, 'B2')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Mai', [{ item: 'Tiger', qty: 1 }])
    const wrong = { discountType: 'FIXED', discountValue: 5, managerUsername: 'admin', managerPin: '0000' }
    for (let i = 0; i < 5; i++) await api.put(`/api/table-sessions/${sessionId}/discount`, { data: wrong })
    const right = { ...wrong, managerPin: '1675' }
    const locked = await api.put(`/api/table-sessions/${sessionId}/discount`, { data: right })
    const lockedBody = await locked.json().catch(() => ({}))
    await soft(till, 'B2 after 5 wrong PINs even the right PIN is refused', async () => { expect(locked.status()).toBeGreaterThanOrEqual(400) })
    await soft(till, 'B2 the refusal says how long to wait', async () => {
        expect(JSON.stringify(lockedBody)).toMatch(/TOO_MANY_ATTEMPTS|retry|wait/i)
    })

    // On screen: what does staff see?
    await till.goto(`/pos/settle?session=${sessionId}`)
    await finding('fine', 'B2 settle screen while approvals are locked', `the API said ${JSON.stringify(lockedBody)}`, till)

    await setClock(api, till, '2026-12-21T18:02') // the lock is 60 s; a minute wider
    const after = await api.put(`/api/table-sessions/${sessionId}/discount`, { data: right })
    await soft(till, 'B2 after the wait the right PIN works again', async () => { expect(after.status()).toBe(200) })
})

test('B3 a waiter who left is switched off: not pickable any more, old rounds keep their name', async ({ api, till }) => {
    // TC-USR-002. Bee sends a round, then is deactivated.
    await newNight(api, till, '2026-12-22')
    const { tableId } = await makeTable(api, 'B3')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Bee', [{ item: 'Coke', qty: 1 }])
    const bee = await waiterId(api, 'Bee')
    const admin = await signIn('admin', '1675')
    const off = await admin.put(`/api/users/${bee}`, { data: { name: 'Bee', role: 'WAITER', isActive: false } })
    await soft(till, 'B3 the owner can switch a waiter off', async () => { expect(off.status()).toBe(200) })
    try {
        const list = await expectStatus(await api.get('/api/waiters'), 200)
        await soft(till, 'B3 Bee is gone from the waiter list', async () => {
            expect((list as any[]).map(w => w.name)).not.toContain('Bee')
        })
        const b = await bill(api, sessionId)
        await soft(till, 'B3 Bee\'s old round still shows her name', async () => {
            expect(JSON.stringify(b.orders[0])).toContain('Bee')
        })
        const late = await api.post('/api/orders', { data: { sessionId, waiterId: bee, status: 'SENT', items: [{ menuId: b.orders[0].items[0].menuId, name: 'Coke', price: 30, quantity: 1 }], total: 30, subtotal: 30, tax: 0, discount: 0 } })
        await soft(till, 'B3 a round can no longer be sent under a switched-off waiter', async () => { expect(late.status()).toBeGreaterThanOrEqual(400) })
    } finally {
        await admin.put(`/api/users/${bee}`, { data: { name: 'Bee', role: 'WAITER', isActive: true } })
        await admin.dispose()
    }
})

test('B4 a round with no waiter picked is refused, and the floor plan asks for one first', async ({ api, page }) => {
    // TC-ORD-002 (part). A fresh till that has never picked a waiter.
    await newNight(api, page, '2026-12-23')
    const { tableId } = await makeTable(api, 'B4')
    const { sessionId } = await openTab(api, tableId)
    const b = await bill(api, sessionId)
    const menu = await expectStatus(await api.get('/api/menu'), 200)
    const tiger = (menu as any[]).find(m => m.name === 'Tiger')
    const res = await api.post('/api/orders', { data: { sessionId, status: 'SENT', items: [{ menuId: tiger.id, name: 'Tiger', price: 55, quantity: 1 }], total: 55, subtotal: 55, tax: 0, discount: 0 } })
    await soft(page, 'B4 the API refuses a table round with no waiter', async () => { expect(res.status()).toBe(400) })

    await openTill(page)
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.getByText('S-B4', { exact: true }).first().tap()
    const asked = await page.getByText(/waiter|server|who/i).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
    await soft(page, 'B4 tapping a table with no waiter picked asks who is serving', async () => { expect(asked).toBe(true) })
    void b
})

test('B5 two waiters on one table: the servers report credits each only with their own round', async ({ api, till }) => {
    // TC-RPT-004. Nok: 2 Beer Lao = 90. Mai: 1 Mojito = 150. Paid 240 cash.
    const shift = await newNight(api, till, '2026-12-24')
    const { tableId } = await makeTable(api, 'B5')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 2 }])
    await sendRound(api, sessionId, 'Mai', [{ item: 'Mojito', qty: 1 }])
    await pay(api, sessionId, [{ method: 'CASH', amount: 240 }])
    const rep = await expectStatus(await api.get(`/api/reports/servers?shiftId=${shift.id}`), 200)
    const text = JSON.stringify(rep)
    await soft(till, 'B5 Nok is credited 90 and Mai 150', async () => {
        const rows = (Array.isArray(rep) ? rep : rep.servers ?? rep.rows ?? []) as any[]
        const of = (n: string) => rows.find(r => JSON.stringify(r).includes(n))
        expect(JSON.stringify(of('Nok'))).toMatch(/\b90\b/)
        expect(JSON.stringify(of('Mai'))).toMatch(/\b150\b/)
    })
    void text
})

test('B6 a staff member types the address of an owner page and lands on the floor plan', async ({ till }) => {
    // TC-RGT-003. Owner's call (23 Nov): Users, Reports and Settings are owner and manager only; staff got the dashboard on 9 Dec.
    for (const path of ['/settings', '/users', '/reports']) {
        await till.goto(path)
        await soft(till, `B6 staff typing ${path} is sent to the floor plan`, async () => {
            await expect(till).toHaveURL(/\/tables/)
        })
    }
})

test('B7 the owner changes one staff member\'s PIN: only that person\'s PIN changes', async ({ page }) => {
    // TC-USR-003. Owner's call (23 Nov): one PIN per person. The old "one PIN for a whole role" route is gone.
    const admin = await signIn('admin', '1675')
    const users = await expectStatus(await admin.get('/api/users'), 200)
    const johnny = (users as any[]).find(u => u.username === 'staff2')
    const put = (pin: string) => admin.put(`/api/users/${johnny.id}`, {
        data: { name: johnny.name, username: johnny.username, role: johnny.role, isActive: true, pin },
    })
    try {
        await soft(page, 'B7 the "same PIN for a whole role" route is gone', async () => {
            expect((await admin.post('/api/auth/update-pin', { data: { role: 'STAFF', newPin: '4321' } })).status()).toBe(404)
        })
        await expectStatus(await put('4321'), 200)
        const s1 = await page.request.post('/api/auth/pin-login', { data: { username: 'staff1', pin: '4321' } })
        const s2 = await page.request.post('/api/auth/pin-login', { data: { username: 'staff2', pin: '4321' } })
        await soft(page, 'B7 the new PIN works for staff2 only', async () => {
            expect({ staff1: s1.status(), staff2: s2.status() }).toEqual({ staff1: 401, staff2: 200 })
        })
    } finally {
        await put('2267')
        await admin.dispose()
    }
})

test('B8 someone guesses PINs at the sign-in screen: 5 wrong locks that name for a minute', async ({ api, page }) => {
    // TC-RGT-004. Owner's call (23 Nov). Uses staff2, so staff1 (every other situation's till) stays free.
    await setClock(api, page, '2027-02-01T18:00')
    const login = (pin: string) => page.request.post('/api/auth/pin-login', { data: { username: 'staff2', pin } })
    for (let i = 0; i < 5; i++) await login(String(1000 + i))
    const locked = await login('2267')
    const lockedBody = await locked.json().catch(() => ({}))
    await soft(page, 'B8 after 5 wrong PINs even the right PIN is refused (429)', async () => { expect(locked.status()).toBe(429) })
    await soft(page, 'B8 the refusal says how long to wait', async () => { expect(lockedBody.retryInMs).toBeGreaterThan(0) })
    await page.goto('/pin-login')
    await page.locator('select').selectOption('staff2')
    await keypad(page, '2267')
    await soft(page, 'B8 the sign-in screen says to wait', async () => {
        await expect(page.getByText(/wait|try again|ລໍຖ້າ/i).first()).toBeVisible()
    })
    await setClock(api, page, '2027-02-01T18:02') // the lock is 60 s; a minute wider
    await soft(page, 'B8 after the wait the right PIN signs in', async () => { expect((await login('2267')).status()).toBe(200) })
})
