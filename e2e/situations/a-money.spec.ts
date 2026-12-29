// A. Money night: what the drawer, the bills and the Z report say after real nights.
// Each situation runs its own night (its own date) so its Z totals are its own.
// Prices from prisma/seedBarData.js: Beer Lao 45, Heineken 60, Tiger 55, Mojito 150,
// Gin Tonic 160, Mixed Nuts 80, Fried Squid 120, Beer Lao Bucket (5) 210. Kip rate 680.
import {
    test, expect, finding, soft, newNight, makeTable, openTab, sendRound, bill, pay, zReport,
    setClock, setLanguage, closeShift, expectStatus, tap, keypad, pickWaiter, MGR,
} from './kit.ts'

const settle = (page: any, sessionId: string) => page.goto(`/pos/settle?session=${sessionId}`)

test('A1 first tab of the night is paid in cash; the receipt shows the total, the kip line, and fits 58/80 mm in Lao', async ({ api, till }) => {
    // TC-PAY-001. Two Beer Lao + Mixed Nuts = 45*2 + 80 = 170 baht = 115,600 kip.
    await newNight(api, till, '2026-12-01')
    const { tableId } = await makeTable(api, 'A1')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao', qty: 2 }, { item: 'Mixed Nuts', qty: 1 }])

    await settle(till, sessionId)
    await expect(till.getByText('170').first()).toBeVisible()
    await tap(till, 'Full balance')
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()

    await soft(till, 'A1 the bill closes after full cash', async () => {
        await expect.poll(async () => (await bill(api, sessionId)).status, { timeout: 10_000 }).toBe('CLOSED')
    })
    // The settle screen shows the receipt (an iframe of /receipt); staff tap its Print button.
    await soft(till, 'A1 the receipt comes up when the bill closes', async () => {
        await expect(till.locator('iframe[src*="/receipt"]')).toBeAttached({ timeout: 10_000 })
    })

    const receipt = await till.context().newPage()
    await receipt.goto(`/receipt?session=${sessionId}`)
    await soft(receipt, 'A1 receipt shows the total 170', async () => { await expect(receipt.getByText(/170/).first()).toBeVisible() })
    await soft(receipt, 'A1 receipt shows the kip line (170 x 680 = 115,600)', async () => {
        await expect(receipt.getByText(/115[,.]?600/).first()).toBeVisible()
    })

    // The same receipt in Lao, at the two paper widths the bar might buy.
    await setLanguage(api, 'lo')
    try {
        // The bar's printer takes 80 mm paper (owner, 23 Nov). Checked as it prints:
        // the on-screen preview adds Print/Close buttons that never reach paper.
        const lao = await till.context().newPage()
        await lao.setViewportSize({ width: 302, height: 900 })
        await lao.emulateMedia({ media: 'print' })
        await lao.goto(`/receipt?session=${sessionId}`)
        await expect(lao.getByText(/170/).first()).toBeVisible()
        await soft(lao, 'A1 Lao receipt fits 80 mm paper without sideways overflow', async () => {
            const over = await lao.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
            expect(over).toBeLessThanOrEqual(1)
        })
        await finding('fine', 'A1 Lao receipt at 80 mm', 'screenshot attached for a look at tone marks and wrapping', lao)
        await lao.close()
    } finally {
        await setLanguage(api, 'en')
    }
})

