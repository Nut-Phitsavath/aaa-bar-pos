"use client"

import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "@/hooks/use-translation"
import { refusalText } from "@/lib/other-till"
import { Header } from "@/components/header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useConfirm } from "@/components/confirm-provider"
import { Search, Wine, CalendarPlus } from "lucide-react"
import { toast } from "sonner"
import { formatMoney } from "@/lib/currency"
import { billLabel, type BillIdentity } from "@/lib/table-ops"
import { BottleLevel, KEEP_LEVELS, levelWord } from "@/components/pos/bottle-level"

type Bottle = {
    id: string; tag: string; name: string; level: number
    keptAt: string; expiresAt: string | null
    customer: { id: string; name: string; phone: string | null }
}
type OpenBill = { id: string; label: string; total: number }
type Filter = "all" | "soon" | "gone"

const DAY = 86400000
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "2-digit" })

/** "ok", "soon" (a week or less) or "gone" (expired), and the days either way. */
function expiry(b: Bottle): { state: "ok" | "soon" | "gone"; days: number } {
    if (!b.expiresAt) return { state: "ok", days: Infinity }
    const days = Math.round((new Date(b.expiresAt).getTime() - Date.now()) / DAY)
    return { state: days < 0 ? "gone" : days <= 7 ? "soon" : "ok", days }
}

/**
 * The kept-bottles shelf (D5): whose bottle is which, how much is left, and
 * pouring from one at tonight's table. Found by name, phone or the tag number
 * written on the bottle.
 */
