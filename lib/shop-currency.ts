import { prisma } from './prisma'
import { DEFAULT_RATE_LAK, setShopCurrency, shopCurrency, type ShopCurrency } from './currency'

/**
 * The till's currency and kip rate, read from Settings on the server.
 *
 * `currency` is written once by prisma/setupFirstInstall.js. A till installed
 * before it existed has no row and is a kip till. Also primes lib/currency, so
 * server code that formats money (receipts rendered on the server) agrees.
 */
export async function loadShopCurrency(): Promise<{ currency: ShopCurrency; rateLak: number }> {
    try {
        const rows = await prisma.setting.findMany({ where: { key: { in: ['currency', 'rate_lak'] } } })
        const value = (key: string) => rows.find((r) => r.key === key)?.value
        setShopCurrency(value('currency'))
        const rate = Number(value('rate_lak'))
        return { currency: shopCurrency(), rateLak: Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_RATE_LAK }
    } catch {
        // A database that is not there yet (first boot) must not take the
        // whole app down over a currency sign.
        return { currency: shopCurrency(), rateLak: DEFAULT_RATE_LAK }
    }
}