test('A2 four friends split one tab: by item works, and asking for an even split', async ({ api, till }) => {
    // TC-SPL-001. 4 Heineken + 2 Fried Squid = 240 + 240 = 480. One guest takes 1 Heineken + 1 Squid = 180.
    await newNight(api, till, '2026-12-02')
    const { tableId } = await makeTable(api, 'A2')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Mai', [{ item: 'Heineken', qty: 4 }, { item: 'Fried Squid', qty: 2 }])
    const lines = (await bill(api, sessionId)).orders.flatMap((o: any) => o.items)
    const heineken = lines.find((l: any) => l.name.includes('Heineken'))
    const squid = lines.find((l: any) => l.name.includes('Squid'))

    const split = await api.post(`/api/table-sessions/${sessionId}/split`, {
        data: { items: [{ itemId: heineken.id, quantity: 1 }, { itemId: squid.id, quantity: 1 }] },
    })
    const body = await expectStatus(split, 200)
    const newId = body.sessionId
    const [a, b] = [await bill(api, sessionId), await bill(api, newId)]
    await soft(till, 'A2 the two bills add up to the original 480', async () => { expect(a.total + b.total).toBe(480) })
    await soft(till, 'A2 the split-off bill is 180', async () => { expect(b.total).toBe(180) })

    // On the floor plan, tapping a split table must ask which bill.
    await pickWaiter(till, api, 'Mai') // with no waiter picked the floor plan asks for one first (B4)
    await till.goto('/tables')
    await till.getByText('S-A2', { exact: true }).first().tap()
    const asked = await till.getByText(/which bill/i).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
    await soft(till, 'A2 tapping a split table asks which bill', async () => { expect(asked).toBe(true) })

    // Split evenly (owner chose it, 23 Nov): the 300 left on the first bill, 4 ways.
    await settle(till, sessionId)
    await tap(till, 'Split evenly')
    await till.getByRole('button', { name: /^4 .*each/ }).tap()
    await soft(till, 'A2 split 4 ways asks 75 from person 1', async () => {
        await expect(till.getByText('Person 1 of 4 pays 75 ฿')).toBeVisible()
    })
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    // Person 2 pays 100 instead: the 125 left is spread over the other two.
    await expect(till.getByText('Person 2 of 4 pays 75 ฿')).toBeVisible()
    await tap(till, 'CLR')
    await keypad(till, '100')
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    await soft(till, 'A2 after an overpay the next share is 63 (125 over 2)', async () => {
        await expect(till.getByText('Person 3 of 4 pays 63 ฿')).toBeVisible()
    })
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    await expect(till.getByText('Person 4 of 4 pays 62 ฿')).toBeVisible()
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    await soft(till, 'A2 the bill closes once all four have paid, 75+100+63+62', async () => {
        await expect.poll(async () => (await bill(api, sessionId)).status, { timeout: 10_000 }).toBe('CLOSED')
        const amounts = (await bill(api, sessionId)).payments.map((p: any) => p.amount)
        expect(amounts.sort((x: number, y: number) => x - y)).toEqual([62, 63, 75, 100])
    })
})

test('A3 one bill paid part cash, part bank transfer', async ({ api, till }) => {
    // TC-PAY-003. 2 Heineken = 120: 100 cash, 20 by transfer.
    const shift = await newNight(api, till, '2026-12-03')
    const { tableId } = await makeTable(api, 'A3')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 2 }])

    await settle(till, sessionId)
    await keypad(till, '100')
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    await expect(till.getByText(/payment received/i).first()).toBeVisible()
    await tap(till, 'Full balance')
    await tap(till, 'Bank transfer')
    await tap(till, 'Transfer received')

    await soft(till, 'A3 the bill closes once cash + transfer cover it', async () => {
        await expect.poll(async () => (await bill(api, sessionId)).status, { timeout: 10_000 }).toBe('CLOSED')
    })
    const z = await zReport(api, shift.id)
    await soft(till, 'A3 Z shows cash 100 and transfer 20', async () => {
        const by = JSON.stringify(z.byMethod)
        expect(z.cashTaken).toBe(100)
        expect(by).toMatch(/TRANSFER\D+20\b/)
    })
    await soft(till, 'A3 Z received is 120', async () => { expect(z.received).toBe(120) })
})