export default function KeptBottlesPage() {
    const { t } = useTranslation()
    const confirm = useConfirm()
    const [bottles, setBottles] = useState<Bottle[]>([])
    const [loading, setLoading] = useState(true)
    const [q, setQ] = useState("")
    const [filter, setFilter] = useState<Filter>("all")
    const [pouring, setPouring] = useState<Bottle | null>(null)
    const [bills, setBills] = useState<OpenBill[]>([])
    const [billId, setBillId] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/kept-bottles")
            if (res.ok) setBottles(await res.json())
        } finally { setLoading(false) }
    }, [])
    useEffect(() => { load() }, [load])

    const rows = bottles.map((b) => ({ b, e: expiry(b) }))
    const count = (f: Filter) => rows.filter((r) => f === "all" || r.e.state === f).length
    const needle = q.trim().toLowerCase().replace(/[\s-]/g, "")
    const shown = rows
        .filter((r) => filter === "all" || r.e.state === filter)
        .filter(({ b }) => !needle ||
            b.customer.name.toLowerCase().replace(/[\s-]/g, "").includes(needle) ||
            (b.customer.phone ?? "").replace(/\s/g, "").includes(needle) ||
            b.tag.toLowerCase().replace("-", "").includes(needle))
        .sort((x, y) => x.e.days - y.e.days)

    const startPour = async (b: Bottle) => {
        setPouring(b); setBillId(null); setBills([])
        const res = await fetch("/api/tables")
        if (!res.ok) return
        const tables: { name: string; sessions: (BillIdentity & { id: string; total: number })[] }[] = await res.json()
        setBills(tables.flatMap((tb) => tb.sessions.map((s) => ({
            id: s.id, label: billLabel(tb.name, tb.sessions, s.id), total: s.total,
        }))))
    }

    const pour = async (level: number) => {
        if (!pouring || !billId) return
        setBusy(true)
        try {
            const res = await fetch(`/api/kept-bottles/${pouring.id}/pour`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sessionId: billId, level }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) { toast.error(refusalText(data.error, t) || t.error); return }
            const table = bills.find((x) => x.id === billId)?.label ?? data.table
            toast.success(data.finished ? t.kept_finished_toast.replace("{tag}", pouring.tag) : t.kept_poured_toast.replace("{table}", table))
            setPouring(null)
            await load()
        } finally { setBusy(false) }
    }

    const update = async (b: Bottle, action: "finish" | "extend") => {
        if (action === "finish" && !(await confirm({ title: `${b.tag} · ${t.kept_finished}`, description: `${b.name} · ${b.customer.name}`, confirmLabel: t.kept_finished, destructive: true }))) return
        const res = await fetch(`/api/kept-bottles/${b.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) { toast.error(refusalText(data.error, t) || t.error); return }
        toast.success(action === "finish"
            ? t.kept_finished_toast.replace("{tag}", b.tag)
            : t.kept_extended_toast.replace("{tag}", b.tag).replace("{date}", day(data.expiresAt)))
        await load()
    }

    return (
        <div className="min-h-screen bg-slate-50">
            <Header title={t.kept_bottles}>
                <span className="text-sm font-semibold text-slate-500 tabular-nums">
                    {t.kept_count.replace("{n}", String(bottles.length))}
                </span>
            </Header>

            <div className="px-6 pt-4 flex flex-wrap items-center gap-2">
                {(["all", "soon", "gone"] as Filter[]).map((f) => (
                    <button
                        key={f}
                        onClick={() => setFilter(f)}
                        aria-pressed={filter === f}
                        className={`h-10 px-4 rounded-full border font-semibold flex items-center gap-1.5 ${filter === f
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white text-slate-600 border-slate-200"}`}
                    >
                        {f === "all" ? t.kept_all : f === "soon" ? t.kept_soon : t.kept_gone}
                        <span className={`text-xs rounded-full px-1.5 ${filter === f ? "bg-slate-700" : "bg-slate-100"}`}>{count(f)}</span>
                    </button>
                ))}
                <label className="ms-auto flex items-center gap-2 border-2 border-slate-200 bg-white rounded-xl px-3 h-11 w-full sm:w-80">
                    <Search className="w-4 h-4 text-slate-400" aria-hidden />
                    <Input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder={t.kept_search}
                        aria-label={t.kept_search}
                        className="border-0 shadow-none focus-visible:ring-0 px-0"
                    />
                </label>
            </div>

            <div className="px-6 py-4 grid gap-2">
                {!loading && shown.length === 0 && (
                    <p className="text-center text-slate-500 py-10">{t.kept_nothing}</p>
                )}
                {shown.map(({ b, e }) => (
                    <div
                        key={b.id}
                        className={`rounded-xl border px-4 py-2.5 grid grid-cols-[88px_32px_minmax(0,1.3fr)_minmax(0,1.2fr)_150px_auto] items-center gap-3.5 ${e.state === "ok"
                            ? "bg-white border-slate-200"
                            : "bg-orange-50 border-orange-300"}`}
                    >
                        <span className="text-xl font-black tracking-wide tabular-nums">{b.tag}</span>
                        <BottleLevel level={b.level} className="w-6 h-12" />
                        <span className="min-w-0 leading-[1.6]">
                            <b className="block truncate">{b.name}</b>
                            <small className="text-slate-500 tabular-nums">{levelWord(b.level, t)} · {t.kept_on.replace("{date}", day(b.keptAt))}</small>
                        </span>
                        <span className="min-w-0 leading-[1.6]">
                            <b className="block truncate">{b.customer.name}</b>
                            <small className="text-slate-500 tabular-nums">{b.customer.phone}</small>
                        </span>
                        <span className={`text-sm font-bold tabular-nums leading-[1.6] ${e.state === "gone" ? "text-rose-600" : e.state === "soon" ? "text-orange-800" : "text-slate-600"}`}>
                            {!b.expiresAt ? t.kept_forever
                                : e.state === "gone" ? t.kept_expired_ago.replace("{n}", String(-e.days))
                                    : e.state === "soon" ? t.kept_expires_in.replace("{n}", String(e.days))
                                        : t.kept_until.replace("{date}", day(b.expiresAt))}
                        </span>
                        <span className="flex gap-2 justify-end">
                            {e.state === "gone" ? (
                                <Button variant="outline" className="h-11 rounded-xl border-orange-300 text-orange-800 font-bold" onClick={() => update(b, "extend")}>
                                    <CalendarPlus className="w-4 h-4" />{t.kept_extend}
                                </Button>
                            ) : (
                                <Button className="h-11 rounded-xl bg-amber-600 hover:bg-amber-700 text-amber-950 font-bold" onClick={() => startPour(b)}>
                                    <Wine className="w-4 h-4" />{t.kept_pour}
                                </Button>
                            )}
                            <Button variant="outline" className="h-11 rounded-xl font-bold text-slate-600" onClick={() => update(b, "finish")}>
                                {t.kept_finished}
                            </Button>
                        </span>
                    </div>
                ))}
            </div>

            <Dialog open={!!pouring} onOpenChange={(o) => { if (!o) setPouring(null) }}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle className="leading-[1.5]">{pouring && t.kept_pour_title.replace("{tag}", pouring.tag)} · {pouring?.name}</DialogTitle>
                    </DialogHeader>
                    {!billId ? (
                        <div>
                            <p className="text-sm font-bold text-slate-600 mb-1.5">{t.kept_pick_table}</p>
                            {bills.length === 0 && <p className="text-sm text-slate-500 py-4 text-center">{t.kept_no_open_bills}</p>}
                            <div className="grid grid-cols-3 gap-2.5">
                                {bills.map((x) => (
                                    <button key={x.id} onClick={() => setBillId(x.id)} className="text-left rounded-xl border-2 border-slate-200 hover:border-amber-600 px-3 py-2.5 leading-[1.6]">
                                        <b className="block text-lg">{x.label}</b>
                                        <small className="text-slate-500 tabular-nums">{t.kept_open_bill} · {formatMoney(x.total)}</small>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div>
                            <p className="text-sm font-bold text-slate-600 mb-1.5">{t.kept_left_after}</p>
                            <div className="grid grid-cols-5 gap-2.5">
                                {[...KEEP_LEVELS, 0].map((l) => (
                                    <button
                                        key={l}
                                        disabled={busy}
                                        onClick={() => pour(l)}
                                        className="rounded-xl border-2 border-slate-200 hover:border-amber-600 pt-2.5 pb-2 grid justify-items-center gap-1 font-bold disabled:opacity-40"
                                    >
                                        <BottleLevel level={l} />
                                        <span>{levelWord(l, t)}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}
