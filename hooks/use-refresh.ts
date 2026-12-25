import { useEffect, useRef } from "react"

/**
 * Ask the server again every `ms`, and at once when this device wakes or its
 * network returns. Other devices change things, and a sleeping tablet's timers
 * may not fire for a minute.
 */
export function useRefresh(refresh: () => unknown, ms: number) {
    const latest = useRef(refresh)
    useEffect(() => { latest.current = refresh })
    useEffect(() => {
        const run = () => { latest.current() }
        const woke = () => { if (document.visibilityState === "visible") run() }
        const timer = setInterval(run, ms)
        document.addEventListener("visibilitychange", woke)
        window.addEventListener("online", run)
        return () => {
            clearInterval(timer)
            document.removeEventListener("visibilitychange", woke)
            window.removeEventListener("online", run)
        }
    }, [ms])
}
