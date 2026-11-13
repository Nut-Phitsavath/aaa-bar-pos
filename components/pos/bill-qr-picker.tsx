"use client"

import { useEffect, useState } from "react"
import { useTranslation } from "@/hooks/use-translation"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { billQrChoices } from "@/lib/bank-qr"

export type BillQrPick = "ONEPAY" | "BANK"

/**
 * What a printed bill can carry on this till, read once per screen.
 *
 * Shared by both Print bill buttons (the ticket and the Pay screen), which
 * used to decide this separately - and only one of them asked.
 */
export function useBillQrChoices() {
    const [hasBankQr, setHasBankQr] = useState(false)
    const [onepayReady, setOnepayReady] = useState(false)
    const [defaultPick, setDefaultPick] = useState<string | null>(null)
    const [bankLabel, setBankLabel] = useState("")
    // Until settings answer, "nothing to print" is unknown, not true: ask anyway.
    const [loaded, setLoaded] = useState(false)

    useEffect(() => {
        fetch("/api/settings")
            .then((r) => (r.ok ? r.json() : {}))
            .then((s: any) => {
                setHasBankQr(Boolean(s?.transfer_qr_url))
                setDefaultPick(s?.bill_qr_mode ?? null)
                setBankLabel(s?.transfer_bank_label ?? "")
            })
            .catch(() => setHasBankQr(false))
            .finally(() => setLoaded(true))
        fetch("/api/payments/onepay/configured")
            .then((r) => (r.ok ? r.json() : {}))
            .then((d: any) => setOnepayReady(Boolean(d?.configured)))
            .catch(() => setOnepayReady(false))
    }, [])

    const choices = billQrChoices({ onepayReady, hasBankQr })
    return { choices, defaultPick, bankLabel, shouldAsk: !loaded || choices.length > 0 }
}

/**
 * "Which QR on this bill?" - asked on every Print bill while anything can be
 * printed. Both options are always listed; one this till cannot print yet is
 * greyed with the reason, so staff learn the screen before BCEL goes live.
 */
export function BillQrPicker({
    open,
    onOpenChange,
    onPick,
    choices,
    defaultPick,
    bankLabel,
    busy,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    onPick: (qr: BillQrPick) => void
    choices: BillQrPick[]
    defaultPick: string | null
    bankLabel: string
    busy?: boolean
}) {
    const { t } = useTranslation()
    // Settings' choice is the usual one, so it is the one already lit.
    const lit = choices.includes(defaultPick as BillQrPick) ? defaultPick : choices[0]

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-sm">
                <DialogHeader><DialogTitle>{t.bill_qr_pick}</DialogTitle></DialogHeader>
                <div className="grid gap-2">
                    {(["ONEPAY", "BANK"] as const).map((q) => {
                        const ready = choices.includes(q)
                        return (
                            <button
                                key={q}
                                onClick={() => onPick(q)}
                                disabled={busy || !ready}
                                className={`w-full min-h-16 px-4 py-3 rounded-xl border-2 text-start transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed ${ready && lit === q
                                    ? "border-amber-500 bg-amber-50" : "border-slate-200 hover:bg-slate-50"}`}
                            >
                                <span className="block text-base font-black text-slate-900">
                                    {q === "ONEPAY" ? "BCEL OnePay" : t.bill_qr_bank}
                                </span>
                                <span className="block text-sm text-slate-600 leading-[1.7]">
                                    {!ready
                                        ? (q === "ONEPAY" ? t.bill_qr_onepay_not_set_up : t.bill_qr_needs_upload)
                                        : q === "ONEPAY" ? t.onepay_pick_desc : bankLabel || t.bank_account_missing}
                                </span>
                            </button>
                        )
                    })}
                </div>
            </DialogContent>
        </Dialog>
    )
}