test('A4 a manager discount on one table and a comped drink on another: bill, receipt and Z agree', async ({ api, till }) => {
    // TC-DSC-001/002. 3 Mojito = 450, 10% off = 405 paid cash. 1 Gin Tonic 160 comped.
    const shift = await newNight(api, till, '2026-12-04')
    const t1 = await makeTable(api, 'A4a')
    const s1 = await openTab(api, t1.tableId)
    await sendRound(api, s1.sessionId, 'Bee', [{ item: 'Mojito', qty: 3 }])
    await expectStatus(await api.put(`/api/table-sessions/${s1.sessionId}/discount`, {
        data: { discountType: 'PERCENT', discountValue: 10, ...MGR },
    }), 200)
    const b1 = await bill(api, s1.sessionId)
    await soft(till, 'A4 10% off 450 makes the bill 405', async () => { expect(b1.total).toBe(405) })
    await expectStatus((await pay(api, s1.sessionId, [{ method: 'CASH', amount: 405 }]))[0], 200)

    const t2 = await makeTable(api, 'A4b')
    const s2 = await openTab(api, t2.tableId)
    await sendRound(api, s2.sessionId, 'Bee', [{ item: 'Gin Tonic', qty: 1 }])
    await expectStatus(await api.post(`/api/table-sessions/${s2.sessionId}/comp`, { data: MGR }), 200)

    const receipt = await till.context().newPage()
    await receipt.goto(`/receipt?session=${s1.sessionId}`)
    await soft(receipt, 'A4 receipt shows the discount (45) and the total 405', async () => {
        await expect(receipt.getByText(/45\b/).first()).toBeVisible()
        await expect(receipt.getByText(/405/).first()).toBeVisible()
    })

    const z = await zReport(api, shift.id)
    await soft(till, 'A4 Z: gross 610, discounts 45, comped 160, received 405', async () => {
        expect({ gross: z.gross, discounts: z.discounts, comped: z.comped, received: z.received })
            .toEqual({ gross: 610, discounts: 45, comped: 160, received: 405 })
    })
})

test('A5 a regular runs a tab on pay-later and settles it the next night', async ({ api, till }) => {
    // TC-TAB-001. 2 Beer Lao Bucket = 420 put on the customer's tab, paid next night.
    const night1 = await newNight(api, till, '2026-12-05')
    const customer = await expectStatus(await api.post('/api/customers', { data: { name: 'Khun A5', phone: '020 5555 0105' } }), 201)
    const { tableId } = await makeTable(api, 'A5')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Beer Lao Bucket (5)', qty: 2 }])
    await expectStatus(await api.post(`/api/table-sessions/${sessionId}/pay-later`, {
        data: { customerId: customer.id ?? customer.customer?.id, ...MGR },
    }), 200)
    const z1Live = await zReport(api, night1.id)
    await soft(till, 'A5 night 1 Z shows 420 owed on tabs, 0 received', async () => {
        expect({ owed: z1Live.owed, received: z1Live.received }).toEqual({ owed: 420, received: 0 })
    })

    const night2 = await newNight(api, till, '2026-12-06')
    await expectStatus(await api.post(`/api/customers/${customer.id ?? customer.customer?.id}/settle-tab`, { data: { amount: 420 } }), 200)
    const z1 = await zReport(api, night1.id)
    const z2 = await zReport(api, night2.id)
    // Owner's call (23 Nov): the sale on night 1, the cash on night 2.
    await soft(till, 'A5 night 1 books the 420 sale; night 2 books 420 cash and no sale', async () => {
        expect({ n1gross: z1.gross, n2gross: z2.gross, n2cash: z2.cashTaken }).toEqual({ n1gross: 420, n2gross: 0, n2cash: 420 })
    })
    await soft(till, 'A5 night 1 still reports the 420 debt; night 2 reports it collected', async () => {
        expect({ owed: z1.owed, off: z1.unreconciled, collected: z2.debtCollected, openTables: z2.onOpenBills })
            .toEqual({ owed: 420, off: 0, collected: 420, openTables: 0 })
    })
    await setLanguage(api, 'lo')
    await till.goto(`/receipt/z?shift=${night2.id}`)
    await soft(till, 'A5 the night 2 slip calls it old debt, not an open table', async () => {
        await expect(till.getByText('ຮັບຈາກໜີ້ຄ້າງຈ່າຍ')).toBeVisible()
        await expect(till.getByText('ຮັບຈາກໂຕະທີ່ຍັງເປີດຢູ່')).toHaveCount(0)
    })
    await till.goto(`/receipt/z?shift=${night1.id}`)
    await expect(till.getByText('ໜີ້ຂອງກະນີ້')).toBeVisible()
    await setLanguage(api, 'en')
    const [debtPayment] = (await bill(api, sessionId)).payments
    await expectStatus(await api.post(`/api/payments/${debtPayment.id}/refund`, { data: { reason: 'x', ...MGR } }), 200)
    const z1Refunded = await zReport(api, night1.id)
    const z2Refunded = await zReport(api, night2.id)
    await soft(till, 'A5 refunding the debt payment leaves the sale and the debt on night 1', async () => {
        expect({ gross: z1Refunded.gross, owed: z1Refunded.owed, n2gross: z2Refunded.gross, n2cash: z2Refunded.cashTaken })
            .toEqual({ gross: 420, owed: 420, n2gross: 0, n2cash: 0 })
    })
    // Still a debt, not a table: it can be collected again, and the shift can close.
    await expectStatus(await api.post(`/api/customers/${customer.id ?? customer.customer?.id}/settle-tab`, { data: { amount: 420 } }), 200)
    await expectStatus(await closeShift(api, night2.id, 420), 200)
    const noShift = await api.post(`/api/customers/${customer.id ?? customer.customer?.id}/settle-tab`, { data: { amount: 1 } })
    await soft(till, 'A5 debt money is refused while no shift is open', async () => {
        expect({ status: noShift.status(), error: (await noShift.json()).error }).toEqual({ status: 409, error: 'NO_OPEN_SHIFT' })
    })
})

