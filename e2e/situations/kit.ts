import { test as base, expect, request as pwRequest, type APIRequestContext, type APIResponse, type Page } from '@playwright/test'

export { expect }
export type Kind = 'bug' | 'your-call' | 'fine'

const BASE = `http://localhost:${Number(process.env.E2E_PORT) || 3100}`
export const MANAGER = { username: 'manager', pin: '2468' }
export const STAFF = { username: 'staff1', pin: '3978' }
/** The manager approval most money routes ask for in their body. */
export const MGR = { managerUsername: MANAGER.username, managerPin: MANAGER.pin }

// Findings are test annotations (read back by scripts/print-findings.mjs), plus a screenshot.
export async function finding(kind: Kind, title: string, detail: string, page?: Page): Promise<void> {
    const info = base.info()
    info.annotations.push({ type: kind, description: `${title} — ${detail}` })
    if (page) {
        // A file, not an inline body, so the findings JSON stays small and the page can link the picture.
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
        const path = info.outputPath(`${title.replace(/[^\w]+/g, '-').slice(0, 60)}.png`)
        if (await page.screenshot({ path }).then(() => true, () => false)) await info.attach(title, { path, contentType: 'image/png' })
    }
}

// A failed check becomes a bug finding and the situation carries on.
export async function soft(page: Page, title: string, check: () => Promise<void>): Promise<boolean> {
    try {
        await check()
        return true
    } catch (e) {
        // Keep the first line plus Expected/Received, without terminal colour codes.
        const lines = (e instanceof Error ? e.message : String(e)).replace(/\u001b\[[0-9;]*m/g, '').split('\n')
        const msg = [lines[0], ...lines.filter(l => /^(Expected|Received|Locator):/.test(l.trim()))].map(l => l.trim()).join(' | ')
        await finding('bug', title, msg, page)
        return false
    }
}

export async function expectStatus(res: APIResponse, status: number): Promise<any> {
    const body = await res.json().catch(() => null)
    if (res.status() !== status) {
        throw new Error(`${res.url().replace(BASE, '')} answered ${res.status()} (wanted ${status}): ${JSON.stringify(body)}`)
    }
    return body
}

// --- people ---------------------------------------------------------------

/** A request context signed in through POST /api/auth/pin-login (keeps the pos_session cookie). */
export async function signIn(username: string, pin: string): Promise<APIRequestContext> {
    const ctx = await pwRequest.newContext({ baseURL: BASE })
    await expectStatus(await ctx.post('/api/auth/pin-login', { data: { username, pin } }), 200)
    return ctx
}

/** Signs in through the PIN screen by tapping the keypad, like staff do. Lands on /tables (or /dashboard for ADMIN). */
export async function openTill(page: Page, user = STAFF): Promise<void> {
    await page.goto('/pin-login')
    await page.locator('select').selectOption(user.username)
    await keypad(page, user.pin) // the 4th digit submits by itself
    await page.waitForURL(/\/(tables|dashboard)/)
}

/** The shop-wide language (a Setting, read by every screen within 30 s or on reload). */
export async function setLanguage(api: APIRequestContext, lang: 'en' | 'lo'): Promise<void> {
    await expectStatus(await api.post('/api/settings', { data: { language: lang } }), 200)
}

// --- touch ------------------------------------------------------------------

export async function tap(page: Page, name: string | RegExp): Promise<void> {
    await page.getByRole('button', { name }).first().tap()
}

/** Taps digits on whatever on-screen keypad is showing (buttons labelled 0-9). */
export async function keypad(page: Page, digits: string): Promise<void> {
    for (const d of digits) await page.getByRole('button', { name: d, exact: true }).first().tap()
}

/** Nothing reaches past the screen, and every control is at least 44px. Only the top dialog when one is open.
    No button's text spills out of
    it. With cutOff, a control below the fold must be in something that scrolls. */
export async function fitsTill(page: Page, name: string, cutOff = false) {
    // Let sheets and dialogs finish sliding in. Bounded: the floor has animations that never settle.
    await page.evaluate(() => Promise.race([new Promise((r) => setTimeout(r, 1500)), Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))]))
    const faults = await page.evaluate((cutOff) => {
        const out: string[] = []
        const label = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || (el as HTMLInputElement).placeholder || '').trim().slice(0, 30)}"`
        const root = [...document.querySelectorAll('[role=dialog]')].pop() ?? document.body
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
            if (el.closest('[data-sonner-toaster], nextjs-portal, .sr-only')) continue
            const r = el.getBoundingClientRect()
            if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue
            if (r.right > innerWidth + 1 || r.left < -1) out.push(`off the side: ${label(el)}`)
            const x = getComputedStyle(el).overflowX
            if ((x === 'auto' || x === 'scroll') && el.scrollWidth > el.clientWidth + 1) out.push(`scrolls sideways: ${label(el)}`)
            if (el.matches('button:not([role=switch], [role=checkbox]), input:not([type=checkbox], [type=radio]), [role=combobox]') && (r.width < 43.5 || r.height < 43.5))
                out.push(`small: ${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`)
            if (cutOff && el.matches('button, input') && (r.bottom > innerHeight + 1 || r.top < -1)) {
                let p = el.parentElement
                while (p && !(/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1)) p = p.parentElement
                if (!p) out.push(`cut off: ${label(el)}`)
            }
            if (el.matches('button') && el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === 'visible') out.push(`text spills: ${label(el)}`)
        }
        if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways')
        return out
    }, cutOff)
    await page.screenshot({ path: `test-results/till-${name}-${page.viewportSize()!.width}x${page.viewportSize()!.height}.png` })
    expect.soft(faults, name).toEqual([])
}

