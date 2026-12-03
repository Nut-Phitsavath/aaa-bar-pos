"use client"

import { useEffect, useState } from "react"
import { TableCell, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { formatStockOf, type UnitBearing } from "@/lib/units"
import { useTranslation } from "@/hooks/use-translation"

type Movement = {
    id: string
    type: string
    quantity: number
    fromStore: string | null
    toStore: string | null
    reason: string | null
    notes: string | null
    createdAt: string
    user: { name: string } | null
}

/** Only these carry a reason a person typed; on a sale the column holds an id. */
const REASONED_TYPES = new Set(["SHOP_ADJUST", "WITHDRAW"])
const PAGE = 50

/**
 * One item's stock movements, opened under its row on /inventory so the
 * owner can check an item without going to Reports and hunting for it.
 */
export function ItemHistoryRow({ item, colSpan }: { item: UnitBearing & { id: string }; colSpan: number }) {
    const { t } = useTranslation()
    const [rows, setRows] = useState<Movement[] | null>(null)
    const [limit, setLimit] = useState(PAGE)
    const [failed, setFailed] = useState(false)

    useEffect(() => {
        let live = true
        setFailed(false)
        fetch(`/api/stock-transactions?ingredientId=${item.id}&limit=${limit + 1}`)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((data: Movement[]) => { if (live) setRows(data) })
            .catch(() => { if (live) setFailed(true) })
        return () => { live = false }
    }, [item.id, limit])

    // Quantity is stored positive; the stores say which way it went.
    const signed = (m: Movement) => {
        const qty = formatStockOf(m.quantity, item)
        if (m.toStore && !m.fromStore) return `+${qty}`
        if (m.fromStore && !m.toStore) return `−${qty}`
        return `${qty} (${m.fromStore ?? "?"} → ${m.toStore ?? "?"})`
    }
    const when = (iso: string) => {
        const d = new Date(iso)
        return `${d.toLocaleDateString("en-GB")} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`
    }

    const shown = rows?.slice(0, limit) ?? []
    const more = (rows?.length ?? 0) > limit

    return (
        <TableRow className="bg-slate-50 hover:bg-slate-50">
            <TableCell colSpan={colSpan} className="p-0">
                <div className="px-4 py-3 overflow-x-auto">
                    {failed ? (
                        <p className="text-sm text-rose-600">{t.error}</p>
                    ) : rows === null ? (
                        <p className="text-sm text-slate-500">{t.loading}</p>
                    ) : shown.length === 0 ? (
                        <p className="text-sm text-slate-500 italic">{t.no_transactions_found}</p>
                    ) : (
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b text-slate-500 font-bold">
                                    <th className="py-2 pe-3 text-left">{t.date_label}</th>
                                    <th className="py-2 px-3 text-left">{t.type_label}</th>
                                    <th className="py-2 px-3 text-right">{t.qty}</th>
                                    <th className="py-2 px-3 text-left">{t.staff}</th>
                                    <th className="py-2 px-3 text-left">{t.reason}</th>
                                    <th className="py-2 px-3 text-left">{t.notes}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((m) => (
                                    <tr key={m.id} className="border-b last:border-b-0">
                                        <td className="py-2 pe-3 text-slate-600 tabular-nums whitespace-nowrap">{when(m.createdAt)}</td>
                                        <td className="py-2 px-3">
                                            <Badge variant="secondary" className="text-[10px] font-bold">{(t as Record<string, string>)[`stock_type_${m.type}`] ?? m.type}</Badge>
                                        </td>
                                        <td className="py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap">{signed(m)}</td>
                                        <td className="py-2 px-3 text-xs font-semibold">{m.user?.name || "-"}</td>
                                        <td className="py-2 px-3 text-xs text-slate-600">{REASONED_TYPES.has(m.type) && m.reason ? (({
                                            SPILLAGE: t.reason_spillage, THEFT: t.reason_theft, COUNTING_ERROR: t.reason_counting_error,
                                            SYSTEM_ERROR: t.reason_system_deduction, EXPIRED: t.reason_expired_damaged, OTHER: t.other,
                                        } as Record<string, string>)[m.reason] ?? m.reason) : "-"}</td>
                                        {/* Order ids cut to their first 8 characters, the way the bill shows them. */}
                                        <td className="py-2 px-3 text-xs text-slate-600">{m.notes ? m.notes.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "#$1") : "-"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    {more && (
                        <button
                            type="button"
                            onClick={() => setLimit((n) => n + PAGE)}
                            className="mt-2 h-10 px-4 rounded-md border-2 border-slate-300 text-sm font-bold text-slate-700 hover:bg-white"
                        >
                            {t.show_more}
                        </button>
                    )}
                </div>
            </TableCell>
        </TableRow>
    )
}
