import { canOpen } from '@/lib/access'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getSessionUser } from '@/lib/auth'
import { canSwitchOff } from '@/lib/stock-mode'
import { getStockMode } from '@/lib/stock-mode-server'

export async function GET() {
    try {
        const settingsRaw = await prisma.setting.findMany()
        const settings: Record<string, string> = {}
        settingsRaw.forEach(s => {
            settings[s.key] = s.value
        })
        return NextResponse.json(settings)
    } catch (error) {
        return NextResponse.json({ error: 'Failed to fetch settings' }, { status: 500 })
    }
}

export async function POST(request: Request) {
    try {
        // Settings now decide where the server sends every round (the docket
        // printer addresses), so writing them is for the people who can open
        // the Settings page: the owner and roles with the Settings tick. Reading stays open - the
        // receipt page fetches the shop name and footer without signing in.
        const user = await getSessionUser()
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        if (!canOpen(user.access, '/api/settings', 'PUT')) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
        }

        const updates = await request.json()

        if ('stock_mode' in updates) {
            const mode = updates.stock_mode
            if (mode !== 'single' && mode !== 'two') {
                return NextResponse.json({ error: 'BAD_STOCK_MODE' }, { status: 400 })
            }
            if (mode === 'single') {
                const big = await prisma.ingredient.findMany({ select: { mainStock: true } })
                if (!canSwitchOff(await getStockMode(), big.map((i) => i.mainStock))) {
                    return NextResponse.json({ error: 'BIG_NOT_EMPTY' }, { status: 400 })
                }
            }
        }

        // The currency is chosen once at install (prisma/setupFirstInstall.js):
        // prices are plain numbers in it, so switching later would turn every
        // stored kip price into baht or back. Never written from here.
        await prisma.$transaction(
            Object.entries(updates).filter(([key]) => key !== 'currency').map(([key, value]) =>
                prisma.setting.upsert({
                    where: { key },
                    update: { value: String(value) },
                    create: { key, value: String(value) }
                })
            )
        )

        return NextResponse.json({ success: true })
    } catch (error) {
        console.error("Settings Update Error:", error)
        return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 })
    }
}
