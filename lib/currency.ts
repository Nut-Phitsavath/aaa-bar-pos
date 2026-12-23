/**
 * Money.
 *
 * One currency per till, chosen when it is installed (Settings key `currency`,
 * written by prisma/setupFirstInstall.js): kip ('LAK', the default and the
 * first shop's) or baht ('THB', for a shop that prices in baht because kip
 * moves too much). Every price, order total, slip and report figure is a whole
 * number of that currency, and nothing converts stored figures, so the choice
 * is locked once a till has prices. (Until Dec 2026 the first shop showed baht
 * and a converted kip line; it re-typed its prices in kip by hand.)
 *
 * A baht till still charges OnePay in kip - BCEL only takes kip - converted at
 * the rate_lak setting (onepayKip). Every bill also shows its total in the
 * other currency at that rate (otherCurrencyLine): baht under a kip total, kip
 * under a baht total, because guests at the bar pay in either.
 *
 * The root layout reads the setting and calls setShopCurrency before anything
 * renders, so formatMoney and calculateChange need no argument at call sites.
 *
 * The rate is a per-transaction fact, not a global one. A closed bill carries
 * the rate it was settled at (TableSession.fxRateLAK), so changing
 * the rate in settings tomorrow cannot rewrite what a customer was charged
 * last night. That is requirement #18, and it only works because the functions
 * below are pure: rate in, figure out, no reading of settings from in here.
 *
 * Never pass a Lao locale to Intl. Chrome ships no 'lo' locale data and
 * silently falls back to English while Node renders Lao, which throws away the
 * server HTML and rebuilds on the client. See lib/date.ts for the full story.
 * Everything here formats through 'en-US' grouping with explicit symbols.
 */

/** 1 THB = this many LAK. Market was ~680 when written; owner sets the real one. */
export const DEFAULT_RATE_LAK = 680

