import { useEffect, useMemo, useState } from "react"
import { isSameDay, subDays } from "date-fns"
import type { DateRange } from "react-day-picker"
import { nightStart, nightEnd, TRADING_DAY_START_HOUR } from "@/lib/trading-day"

export type ShiftInfo = {
    id: string
    startTime: string
    endTime: string | null
    status: string
    responsiblePerson: string | null
    until: string
    countsUntil: string
}

/** "current" is the open shift (or the last one), "all" every shift in the dates, else a shift id. */
export type ShiftChoice = "current" | "all" | (string & {})

type ShiftList = { key: string; shifts: ShiftInfo[]; current: ShiftInfo | null }

/** Null until the shifts of the chosen dates are known, so nothing loads for the wrong period. */
function periodOf(list: ShiftList | null, key: string, choice: ShiftChoice, start?: string, end?: string) {
    if (!list || !start || !end) return null
    if (choice !== "current" && list.key !== key) return null
    const picked = choice === "current" ? (list.current ? [list.current] : [])
        : choice === "all" ? list.shifts
            : list.shifts.filter((s) => s.id === choice)
    if (!picked.length) return { start, end, countsEnd: end, shifts: picked }
    const last = picked[picked.length - 1]
    return { start: picked[0].startTime, end: last.until, countsEnd: last.countsUntil, shifts: picked }
}

/** Tonight and the nights before it. Until 06:00, tonight is still yesterday's date. */
function lastNights(days: number) {
    const tonight = new Date(Date.now() - TRADING_DAY_START_HOUR * 3_600_000)
    return { from: subDays(tonight, days), to: tonight }
}

/** Which shifts a screen is showing, and the period they cover. */
export function useShiftWindow(initial: ShiftChoice = "current") {
    const [range, setDates] = useState<DateRange | undefined>(() => lastNights(0))
    const [choice, setChoice] = useState<ShiftChoice>(initial)
    const [list, setList] = useState<ShiftList | null>(null)

    const from = range?.from
    const to = range?.to ?? from
    const start = from && nightStart(from).toISOString()
    const end = to && nightEnd(to).toISOString()
    const key = `${start}|${end}`

    useEffect(() => {
        if (!start || !end) return
        let live = true
        const none = { key, shifts: [], current: null }
        fetch(`/api/shifts/range?startDate=${start}&endDate=${end}`)
            .then((res) => (res.ok ? res.json() : none))
            .then((d) => { if (live) setList({ ...d, key }) })
            .catch(() => { if (live) setList(none) })
        return () => { live = false }
    }, [start, end, key])

    const period = useMemo(() => periodOf(list, key, choice, start, end), [list, key, choice, start, end])

    return {
        range,
        /** Picking dates shows every shift in them. */
        setRange: (next: DateRange | undefined) => { if (next?.from) { setDates(next); setChoice("all") } },
        showNights: (days: number) => { setDates(lastNights(days)); setChoice("all") },
        showsNights: (days: number) => {
            const nights = lastNights(days)
            return choice !== "current" && !!from && !!to && isSameDay(from, nights.from) && isSameDay(to, nights.to)
        },
        choice,
        setChoice,
        shifts: list?.key === key ? list.shifts : [],
        current: list?.current ?? null,
        period,
    }
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit" })

/** "16:40", with the date when it is not the day the shift began. */
export const timeInShift = (at: string, startTime: string) => (day(at) === day(startTime) ? clock(at) : `${day(at)} ${clock(at)}`)

/** "25/12 18:02 – 26/12 02:10"; the end date only when it is another day. `now` stands in for an open shift's end. */
export const shiftLabel = (s: { startTime: string; endTime: string | null }, now: string) => {
    const end = !s.endTime ? now : day(s.endTime) === day(s.startTime) ? clock(s.endTime) : `${day(s.endTime)} ${clock(s.endTime)}`
    return `${day(s.startTime)} ${clock(s.startTime)} – ${end}`
}
