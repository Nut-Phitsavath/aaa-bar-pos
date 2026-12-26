"use client"

import { format } from "date-fns"
import { Calendar as CalendarIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useTranslation } from "@/hooks/use-translation"
import { shiftLabel, type useShiftWindow } from "@/hooks/use-shift-window"
import { cn } from "@/lib/utils"

const PICKED = "bg-amber-600 text-amber-950 border-amber-600 hover:bg-amber-600"

/** The open shift in one tap; or dates, and then the shifts that began in them. */
export function ShiftPicker({ value }: { value: ReturnType<typeof useShiftWindow> }) {
    const { t } = useTranslation()
    const { range, setRange, showNights, showsNights, choice, setChoice, shifts, current } = value
    const day = (d: Date) => format(d, "dd/MM/yyyy")
    const open = current?.status === "OPEN"
    const byDates = choice !== "current"
    return (
        <div className="w-full min-w-0 space-y-3 md:w-auto">
            <div className="flex flex-wrap items-center gap-2">
                {current && (
                    <Button
                        aria-pressed={!byDates}
                        onClick={() => setChoice("current")}
                        className={cn(
                            "h-auto min-h-12 max-w-full whitespace-normal px-5 text-base font-bold text-white leading-[1.7] shadow-md",
                            open ? "bg-emerald-700 hover:bg-emerald-800" : "bg-slate-700 hover:bg-slate-800",
                            !byDates && "ring-2 ring-offset-2 ring-slate-900",
                        )}
                    >
                        {open && <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-white animate-pulse motion-reduce:animate-none" />}
                        {open ? t.active_shift : t.last_shift} · {shiftLabel(current, t.until_now)}
                    </Button>
                )}
                {[0, 7, 30, 90].map((n) => (
                    <Button key={n} variant="outline" aria-pressed={showsNights(n)} onClick={() => showNights(n)}
                        className={cn("h-11", showsNights(n) && PICKED)}>
                        {n === 0 ? t.today_caps : `${n} ${t.days}`}
                    </Button>
                ))}
                <Popover>
                    <PopoverTrigger asChild>
                        <Button variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal">
                            <CalendarIcon className="w-4 h-4" />
                            {byDates && range?.from ? `${day(range.from)} – ${day(range.to ?? range.from)}` : t.select_date_range}
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                        <Calendar initialFocus mode="range" defaultMonth={range?.from} selected={range} onSelect={setRange} />
                    </PopoverContent>
                </Popover>
            </div>
            {byDates && shifts.length > 0 && (
                <div role="group" aria-label={t.pick_shift} className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
                    {[{ id: "all", label: t.all_shifts }, ...[...shifts].reverse().map((s) => ({
                        id: s.id, label: shiftLabel(s, t.until_now) + (s.responsiblePerson ? ` · ${s.responsiblePerson}` : ""),
                    }))].map((s) => (
                        <Button key={s.id} variant="outline" aria-pressed={choice === s.id} onClick={() => setChoice(s.id)}
                            className={cn("h-auto min-h-11 max-w-full whitespace-normal leading-[1.7]", choice === s.id && PICKED)}>
                            {s.label}
                        </Button>
                    ))}
                </div>
            )}
        </div>
    )
}
