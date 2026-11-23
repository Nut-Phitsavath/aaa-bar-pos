import { NextResponse } from 'next/server'
import { now, setTestNow, testClockEnabled } from '@/lib/clock'

// Situation tests only: moves the server's "now". Answers 404 unless the dev
// server was started with SITUATIONS_CLOCK=1, and always in a production build.
export async function GET() {
    if (!testClockEnabled()) return new NextResponse(null, { status: 404 })
    return NextResponse.json({ now: now().toISOString() })
}

export async function POST(request: Request) {
    if (!testClockEnabled()) return new NextResponse(null, { status: 404 })
    const body = await request.json().catch(() => ({}))
    if (body.reset) {
        setTestNow(null)
    } else {
        const at = new Date(body.at)
        if (isNaN(at.getTime())) return NextResponse.json({ error: 'at must be an ISO time' }, { status: 400 })
        setTestNow(at)
    }
    return NextResponse.json({ now: now().toISOString() })
}
