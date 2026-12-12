"use client"

import { useState, useEffect, useCallback } from "react"
import { useTranslation } from "@/hooks/use-translation"
import { Card } from "@/components/ui/card"
import { ArrowRightLeft } from "lucide-react"
import { formatMoney } from "@/lib/currency"
import { formatStockOf, type MeasureType } from "@/lib/units"
import type { StockOutRow } from "@/lib/stock-out"
import type { StockReason } from "@/lib/stock-mode"

type Row = StockOutRow & {
    id: string
    name: string
    measureType: MeasureType
    purchaseUnit: string
    purchaseMultiplier: number
}

const DEDUCT_COLUMNS: { reason: StockReason; label: string }[] = [
    { reason: 'BROKEN', label: 'reason_broken' },
    { reason: 'ACCIDENT', label: 'reason_accident' },
    { reason: 'PERSONAL_USE', label: 'reason_personal_use' },
    { reason: 'OTHER', label: 'other' },
]

/**
 * Stock out on a two-warehouse till: what the manager handed to the Small
 * warehouse against what the bar sold, plus what was deducted and what the
 * counts corrected. Personal use shows its cost, because that is the line
 * someone asks about.
 */
export function StockOutReport({ startDate, endDate }: { startDate: string; endDate: string }) {
    const { t } = useTranslation()
    const label = (k: string) => (t as Record<string, string>)[k]
    const [rows, setRows] = useState<Row[] | null>(null)
    const [loading, setLoading] = useState(true)

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch(`/api/reports/stock-out?startDate=${startDate}&endDate=${endDate}`)
            setRows(res.ok ? (await res.json()).rows : [])
        } finally {
            setLoading(false)
        }
    }, [startDate, endDate])

    useEffect(() => { load() }, [load])

    if (loading) return <div className="h-40 rounded-2xl bg-slate-100 animate-pulse" aria-hidden />

    if (!rows || rows.length === 0) {
        return (
            <Card className="p-12 flex flex-col items-center text-center gap-3 border-dashed">
                <ArrowRightLeft className="w-10 h-10 text-slate-300" />
                <p className="max-w-sm text-sm text-slate-500 leading-[1.7]">{t.no_stock_out}</p>
            </Card>
        )
    }

    const q = (row: Row, v: number) => (v === 0 ? "—" : formatStockOf(v, row))
    const signed = (row: Row, v: number) => (v === 0 ? "—" : `${v > 0 ? "+" : "−"}${formatStockOf(Math.abs(v), row)}`)

    return (
        <div className="space-y-3">
            <p className="text-sm text-slate-500 leading-[1.7]">{t.stock_out_desc}</p>
            <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm min-w-[900px]">
                    <thead>
                        <tr className="border-y border-slate-200 text-xs text-slate-500">
                            <th className="text-left font-bold py-2.5">{t.item}</th>
                            <th className="text-right font-bold py-2.5">{t.moved_to_small}</th>
                            <th className="text-right font-bold py-2.5">{t.moved_to_big}</th>
                            <th className="text-right font-bold py-2.5">{t.stock_sold}</th>
                            {DEDUCT_COLUMNS.map((c) => (
                                <th key={c.reason} className="text-right font-bold py-2.5">{label(c.label)}</th>
                            ))}
                            <th className="text-right font-bold py-2.5">{t.count_diff} ({t.small_short})</th>
                            <th className="text-right font-bold py-2.5">{t.count_diff} ({t.big_short})</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row) => (
                            <tr key={row.id} className="border-b border-slate-100">
                                <td className="py-2.5 font-semibold text-slate-900 leading-[1.7]">{row.name}</td>
                                <td className="py-2.5 text-right tabular-nums">{q(row, row.movedToSmall)}</td>
                                <td className="py-2.5 text-right tabular-nums text-slate-500">{q(row, row.movedToBig)}</td>
                                <td className="py-2.5 text-right tabular-nums">{q(row, row.sold)}</td>
                                {DEDUCT_COLUMNS.map((c) => {
                                    const d = row.deducted[c.reason]
                                    return (
                                        <td key={c.reason} className="py-2.5 text-right tabular-nums text-orange-700">
                                            {d ? q(row, d.qty) : "—"}
                                            {d && c.reason === 'PERSONAL_USE' && (
                                                <span className="block text-xs text-slate-500">{formatMoney(d.cost)}</span>
                                            )}
                                        </td>
                                    )
                                })}
                                {[row.countDiff.small, row.countDiff.big].map((v, i) => (
                                    <td key={i} className={`py-2.5 text-right tabular-nums font-bold ${
                                        v < 0 ? "text-rose-600" : v > 0 ? "text-emerald-700" : "text-slate-400"
                                    }`}>
                                        {signed(row, v)}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    )
}
