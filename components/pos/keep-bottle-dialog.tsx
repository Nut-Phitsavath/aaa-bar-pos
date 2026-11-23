"use client"

import { useEffect, useState } from "react"
import { useTranslation } from "@/hooks/use-translation"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Search } from "lucide-react"
import { toast } from "sonner"
import { BottleLevel, KEEP_LEVELS, levelWord } from "@/components/pos/bottle-level"

type Customer = { id: string; name: string; phone: string | null }

/**
 * Keep the rest of a set's bottle for a customer (D5).
 *
 * The tag number is shown after saving, not before: the server gives out the
 * next number, so two tills keeping at once can never write the same one.
 */
export function KeepBottleDialog({
    line,
    defaultCustomerId,
    onClose,
    onDone,
}: {
    line: { id: string; name: string } | null
    defaultCustomerId: string | null
    onClose: () => void
    onDone: () => void
}) {
    const { t } = useTranslation()
    const [customers, setCustomers] = useState<Customer[]>([])
    const [q, setQ] = useState("")
    const [customerId, setCustomerId] = useState<string | null>(null)
    const [level, setLevel] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)
    const [kept, setKept] = useState<{ tag: string; expiresAt: string | null } | null>(null)

    useEffect(() => {
        if (!line) return
        setQ(""); setLevel(null); setKept(null); setCustomerId(defaultCustomerId)
        fetch("/api/customers")
            .then((r) => (r.ok ? r.json() : []))
            .then(setCustomers)
            .catch(() => setCustomers([]))
    }, [line, defaultCustomerId])

    const needle = q.trim().toLowerCase().replace(/\s/g, "")
    const shown = customers.filter((c) => !needle ||
        c.name.toLowerCase().replace(/\s/g, "").includes(needle) ||
        (c.phone ?? "").replace(/\s/g, "").includes(needle))

    const keep = async () => {
        setBusy(true)
        try {
            const res = await fetch("/api/kept-bottles", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ orderItemId: line!.id, customerId, level }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) { toast.error(data.error || t.error); return }
            setKept(data)
            onDone()
        } finally { setBusy(false) }
    }

    return (
        <Dialog open={!!line} onOpenChange={(o) => { if (!o) onClose() }}>
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="leading-[1.5]">{t.keep_title} · {line?.name}</DialogTitle>
                    <DialogDescription className="leading-[1.7]">{t.keep_lead}</DialogDescription>
                </DialogHeader>

                {kept ? (
                    <div className="grid gap-4">
                        <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                            <span className="text-3xl font-black tracking-wide tabular-nums px-3 py-0.5 rounded-lg border-2 border-dashed border-slate-400 bg-white">
                                {kept.tag}
                            </span>
                            <p className="text-sm text-slate-600 leading-[1.7]">
                                <b className="block text-slate-900">{t.keep_tag_title}</b>
                                {t.keep_tag_sub} {kept.expiresAt && t.keep_until.replace("{date}", new Date(kept.expiresAt).toLocaleDateString("en-GB"))}
                            </p>
                        </div>
                        <Button className="h-12 rounded-xl bg-amber-600 hover:bg-amber-700 text-amber-950 font-bold" onClick={onClose}>
                            {t.done}
                        </Button>
                    </div>
                ) : (
                    <div className="grid gap-4">
                        <div>
                            <p className="text-sm font-bold text-slate-600 mb-1.5">{t.keep_whose}</p>
                            <label className="flex items-center gap-2 border-2 border-slate-200 rounded-xl px-3 h-12">
                                <Search className="w-4 h-4 text-slate-400" aria-hidden />
                                <Input
                                    value={q}
                                    onChange={(e) => setQ(e.target.value)}
                                    placeholder={t.keep_search}
                                    aria-label={t.keep_search}
                                    className="border-0 shadow-none focus-visible:ring-0 px-0"
                                />
                            </label>
                            <div className="grid grid-cols-2 gap-2 mt-2 max-h-48 overflow-y-auto">
                                {shown.length === 0 && <p className="col-span-2 text-sm text-slate-500 py-4 text-center">{t.no_customers_found}</p>}
                                {shown.map((c) => (
                                    <button
                                        key={c.id}
                                        onClick={() => setCustomerId(c.id)}
                                        aria-pressed={customerId === c.id}
                                        className={`text-left rounded-xl border-2 px-3 py-2 leading-[1.6] ${customerId === c.id ? "border-amber-600 bg-amber-50" : "border-slate-200"}`}
                                    >
                                        <b className="block truncate">{c.name}</b>
                                        <small className="text-slate-500 tabular-nums">{c.phone}</small>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <p className="text-sm font-bold text-slate-600 mb-1.5">{t.keep_how_left}</p>
                            <div className="grid grid-cols-4 gap-2.5">
                                {KEEP_LEVELS.map((l) => (
                                    <button
                                        key={l}
                                        onClick={() => setLevel(l)}
                                        aria-pressed={level === l}
                                        className={`rounded-xl border-2 pt-2.5 pb-2 grid justify-items-center gap-1 font-bold ${level === l ? "border-amber-600 bg-amber-50" : "border-slate-200"}`}
                                    >
                                        <BottleLevel level={l} />
                                        <span>{levelWord(l, t)}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex justify-end gap-2.5">
                            <Button variant="outline" className="h-12 rounded-xl" onClick={onClose}>{t.cancel}</Button>
                            <Button
                                className="h-12 rounded-xl bg-amber-600 hover:bg-amber-700 text-amber-950 font-bold px-6"
                                disabled={busy || !customerId || level === null}
                                onClick={keep}
                            >
                                {t.keep_bottle}
                            </Button>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    )
}
