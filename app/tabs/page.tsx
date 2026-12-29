"use client"

import { useState, useEffect, useCallback } from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "@/hooks/use-translation"
import { refusalText } from "@/lib/other-till"
import { sendOnce } from "@/lib/once"
import { Header } from "@/components/header"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Banknote, CircleCheck, CreditCard, Phone } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"
import { formatMoney } from "@/lib/currency"
import { useShift } from "@/components/shift-provider"

type Tab = {
    customer: { id: string; name: string; phone: string | null }
    outstanding: number
    bills: { id: string; table: string; closedAt: string | null; total: number; balance: number }[]
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB") : "—")

/** Collection is entirely about age: a three-week-old debt must not render
 *  identically to last night's. */
const ageDays = (iso: string | null) =>
    iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 0

const oldestOf = (tab: Tab) => Math.max(0, ...tab.bills.map((b) => ageDays(b.closedAt)))

/** Rose from three weeks, the point the owner chases a debt. */
const ageClass = (days: number) => (days >= 21 ? "text-rose-600" : "text-slate-700")

/**
 * Who owes what (requirement #19).
 *
 * A tab is a closed bill that still has a balance. Collecting on one goes to
 * the same settle screen as anything else, because a tab being paid is just a
 * payment against its original bill - which is why part-payment works without
 * anything extra.
 *
 * Laid out as a list and a detail: who owes on the left, oldest debt first,
 * and what they owe on the right, so Take Payment sits in the same spot for
 * every customer. On a phone the two are separate steps.
 */
export default function TabsPage() {
    const { t } = useTranslation()
    const router = useRouter()
    // Cash taken here goes in the drawer: refresh the sidebar figure.
    const { checkShiftStatus } = useShift()
    const [tabs, setTabs] = useState<Tab[]>([])
    const [total, setTotal] = useState(0)
    const [loading, setLoading] = useState(true)
    const [selectedId, setSelectedId] = useState<string | null>(null)
    // Phone only: the list and the bill are two steps.
    const [showDetail, setShowDetail] = useState(false)
    const [paying, setPaying] = useState<Tab | null>(null)
    const [amount, setAmount] = useState("")
    const [busy, setBusy] = useState(false)

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/tabs")
            if (res.ok) {
                const data = await res.json()
                setTabs(data.tabs ?? [])
                setTotal(data.totalOutstanding ?? 0)
            }
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { load() }, [load])

    // Oldest debt first: that is the order the owner phones people in.
    const sorted = [...tabs].sort((a, b) => oldestOf(b) - oldestOf(a))
    const current = sorted.find((tab) => tab.customer.id === selectedId) ?? sorted[0]

    /** The single worst debt on the floor, which is the number that decides
     *  who gets phoned tonight. */
    const worstAge = sorted.length ? oldestOf(sorted[0]) : 0

    return (
        <div className="h-screen flex flex-col bg-slate-50">
            <Header title={t.tabs}>
                {!loading && tabs.length > 0 && (
                    <dl className="hidden sm:flex items-baseline gap-6 ms-4">
                        {[
                            [t.outstanding, formatMoney(total), "text-slate-900"],
                            [t.customers, String(tabs.length), "text-slate-900"],
                            [t.oldest_debt, `${worstAge}d`, ageClass(worstAge)],
                        ].map(([label, value, tone]) => (
                            <div key={label} className="leading-tight">
                                <dt className="text-xs font-semibold text-slate-500">{label}</dt>
                                <dd className={`text-lg font-extrabold tabular-nums ${tone}`}>{value}</dd>
                            </div>
                        ))}
                    </dl>
                )}
            </Header>

            {loading ? (
                <div className="flex-1 grid place-items-center text-slate-400">{t.loading}</div>
            ) : !current ? (
                <div className="flex-1 grid place-items-center text-center">
                    <div className="grid justify-items-center gap-2.5 text-slate-500">
                        <CircleCheck className="w-10 h-10 text-slate-300" aria-hidden />
                        <p className="text-lg font-bold text-slate-700">{t.no_tabs}</p>
                    </div>
                </div>
            ) : (
                <div className="flex-1 min-h-0 grid md:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
                    <ul className={`${showDetail ? "hidden md:block" : ""} min-h-0 overflow-y-auto bg-white border-e border-slate-200`}>
                        {sorted.map((tab) => {
                            const oldest = oldestOf(tab)
                            const on = tab.customer.id === current.customer.id
                            return (
                                <li key={tab.customer.id}>
                                    <button
                                        onClick={() => { setSelectedId(tab.customer.id); setShowDetail(true) }}
                                        aria-current={on}
                                        className={`w-full grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-5 py-3.5 border-b border-slate-100 text-start transition-colors ${on
                                            ? "bg-amber-50 shadow-[inset_0_0_0_2px_var(--color-amber-400)]"
                                            : "hover:bg-slate-50"}`}
                                    >
                                        <span className="font-bold text-base truncate">{tab.customer.name}</span>
                                        <span className="font-extrabold text-base tabular-nums text-end">{formatMoney(tab.outstanding)}</span>
                                        <span className="text-sm text-slate-500">{tab.bills.length} {t.bill}</span>
                                        <span className={`text-sm font-bold tabular-nums text-end ${ageClass(oldest)}`}>{oldest}d</span>
                                    </button>
                                </li>
                            )
                        })}
                    </ul>

                    <section className={`${showDetail ? "flex" : "hidden md:flex"} min-h-0 flex-col`} aria-label={current.customer.name}>
                        <div className="flex flex-wrap items-end gap-4 px-4 md:px-8 pt-5 pb-4">
                            <button
                                onClick={() => setShowDetail(false)}
                                aria-label={t.back}
                                className="md:hidden h-10 w-10 -ms-2 grid place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
                            >
                                <ArrowLeft className="w-5 h-5" />
                            </button>
                            <div className="min-w-0">
                                <h2 className="text-2xl font-bold leading-snug truncate">{current.customer.name}</h2>
                                <p className="text-sm text-slate-500 flex items-center gap-3.5">
                                    {current.customer.phone && (
                                        <span className="inline-flex items-center gap-1 tabular-nums">
                                            <Phone className="w-3.5 h-3.5" aria-hidden />
                                            {current.customer.phone}
                                        </span>
                                    )}
                                    <span>{current.bills.length} {t.bill}</span>
                                </p>
                            </div>
                            <div className="ms-auto text-end leading-tight">
                                <p className="text-xs font-semibold text-slate-500">{t.outstanding}</p>
                                <p className="text-3xl font-black tabular-nums">{formatMoney(current.outstanding)}</p>
                            </div>
                        </div>

                        <div className="mx-4 md:mx-8 flex-1 min-h-0 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-xs font-bold text-slate-500 text-start">
                                        {[t.table, t.tab_col_date, t.tab_col_owing].map((h) => (
                                            <th key={h} className="sticky top-0 bg-white px-4 py-2.5 border-b border-slate-200 text-start">{h}</th>
                                        ))}
                                        <th className="sticky top-0 bg-white px-4 py-2.5 border-b border-slate-200 text-end">{t.amount}</th>
                                        <th className="sticky top-0 bg-white border-b border-slate-200" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {[...current.bills]
                                        .sort((a, b) => ageDays(b.closedAt) - ageDays(a.closedAt))
                                        .map((b) => {
                                            const age = ageDays(b.closedAt)
                                            return (
                                                <tr key={b.id} className="border-b border-slate-100 last:border-0 tabular-nums">
                                                    <td className="px-4 h-14 font-bold text-base">{b.table}</td>
                                                    <td className="px-4 text-slate-500">{day(b.closedAt)}</td>
                                                    <td className={`px-4 font-bold ${ageClass(age)}`}>{age}d</td>
                                                    <td className="px-4 text-end font-extrabold text-base">{formatMoney(b.balance)}</td>
                                                    <td className="px-4 text-end">
                                                        {/* That one bill, in the ordinary settle screen. */}
                                                        <Button
                                                            variant="outline"
                                                            className="h-10 rounded-lg font-bold text-slate-700 hover:border-amber-600 hover:bg-amber-50"
                                                            aria-label={`${t.settle_bill} · ${b.table}`}
                                                            onClick={() => router.push(`/pos/settle?session=${b.id}`)}
                                                        >
                                                            <CreditCard className="w-4 h-4" />
                                                            <span className="hidden lg:inline">{t.settle_bill}</span>
                                                        </Button>
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                </tbody>
                            </table>
                        </div>

                        <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4 px-4 md:px-8 pt-4 pb-5">
                            <p className="text-sm text-slate-500 max-w-[46ch]">{t.applied_oldest_first}</p>
                            {/* The only filled button here: taking money is the job. */}
                            <Button
                                className="md:ms-auto h-14 px-7 rounded-xl text-base font-extrabold bg-amber-600 hover:bg-amber-700 text-amber-950"
                                onClick={() => { setPaying(current); setAmount(String(current.outstanding)) }}
                            >
                                <Banknote className="w-5 h-5" />
                                {t.take_payment} · {formatMoney(current.outstanding)}
                            </Button>
                        </div>
                    </section>
                </div>
            )}

            <Dialog open={!!paying} onOpenChange={(o) => { if (!o) setPaying(null) }}>
                <DialogContent className="max-w-sm">
                    <DialogHeader>
                        <DialogTitle>{paying?.customer.name}</DialogTitle>
                    </DialogHeader>
                    {paying && (
                        <div className="space-y-3">
                            <div className="flex justify-between text-sm">
                                <span className="text-slate-500">{t.outstanding}</span>
                                <span className="font-bold tabular-nums">{formatMoney(paying.outstanding)}</span>
                            </div>
                            <Input
                                type="number"
                                autoFocus
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                className="h-14 text-2xl font-black tabular-nums text-center border-2 rounded-xl"
                            />
                            <p className="text-xs text-slate-500">{t.applied_oldest_first}</p>
                            <Button
                                className="w-full h-12 bg-amber-600 hover:bg-amber-700 text-amber-950"
                                disabled={busy || !(Number(amount) > 0)}
                                onClick={async () => {
                                    setBusy(true)
                                    try {
                                        const res = await sendOnce(`/api/customers/${paying.customer.id}/settle-tab`, { amount: Number(amount) })
                                        const data = await res.json().catch(() => ({}))
                                        if (!res.ok) { toast.error(data.error === "NO_OPEN_SHIFT" ? t.please_open_shift_first : refusalText(data.error, t) || "Failed"); return }
                                        if (data.replayed) toast.warning(t.once_replayed)
                                        else toast.success(
                                            data.change > 0
                                                ? `${t.payment_confirmed} · ${t.change} ${formatMoney(data.change)}`
                                                : t.payment_confirmed
                                        )
                                        setPaying(null)
                                        await Promise.all([load(), checkShiftStatus()])
                                    } catch {
                                        toast.error(t.error)
                                    } finally { setBusy(false) }
                                }}
                            >
                                {busy ? "…" : t.take_payment}
                            </Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}
