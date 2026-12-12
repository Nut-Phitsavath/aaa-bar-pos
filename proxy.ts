import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { SESSION_COOKIE, isPublicApi, readSession, sessionSecret } from '@/lib/session'
import { canOpen } from '@/lib/access'

// Loaded on first use, not at import: lib/prisma opens the database as it loads,
// and a static file request (the e2e server's /icon.svg probe) must not do that.
const accessForUser = (id: string, role: string) =>
    import('@/lib/access-user').then((m) => m.accessForUser(id, role))

/**
 * The quick check in front of every page and API route (Next.js 16 calls this
 * file proxy.ts; it was middleware.ts).
 *
 * A session is a cookie this server signed (lib/session). Without one, a
 * protected page sends you to the PIN screen and an API call is refused with
 * 401 - except the few routes the PIN screen, the customer display and BCEL's
 * callback need (isPublicApi). Before this, /api was excluded from the matcher
 * altogether and 22 write routes - menu prices, promotions, stock, customers,
 * uploads - checked nothing, so anything on the bar's network could change
 * them.
 *
 * This is the optimistic layer. Routes still resolve the user from the
 * database (lib/auth) before trusting who they are.
 */
export async function proxy(request: NextRequest) {
    const path = request.nextUrl.pathname
    const host = request.headers.get('host') || ''
    const raw = request.cookies.get(SESSION_COOKIE)?.value
    const session = readSession(raw, sessionSecret())

    // A cookie that is there but is not a session - an old unsigned one from
    // before this, a tampered one, an expired one - is cleared on the way out,
    // so the browser stops sending it.
    const clearBadCookie = (response: NextResponse) => {
        if (raw && !session) response.cookies.delete(SESSION_COOKIE)
        return response
    }

    // The API: signed in, or one of the few public routes.
    if (path.startsWith('/api/')) {
        // Public first: the PIN screen's own calls must work even for a browser
        // still carrying a stale waiter cookie, or nobody could sign in there.
        if (isPublicApi(request.method, path)) return NextResponse.next()
        // Signed in is not enough: Accounting is kept out of the warehouse
        // APIs, not just its pages, and a waiter session opens nothing.
        const apiAccess = session ? await accessForUser(session.id, session.role).catch(() => undefined) : null
        // The database could not say who this is (busy, locked): refuse, retryable.
        if (apiAccess === undefined) return NextResponse.json({ error: 'Try again' }, { status: 503 })
        if (apiAccess && !canOpen(apiAccess, path, request.method)) {
            const res = NextResponse.json({ error: 'Forbidden' }, { status: 403 })
            if (!apiAccess.signedIn) res.cookies.delete(SESSION_COOKIE)
            return res
        }
        if (session) return NextResponse.next()
        return clearBadCookie(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    }

    // 1. Subdomain Lockdown: monitor.sattavath.store (the cafe's remote view)
    if (host.includes('monitor.sattavath.store')) {
        const isAllowedPath = path === '/monitor' ||
            path.startsWith('/_next/') ||
            path.includes('favicon.ico') ||
            path.includes('.png') ||
            path.includes('.svg')

        if (!isAllowedPath) {
            const url = request.nextUrl.clone()
            url.pathname = '/monitor'
            return NextResponse.redirect(url)
        }
    }

    // Pages that need someone signed in. /users and /shifts are new to the
    // list: their APIs were always behind a sign-in, so the pages rendered
    // empty for anyone who walked up to them.
    const protectedRoutes = ['/dashboard', '/pos', '/tables', '/tabs', '/kept-bottles', '/orders', '/inventory', '/customers', '/promotions', '/reports', '/menu', '/settings', '/users', '/shifts']
    const isProtectedRoute = protectedRoutes.some(route => path.startsWith(route))

    if (isProtectedRoute) {
        if (!session) {
            const url = request.nextUrl.clone()
            url.pathname = '/pin-login'
            return clearBadCookie(NextResponse.redirect(url))
        }

        // Role-based access: the person's role ticks, read from the database
        // (cached briefly), so a tick the owner changes applies without a re-login.
        const role = session.role

        const access = await accessForUser(session.id, role).catch(() => undefined)
        if (!access) return new NextResponse('Busy, please try again', { status: 503 })
        if (!canOpen(access, path)) {
            // Accounting goes back to the floor plan, where they land at login.
            // A waiter session, or one naming someone deactivated, is no
            // session at all: back to the PIN screen (never /tables, which
            // would refuse them again and loop).
            const url = request.nextUrl.clone()
            url.pathname = access.signedIn ? '/tables' : '/pin-login'
            const res = NextResponse.redirect(url)
            if (!access.signedIn) res.cookies.delete(SESSION_COOKIE)
            return res
        }

        if (role === 'KITCHEN') {
            // Kitchen sees the kitchen, and orders to see what's coming.
            const kitchenAllowedRoutes = ['/kitchen', '/orders']
            if (!kitchenAllowedRoutes.some(route => path.startsWith(route))) {
                const url = request.nextUrl.clone()
                url.pathname = '/kitchen'
                return NextResponse.redirect(url)
            }
        }
    }

    return clearBadCookie(NextResponse.next())
}

export const config = {
    matcher: [
        /*
         * Every path except static files and image optimisation. /api is IN
         * the matcher now - that is the point - and so is /pin-login, which
         * simply is not a protected route.
         */
        '/((?!_next/static|_next/image|favicon.ico).*)',
    ],
}
