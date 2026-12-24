// J. The till between a phone and a desktop: a phone held sideways, and 640-819px.
import { test, expect, openTill, newNight, makeTable, openTab, sendRound, menuItem, pickWaiter, bill, setLanguage, fitsTill } from './kit.ts'
import type { Locator, Page } from '@playwright/test'

test.use({ hasTouch: true })

const fits = (page: Page, name: string) => fitsTill(page, name, true)

const round = [{ item: 'Chivas 12 Set', qty: 1 }, { item: 'Beer Lao', qty: 12 }, { item: 'Coke', qty: 2 }]
const whole = (l: Locator) => expect(l).toBeInViewport({ ratio: 1 })
const scrollTop = (page: Page) => page.locator('h3').first().evaluate((h) => h.closest('.overflow-y-auto')!.scrollTop)

const sizes = [[844, 390], [740, 360], [640, 900], [768, 1024]] as const
sizes.forEach(([width, height], n) => {
    const size = `${width}x${height}`
    test.describe(size, () => {
        test.use({ viewport: { width, height } })

        test(`J1 menu, bill and Pay are in reach, at ${size}`, async ({ api, page }) => {
            await newNight(api, page, `2027-06-0${n + 1}`)
            const { sessionId } = await openTab(api, (await makeTable(api, `J1-${size}`)).tableId)
            await sendRound(api, sessionId, 'Nok', round)
            await openTill(page)
            await pickWaiter(page, api, 'Nok')
            await page.goto(`/pos?session=${sessionId}`)

            const viewBill = page.getByRole('button', { name: /View Bill/ })
            await expect(viewBill).toContainText('15 Items')
            // The till has the whole width, and at least two drinks are on screen without scrolling.
            await expect(page.locator('aside')).toBeHidden()
            await whole(page.locator('h3').nth(1))
            // Room for a second row of drinks under the header, search and categories.
            expect((await page.locator('h3:visible').first().evaluate((h) => h.closest('.overflow-y-auto')!.clientHeight))).toBeGreaterThanOrEqual(150)
            await whole(viewBill)
            await fits(page, 'menu')

            await page.locator('h3').nth(1).tap()
            await expect(viewBill).toContainText('16 Items')
            await page.locator('h3:visible').last().scrollIntoViewIfNeeded()
            const before = await scrollTop(page)
            // A tall tablet shows the whole menu, so there is nothing to keep there.
            if (height < 1000) expect(before).toBeGreaterThan(0)

            await viewBill.tap()
            const sheet = page.getByRole('dialog', { name: 'Bill' })
            await fits(page, 'bill')
            for (const name of [/Table/, /Print Bill/, /Settle/]) await whole(sheet.getByRole('button', { name }))
            await sheet.getByRole('button', { name: 'Close' }).tap()
            await expect(sheet).toBeHidden()
            await expect(viewBill).toBeFocused()
            expect(await scrollTop(page)).toBe(before)

            await viewBill.tap()
            await sheet.getByRole('button', { name: /Settle/ }).tap()
            await page.waitForURL(/\/pos\/settle/)
            const cash = page.getByRole('button', { name: 'Cash', exact: true })
            await expect(cash).toBeDisabled()
            for (const name of ['1', '0', 'DEL']) await whole(page.getByRole('button', { name, exact: true }))
            await whole(cash)
            await fits(page, 'settle')
            await page.getByRole('button', { name: /Split evenly/ }).tap()
            await fits(page, 'split')
            await whole(page.getByRole('button', { name: 'Cancel' }))
            await page.getByRole('button', { name: 'Cancel' }).tap()
            await page.getByRole('button', { name: /Apply Discount/ }).tap()
            await fits(page, 'discount')
            await page.keyboard.press('Escape')

            const total = (await bill(api, sessionId)).total
            for (const d of '9000') await page.getByRole('button', { name: d, exact: true }).tap()
            await whole(cash)
            await fits(page, 'settle-typed')
            await cash.tap()
            await expect(page.frameLocator('iframe').locator('#printable-receipt')).toBeVisible()
            const paid = await bill(api, sessionId)
            expect([paid.status, paid.balance, paid.payments[0].amount]).toEqual(['CLOSED', 0, total])
        })

        test(`J2 the same screens fit in Lao, at ${size}`, async ({ api, page }) => {
            await newNight(api, page, `2027-06-1${n + 1}`)
            const { sessionId } = await openTab(api, (await makeTable(api, `J2-${size}`)).tableId)
            await sendRound(api, sessionId, 'Nok', round)
            await openTill(page)
            await pickWaiter(page, api, 'Nok')
            await setLanguage(api, 'lo')
            try {
                await page.goto(`/pos?session=${sessionId}`)
                const viewBill = page.getByRole('button', { name: /ເບິ່ງບິນ/ })
                // An unsent line too, so Send and the New block are on screen.
                await page.getByRole('heading', { name: ((await menuItem(api, 'Coke')) as unknown as { localName: string }).localName, exact: true }).tap()
                await expect(viewBill).toContainText('16')
                await fits(page, 'lao-menu')
                await viewBill.tap()
                await expect(page.getByRole('dialog', { name: 'ບິນ' })).toBeVisible()
                await fits(page, 'lao-bill')
                await page.goto(`/pos/settle?session=${sessionId}`)
                await whole(page.getByRole('button', { name: '0', exact: true }))
                await fits(page, 'lao-settle')
            } finally {
                await setLanguage(api, 'en')
            }
        })
    })
})

test('J3 turning the phone keeps the bill open', async ({ api, page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await newNight(api, page, '2027-06-21')
    const { sessionId } = await openTab(api, (await makeTable(api, 'J3')).tableId)
    await sendRound(api, sessionId, 'Nok', round)
    await openTill(page)
    await page.goto(`/pos?session=${sessionId}`)
    await page.getByRole('button', { name: /View Bill/ }).tap()
    const sheet = page.getByRole('dialog', { name: 'Bill' })
    await expect(sheet).toBeVisible()
    await page.setViewportSize({ width: 844, height: 390 })
    await whole(sheet.getByRole('button', { name: /Settle/ }))
})
