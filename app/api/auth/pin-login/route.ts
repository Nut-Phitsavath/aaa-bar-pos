import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import bcrypt from 'bcryptjs'
import { isTillRole } from '@/lib/roles'
import { cookieSecure } from '@/lib/cookie-scope'
import { cookies } from 'next/headers'
import { SESSION_COOKIE, sessionSecret, signSession } from '@/lib/session'
import { throttleState, recordFailure, clearFailures } from '@/lib/manager-auth'

export async function POST(request: Request) {
    try {
        const { pin, username } = await request.json()

        if (!pin || pin.length < 4) {
            return NextResponse.json({ error: 'Invalid PIN' }, { status: 400 })
        }

        if (!username) {
            return NextResponse.json({ error: 'Username is required' }, { status: 400 })
        }

        // 5 wrong PINs lock this name for a minute, the same rule as manager approvals.
        const throttleKey = `login:${username}`
        const throttle = throttleState(throttleKey)
        if (throttle.locked) {
            return NextResponse.json({ error: 'TOO_MANY_ATTEMPTS', retryInMs: throttle.retryInMs }, { status: 429 })
        }

        const user = await prisma.user.findUnique({
            where: {
                username: username
            }
        })

        if (!user || !user.isActive) {
            recordFailure(throttleKey)
            return NextResponse.json({ error: 'Invalid User' }, { status: 401 })
        }

        // Checked before the PIN, so a waiter's PIN is never even tried.
        if (!isTillRole(user.role)) {
            return NextResponse.json({ error: 'This person does not sign in at the till' }, { status: 403 })
        }

        const isMatch = await bcrypt.compare(pin, user.pin)

        if (!isMatch) {
            recordFailure(throttleKey)
            return NextResponse.json({ error: 'Invalid PIN for this user' }, { status: 401 })
        }
        clearFailures(throttleKey)

        // A session only this server can write - see lib/session.
        const secret = sessionSecret()
        if (!secret) {
            console.error('[pin-login] SESSION_SECRET is missing from .env; nobody can sign in until it is set')
            return NextResponse.json({ error: 'This POS is not set up for sign-in yet (SESSION_SECRET is missing).' }, { status: 500 })
        }
        const cookieStore = await cookies()
        cookieStore.set(SESSION_COOKIE, signSession({ id: user.id, role: user.role }, secret), {
            httpOnly: true,
            secure: cookieSecure(request),
            sameSite: 'lax',
            maxAge: 60 * 60 * 24 // 24 hours
        })

        return NextResponse.json({
            user: {
                id: user.id,
                name: user.name,
                username: user.username,
                role: user.role
            }
        })
    } catch (error) {
        console.error(error)
        return NextResponse.json({ error: 'Authentication failed' }, { status: 500 })
    }
}