test('A6 the night runs past midnight: sales at 00:30 land in the same night', async ({ api, till }) => {
    // TC-SHF-002. Tiger 55 at 23:50, Tiger 55 at 00:30, paid 110 cash at 00:40.
    const shift = await newNight(api, till, '2026-12-07')
    const { tableId } = await makeTable(api, 'A6')
    const { sessionId } = await openTab(api, tableId)
    await setClock(api, till, '2026-12-07T23:50')
    await sendRound(api, sessionId, 'Mai', [{ item: 'Tiger', qty: 1 }])
    await setClock(api, till, '2026-12-08T00:30')
    await sendRound(api, sessionId, 'Mai', [{ item: 'Tiger', qty: 1 }])
    await setClock(api, till, '2026-12-08T00:40')

    await settle(till, sessionId)
    await tap(till, 'Full balance')
    await till.getByRole('button', { name: 'Cash', exact: true }).tap()
    await expect.poll(async () => (await bill(api, sessionId)).status, { timeout: 10_000 }).toBe('CLOSED')

    await setClock(api, till, '2026-12-08T02:00')
    await expectStatus(await closeShift(api, shift.id, 110), 200)
    const z = await zReport(api, shift.id)
    await soft(till, 'A6 the Z for the 7th counts both rounds (gross 110) and the cash (110)', async () => {
        expect({ gross: z.gross, cash: z.cashTaken }).toEqual({ gross: 110, cash: 110 })
    })
    await soft(till, 'A6 the drawer balances: difference 0', async () => { expect(z.shift.difference).toBe(0) })

    // Owner's call (23 Nov): reports by date follow the night, until 06:00 next morning.
    const sales = await expectStatus(await api.get(`/api/reports/analytics?startDate=2026-12-07&endDate=2026-12-07`), 200)
    await soft(till, 'A6 the Sales report for 7 Dec counts both rounds (2 orders, 110), the 00:30 one included', async () => {
        expect(sales.dailyTrend).toEqual([{ date: '2026-12-07', revenue: 110, orders: 2 }])
    })
    const next = await expectStatus(await api.get(`/api/reports/analytics?startDate=2026-12-08&endDate=2026-12-08`), 200)
    await soft(till, 'A6 the Sales report for 8 Dec does not count the 00:30 round again', async () => {
        expect(next.dailyTrend).toEqual([])
    })
})

test('A7 the shift is left open overnight, then the first sale next morning', async ({ api, till }) => {
    // TC-SHF-003. Shift opened 18:00 on the 9th, never closed; a round at 11:00 on the 10th.
    await newNight(api, till, '2026-12-09')
    const { tableId } = await makeTable(api, 'A7')
    // Owner's call (23 Nov): warn on the floor plan after 12 hours, never block.
    await till.goto('/tables')
    await soft(till, 'A7 at 23:00 the same night there is no old-shift warning', async () => {
        await setClock(api, till, '2026-12-09T23:00')
        await till.reload()
        await expect(till.getByText(/never closed/i)).toHaveCount(0)
    })
    await setClock(api, till, '2026-12-10T11:00')
    const opened = await api.post('/api/table-sessions', { data: { tableId } })
    await till.reload()
    await soft(till, 'A7 next morning the floor plan warns the shift from 9/12 18:00 was never closed', async () => {
        await expect(till.getByRole('alert').filter({ hasText: /9\/12 18:00.*never closed/ })).toBeVisible()
    })
    await soft(till, 'A7 the warning never blocks: a table still opens', async () => { expect(opened.status()).toBe(200) })
    await till.getByRole('alert').getByRole('button', { name: /end shift/i }).tap()
    await soft(till, 'A7 the warning\'s End Shift button opens the close-shift count', async () => {
        await expect(till.getByRole('dialog')).toBeVisible()
    })
    await finding('fine', 'A7 old-shift warning on the floor plan', 'screenshot', till)
})

