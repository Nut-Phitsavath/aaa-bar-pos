// The money and stock routes read, decide, then write. Two tills pressing at once
// both decided on the same figures, so these run one after another: the second
// sees what the first saved and gets the route's usual refusal.
// shortcut: per process, which is one shop server on SQLite; a second server
// would need the checks inside the transactions instead.

// On globalThis: Next gives each route its own copy of this module.
const line = globalThis as { posLine?: Promise<unknown> }

export function queued<T>(job: () => Promise<T>): Promise<T> {
    const done = (line.posLine ?? Promise.resolve()).then(job)
    line.posLine = done.catch(() => {})
    return done
}

export function oneAtATime<C>(handler: (request: Request, context: C) => Promise<Response>) {
    return async (request: Request, context: C): Promise<Response> => {
        // Read before joining the line, so a slow phone holds nobody up.
        const body = await request.text()
        const copy = new Request(request.url, { method: request.method, headers: request.headers, body: body || undefined })
        return queued(() => handler(copy, context))
    }
}
