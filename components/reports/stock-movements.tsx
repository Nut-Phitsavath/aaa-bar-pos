"use client"

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useTranslation } from "@/hooks/use-translation"
import { formatStockOf, type UnitBearing } from "@/lib/units"

type Movement = UnitBearing & {
    id: string
    type: string
    ingredientName: string
    quantity: number
    fromStore: string | null
    toStore: string | null
    user: string | null
    reason: string | null
    notes: string | null
    createdAt: string
}

const REASONS: Record<string, string> = {
    SPILLAGE: "reason_spillage", THEFT: "reason_theft", COUNTING_ERROR: "reason_counting_error", SYSTEM_ERROR: "reason_system_deduction",
    EXPIRED: "reason_expired_damaged", PERSONAL_USE: "reason_personal_use", BROKEN: "reason_broken", ACCIDENT: "reason_accident",
    COUNT_DIFFERENCE: "reason_count_difference", OTHER: "other",
}

/** Each stock movement; with two warehouses, also which one it left and entered. */
export function StockMovements({ rows, two }: { rows: Movement[]; two: boolean }) {
    const { t } = useTranslation()
    const words = t as Record<string, string>
    const store = (s: string) => (s === "MAIN" ? t.big_warehouse : t.small_warehouse)
    const change = (m: Movement) => {
        // Between the warehouses nothing was gained or lost, so no sign.
        if (m.fromStore && m.toStore) return <span>{formatStockOf(m.quantity, m)}</span>
        const n = m.fromStore ? -m.quantity : m.quantity
        return <span className={n < 0 ? "text-rose-700" : "text-emerald-700"}>{n < 0 ? "−" : "+"}{formatStockOf(Math.abs(n), m)}</span>
    }
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>{t.date_label}</TableHead>
                    <TableHead>{t.type_label}</TableHead>
                    {two && <TableHead>{t.warehouse_col}</TableHead>}
                    <TableHead>{t.item}</TableHead>
                    <TableHead className="text-right">{t.qty}</TableHead>
                    <TableHead>{t.staff}</TableHead>
                    <TableHead>{t.reason}</TableHead>
                    <TableHead>{t.notes}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody className="leading-[1.7]">
                {rows.map((m) => (
                    <TableRow key={m.id}>
                        <TableCell className="tabular-nums whitespace-nowrap text-slate-600">
                            {new Date(m.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "")}
                        </TableCell>
                        <TableCell className="font-semibold whitespace-nowrap">{words[`stock_type_${m.type}`]}</TableCell>
                        {two && <TableCell className="whitespace-nowrap">{[m.fromStore, m.toStore].flatMap((s) => (s ? [store(s)] : [])).join(" → ") || "-"}</TableCell>}
                        <TableCell className="font-medium">{m.ingredientName}</TableCell>
                        <TableCell className="text-right font-bold tabular-nums whitespace-nowrap">{change(m)}</TableCell>
                        <TableCell>{m.user || "-"}</TableCell>
                        <TableCell className="text-slate-600">{m.reason ? (REASONS[m.reason] ? words[REASONS[m.reason]] : m.reason) : "-"}</TableCell>
                        <TableCell className="text-slate-600">{m.notes || "-"}</TableCell>
                    </TableRow>
                ))}
                {!rows.length && (
                    <TableRow><TableCell colSpan={two ? 8 : 7} className="py-10 text-center text-slate-600">{t.no_transactions_found}</TableCell></TableRow>
                )}
            </TableBody>
        </Table>
    )
}
