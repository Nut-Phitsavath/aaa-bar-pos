"use client"

import { Fragment, useEffect, useState, type ReactNode } from "react"
import { ChevronRight, History } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ShiftPicker } from "@/components/shift-picker"
import { useTranslation } from "@/hooks/use-translation"
import { shiftLabel, timeInShift, useShiftWindow } from "@/hooks/use-shift-window"
import { formatStockOf, type UnitBearing } from "@/lib/units"
import { totalOf, type ShiftStockRow, type StockLine } from "@/lib/shift-stock"

type Item = UnitBearing & { id: string; name: string }
type Payload = {
    shifts: { id: string; startTime: string; endTime: string | null }[]
    items: Record<string, Record<string, ShiftStockRow>>
}

/** `version` changes when stock did: the figures reload in place. */
function useShiftStock(query: string | null, version?: unknown) {
    const [data, setData] = useState<Payload | null>(null)
    const [failed, setFailed] = useState(false)
    useEffect(() => setData(null), [query])
    useEffect(() => {
        if (!query) return
        let live = true
        setFailed(false)
        fetch(`/api/inventory/shifts?${query}`)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((d) => { if (live) setData(d) })
            .catch(() => { if (live) setFailed(true) })
        return () => { live = false }
    }, [query, version])
    return { data, failed }
}

/** Shift history sits in its own dark frame, so it is not read as the current stock around it. */
function HistoryFrame({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
    return (
        <section aria-label={title} className="overflow-hidden rounded-xl border-2 border-slate-800 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-800 px-4 py-2 text-white">
                <h2 className="flex min-h-11 items-center gap-2 font-bold leading-[1.7]"><History aria-hidden className="h-5 w-5 shrink-0" />{title}</h2>
                {actions}
            </div>
            <div className="space-y-4 p-2 sm:p-4">{children}</div>
        </section>
    )
}

/** A signed quantity; what left the warehouse is red. */
function Change({ n, item }: { n: number; item: Item }) {
    if (n === 0) return "-"
    return <span className={n < 0 ? "text-rose-700" : undefined}>{n < 0 ? "−" : "+"}{formatStockOf(Math.abs(n), item)}</span>
}

/** The four figures. Transfers only exist with two warehouses; sales only leave Small. */
function Figures({ line, item, two, big }: { line: StockLine; item: Item; two: boolean; big: boolean }) {
    const cell = "tabular-nums text-right whitespace-nowrap"
    const qty = (n: number) => formatStockOf(n, item)
    return (
        <>
            <TableCell className={cell}>{qty(line.start)}</TableCell>
            {two && (
                <TableCell className={cell}><Change n={line.transfer} item={item} /></TableCell>
            )}
            {!big && <TableCell className={`${cell} font-bold`}><Change n={-line.sold} item={item} /></TableCell>}
            <TableCell className={`${cell} font-bold ${line.left < 0 ? "text-rose-600" : ""}`}>{qty(line.left)}</TableCell>
        </>
    )
}

/** When a shift had several moves, each on its own row under the shift's figures. */
function MoveRows({ row, startTime, item, big }: { row: ShiftStockRow; startTime: string; item: Item; big: boolean }) {
    const { t } = useTranslation()
    if (row.moves.length < 2) return null
    return row.moves.map((m, n) => (
        <TableRow key={n} className="bg-slate-50 text-slate-600">
            <TableCell className="pl-8 whitespace-nowrap leading-[1.7]">
                {timeInShift(String(m.at), startTime)} · {m.small > 0 ? `${t.big_warehouse} → ${t.small_warehouse}` : `${t.small_warehouse} → ${t.big_warehouse}`}
            </TableCell>
            <TableCell />
            <TableCell className="tabular-nums text-right whitespace-nowrap"><Change n={big ? -m.small : m.small} item={item} /></TableCell>
            <TableCell colSpan={big ? 1 : 2} />
        </TableRow>
    ))
}

function FigureHeads({ two, big }: { two: boolean; big: boolean }) {
    const { t } = useTranslation()
    return (
        <>
            <TableHead className="text-right">{t.stock_at_start}</TableHead>
            {two && <TableHead className="text-right">{big ? t.transfer_to_small : t.transfer_from_big}</TableHead>}
            {!big && <TableHead className="text-right">{t.stock_sold}</TableHead>}
            <TableHead className="text-right">{t.stock_left}</TableHead>
        </>
    )
}

/** Inventory's shift history: the four figures per item, for one shift or every shift in the dates. */
export function ShiftStockHistory({ items, two, big, search, onSearch, version }: {
    items: Item[]; two: boolean; big: boolean; search: string; onSearch: (v: string) => void; version: unknown
}) {
    const { t } = useTranslation()
    const picker = useShiftWindow()
    const [openId, setOpenId] = useState<string | null>(null)
    const picked = picker.period?.shifts ?? []
    const query = picked.length
        ? `startDate=${picked[0].startTime}&endDate=${picked[picked.length - 1].startTime}`
        : null
    const { data, failed } = useShiftStock(query, version)
    const shifts = data?.shifts ?? []
    const many = shifts.length > 1
    const line = (itemId: string, shiftId: string) => data?.items[itemId]?.[shiftId]?.[big ? "big" : "small"]
    const cols = 3 + (two ? 1 : 0) + (big ? 0 : 1)

    return (
        <HistoryFrame title={t.stock_by_shift}>
            <div className="flex flex-wrap items-center gap-2">
                <ShiftPicker value={picker} />
                <Input placeholder={t.search_items} className="h-11 w-full sm:w-64" value={search} onChange={(e) => onSearch(e.target.value)} />
            </div>
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t.item}</TableHead>
                            <FigureHeads two={two} big={big} />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {failed || !data || !items.length ? (
                            <TableRow>
                                <TableCell colSpan={cols} className="h-24 text-center text-slate-600">
                                    {failed ? t.could_not_load : picker.period && !picked.length ? t.no_shifts_found : data ? t.no_items_found : t.loading}
                                </TableCell>
                            </TableRow>
                        ) : items.map((item) => {
                            const total = totalOf(shifts.flatMap((s) => line(item.id, s.id) ?? []))
                            if (!total) return null
                            const open = many && openId === item.id
                            return (
                                <Fragment key={item.id}>
                                    <TableRow>
                                        <TableCell className="font-medium">
                                            {many ? (
                                                <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : item.id)}
                                                    className="flex min-h-11 items-center gap-2 text-left">
                                                    <ChevronRight className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
                                                    {item.name}
                                                </button>
                                            ) : item.name}
                                        </TableCell>
                                        <Figures line={total} item={item} two={two} big={big} />
                                    </TableRow>
                                    {!many && <MoveRows row={data.items[item.id][shifts[0].id]} startTime={shifts[0].startTime} item={item} big={big} />}
                                    {open && [...shifts].reverse().map((s) => (
                                        <Fragment key={s.id}>
                                            <TableRow className="bg-slate-50">
                                                <TableCell className="pl-8 font-semibold whitespace-nowrap">{shiftLabel(s, t.until_now)}</TableCell>
                                                <Figures line={line(item.id, s.id)!} item={item} two={two} big={big} />
                                            </TableRow>
                                            <MoveRows row={data.items[item.id][s.id]} startTime={s.startTime} item={item} big={big} />
                                        </Fragment>
                                    ))}
                                </Fragment>
                            )
                        })}
                    </TableBody>
                </Table>
        </HistoryFrame>
    )
}