// --- the night ------------------------------------------------------------

/** Opens the night's shift (manager PIN). Reuses one that is already open. */
export async function openShift(api: APIRequestContext, startCash = 0): Promise<{ id: string }> {
    const res = await api.post('/api/shifts', {
        data: { managerUsername: MANAGER.username, managerPin: MANAGER.pin, startCash, responsiblePerson: 'Kee' },
    })
    if (res.status() === 400) return { id: (await currentShift(api)).id }
    return expectStatus(res, 200)
}

export async function currentShift(api: APIRequestContext): Promise<any> {
    const shifts = await expectStatus(await api.get('/api/shifts'), 200)
    const open = (Array.isArray(shifts) ? shifts : shifts.shifts ?? []).find((s: any) => s.status === 'OPEN')
    if (!open) throw new Error('no open shift')
    return open
}

export async function closeShift(api: APIRequestContext, id: string, actualCash: number): Promise<APIResponse> {
    return api.put('/api/shifts', {
        data: { id, actualCash, responsiblePerson: 'Kee', managerUsername: MANAGER.username, managerPin: MANAGER.pin },
    })
}

/**
 * Starts a night of the situation's own: the clock goes to <date> 17:55, the open
 * shift is closed (bills a failed situation left owing are comped first, so they
 * stay out of this night), and a fresh shift opens at 18:00. The Z report counts
 * by shift times, so each situation's own date keeps its totals its own.
 */
export async function newNight(api: APIRequestContext, page: Page | null, date: string, startCash = 0): Promise<{ id: string }> {
    await setClock(api, page, `${date}T17:55`)
    const open = await currentShift(api).catch(() => null)
    if (open) {
        let res = await closeShift(api, open.id, 0)
        if (res.status() === 409) {
            const owing = await res.json()
            for (const t of owing.tables ?? []) {
                if (t.balance > 0) await api.post(`/api/table-sessions/${t.id}/comp`, { data: { managerUsername: MANAGER.username, managerPin: MANAGER.pin } })
                await api.post(`/api/table-sessions/${t.id}/close`)
            }
            res = await closeShift(api, open.id, 0)
        }
        await expectStatus(res, 200)
    }
    await setClock(api, page, `${date}T18:00`)
    return openShift(api, startCash)
}

/** A table of the situation's own, named S-<id>, so situations never share one. */
export async function makeTable(api: APIRequestContext, id: string): Promise<{ tableId: string }> {
    const name = `S-${id}`
    const tables = await expectStatus(await api.get('/api/tables'), 200)
    const found = (tables as any[]).find(t => t.name === name)
    if (found) return { tableId: found.id }
    const made = await expectStatus(
        await api.post('/api/tables', { data: { name, area: 'INDOOR', seats: 4, displayOrder: 900, minSpend: 0 } }),
        200,
    )
    return { tableId: made.id ?? made.table?.id }
}

export async function openTab(api: APIRequestContext, tableId: string): Promise<{ sessionId: string }> {
    const body = await expectStatus(await api.post('/api/table-sessions', { data: { tableId } }), 200)
    return { sessionId: body.id ?? body.session?.id }
}

let menuCache: any[] | null = null
export async function menuItem(api: APIRequestContext, name: string): Promise<{ id: string; name: string; price: number }> {
    menuCache ??= await expectStatus(await api.get('/api/menu'), 200)
    const m = menuCache!.find(i => i.name === name)
    if (!m) throw new Error(`no menu item "${name}"`)
    return m
}

let waiterCache: any[] | null = null
export async function waiterId(api: APIRequestContext, name: string): Promise<string> {
    waiterCache ??= await expectStatus(await api.get('/api/waiters'), 200)
    const w = waiterCache!.find(x => x.name === name)
    if (!w) throw new Error(`no waiter "${name}"`)
    return w.id
}

/** The till remembers who is serving in localStorage ("pos_waiter"); takes effect on the next page load. */
export async function pickWaiter(page: Page, api: APIRequestContext, name: string): Promise<void> {
    const id = await waiterId(api, name)
    await page.evaluate(w => localStorage.setItem('pos_waiter', w), id)
}

