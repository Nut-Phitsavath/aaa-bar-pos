import { canOpen } from '@/lib/access'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { owedIn } from '@/lib/z-report'
import { tradingDayStart } from '@/lib/trading-day'
import { getSessionUser } from '@/lib/auth'
import { now as clockNow } from '@/lib/clock'
import { getStockMode } from '@/lib/stock-mode-server'
import { suggestMove } from '@/lib/stock-mode'

export async function GET() {
    try {
        const now = clockNow()
        // Accounting reads the money, never the warehouse (feedback 5).
        const user = await getSessionUser()
        const isStaff = !user || !canOpen(user.access, '/inventory')

        // Use local dates for Today and Yesterday to match user's physical day
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
        const startOfYesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
        const endOfYesterday = startOfToday

        // 2. Today's Stats
        const todayStats = await prisma.order.aggregate({
            _sum: { total: true },
            _count: { id: true },
            where: {
                createdAt: { gte: startOfToday },
                status: 'COMPLETED',
                isReportable: true
            }
        })

        // 3. Yesterday's Stats
        const yesterdayStats = await prisma.order.aggregate({
            _sum: { total: true },
            _count: { id: true },
            where: {
                createdAt: {
                    gte: startOfYesterday,
                    lt: endOfYesterday
                },
                status: 'COMPLETED',
                isReportable: true
            }
        })

        // 4. Low Stock items detailed
        const allIngredients = await prisma.ingredient.findMany()
        // Two warehouses: Big below its reorder level means buy; Small below its
        // target with stock in Big to send means the day's move is short (same rule as Refill).
        const two = (await getStockMode()) === 'two'
        const lowStockItemsDetailed = allIngredients.filter(i => (two ? i.mainStock : i.subStock) <= i.minStock)
        const lowStockCountNum = lowStockItemsDetailed.length
        const toMoveCount = allIngredients.filter(i => suggestMove(i.maxStockSub, i.subStock, i.mainStock) > 0).length

        // Debt (ໜີ້) run up today: the Z report's rule (lib/z-report owedIn), so
        // the dashboard, the reports page and the Z agree on the figure. From
        // 06:00 at the bar, like the Z's night, so a 01:00 tab stays tonight's.
        const nightStart = tradingDayStart(now)
        const tabSessions = await prisma.tableSession.findMany({
            where: { closedAt: { gte: nightStart }, customerId: { not: null } },
            include: {
                table: { select: { name: true } },
                customer: { select: { name: true } },
                orders: { select: { status: true, total: true, tax: true, items: { select: { total: true, voidedAt: true } } } },
                payments: true,
            },
        })
        const owedToday = owedIn(tabSessions, nightStart, now)

        // 5. Active Orders
        const activeOrders = await prisma.order.findMany({
            where: {
                status: {
                    in: ['PENDING', 'PREPARING', 'READY', 'HOLD']
                }
            },
            orderBy: { createdAt: 'desc' },
            take: 5
        })

        // 6. Top Selling Items (Grouped by Menu)
        const topItemsRaw = await prisma.orderItem.findMany({
            where: {
                order: {
                    createdAt: { gte: startOfToday },
                    status: 'COMPLETED'
                }
            },
            include: {
                menu: true
            }
        })

        const itemMap = new Map()
        topItemsRaw.forEach(item => {
            const groupKey = item.menu?.name || item.name.split(' - ')[0]

            if (!itemMap.has(groupKey)) {
                itemMap.set(groupKey, { name: groupKey, sold: 0, revenue: 0 })
            }
            const entry = itemMap.get(groupKey)
            entry.sold += item.quantity
            entry.revenue += item.total
        })

        const formattedTopItems = Array.from(itemMap.values())
            .sort((a, b) => b.sold - a.sold)
            .slice(0, 5)

        // Calculate changes
        const todayRevenue = todayStats._sum.total || 0
        const yesterdayRevenue = yesterdayStats._sum.total || 0

        // Fixed growth logic: If yesterday was 0, we use (current * 100) as the change % to show high growth.
        const calculateChange = (current: number, previous: number) => {
            if (previous === 0) return current > 0 ? (current * 100) : 0
            return ((current - previous) / previous * 100)
        }

        const revChangeNum = calculateChange(todayRevenue, yesterdayRevenue)
        const todayCount = todayStats._count.id || 0
        const yesterdayCount = yesterdayStats._count.id || 0
        const countChangeNum = calculateChange(todayCount, yesterdayCount)

        const aovToday = todayCount > 0 ? (todayRevenue / todayCount) : 0
        const aovYesterday = yesterdayCount > 0 ? (yesterdayRevenue / yesterdayCount) : 0
        const aovChangeNum = calculateChange(aovToday, aovYesterday)

        return NextResponse.json({
            summary: [
                {
                    title: "Today's Sales",
                    value: todayRevenue,
                    change: `${revChangeNum > 0 ? '+' : ''}${revChangeNum.toFixed(1)}%`,
                    type: "currency"
                },
                {
                    title: "Orders",
                    value: todayCount,
                    change: `${countChangeNum > 0 ? '+' : ''}${countChangeNum.toFixed(1)}%`,
                    type: "number"
                },
                {
                    title: "Avg Order Value",
                    value: aovToday,
                    change: `${aovChangeNum > 0 ? '+' : ''}${aovChangeNum.toFixed(1)}%`,
                    type: "currency"
                },
                {
                    title: "Debt",
                    value: owedToday.total,
                    change: `${owedToday.tabs.length}`,
                    type: "currency"
                },
                ...(isStaff ? [] : two ? [
                    { title: "Reorder (Big)", value: lowStockCountNum, change: "Alert", type: "number" },
                    { title: "To move (Small)", value: toMoveCount, change: "Alert", type: "number" },
                ] : [{
                    title: "Low Stock Items",
                    value: lowStockCountNum,
                    change: "Alert",
                    type: "number"
                }])
            ],
            activeOrders,
            topItems: formattedTopItems,
            lowStockAlerts: isStaff ? [] : lowStockItemsDetailed.slice(0, 10).map(i => ({
                name: i.name,
                current: two ? i.mainStock : i.subStock,
                unit: i.unit,
                min: i.minStock
            }))
        })
    } catch (error) {
        console.error("Dashboard API Error:", error)
        return NextResponse.json({ error: 'Failed to fetch dashboard stats' }, { status: 500 })
    }
}