const DAYS = 30

/** The same figures for one item, opened under its row in the current list: the open (or last) shift, or 30 days of them. */
export function ItemShiftRow({ item, colSpan, two, big }: { item: Item; colSpan: number; two: boolean; big: boolean }) {
    const { t } = useTranslation()
    const [query] = useState(() => {
        const now = Date.now()
        return `startDate=${new Date(now - DAYS * 86_400_000).toISOString()}&endDate=${new Date(now + 86_400_000).toISOString()}&ingredientId=${item.id}`
    })
    const [all, setAll] = useState(false)
    const { data, failed } = useShiftStock(query)
    const newest = data?.shifts.at(-1)
    const views = [[false, newest?.endTime ? t.last_shift : t.active_shift], [true, `${DAYS} ${t.days}`]] as const
    return (
        <TableRow className="hover:bg-transparent">
            <TableCell colSpan={colSpan} className="p-3">
                {/* As wide as the table's visible part (@container), however far it scrolls sideways. */}
                <div className="sticky left-3 w-[calc(100cqw-1.5rem)]">
                <HistoryFrame title={`${t.stock_history} · ${item.name}`} actions={newest && (
                    <div className="flex gap-1">
                        {views.map(([on, label]) => (
                            <button key={label} type="button" aria-pressed={all === on} onClick={() => setAll(on)}
                                className={`h-11 rounded-md px-4 text-sm font-bold leading-[1.7] ${all === on ? "bg-white text-slate-900" : "text-white hover:bg-slate-700"}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                )}>
                {failed ? t.could_not_load : !data ? t.loading : !data.shifts.length ? t.no_shifts_found : (
                    <Table>
                        <TableHeader><TableRow><TableHead>{t.shift_word}</TableHead><FigureHeads two={two} big={big} /></TableRow></TableHeader>
                        <TableBody>
                            {(all ? [...data.shifts].reverse() : data.shifts.slice(-1)).map((s) => (
                                <Fragment key={s.id}>
                                    <TableRow>
                                        <TableCell className="whitespace-nowrap">{shiftLabel(s, t.until_now)}</TableCell>
                                        <Figures line={data.items[item.id][s.id][big ? "big" : "small"]} item={item} two={two} big={big} />
                                    </TableRow>
                                    <MoveRows row={data.items[item.id][s.id]} startTime={s.startTime} item={item} big={big} />
                                </Fragment>
                            ))}
                        </TableBody>
                    </Table>
                )}
                </HistoryFrame>
                </div>
            </TableCell>
        </TableRow>
    )
}