test('A8 a bill paid on one night is refunded the next night', async ({ api, till }) => {
    // TC-RFD-001. 2 Heineken = 120 cash on the 11th, refunded on the 12th.
    const night1 = await newNight(api, till, '2026-12-11')
    const { tableId } = await makeTable(api, 'A8')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 2 }])
    await expectStatus((await pay(api, sessionId, [{ method: 'CASH', amount: 120 }]))[0], 200)
    const paymentId = (await bill(api, sessionId)).payments[0].id

    // Owner's call (23 Nov): a manager may refund an earlier night's bill; it is cash out tonight.
    const night2 = await newNight(api, till, '2026-12-12', 500)
    const refund = await api.post(`/api/payments/${paymentId}/refund`, { data: { reason: 'charged twice', ...MGR } })
    const refundBody = await refund.json().catch(() => null)
    await soft(till, `A8 a manager refunds last night's bill (answer ${refund.status()} ${JSON.stringify(refundBody).slice(0, 80)})`, async () => {
        expect(refund.status()).toBe(200)
    })
    const z1 = await zReport(api, night1.id)
    const z2 = await zReport(api, night2.id)
    await soft(till, 'A8 night 1 keeps its takings (gross 120, received 120, cash 120)', async () => {
        expect({ gross: z1.gross, received: z1.received, cash: z1.cashTaken }).toEqual({ gross: 120, received: 120, cash: 120 })
    })
    await soft(till, 'A8 night 2 lists the refund (1, 120) and expects 120 less in the drawer (500 float → 380)', async () => {
        expect({ refunds: z2.refunds, expected: z2.expectedCash }).toEqual({ refunds: { count: 1, value: 120 }, expected: 380 })
    })
    await soft(till, 'A8 last night\'s bill stays closed, so tonight can still close its shift', async () => {
        expect((await bill(api, sessionId)).status).toBe('CLOSED')
    })
})

test('A8b a bill is refunded the same night it was paid', async ({ api, till }) => {
    // TC-RFD-002. 2 Heineken = 120 cash, refunded an hour later: the Z shows it and the drawer expects 120 less.
    const shift = await newNight(api, till, '2026-12-18', 500)
    const { tableId } = await makeTable(api, 'A8b')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 2 }])
    await expectStatus((await pay(api, sessionId, [{ method: 'CASH', amount: 120 }]))[0], 200)
    const paymentId = (await bill(api, sessionId)).payments[0].id
    await setClock(api, till, '2026-12-18T19:00')
    const refund = await api.post(`/api/payments/${paymentId}/refund`, { data: { reason: 'charged twice', ...MGR } })
    await soft(till, 'A8b a manager refunds tonight\'s bill', async () => { expect(refund.status()).toBe(200) })
    const z = await zReport(api, shift.id)
    await soft(till, 'A8b Z lists the refund (1, 120) and expects only the 500 float in the drawer', async () => {
        expect({ refunds: z.refunds, expected: z.expectedCash }).toEqual({ refunds: { count: 1, value: 120 }, expected: 500 })
    })
})

