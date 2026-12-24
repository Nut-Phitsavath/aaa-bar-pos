"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "@/hooks/use-translation"
import { refusalText } from "@/lib/other-till"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { toast } from "sonner"
import { formatMoney } from "@/lib/currency"
import { VOID_REASONS, type VoidReason, voidNeedsManager } from "@/lib/voids"
import { ManagerApproval } from "@/components/manager-approval"

export type VoidTarget = {
    orderId: string
    /** Omitted for a whole round; one id when a single line is struck. */
    itemIds?: string[]
    label: string
    value: number
}

/**
 * Why is this being struck? (req #5: mandatory void reason selection.)
 *
 * The reason is a choice, not a sentence. Typing is what happens at 1am when a
 * table is waiting, and "asdf" in the audit log is the same as no audit log;
 * six buttons take one tap and make the report groupable. The note beside them
 * is optional and carries the detail a fixed list cannot.
 *
 * Nothing is submitted until a reason is picked, so there is no path through
 * this dialog that produces an unexplained void.
 */
export function VoidDialog({
    target,
    onClose,
    onVoided,
}: {
    target: VoidTarget | null
    onClose: () => void
    onVoided: () => void
}) {
    const { t } = useTranslation()
    const router = useRouter()
    const [reason, setReason] = useState<VoidReason | null>(null)
    const [note, setNote] = useState("")
    const [busy, setBusy] = useState(false)
    // Settings → void_needs_manager; off unless the shop switched it on.
    const [needsManager, setNeedsManager] = useState(false)
    const [approving, setApproving] = useState(false)
    const [approvalError, setApprovalError] = useState<string | null>(null)

    useEffect(() => {
        if (!target) return
        setReason(null); setNote(""); setApproving(false); setApprovalError(null)
        fetch("/api/settings")
            .then((r) => (r.ok ? r.json() : {}))
            .then((s: { void_needs_manager?: string }) => setNeedsManager(voidNeedsManager(s.void_needs_manager)))
            .catch(() => {})
    }, [target])

    const label: Record<VoidReason, string> = {
        DUPLICATE: t.void_duplicate,
        WRONG_ITEM: t.void_wrong_item,
        CUSTOMER_CHANGED: t.void_customer_changed,
        SPILLED: t.void_spilled,
        WRONG_TABLE: t.void_wrong_table,
        OTHER: t.void_other,
    }

    const submit = async (approval?: { managerUsername: string; managerPin: string }) => {
        if (!target || !reason) return
        if (needsManager && !approval) { setApproving(true); return }
        setBusy(true)
        try {
            const res = await fetch(`/api/orders/${target.orderId}/void`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ itemIds: target.itemIds, reason, note, ...approval }),
            })
            const data = await res.json().catch(() => ({}))
            if (res.status === 403 && !approval) {
                // The shop switched the PIN on and the setting had not loaded
                // yet when Void was tapped: ask for the manager now.
                setNeedsManager(true)
                setApproving(true)
                return
            }
            if (res.status === 403 || res.status === 429) {
                setApprovalError(data.error === "TOO_MANY_ATTEMPTS" ? t.too_many_attempts : t.invalid_approval)
                return
            }
            if (!res.ok) { toast.error(refusalText(data.error, t) || t.error); return }
            setApproving(false)
            onClose()
            // The last live round went: the server closed the empty bill, so
            // there is no ticket left to show.
            if (data.tableFreed) {
                toast.success(t.table_freed)
                router.push("/tables")
                return
            }
            toast.success(t.voided)
            onVoided()
        } finally { setBusy(false) }
    }

    return (
        <Dialog open={!!target} onOpenChange={(o) => { if (!o) onClose() }}>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle>{t.void_reason_required}</DialogTitle>
                </DialogHeader>

                {target && (
                    <div className="space-y-4">
                        <div className="flex items-baseline justify-between gap-3 rounded-xl bg-slate-100 px-4 py-3">
                            <span className="font-bold text-slate-900 truncate">{target.label}</span>
                            <span className="tabular-nums font-black text-rose-600 shrink-0">
                                −{formatMoney(target.value)}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            {VOID_REASONS.map((r) => (
                                <button
                                    key={r}
                                    onClick={() => setReason(r)}
                                    className={`h-14 rounded-xl border-2 text-sm font-bold transition-colors duration-150 ${r === reason
                                        ? "bg-slate-900 border-slate-900 text-white"
                                        : "border-slate-200 text-slate-700 hover:border-rose-300 hover:bg-rose-50"
                                        }`}
                                >
                                    {label[r]}
                                </button>
                            ))}
                        </div>

                        <Input
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder={t.void_note_optional}
                            className="h-12 rounded-xl border-2"
                        />

                        {/* Disabled until a reason is chosen: the requirement is
                            that no void is ever recorded without one. */}
                        <button
                            onClick={() => submit()}
                            disabled={!reason || busy}
                            className="w-full h-14 rounded-xl bg-rose-600 text-white text-lg font-black hover:bg-rose-700 disabled:opacity-40 disabled:hover:bg-rose-600 transition-colors duration-150"
                        >
                            {busy ? "…" : t.confirm_void}
                        </button>
                    </div>
                )}
            </DialogContent>
            <ManagerApproval
                open={approving}
                title={t.approval_required}
                description={target ? `${t.confirm_void} · ${target.label} · −${formatMoney(target.value)}` : undefined}
                busy={busy}
                error={approvalError}
                onCancel={() => { setApproving(false); setApprovalError(null) }}
                onApprove={(credentials) => submit(credentials)}
            />
        </Dialog>
    )
}
