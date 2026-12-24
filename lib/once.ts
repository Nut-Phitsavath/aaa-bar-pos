// An id the till picks for a request that moves money or stock. It is kept until
// the server answers, so pressing again after a lost answer (or a reload) records
// it once, while a later, separate request gets a new id.

const PREFIX = "pos_once:"
const KEPT_MS = 12 * 60 * 60 * 1000

/** Server side: the till's id, if the body carries a usable one. */
export const requestIdOf = (body: unknown): string | undefined => {
    const id = (body as { requestId?: unknown } | null)?.requestId
    return typeof id === "string" && /^[\w-]{8,60}$/.test(id) ? id : undefined
}

export async function sendOnce(url: string, body: object): Promise<Response> {
    const slot = PREFIX + url + JSON.stringify(body)
    const kept = JSON.parse(localStorage.getItem(slot) ?? "null")
    // Not randomUUID: a till on plain http over the LAN does not have it.
    const id: string = kept && Date.now() - kept.at < KEPT_MS
        ? kept.id
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
    localStorage.setItem(slot, JSON.stringify({ id, at: Date.now() }))
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, requestId: id }),
    })
    // A 5xx may have saved, and a refused sign-in says nothing about an earlier try, so the id stays.
    if (res.status < 500 && res.status !== 401 && res.status !== 403) localStorage.removeItem(slot)
    return res
}

/** Drop the attempts the screen can now see were saved; true if there were any. */
export function seenSaved(ids: string[]): boolean {
    let seen = false
    for (const slot of Object.keys(localStorage)) {
        if (!slot.startsWith(PREFIX)) continue
        if (!ids.includes(JSON.parse(localStorage.getItem(slot)!).id)) continue
        localStorage.removeItem(slot)
        seen = true
    }
    return seen
}