test('A9 closing the night: the Z matches every sale, void, comp and payment of the night', async ({ api, till }) => {
    // TC-SHF-001. Float 1000. T1 cash 170. T2 transfer 120. T3: 2 Tiger, one voided, then 55 cash. T4 Coke 30 comped.
    const shift = await newNight(api, till, '2026-12-13', 1000)
    const t = async (id: string) => (await openTab(api, (await makeTable(api, id)).tableId)).sessionId
    const s1 = await t('A9a'); await sendRound(api, s1, 'Nok', [{ item: 'Beer Lao', qty: 2 }, { item: 'Mixed Nuts', qty: 1 }])
    await pay(api, s1, [{ method: 'CASH', amount: 170 }])
    const s2 = await t('A9b'); await sendRound(api, s2, 'Mai', [{ item: 'Heineken', qty: 2 }])
    await pay(api, s2, [{ method: 'TRANSFER', amount: 120 }])
    // A void strikes a whole line, so the second Tiger is its own round.
    const s3 = await t('A9c'); await sendRound(api, s3, 'Ting', [{ item: 'Tiger', qty: 1 }])
    const r3 = await sendRound(api, s3, 'Ting', [{ item: 'Tiger', qty: 1 }])
    const line = r3.body.items?.[0] ?? (await bill(api, s3)).orders.find((o: any) => o.id === r3.orderId).items[0]
    await expectStatus(await api.post(`/api/orders/${r3.orderId}/void`, {
        data: { itemIds: [line.id], reason: 'CUSTOMER_CHANGED', note: 'one only', ...MGR },
    }), 200)
    const b3 = await bill(api, s3)
    await pay(api, s3, [{ method: 'CASH', amount: b3.balance }])
    const s4 = await t('A9d'); await sendRound(api, s4, 'Bee', [{ item: 'Coke', qty: 1 }])
    await api.post(`/api/table-sessions/${s4}/comp`, { data: MGR })

    await setClock(api, till, '2026-12-14T02:00')
    const cashExpected = 1000 + 170 + b3.balance
    const closed = await closeShift(api, shift.id, cashExpected)
    await soft(till, 'A9 the shift closes with every table settled', async () => { expect(closed.status()).toBe(200) })
    const z = await zReport(api, shift.id)
    await soft(till, `A9 voiding one of two Tigers leaves 55 to pay (got ${b3.balance})`, async () => { expect(b3.balance).toBe(55) })
    await soft(till, 'A9 Z: gross 375, comped 30, received 345, cash 225, 4 tickets', async () => {
        expect({ gross: z.gross, comped: z.comped, received: z.received, cash: z.cashTaken, tickets: z.tickets })
            .toEqual({ gross: 375, comped: 30, received: 345, cash: 225, tickets: 4 })
    })
    await soft(till, 'A9 Z lists the void (1 line, 55)', async () => { expect(z.voids).toEqual({ count: 1, value: 55 }) })
    await soft(till, 'A9 counted cash equals expected: difference 0', async () => {
        expect({ expected: z.expectedCash, difference: z.shift.difference }).toEqual({ expected: 1225, difference: 0 })
    })
    await till.goto('/reports')
    await finding('fine', 'A9 Reports page after close', 'screenshot for a look', till)
})

test('A9b closing is refused for an open table; once it is settled, End Shift no longer lists it', async ({ api, till }) => {
    // Found by the owner's tester (4 Dec 2026): the refusal's list stayed on
    // screen after the table was settled, until the page was reloaded.
    await newNight(api, till, '2027-02-11')
    const { sessionId } = await openTab(api, (await makeTable(api, 'A9b')).tableId)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Tiger', qty: 1 }])
    const openEndShift = async () => {
        await till.getByRole('button', { name: /End Shift|\(End\)/ }).first().tap()
        await expect(till.getByRole('button', { name: 'Confirm & Close Shift' })).toBeVisible()
    }
    const stillOpenNote = till.getByText(/These tables are still open/)

    await till.goto('/tables')
    await openEndShift()
    await till.getByRole('dialog').first().getByRole('button', { name: '1', exact: true }).first().tap()
    await tap(till, 'Confirm & Close Shift')
    await till.getByRole('combobox').last().tap()
    await till.getByRole('option', { name: /manager/i }).first().tap()
    await keypad(till.getByRole('dialog').last() as any, MGR.managerPin)
    await tap(till, 'Approve')
    await soft(till, 'A9b closing with a table open is refused and names it', async () => {
        await expect(stillOpenNote).toBeVisible()
        await expect(till.getByText('S-A9b').first()).toBeVisible()
    })

    await pay(api, sessionId, [{ method: 'CASH', amount: 55 }])
    await till.keyboard.press('Escape')
    await openEndShift()
    await soft(till, 'A9b reopened after the table is settled: the old list is gone', async () => {
        await expect(stillOpenNote).toHaveCount(0)
    })
    await till.keyboard.press('Escape')
})

