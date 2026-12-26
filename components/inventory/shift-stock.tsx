"use client"

import { Fragment, useEffect, useState } from "react"
import { ChevronRight } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ShiftPicker } from "@/components/shift-picker"
import { useTranslation } from "@/hooks/use-translation"
import { shiftLabel, useShiftWindow } from "@/hooks/use-shift-window"
import { formatStockOf, type UnitBearing } from "@/lib/units"
import { totalOf, type ShiftStockRow, type StockLine } from "@/lib/shift-stock"

type Item = UnitBearing & { id: string; name: string }
type Payload = {
    shifts: { id: string; startTime: string; endTime: string | null }[]
    items: Record<string, Record<string, ShiftStockRow>>
}

function useShiftStock(query: string | null) {
    const [data, setData] = useState<Payload | null>(null)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        if (!query) return
        let live = true
        setFailed(false)
        setData(null)
        fetch(`/api/inventory/shifts?${query}`)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((d) => { if (live) setData(d) })
            .catch(() => { if (live) setFailed(true) })
        return () => { live = false }
    }, [query])
    return { data, failed }
}

/** The four figures. Transfers only exist with two warehouses; sales only leave Small. */
function Figures({ line, item, two, big }: { line: StockLine; item: Item; two: boolean; big: boolean }) {
    const cell = "tabular-nums text-right whitespace-nowrap"
    const qty = (n: number) => formatStockOf(n, item)
    return (
        <>
            <TableCell className={cell}>{qty(line.start)}</TableCell>
            {two && (
                <TableCell className={cell}>{line.transfer === 0 ? "-" : `${line.transfer > 0 ? "+" : "−"}${qty(Math.abs(line.transfer))}`}</TableCell>
            )}
            {!big && <TableCell className={`${cell} font-bold`}>{line.sold === 0 ? "-" : qty(line.sold)}</TableCell>}
            <TableCell className={`${cell} font-bold ${line.left < 0 ? "text-rose-600" : ""}`}>{qty(line.left)}</TableCell>
        </>
    )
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
export function ShiftStockHistory({ items, two, big, search, onSearch }: {
    items: Item[]; two: boolean; big: boolean; search: string; onSearch: (v: string) => void
}) {
    const { t } = useTranslation()
    const picker = useShiftWindow()
    const [openId, setOpenId] = useState<string | null>(null)
    const picked = picker.period?.shifts ?? []
    const query = picked.length
        ? `startDate=${picked[0].startTime}&endDate=${picked[picked.length - 1].startTime}`
        : null
    const { data, failed } = useShiftStock(query)
    const shifts = data?.shifts ?? []
    const many = shifts.length > 1
    const line = (itemId: string, shiftId: string) => data?.items[itemId]?.[shiftId]?.[big ? "big" : "small"]
    const cols = 3 + (two ? 1 : 0) + (big ? 0 : 1)

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <ShiftPicker value={picker} />
                <Input placeholder={t.search_items} className="h-11 w-full sm:w-64" value={search} onChange={(e) => onSearch(e.target.value)} />
            </div>
            <Card className="p-2 sm:p-6">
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
                                    {open && [...shifts].reverse().map((s) => (
                                        <TableRow key={s.id} className="bg-slate-50">
                                            <TableCell className="pl-8 text-slate-600 whitespace-nowrap">{shiftLabel(s)}</TableCell>
                                            <Figures line={line(item.id, s.id)!} item={item} two={two} big={big} />
                                        </TableRow>
                                    ))}
                                </Fragment>
                            )
                        })}
                    </TableBody>
                </Table>
            </Card>
        </div>
    )
}

const DAYS = 30

/** The same figures for one item, opened under its row in the current list: its shifts of the last 30 days. */
export function ItemShiftRow({ item, colSpan, two, big }: { item: Item; colSpan: number; two: boolean; big: boolean }) {
    const { t } = useTranslation()
    const [query] = useState(() => {
        const now = Date.now()
        return `startDate=${new Date(now - DAYS * 86_400_000).toISOString()}&endDate=${new Date(now + 86_400_000).toISOString()}&ingredientId=${item.id}`
    })
    const { data, failed } = useShiftStock(query)
    return (
        <TableRow className="bg-slate-50 hover:bg-slate-50">
            <TableCell colSpan={colSpan} className="p-3">
                {failed ? t.could_not_load : !data ? t.loading : !data.shifts.length ? t.no_shifts_found : (
                    <Table>
                        <TableHeader><TableRow><TableHead>{t.shift_word}</TableHead><FigureHeads two={two} big={big} /></TableRow></TableHeader>
                        <TableBody>
                            {[...data.shifts].reverse().map((s) => (
                                <TableRow key={s.id}>
                                    <TableCell className="whitespace-nowrap">{shiftLabel(s)}</TableCell>
                                    <Figures line={data.items[item.id][s.id][big ? "big" : "small"]} item={item} two={two} big={big} />
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </TableCell>
        </TableRow>
    )
}