/** Sends one round to a tab, the body the till's own Send posts (app/pos/page.tsx). */
export async function sendRound(
    api: APIRequestContext, sessionId: string, waiter: string, lines: { item: string; qty: number }[],
): Promise<{ orderId: string; createdAt: string; body: any }> {
    const items = await Promise.all(lines.map(async l => {
        const m = await menuItem(api, l.item)
        return { menuId: m.id, name: m.name, price: m.price, quantity: l.qty }
    }))
    const total = items.reduce((s, i) => s + i.price * i.quantity, 0)
    const body = await expectStatus(await api.post('/api/orders', {
        data: { sessionId, waiterId: await waiterId(api, waiter), status: 'SENT', items, total, subtotal: total, tax: 0, discount: 0 },
    }), 200)
    return { orderId: body.id, createdAt: body.createdAt, body }
}

export async function bill(api: APIRequestContext, sessionId: string): Promise<any> {
    // This read follows a long idle gap: a server busy past 5 s resets the socket, and unlike a browser this client does not send again.
    return expectStatus(await api.get(`/api/table-sessions/${sessionId}`, { maxRetries: 2 }), 200)
}

export async function pay(
    api: APIRequestContext, sessionId: string, parts: { method: 'CASH' | 'TRANSFER'; amount: number }[],
): Promise<APIResponse[]> {
    const out: APIResponse[] = []
    for (const p of parts) out.push(await api.post(`/api/table-sessions/${sessionId}/payments`, { data: p }))
    return out
}

export async function ingredient(api: APIRequestContext, name: string): Promise<any> {
    const list = await expectStatus(await api.get('/api/inventory'), 200)
    const i = (list as any[]).find(x => x.name === name)
    if (!i) throw new Error(`no stock item "${name}"`)
    return i
}

/** Stock in base units: "shop" = the bar shelf sales take from (subStock), "main" = the store room (mainStock). */
export async function stock(api: APIRequestContext, name: string, where: 'shop' | 'main' = 'shop'): Promise<number> {
    const i = await ingredient(api, name)
    return where === 'shop' ? i.subStock : i.mainStock
}

export async function zReport(api: APIRequestContext, shiftId: string): Promise<any> {
    return expectStatus(await api.get(`/api/reports/z?shift=${shiftId}`), 200)
}

// --- time -------------------------------------------------------------------

/** '2026-11-24T00:30' in shop time (Asia/Vientiane, +07:00). */
export const shopTime = (at: string) => new Date(`${at}:00+07:00`)

export async function serverNow(api: APIRequestContext): Promise<number> {
    const body = await expectStatus(await api.get('/api/test-clock'), 200)
    return new Date(body.now).getTime()
}

/** Moves the server's clock and this page's clock together. Both keep ticking. */
export async function setClock(api: APIRequestContext, page: Page | null, at: string): Promise<void> {
    const when = shopTime(at)
    await expectStatus(await api.post('/api/test-clock', { data: { at: when.toISOString() } }), 200)
    if (page) await page.clock.install({ time: when }).catch(() => page.clock.setSystemTime(when))
}

export async function resetClock(api: APIRequestContext): Promise<void> {
    await expectStatus(await api.post('/api/test-clock', { data: { reset: true } }), 200)
}

// --- fixtures -----------------------------------------------------------------

type Fixtures = { api: APIRequestContext; till: Page; clockReset: void }

// A real print dialog would stall a headed run; count prints instead (window.top.__printed).
export const noPrintDialog = () => {
    window.print = () => { const top = window.top as any; top.__printed = (top.__printed ?? 0) + 1 }
}
export const printed = (page: Page) => page.evaluate(() => (window as any).__printed ?? 0)

/** A second till or a waiter's device: its own browser context, same touch screen. */
export async function newDevice(browser: import('@playwright/test').Browser, user = STAFF): Promise<Page> {
    const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1366, height: 768 }, hasTouch: true, locale: 'en-US', timezoneId: 'Asia/Vientiane' })
    await ctx.addInitScript(noPrintDialog)
    const page = await ctx.newPage()
    await openTill(page, user)
    return page
}

export const test = base.extend<Fixtures>({
    context: async ({ context }, use) => {
        await context.addInitScript(noPrintDialog)
        await use(context)
    },
    api: async ({}, use) => {
        const ctx = await signIn(MANAGER.username, MANAGER.pin)
        await use(ctx)
        await ctx.dispose()
    },
    till: async ({ page }, use) => {
        await openTill(page)
        await use(page)
    },
    // A situation that dies halfway must not leave the server's clock moved for the next one.
    clockReset: [async ({}, use) => {
        await use()
        const ctx = await signIn(MANAGER.username, MANAGER.pin)
        await resetClock(ctx).finally(() => ctx.dispose())
    }, { auto: true }],
})