test('A10 a VIP table with a minimum spend comes in under it', async ({ api, till }) => {
    // TC-MIN-001. Minimum 1000; they drink 1 Heineken Bucket (5) = 280; the top-up is 720.
    await newNight(api, till, '2026-12-15')
    const made = await expectStatus(await api.post('/api/tables', { data: { name: 'S-A10', area: 'VIP', seats: 10, displayOrder: 901, minSpend: 1000 } }), 200)
    const { sessionId } = await openTab(api, made.id ?? made.table?.id)
    await sendRound(api, sessionId, 'Nok', [{ item: 'Heineken Bucket (5)', qty: 1 }])
    await settle(till, sessionId)
    await soft(till, 'A10 the settle screen says the table is 720 short of its minimum', async () => {
        await expect(till.getByText(/720/).first()).toBeVisible({ timeout: 5000 })
    })
    const topUp = await api.post(`/api/table-sessions/${sessionId}/min-spend`)
    const after = await bill(api, sessionId)
    await soft(till, 'A10 adding the top-up makes the bill exactly 1000', async () => {
        expect(topUp.status()).toBe(200)
        expect(after.total).toBe(1000)
    })
})

test('A11 two tables join up: one merges into the other and pays once', async ({ api, till }) => {
    // TC-MRG-001. T-a: 2 Beer Lao = 90. T-b: 1 Mojito = 150. Merged bill 240.
    await newNight(api, till, '2026-12-16')
    const a = (await openTab(api, (await makeTable(api, 'A11a')).tableId)).sessionId
    const b = (await openTab(api, (await makeTable(api, 'A11b')).tableId)).sessionId
    await sendRound(api, a, 'Mai', [{ item: 'Beer Lao', qty: 2 }])
    await sendRound(api, b, 'Bee', [{ item: 'Mojito', qty: 1 }])
    await expectStatus(await api.post(`/api/table-sessions/${a}/merge`, { data: { fromSessionId: b } }), 200)
    const merged = await bill(api, a)
    await soft(till, 'A11 the merged bill is 240 and holds both waiters\' rounds', async () => {
        expect(merged.total).toBe(240)
        expect(merged.orders.length).toBe(2)
    })
    await soft(till, 'A11 the merged-away table is free again', async () => {
        expect((await bill(api, b)).status).toBe('CLOSED')
    })
    await till.goto(`/pos?session=${a}`)
    await finding('fine', 'A11 merged ticket on the till', 'screenshot for a look', till)
})

test('A12 a settled bill is reopened to add a forgotten round', async ({ api, till }) => {
    // TC-RPN-001. Paid 60 (1 Heineken) cash, reopened, 1 more Heineken added, 60 more paid.
    const shift = await newNight(api, till, '2026-12-17')
    const { tableId } = await makeTable(api, 'A12')
    const { sessionId } = await openTab(api, tableId)
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 1 }])
    await pay(api, sessionId, [{ method: 'CASH', amount: 60 }])
    const reopened = await api.post(`/api/table-sessions/${sessionId}/reopen`, { data: { reason: 'forgot a round', ...MGR } })
    await soft(till, 'A12 a manager can reopen a settled bill', async () => { expect(reopened.status()).toBe(200) })
    if (reopened.status() !== 200) return
    await sendRound(api, sessionId, 'Ting', [{ item: 'Heineken', qty: 1 }])
    const b = await bill(api, sessionId)
    await soft(till, 'A12 the reopened bill owes only the new 60', async () => { expect(b.balance).toBe(60) })
    await pay(api, sessionId, [{ method: 'CASH', amount: 60 }])
    const z = await zReport(api, shift.id)
    await soft(till, 'A12 Z counts 120 gross and 120 cash, not the first 60 twice', async () => {
        expect({ gross: z.gross, cash: z.cashTaken }).toEqual({ gross: 120, cash: 120 })
    })
})