const group = (n: number, decimals = 0) =>
    new Intl.NumberFormat('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    }).format(n)

/** Guards every formatter: a bad number prints as zero, never "NaN" on a bill. */
const safe = (amount: number): number =>
    typeof amount === 'number' && Number.isFinite(amount) ? amount : 0

export type ShopCurrency = 'LAK' | 'THB'

let current: ShopCurrency = 'LAK'

/** Anything but exactly 'THB' is kip: a typo must never turn a till into baht. */
export function setShopCurrency(value: unknown): void {
    current = value === 'THB' ? 'THB' : 'LAK'
}

export function shopCurrency(): ShopCurrency {
    return current
}

export function currencySymbol(currency: ShopCurrency = current): string {
    return currency === 'THB' ? '฿' : '₭'
}

/** Money in the till's own currency. Use this, not formatKip, on every screen. */
export function formatMoney(amount: number, currency: ShopCurrency = current): string {
    return currency === 'THB' ? formatTHB(amount) : formatKip(amount)
}

export function formatTHB(amount: number): string {
    return `${group(Math.round(safe(amount)))} ฿`
}

/** What to ask BCEL OnePay for: always kip, whatever the till prices in. */
export function onepayKip(amount: number, currency: ShopCurrency, rateLak: number): number {
    return currency === 'THB' ? thbToLak(amount, rateLak) : Math.round(safe(amount))
}

export function formatKip(amount: number): string {
    return `${group(Math.round(safe(amount)))} ₭`
}

export function formatLAK(amount: number): string {
    return `${group(Math.round(safe(amount)))} ₭`
}

/** Convert a baht figure to kip at the given rate. Whole kip: there is no smaller note. */
export function thbToLak(thb: number, rateLak: number): number {
    const rate = safe(rateLak)
    if (rate <= 0) return 0
    return Math.round(safe(thb) * rate)
}

/** Convert a kip figure to baht at the given rate (1 THB = rateLak LAK). Whole baht. */
export function lakToThb(lak: number, rateLak: number): number {
    const rate = safe(rateLak)
    if (rate <= 0) return 0
    return Math.round(safe(lak) / rate)
}

/**
 * The line under a bill's total in the other currency: a kip till shows the
 * baht figure, a baht till the kip figure, both at the rate_lak setting
 * (1 THB = rateLak LAK). Null when there is no usable rate - a closed bill
 * from before rates were stamped prints no conversion rather than a guess.
 */
export function otherCurrencyLine(
    amount: number,
    rateLak: number | null | undefined,
    currency: ShopCurrency = current
): { rate: string; amount: string } | null {
    const rate = safe(rateLak ?? 0)
    if (rate <= 0) return null
    return {
        rate: `1 ฿ = ${rate.toLocaleString('en-US')} ₭`,
        amount: currency === 'THB' ? formatLAK(thbToLak(amount, rate)) : formatTHB(lakToThb(amount, rate)),
    }
}

/**
 * The baht price of one US dollar, or null when the bill shows no dollars: the
 * switch is off, or no usable rate is typed. A closed bill stores this answer.
 */
export function usdRate(showUsd: string | null | undefined, rate: string | null | undefined): number | null {
    const parsed = Number(rate)
    return showUsd === 'true' && Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

/**
 * The bill's total in dollars, for display only: nothing is paid in them. A kip
 * till converts to baht first, unrounded, at rate_lak.
 */
export function usdLine(
    amount: number,
    rateUsd: number | null | undefined,
    rateLak: number | null | undefined,
    currency: ShopCurrency = current
): { rate: string; amount: string } | null {
    const rate = safe(rateUsd ?? 0)
    const baht = currency === 'THB' ? safe(amount) : safe(amount) / safe(rateLak ?? 0)
    if (rate <= 0 || !Number.isFinite(baht)) return null
    // The epsilon keeps a true half cent (1.005, held as 1.00499...) rounding up.
    const cents = Math.round((baht / rate) * 100 + 1e-7)
    return {
        rate: `1 $ = ${rate.toLocaleString('en-US')} ฿`,
        amount: `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    }
}

/** Lao notes in the drawer. */
export const KIP_DENOMINATIONS = [500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]

/** Notes and coins in a Thai drawer. */
export const THB_DENOMINATIONS = [1, 2, 5, 10, 20, 50, 100, 500, 1000]

export function cashDenominations(currency: ShopCurrency = current): number[] {
    return currency === 'THB' ? THB_DENOMINATIONS : KIP_DENOMINATIONS
}

export function calculateChange(total: number, cashReceived: number) {
    const totalChange = safe(cashReceived) - safe(total)
    const denominations: { denom: number; count: number }[] = []

    // Short payment is reported as a negative figure for the "missing amount"
    // display; breaking a shortfall into notes would be nonsense.
    let remaining = totalChange
    if (remaining > 0) {
        for (const denom of [...cashDenominations()].sort((a, b) => b - a)) {
            const count = Math.floor(remaining / denom)
            if (count > 0) {
                denominations.push({ denom, count })
                remaining -= denom * count
            }
        }
    }

    return { totalChange, denominations }
}

/**
 * Which rates a bill is shown at. Closed bills read the rates stamped on them
 * at settle; only an open bill quotes today's. Resolved in one place so no
 * screen can render a settled bill at live rates (req #18).
 *
 * VAT rides along with FX because it is the same fact: what the customer was
 * charged, on a night that is over. The tax is inclusive, so a stale rate does
 * not move the total - it misstates the VAT split, which is the figure the
 * books are built from.
 *
 * A closed bill with no stamped rate predates the columns: it returns null and
 * the bill prints no conversion and no VAT line, rather than quoting rates
 * nobody was charged. Null is "unknown"; 0 is a real rate and is kept.
 */
export function billRates(
    bill: { status: string; fxRateLAK: number | null; taxRate: number | null },
    live: { lak: number }
): { lak: number | null; tax: number } {
    // VAT is gone (on-site feedback, Nov 2026): no bill shows any, even one
    // closed with a rate stamped. The taxRate column stays so old rows load.
    if (bill.status === 'CLOSED') {
        return { lak: bill.fxRateLAK, tax: 0 }
    }
    return { lak: live.lak, tax: 0 }
}

