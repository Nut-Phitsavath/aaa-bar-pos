import { prisma } from './prisma'
import { parseStockMode, type StockMode } from './stock-mode'

/** This till's stock mode, read fresh from Settings. */
export async function getStockMode(): Promise<StockMode> {
    const row = await prisma.setting.findUnique({ where: { key: 'stock_mode' } })
    return parseStockMode(row?.value)
}
