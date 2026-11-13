/**
 * Booking times as the till offers them: tap a chip, nudge if needed.
 *
 * A browser time box shows "--:-- --" with AM/PM and wants a keyboard; the
 * till has neither. Times are "HH:MM" on a 24-hour clock, the same string
 * saveReservation already turns into tonight (or after midnight).
 */

const hhmm = (minutes: number) => {
    const m = ((minutes % 1440) + 1440) % 1440
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** The next `count` half-hours after `now`, never the one already started. */
export function nextSlots(now: Date, count: number): string[] {
    const start = Math.floor((now.getHours() * 60 + now.getMinutes()) / 30) * 30 + 30
    return Array.from({ length: count }, (_, i) => hhmm(start + i * 30))
}

/** Move an "HH:MM" by `delta` minutes, round the clock. */
export function nudge(time: string, delta: number): string {
    const [h, m] = time.split(':').map(Number)
    return hhmm(h * 60 + m + delta)
}
