// I. The till on a waiter's phone: order to paid with one thumb, and what is refused.
import { test, expect, openTill, newNight, makeTable, openTab, sendRound, menuItem, bill, expectStatus, setLanguage, fitsTill } from './kit.ts'
import type { APIRequestContext } from '@playwright/test'

test.use({ hasTouch: true })

const lao = async (api: APIRequestContext, name: string) => ((await menuItem(api, name)) as unknown as { localName: string }).localName

for (const [width, height] of [[390, 844], [360, 740]] as const) {
    test.describe(`${width}px`, () => {
        test.use({ viewport: { width, height } })

        test(`I1 order to paid with change, at ${width}px`, async ({ api, page }) => {
            await newNight(api, page, width === 390 ? '2027-04-01' : '2027-04-02')
            const table = `S-I1-${width}`
            await makeTable(api, `I1-${width}`)
            const categories = await expectStatus(await api.get('/api/menu/categories'), 200)
            const mixers = categories.find((c: { name: string }) => c.name === 'Mixers')
            const sugar = (on: boolean) => api.put(`/api/menu/categories/${mixers.id}`, { data: { ...mixers, hasSugarLevel: on } })
            await expectStatus(await sugar(true), 200)
            try {
                await openTill(page)
                await page.getByRole('button', { name: 'Nok', exact: true }).waitFor()
                await fitsTill(page, 'floor')
                await page.getByRole('button', { name: 'Nok', exact: true }).tap() // the floor asks who is serving first
                await page.getByText(table, { exact: true }).tap()
                await page.waitForURL(/\/pos\?session=/)
                const sessionId = new URL(page.url()).searchParams.get('session')!

                await page.getByRole('button', { name: /Nok/ }).tap()
                await fitsTill(page, 'server-picker')
                await page.getByRole('dialog').getByRole('button', { name: 'Nok' }).tap()

                const viewBill = page.getByRole('button', { name: /View Bill/ })
                await expect(viewBill).toContainText('0 Items')
                await fitsTill(page, 'menu')

                // An item found by name, with an option chosen.
                await page.getByPlaceholder(/Search/).fill('Coke')
                await page.getByRole('heading', { name: await lao(api, 'Coke') }).tap()
                await fitsTill(page, 'options')
                await page.getByRole('dialog').getByRole('button', { name: /No Sweet/i }).tap()
                await page.getByRole('dialog').getByRole('button', { name: /Add|Confirm/ }).tap()
                await page.getByPlaceholder(/Search/).fill('')

                // Further down the menu, so there is a scroll position to keep.
                const snack = page.getByRole('heading', { name: await lao(api, 'French Fries') })
                await snack.tap()
                await expect(viewBill).toContainText('2 Items')
                const menuScroll = () => snack.evaluate((el) => el.closest('.overflow-y-auto')!.scrollTop)
                const before = await menuScroll()
                expect(before).toBeGreaterThan(0)

                await viewBill.tap()
                const sheet = page.getByRole('dialog', { name: 'Bill' })
                await sheet.getByRole('button', { name: '+' }).last().tap()
                await fitsTill(page, 'bill-unsent')
                await sheet.getByRole('button', { name: /^Edit/ }).last().tap()
                await page.locator('#prep-note').fill('no salt')
                await fitsTill(page, 'note')
                await page.getByRole('dialog').last().getByRole('button', { name: /Add|Confirm|Save|Update/ }).tap()
                await expect(sheet).toContainText('no salt')
                await sheet.getByRole('button', { name: 'Enter quantity' }).last().tap()
                await fitsTill(page, 'quantity')
                await page.getByRole('dialog').last().getByRole('button', { name: 'Cancel' }).tap()
                await sheet.getByRole('button', { name: 'Close' }).tap()
                await expect(sheet).toBeHidden()
                await expect(viewBill).toBeFocused()
                expect(await menuScroll()).toBe(before)

                await page.getByRole('button', { name: 'Send', exact: true }).tap()
                await expect.poll(async () => (await bill(api, sessionId)).orders.length).toBe(1)
                const lines = (await bill(api, sessionId)).orders[0].items
                expect(lines.map((l: any) => [l.quantity, l.note ?? ''])).toEqual(expect.arrayContaining([[1, ''], [2, 'no salt']]))
                await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeHidden()

                await viewBill.tap()
                await fitsTill(page, 'bill-sent')
                await sheet.getByRole('button', { name: /Settle/ }).tap()
                await page.waitForURL(/\/pos\/settle/)
                const total = (await bill(api, sessionId)).total
                const cash = page.getByRole('button', { name: 'Cash', exact: true })
                await expect(cash).toBeDisabled()
                await fitsTill(page, 'settle')
                await page.getByRole('button', { name: /Split evenly/ }).tap()
                await fitsTill(page, 'split')
                await page.getByRole('button', { name: 'Cancel' }).tap()
                await page.getByRole('button', { name: /Apply Discount/ }).tap()
                await fitsTill(page, 'discount')
                await page.keyboard.press('Escape')

                for (const d of '500') await page.getByRole('button', { name: d, exact: true }).tap()
                await expect(cash).toBeInViewport({ ratio: 1 })
                await expect(page.getByText('500 ฿').first()).toBeInViewport({ ratio: 1 })
                await fitsTill(page, 'settle-typed')
                await cash.tap()
                const receipt = page.frameLocator('iframe')
                await expect(receipt.locator('#printable-receipt')).toContainText(new RegExp(`Change[^0-9]*${500 - total}`))
                await page.screenshot({ path: `test-results/phone-receipt-${width}.png` })
                const paid = await bill(api, sessionId)
                expect([paid.status, paid.balance, paid.payments[0].amount]).toEqual(['CLOSED', 0, total])
            } finally {
                await sugar(false)
            }
        })

        test(`I3 the same screens fit in Lao, at ${width}px`, async ({ api, page }) => {
            await newNight(api, page, width === 390 ? '2027-04-05' : '2027-04-06')
            const { sessionId } = await openTab(api, (await makeTable(api, `I3-${width}`)).tableId)
            await sendRound(api, sessionId, 'Nok', [{ item: 'Chivas 12 Set', qty: 1 }, { item: 'Beer Lao', qty: 12 }])
            await openTill(page)
            await setLanguage(api, 'lo')
            try {
                await page.goto(`/pos?session=${sessionId}`)
                const viewBill = page.getByRole('button', { name: /ເບິ່ງບິນ/ })
                await expect(viewBill).toContainText('13')
                await fitsTill(page, 'lao-menu')
                await viewBill.tap()
                const sheet = page.getByRole('dialog', { name: 'ບິນ' })
                await expect(sheet).toBeVisible()
                await fitsTill(page, 'lao-bill')
                await page.goto(`/pos/settle?session=${sessionId}`)
                await expect(page.getByRole('button', { name: '7', exact: true })).toBeVisible()
                await fitsTill(page, 'lao-settle')
            } finally {
                await setLanguage(api, 'en')
            }
        })

        test(`I2 refused without a server or an amount, at ${width}px`, async ({ api, page }) => {
            await newNight(api, page, width === 390 ? '2027-04-03' : '2027-04-04')
            const { sessionId } = await openTab(api, (await makeTable(api, `I2-${width}`)).tableId)
            await openTill(page)
            await page.goto(`/pos?session=${sessionId}`)
            await page.getByRole('heading', { name: await lao(api, 'Beer Lao'), exact: true }).tap()
            await page.getByRole('button', { name: 'Send', exact: true }).tap()
            await expect(page.locator('[data-sonner-toast]')).toBeVisible()
            await page.screenshot({ path: `test-results/phone-refused-${width}.png` })
            expect((await bill(api, sessionId)).orders).toEqual([])
            // The line is still there to send.
            await expect(page.getByRole('button', { name: /View Bill/ })).toContainText('1 Items')

            await page.goto(`/pos/settle?session=${sessionId}`)
            await expect(page.getByRole('button', { name: 'Cash', exact: true })).toBeDisabled()
        })
    })
}
