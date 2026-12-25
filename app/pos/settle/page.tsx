"use client"

import { useState, useEffect, useCallback, useRef, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useTranslation } from "@/hooks/use-translation"
import { refusalText } from "@/lib/other-till"
import { sendOnce, seenSaved } from "@/lib/once"
import { useCustomerDisplay } from "@/hooks/use-customer-display"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ManagerApproval } from "@/components/manager-approval"
import { ReceiptDialog } from "@/components/receipt-dialog"
import { QRCodeSVG } from "qrcode.react"
import { Banknote, QrCode, Gift, Clock3, Printer, Percent, Tag, ArrowLeft, Check, AlertTriangle, Ban, Users } from "lucide-react"
import { VoidDialog, type VoidTarget } from "@/components/pos/void-dialog"
import { BillQrPicker, useBillQrChoices, type BillQrPick } from "@/components/pos/bill-qr-picker"
import { formatMoney, currencySymbol, formatLAK, thbToLak, shopCurrency, otherCurrencyLine } from "@/lib/currency"
import { minSpendShortfall } from "@/lib/min-spend"
import { canDiscount, discountAmount, splitShares } from "@/lib/payments"
import { billLabel, type BillIdentity } from "@/lib/table-ops"
import { toast } from "sonner"
import { useShift } from "@/components/shift-provider"
import { useRefresh } from "@/hooks/use-refresh"

type SettleOrder = {
    id: string
    status: string
    total: number
    createdAt: string
    tableOrderNumber: number | null
    /** Set when the round came over from another table with Send. */
    sentFromTable?: string | null
    waiter: { id: string; name: string } | null
    user: { id: string; name: string } | null
    items: { id: string; name: string; localName: string | null; quantity: number; total: number; voidedAt: string | null }[]
}

type SettleBill = {
    id: string
    status: string
    /** sessions: the bills open at this table, for the T1-a / T1-b letter. */
    table: { name: string; area: string; minSpend: number | null; sessions?: BillIdentity[] }
    orders: SettleOrder[]
    /** 1 THB = this many LAK, for a baht till's kip figures. */
    fxRateLAK?: number | null
    payments: { id: string; method: string; amount: number; paymentStatus: string | null }[]
    gross: number
    /** A promotion on this bill, if one is on. */
    promoId: string | null
    promoName: string | null
    promoDiscount: number
    discount: number
    total: number
    balance: number
    /** Who the bill is for; Pay later puts the debt on them. */
    customer: { id: string; name: string } | null
}

/**
 * Settling a table bill. The only place money is taken.
 *
 * Three columns because a till screen is wide: the rounds on the left, the
 * amount and keypad in the middle, the tenders down the right where they are
 * always in the same place regardless of how long the bill is.
 *
 * Rounds are listed, not picked (ISS-023): ticking rounds here let staff take
 * part of a bill without moving anything off it. A guest paying for their own
 * drinks goes through Split, which makes it a bill of its own.
 */
function SettleScreen() {
    const { t } = useTranslation()
    const router = useRouter()
    const params = useSearchParams()
    const sessionId = params.get("session")

    const [bill, setBill] = useState<SettleBill | null>(null)
    const [entry, setEntry] = useState("")
    const [busy, setBusy] = useState(false)
    const [voiding, setVoiding] = useState<VoidTarget | null>(null)
    const [pendingQr, setPendingQr] = useState<{ paymentId: string; qr: string; amount: number } | null>(null)
    // The shop's own bank QR, uploaded in settings. Held here while the
    // customer scans it, and only written as a tender once staff confirm.
    const [transferAmount, setTransferAmount] = useState<number | null>(null)
    const [transferQrUrl, setTransferQrUrl] = useState<string | null>(null)
    const [pickingQr, setPickingQr] = useState(false)
    const qr = useBillQrChoices()
    const [receiptSrc, setReceiptSrc] = useState<string | null>(null)
    // A settled bill returns to the floor plan - but only once the slip has
    // been dealt with. Navigating straight away would unmount the dialog under
    // the staff member; the old popup window survived it, a modal does not.
    const [returnAfterReceipt, setReturnAfterReceipt] = useState(false)

    type Approvable = "DISCOUNT" | "COMP" | "PAY_LATER"
    const [approving, setApproving] = useState<Approvable | null>(null)
    const [approvalError, setApprovalError] = useState<string | null>(null)
    const [promoOpen, setPromoOpen] = useState(false)
    const [promos, setPromos] = useState<any[]>([])

    const [discountOpen, setDiscountOpen] = useState(false)
    const [discountKind, setDiscountKind] = useState<"PERCENT" | "FIXED">("PERCENT")

    /**
     * A promotion is a price the owner already set, with its own window and
     * minimum, so applying one needs no manager PIN - unlike the manual
     * discount beside it, which is a decision made at the table and wants a
     * name against it.
     */
    const openPromo = async () => {
        setPromoOpen(true)
        try {
            const res = await fetch("/api/promotions")
            if (res.ok) setPromos(await res.json())
        } catch { setPromos([]) }
    }

    /**
     * Which deals staff may choose from the list.
     *
     * Live, in window, and not a customer coupon. The coupon check was missing
     * and every "code only" promotion in the system sat in this picker waiting
     * to be handed out by whoever was on the till.
     */
    const pickable = (p: any) =>
        p.isActive &&
        p.staffPickable !== false &&
        new Date(p.startDate) <= new Date() &&
        new Date(p.endDate) >= new Date()

    const applyPromo = async (promoId: string | null) => {
        try {
            const res = await fetch(`/api/table-sessions/${bill!.id}/promo`, {
                method: promoId ? "POST" : "DELETE",
                headers: { "Content-Type": "application/json" },
                ...(promoId ? { body: JSON.stringify({ promoId }) } : {}),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) { toast.error(refusalText(data.error, t) || t.error); return }
            // A deal can be on and worth nothing yet - the round that meets its
            // minimum may not be rung in - so say which happened rather than
            // letting a £0 saving read as a failure.
            if (promoId && data.qualifies === false) toast.warning(t.promo_not_qualified)
            else toast.success(promoId ? t.promo_applied : t.promo_removed)
            setPromoOpen(false)
            await load()
        } catch { toast.error(t.error) }
    }
    const [discountInput, setDiscountInput] = useState("")
    const [tabCustomerId, setTabCustomerId] = useState("")
    const [customers, setCustomers] = useState<{ id: string; name: string }[]>([])
    // Split evenly (A2): how many people, and what each one who has paid gave.
    // Only on this screen - every share is an ordinary payment on the bill.
    const [split, setSplit] = useState<{ people: number; paid: number[] } | null>(null)
    const [choosingSplit, setChoosingSplit] = useState(false)
    const splitPaid = (amount: number) => setSplit((s) => s && {
        // Someone paid less and everyone has had a turn: one more share to collect.
        people: s.paid.length + 1 >= s.people ? s.people + 1 : s.people,
        paid: [...s.paid, amount],
    })

    /**
     * A settled bill always prints a receipt.
     *
     * The bill printed before payment cannot carry a close timestamp, because
     * it has not happened yet - so without this, requirement #3 never reaches
     * paper. Fires for a comp and a tab too: a comped table still wants a slip
     * showing zero, and a tab wants one showing what is owed.
     */
    // Cash lands in the drawer: the sidebar figure has to follow.
    const { checkShiftStatus } = useShift()

    const printSettled = useCallback(() => {
        setReceiptSrc(`/receipt?session=${sessionId}`)
    }, [sessionId])

    const load = useCallback(async () => {
        if (!sessionId) { router.push("/tables"); return }
        const res = await fetch(`/api/table-sessions/${sessionId}`)
        // A busy or restarting server is not a reason to leave the bill.
        if (!res.ok) { if (res.status < 500) router.push("/tables"); return }
        const data: SettleBill = await res.json()
        // Unchanged, the old object stays, so the customer display is not re-sent.
        setBill((prev) => JSON.stringify(prev) === JSON.stringify(data) ? prev : data)
        // A payment whose answer was lost is on the bill after all.
        if (!seenSaved((data.payments ?? []).map((p: { id?: string }) => p.id!))) return
        setFoundSaved(true)
        return data
    }, [sessionId, router])

    useEffect(() => { load() }, [load])
    // Another device may add a round, discount or pay while this screen is open,
    // and change worked out from an old total is money lost.
    // Not while this device's own payment is on its way: its answer says what happened.
    useRefresh(() => { if (!busy) load().catch(() => {}) }, 5000)
    // Settled or merged from another device while this screen was open: a bill of
    // nothing is no place to stand holding the customer's cash.
    const wasOpen = useRef(false)
    const voidedHere = useRef(false)
    useEffect(() => {
        if (!bill) return
        if (bill.status !== "CLOSED") { wasOpen.current = true; return }
        if (!wasOpen.current || voidedHere.current || busy || pendingQr || voiding || returnAfterReceipt || receiptSrc) return
        wasOpen.current = false
        toast.error(t.other_till_first)
        router.push("/tables")
    }, [bill, busy, pendingQr, voiding, returnAfterReceipt, receiptSrc, t, router])
    // Its own effect: `t` is new on every render, so `load` must not depend on it.
    const [foundSaved, setFoundSaved] = useState(false)
    useEffect(() => {
        if (!foundSaved) return
        setFoundSaved(false)
        toast.success(t.once_saved)
    }, [foundSaved, t])
    useCustomerDisplay(bill as any)

    // What the room is still owed, from the same rule the route charges on.
    // Against the post-discount total, so a manager's write-off is not quietly
    // taken back under another name.
    const shortfall = bill ? minSpendShortfall(bill.total, bill.table.minSpend) : 0

    /**
     * Put the room's shortfall on the bill as a line.
     *
     * No manager PIN: this collects money the party already undertook to spend,
     * which is the opposite of a discount. What needs a name against it is
     * NOT charging it - and that is a void, which already carries one.
     */
    const chargeMinSpend = async () => {
        setBusy(true)
        try {
            const res = await fetch(`/api/table-sessions/${bill!.id}/min-spend`, { method: "POST" })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) { toast.error(refusalText(data.error, t) || t.error); return }
            toast.success(t.min_spend_added.replace("{amount}", formatMoney(data.shortfall)))
            await load()
        } finally { setBusy(false) }
    }

    useEffect(() => {
        fetch("/api/settings")
            .then((r) => (r.ok ? r.json() : {}))
            .then((s: any) => setTransferQrUrl(s?.transfer_qr_url ?? null))
            .catch(() => setTransferQrUrl(null))
    }, [])

    // BCEL has no callback into this app; the till asks until the bank says yes.
    useEffect(() => {
        if (!pendingQr) return
        let stop = false
        const poll = setInterval(async () => {
            try {
                const res = await fetch(`/api/payments/onepay/session-status/${pendingQr.paymentId}`)
                if (!res.ok) return
                const data = await res.json()
                if (data.status === "PAID" && !stop) {
                    stop = true
                    clearInterval(poll)
                    setPendingQr(null)
                    if (data.closed) { setReturnAfterReceipt(true); printSettled(); toast.success(t.session_closed); return }
                    toast.success(t.payment_confirmed)
                    splitPaid(pendingQr.amount)
                    await load()
                }
            } catch {
                // A dropped poll is not a failed payment.
            }
        }, 3000)
        return () => { stop = true; clearInterval(poll) }
    }, [pendingQr, load, router, t])

    // While splitting, Charged holds the next person's share of what is still
    // owed, so a part payment or someone paying more spreads over who is left.
    const balance = bill?.balance
    useEffect(() => {
        if (split && balance !== undefined && balance > 0) {
            setEntry(String(splitShares(balance, split.people - split.paid.length)[0]))
        }
    }, [split, balance])

    if (!bill) return <div className="h-screen grid place-items-center text-slate-400">…</div>

    // The manager's discount comes off what is left after the promotion.
    const discountBase = Math.max(0, bill.gross - (bill.promoDiscount || 0))
    const discountCheck = canDiscount(discountBase, discountKind, Number(discountInput))

    const rounds = bill.orders
        .filter((o) => o.status !== "HOLD" && o.status !== "CANCELLED")
        .sort((a, b) => (a.tableOrderNumber ?? 0) - (b.tableOrderNumber ?? 0))

    // What is typed, or the default of "all of it".
    const typed = Number(entry) || 0
    const tendering = entry !== "" ? typed : bill.balance

    // Nothing typed: the row reads zero, because zero is what has been handed
    // over.
    //
    // A tender is refused in this state rather than quietly charging the whole
    // balance. Taking money the screen says is zero is how a bill gets marked
    // paid for cash that never crossed the counter, and a QR generated this way
    // asks the customer's bank for an amount nobody at the till ever read.
    // "Pay all" fills the field in one tap, so settling in full is still two
    // taps and the amount is on screen before it is taken.
    const untouched = entry === ""
    const shown = untouched ? 0 : tendering

    const paid = bill.total - bill.balance

    const takePayment = async (method: "CASH" | "ONEPAY" | "TRANSFER") => {
        // The shop's own bank QR has no API behind it, so the customer has to
        // scan and the staff member has to look at their phone before this is
        // money. Showing the code first and recording second is the order the
        // walk-in till already works in.
        if (method === "TRANSFER") {
            setTransferAmount(tendering)
            new BroadcastChannel("pos_channel").postMessage({ type: "TRANSFER_SELECTED" })
            return
        }
        setBusy(true)
        try {
            const url = `/api/table-sessions/${bill.id}/payments`
            const res = method === "CASH"
                ? await sendOnce(url, { method, amount: tendering })
                : await fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ method, amount: tendering }),
                })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) { toast.error(refusalText(data.error, t) || "Failed"); if (res.status === 409) await load(); return }
            setEntry("")

            if (method === "CASH") {
                void checkShiftStatus()
                if (data.closed) { setReturnAfterReceipt(true); printSettled(); toast.success(t.session_closed); return }
                if (data.replayed) toast.warning(t.once_replayed)
                else toast.success(t.payment_confirmed)
                splitPaid(tendering)
                await load()
                return
            }

            const gen = await fetch("/api/payments/onepay/session-generate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ paymentId: data.payment.id }),
            })
            const genData = await gen.json().catch(() => ({}))
            if (!gen.ok) { toast.error(genData.error || "Failed"); await load(); return }
            setPendingQr({ paymentId: data.payment.id, qr: genData.qrCode, amount: tendering })
        } catch {
            await recheck(tendering)
        } finally { setBusy(false) }
    }

    /** No answer: the bill says whether the money was recorded. */
    const recheck = async (amount: number) => {
        toast.error(t.error)
        const saved = await load().catch(() => undefined)
        if (!saved) return
        closeTransfer()
        setEntry("")
        if (saved.status === "CLOSED") { setReturnAfterReceipt(true); printSettled(); return }
        splitPaid(amount)
    }

    /** The staff member has seen the money arrive; write it as a tender. */
    const confirmTransfer = async () => {
        if (transferAmount === null) return
        setBusy(true)
        try {
            const res = await sendOnce(`/api/table-sessions/${bill.id}/payments`, { method: "TRANSFER", amount: transferAmount })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) { toast.error(refusalText(data.error, t) || "Failed"); if (res.status === 409) await load(); return }
            closeTransfer()
            setEntry("")
            if (data.closed) { setReturnAfterReceipt(true); printSettled(); toast.success(t.session_closed); return }
            if (data.replayed) toast.warning(t.once_replayed)
            else toast.success(t.payment_confirmed)
            splitPaid(transferAmount)
            await load()
        } catch {
            await recheck(transferAmount)
        } finally { setBusy(false) }
    }

    const closeTransfer = () => {
        setTransferAmount(null)
        // Puts the customer screen back to the bill.
        new BroadcastChannel("pos_channel").postMessage({ type: "PAYMENT_COMPLETE" })
    }

    const runApproved = async (creds: { managerUsername: string; managerPin: string }) => {
        if (!approving) return
        setBusy(true)
        setApprovalError(null)
        try {
            const actions: Record<Approvable, { url: string; method: string; body: any }> = {
                DISCOUNT: {
                    url: `/api/table-sessions/${bill.id}/discount`, method: "PUT",
                    body: { discountType: discountKind, discountValue: Number(discountInput) },
                },
                COMP: { url: `/api/table-sessions/${bill.id}/comp`, method: "POST", body: {} },
                PAY_LATER: {
                    url: `/api/table-sessions/${bill.id}/pay-later`, method: "POST",
                    body: { customerId: tabCustomerId },
                },
            }
            const a = actions[approving]
            const res = await fetch(a.url, {
                method: a.method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...a.body, ...creds }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) {
                if (res.status === 403 || res.status === 429) {
                    setApprovalError(data.error === "TOO_MANY_ATTEMPTS" ? t.too_many_attempts : t.invalid_approval)
                } else { setApproving(null); toast.error(refusalText(data.error, t) || "Failed"); if (res.status === 409) await load() }
                return
            }
            setApproving(null); setDiscountOpen(false); setTabCustomerId("")
            if (approving === "PAY_LATER" || data.closed) {
                setReturnAfterReceipt(true)
                printSettled()
                toast.success(approving === "PAY_LATER" ? t.pay_later : t.session_closed)
                return
            }
            await load()
        } finally { setBusy(false) }
    }

    // The bill usually goes to the table before anyone pays, so the QR on it is
    // chosen here. Only asked when there really are two to choose from.
    const printBill = async (pick?: BillQrPick) => {
        // Always asked while anything can be printed: staff learn the choice
        // now, and OnePay simply lights up once BCEL is live.
        if (!pick && qr.shouldAsk) { setPickingQr(true); return }
        setPickingQr(false)
        setBusy(true)
        try {
            const res = await fetch(`/api/table-sessions/${bill.id}/print`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(pick ? { qr: pick } : {}),
            })
            const data = await res.json().catch(() => ({}))
            if (data.qrError) toast.error(data.qrError)
            setReceiptSrc(`/receipt?session=${bill.id}${pick ? `&qr=${pick}` : ""}`)
            await load()
        } finally { setBusy(false) }
    }
    // Filled keys on a hairline grid: an outlined pad on a wide screen reads as
    // empty space with buttons floating in it. Dense and edge to edge is what
    // makes a till screen feel like a till.
    // Filled so the pad reads as a solid block rather than buttons floating in
    // whitespace, but light: digits are input, not the point. The loudest thing
    // on this screen has to be how the money is taken - Cash and the QR - and a
    // near-black keypad outweighed both.
    const digit = "text-3xl font-black bg-slate-100 text-slate-900 hover:bg-amber-100 transition-colors"
    const side = "text-base font-bold bg-white text-slate-700 hover:bg-amber-50 transition-colors"

    return (
        <div data-till className="h-screen flex gap-px bg-slate-300 overflow-hidden till-side:h-dvh till-stack:h-dvh till-stack:flex-col till-stack:overflow-y-auto">
            {/* The rounds, and what is on them. */}
            <aside className="w-[250px] lg:w-[340px] xl:w-[400px] till-side:w-[232px] bg-white flex flex-col shrink-0 till-stack:w-full till-stack:flex-1 till-stack:min-h-52">
                <div className="px-3 py-2.5 border-b flex items-center gap-2.5 shrink-0">
                    <button
                        onClick={() => router.push(`/pos?session=${bill.id}`)}
                        aria-label={t.back}
                        className="h-9 w-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 transition-colors shrink-0"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="bg-slate-900 text-white rounded-lg px-3 py-1 leading-none shrink-0">
                        <span className="text-2xl font-black">{billLabel(bill.table.name, bill.table.sessions ?? [], bill.id)}</span>
                    </div>
                    <span className="text-sm font-bold text-slate-500 truncate">{bill.table.area}</span>
                </div>

                <div className="flex-1 overflow-y-auto">
                    {rounds.map((order) => {
                        return (
                            <div key={order.id} className="w-full text-start border-b bg-white border-slate-100">
                                <div className="flex items-center gap-2 px-3 py-2 text-slate-600">
                                    <span className="font-black text-base shrink-0">
                                        {t.round_no} #{order.tableOrderNumber ?? "-"}
                                    </span>
                                    {order.sentFromTable && (
                                        <span className="text-sm font-bold text-slate-700 shrink-0">{t.from_label} {order.sentFromTable}</span>
                                    )}
                                    <span className="text-sm truncate">{order.waiter?.name || "—"}</span>
                                    <span className="ms-auto font-black text-lg tabular-nums shrink-0">
                                        {formatMoney(order.total)}
                                    </span>
                                </div>
                                <ul className="pb-2 ps-6 pe-3 space-y-0.5">
                                    {/* Struck lines are gone from the round total
                                        already, so listing them at full price beside
                                        a smaller total invites the question the
                                        screen cannot answer. The printed bill drops
                                        them for the same reason; history and the
                                        void report are where they are kept. */}
                                    {order.items.filter((i) => !i.voidedAt).map((i) => (
                                        <li key={i.id} className="flex items-center justify-between gap-3 text-base text-slate-700">
                                            <span className="min-w-0 truncate">
                                                <span className="tabular-nums font-bold text-slate-400 me-2">{i.quantity}</span>
                                                {i.localName || i.name}
                                            </span>
                                            <span className="ms-auto tabular-nums shrink-0">{formatMoney(i.total)}</span>
                                            {/* The guest can't finish it: strike it here, at
                                                the bill, rather than walking back to the ticket. */}
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    setVoiding({
                                                        orderId: order.id,
                                                        itemIds: [i.id],
                                                        label: `${i.quantity} × ${i.localName || i.name}`,
                                                        value: i.total,
                                                    })
                                                }}
                                                aria-label={t.void_item}
                                                className="h-9 w-9 grid place-items-center rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 transition-colors duration-150"
                                            >
                                                <Ban className="w-4 h-4" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )
                    })}
                </div>

                {/* The room's floor, above the balance it is about.

                    Here rather than under the keypad: this column already holds
                    what the bill is worth and has the room for it, while the
                    middle column is where somebody is typing an amount - a
                    strip appearing under their hands moves the keypad mid-tap.

                    A strip rather than a modal: the shortfall is a fact about
                    the bill, not a question blocking the till, and a manager may
                    well decide the room is not owed it tonight. Nothing is
                    charged until somebody taps. */}
                {shortfall > 0 && (
                    <div className="shrink-0 bg-orange-300 text-slate-900">
                        <div className="px-3 pt-2.5 pb-2 flex items-start gap-2.5">
                            <AlertTriangle className="w-5 h-5 shrink-0 mt-px" aria-hidden />
                            <div className="min-w-0">
                                <p className="text-sm font-black uppercase tracking-wide leading-tight">
                                    {t.min_spend} {formatMoney(bill.table.minSpend ?? 0)}
                                </p>
                                {/* The figure that decides the tap, given its own
                                    line and the size of a number worth reading. */}
                                <p className="text-xl font-black tabular-nums leading-tight mt-0.5">
                                    {t.min_spend_short.replace("{amount}", formatMoney(shortfall))}
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={chargeMinSpend}
                            disabled={busy}
                            className="w-full h-12 bg-slate-900 text-white font-black text-base hover:bg-slate-800 transition-colors disabled:opacity-40 disabled:pointer-events-none tabular-nums"
                        >
                            {t.min_spend_add.replace("{amount}", formatMoney(shortfall))}
                        </button>
                    </div>
                )}

                <div className="border-t px-3 py-2.5 shrink-0">
                    {bill.promoDiscount > 0 && (
                        <div className="flex justify-between text-sm text-rose-600">
                            <span className="truncate">{bill.promoName ?? t.apply_promo}</span>
                            <span className="tabular-nums shrink-0">− {formatMoney(bill.promoDiscount)}</span>
                        </div>
                    )}
                    {bill.discount > 0 && (
                        <div className="flex justify-between text-sm text-rose-600">
                            <span>{t.apply_discount}</span>
                            <span className="tabular-nums">− {formatMoney(bill.discount)}</span>
                        </div>
                    )}
                    {paid > 0 && (
                        <div className="flex justify-between text-sm text-emerald-600">
                            <span>{t.amount_paid}</span>
                            <span className="tabular-nums">− {formatMoney(paid)}</span>
                        </div>
                    )}
                    {bill.customer && (
                        <div className="flex justify-between gap-2 text-sm text-slate-700">
                            <span>{t.customer}</span>
                            <span className="font-bold truncate min-w-0">{bill.customer.name}</span>
                        </div>
                    )}
                    <div className="flex items-baseline justify-between">
                        <span className="text-base font-black text-rose-600">{t.balance_due}</span>
                        <span className="text-2xl font-black text-rose-600 tabular-nums">{formatMoney(bill.balance)}</span>
                    </div>
                    {/* The same balance in the other currency (baht on a kip
                        till, kip on a baht till) at the bill's rate. */}
                    {(() => {
                        const other = otherCurrencyLine(bill.balance, bill.fxRateLAK)
                        return other ? (
                            <div className="flex justify-between text-sm text-slate-500 tabular-nums">
                                <span>{other.rate}</span>
                                <span className="font-bold">{other.amount}</span>
                            </div>
                        ) : null
                    })()}
                </div>
            </aside>

            {/* The whole balance. The 100/500/1000 notes that sat above it went
                (ISS-021): nobody used them. */}
            <div className="w-[84px] lg:w-[104px] till-side:w-16 till-mid:h-16 flex flex-col gap-px shrink-0 till-stack:w-full till-stack:h-12 till-stack:flex-row">
                {/* Fills the field with the balance rather than clearing to it:
                    the amount has to be readable before it is taken. */}
                <button
                    onClick={() => setEntry(String(bill.balance))}
                    // While a tender saves, bill.balance is still the figure from before it.
                    disabled={busy || bill.balance <= 0}
                    className={`flex-1 ${side} disabled:opacity-40 ${!untouched && tendering === bill.balance
                        ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                        : ""}`}
                >
                    {t.pay_full}
                </button>
                <button
                    onClick={() => { setSplit(null); setEntry(""); setChoosingSplit(true) }}
                    disabled={busy || bill.balance <= 0}
                    className={`flex-1 ${side} flex flex-col max-sm:flex-row items-center justify-center gap-1.5 px-2 leading-[1.4] disabled:opacity-40 ${split || choosingSplit
                        ? "bg-amber-100 text-amber-900 hover:bg-amber-200"
                        : ""}`}
                >
                    <Users className="w-5 h-5" />
                    {t.split_evenly}
                </button>
            </div>

            {/* Amount, pad, and the two bill actions under it. */}
            <main className="relative flex-1 min-w-0 flex flex-col gap-px till-stack:flex-none">
                {split && (() => {
                    const left = splitShares(bill.balance, Math.max(1, split.people - split.paid.length))
                    return (
                        <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 flex items-center gap-4 shrink-0 till-side:flex-wrap till-side:px-3 till-side:py-1 till-side:gap-2 till-stack:flex-wrap till-stack:px-3 till-stack:py-2 till-stack:gap-2">
                            <span className="font-extrabold text-slate-900 whitespace-nowrap">
                                {t.split_n_ways.replace("{n}", String(split.people))}
                            </span>
                            <div className="flex gap-2 flex-wrap flex-1 min-w-0 till-stack:basis-full till-stack:max-h-28 till-stack:overflow-y-auto">
                                {Array.from({ length: split.people }, (_, i) => {
                                    const done = i < split.paid.length
                                    const now = i === split.paid.length
                                    return (
                                        <div key={i} className={`min-w-[92px] px-2.5 py-1 rounded-lg border-[1.5px] grid leading-[1.5] ${done
                                            ? "border-emerald-300 bg-emerald-50"
                                            : now ? "border-amber-600 bg-amber-100" : "border-slate-300 bg-white"}`}>
                                            <span className={`text-xs font-bold ${done ? "text-emerald-700" : "text-slate-500"}`}>
                                                {t.split_person.replace("{n}", String(i + 1))}{done ? ` · ${t.split_paid}` : ""}
                                            </span>
                                            <span className={`text-base font-extrabold tabular-nums whitespace-nowrap ${done ? "text-emerald-800" : ""}`}>
                                                {formatMoney(done ? split.paid[i] : left[i - split.paid.length] ?? 0)}
                                            </span>
                                        </div>
                                    )
                                })}
                            </div>
                            <button
                                onClick={() => { setSplit(null); setEntry("") }}
                                className="px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-600 whitespace-nowrap"
                            >
                                {t.split_stop}
                            </button>
                        </div>
                    )
                })()}
                {choosingSplit && (
                    <div className="absolute inset-0 z-10 bg-white flex flex-col px-7 py-5 gap-4 till-side:fixed till-side:z-30 till-side:px-4 till-side:py-3 till-side:gap-2 till-stack:fixed till-stack:z-30 till-stack:px-4">
                        <h3 className="text-2xl font-bold leading-[1.5]">{t.split_how_many}</h3>
                        <p className="-mt-3 text-sm text-slate-500 leading-[1.7]">{t.split_how_many_sub.replace("{one}", formatMoney(1))}</p>
                        <div className="flex-1 grid grid-cols-3 till-side:grid-cols-5 gap-3 till-side:gap-2 min-h-0">
                            {/* 2 to 10: a bigger party than that is two bills. */}
                            {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
                                const s = splitShares(bill.balance, n)
                                return (
                                    <button
                                        key={n}
                                        onClick={() => { setChoosingSplit(false); setSplit({ people: n, paid: [] }) }}
                                        className="border-2 border-slate-200 rounded-2xl flex flex-col items-center justify-center hover:border-amber-600 hover:bg-amber-50 transition-colors"
                                    >
                                        <span className="text-4xl till-side:text-2xl font-black leading-tight tabular-nums">{n}</span>
                                        <span className="text-sm font-bold text-slate-600 tabular-nums leading-[1.7]">
                                            {t.split_each.replace("{amount}", formatMoney(s[0]))}
                                        </span>
                                        {s[0] !== s[n - 1] && (
                                            <span className="text-xs text-slate-500 tabular-nums leading-[1.7]">
                                                {t.split_last.replace("{amount}", formatMoney(s[n - 1]))}
                                            </span>
                                        )}
                                    </button>
                                )
                            })}
                        </div>
                        <div className="flex justify-end">
                            <button
                                onClick={() => setChoosingSplit(false)}
                                className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-600"
                            >
                                {t.cancel}
                            </button>
                        </div>
                    </div>
                )}
                {/* Two labelled rows, the SambaPOS shape: what the bill comes
                    to, and what is being taken right now. Reading down answers
                    "am I taking all of it?" without doing arithmetic. */}
                <div className="bg-white px-3 lg:px-6 py-4 till-side:py-1 till-stack:py-2 shrink-0">
                    {/* The bill above already says this on a phone. */}
                    <div className="flex items-baseline gap-6 till-stack:hidden">
                        {/* Once part of the bill is paid, the figure the next
                            tender is measured against is what is LEFT, not what
                            the bill came to - so the top row follows the money
                            instead of staying on the opening total while the
                            panel beside it says something different. */}
                        <span className="text-xl lg:text-3xl font-light text-slate-300 shrink-0 w-20 lg:w-32">
                            {paid > 0 ? t.balance_due : t.bill_total}
                        </span>
                        <span className="flex-1 text-right text-3xl lg:text-4xl whitespace-nowrap font-light text-slate-500 tabular-nums border-b border-slate-200 pb-1">
                            {formatMoney(paid > 0 ? bill.balance : bill.total)}
                        </span>
                    </div>
                    {paid > 0 && (
                        <p className="text-right text-xs text-slate-400 mt-1 tabular-nums">
                            {t.bill_total} {formatMoney(bill.total)} · {t.amount_paid} {formatMoney(paid)}
                        </p>
                    )}
                    <div className="flex items-baseline gap-6 mt-3 till-side:gap-3 till-side:mt-1 till-stack:gap-3 till-stack:mt-2">
                        <span className="text-xl lg:text-3xl font-light text-slate-300 shrink-0 w-20 lg:w-32">
                            {t.charged}
                        </span>
                        <span className={`flex-1 text-right text-4xl lg:text-5xl whitespace-nowrap font-black tabular-nums border-b-2 pb-1 leading-none ${untouched
                            ? "text-slate-300 border-slate-200"
                            : "text-slate-900 border-amber-400"
                            }`}>
                            {formatMoney(shown)}
                        </span>
                    </div>
                    <div className="flex items-baseline justify-end gap-3 mt-1.5 text-xs">
                        {/* The tenders are greyed out until this row says
                            something. Without a line saying why, a disabled
                            Cash button is just a till that appears broken. */}
                        {split ? (
                            <span className="me-auto font-bold text-amber-800">
                                {t.split_hint
                                    .replace("{n}", String(split.paid.length + 1))
                                    .replace("{m}", String(split.people))
                                    .replace("{amount}", formatMoney(shown))}
                            </span>
                        ) : untouched && (
                            <span className="me-auto font-bold text-amber-800">{t.enter_amount_received}</span>
                        )}
                    </div>
                </div>

                <div className="flex-1 grid grid-cols-3 grid-rows-4 gap-px min-h-0 till-stack:flex-none till-stack:grid-rows-[repeat(4,3rem)] till-mid:grid-rows-[repeat(4,3.5rem)]">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                        <button key={n} className={digit} onClick={() => setEntry((p) => p + n)}>{n}</button>
                    ))}
                    <button
                        className="text-xl font-black bg-rose-50 text-rose-600 hover:bg-rose-100 transition-colors"
                        onClick={() => setEntry("")}
                    >
                        CLR
                    </button>
                    <button className={digit} onClick={() => setEntry((p) => p + "0")}>0</button>
                    <button
                        className="text-xl font-black bg-slate-200 text-slate-700 hover:bg-slate-300 transition-colors"
                        onClick={() => setEntry((p) => p.slice(0, -1))}
                    >
                        DEL
                    </button>
                </div>

                <div className="h-16 grid grid-cols-3 gap-px shrink-0 till-side:h-12 till-side:[&_svg]:hidden till-side:[&>button]:text-xs till-side:[&>button]:leading-normal till-stack:h-12 till-stack:[&_svg]:hidden till-stack:[&>button]:text-sm till-stack:[&>button]:leading-normal">
                    <button
                        onClick={openPromo}
                        disabled={busy}
                        className={`${side} flex items-center justify-center gap-2 disabled:opacity-40 ${bill.promoId ? "text-rose-600 font-bold" : ""}`}
                    >
                        <Tag className="w-4 h-4" />
                        {t.apply_promo}
                    </button>
                    <button
                        onClick={() => { setDiscountInput(""); setDiscountOpen(true) }}
                        disabled={busy}
                        className={`${side} flex items-center justify-center gap-2 disabled:opacity-40`}
                    >
                        <Percent className="w-4 h-4" />
                        {t.apply_discount}
                    </button>
                    <button
                        onClick={() => printBill()}
                        disabled={busy}
                        className={`${side} flex items-center justify-center gap-2 disabled:opacity-40`}
                    >
                        <Printer className="w-4 h-4" />
                        {t.print_bill}
                    </button>
                </div>

            </main>

            {/* Three ways money arrives, then the two ways a bill closes
                without any. They were one undifferentiated column of five
                buttons, which said they were five of the same thing; a comp is
                not a tender and putting it a keypad's width from Cash is how it
                gets tapped by mistake. Same three methods, same colours, as the
                walk-in till's dialog - a staff member who learns one has
                learned the other. */}
            <aside className="w-[132px] lg:w-[180px] flex flex-col gap-px shrink-0 till-side:w-[200px] till-side:grid till-side:grid-cols-2 till-side:grid-rows-3 till-stack:w-full till-stack:grid till-stack:grid-cols-6 till-stack:sticky till-stack:bottom-0 till-stack:z-20 till-stack:bg-slate-300">
                <button
                    onClick={() => takePayment("CASH")}
                    disabled={busy || bill.balance <= 0 || untouched}
                    className="till-side:text-base till-side:gap-0.5 till-stack:col-span-2 till-stack:h-16 till-stack:text-base till-stack:gap-0.5 flex-[2] till-side:col-span-2 bg-emerald-600 text-white hover:bg-emerald-700 font-black text-lg flex flex-col items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                    <Banknote className="w-7 h-7" />
                    {t.pay_cash}
                </button>
                <button
                    onClick={() => takePayment("ONEPAY")}
                    disabled={busy || bill.balance <= 0 || untouched}
                    className="till-side:text-base till-side:gap-0.5 till-stack:col-span-2 till-stack:h-16 till-stack:text-base till-stack:gap-0.5 flex-[2] bg-slate-900 text-white hover:bg-slate-800 font-black text-lg flex flex-col items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                    <img src="/bcel-one.png" alt="" className="w-7 h-7 rounded object-contain" />
                    {t.pay_onepay}
                </button>
                <button
                    onClick={() => takePayment("TRANSFER")}
                    disabled={busy || bill.balance <= 0 || untouched}
                    className="till-side:text-base till-side:gap-0.5 till-stack:col-span-2 till-stack:h-16 till-stack:text-base till-stack:gap-0.5 flex-[2] bg-purple-600 text-white hover:bg-purple-700 font-black text-lg flex flex-col items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                    <QrCode className="w-7 h-7" />
                    {t.pay_transfer}
                </button>

                {/* Not tenders: no money arrives, the bill just stops being
                    owed. The change from coloured to white is the separation;
                    a bar or a gap between them read as a hole in the column. */}
                <button
                    onClick={() => { setApprovalError(null); setApproving("COMP") }}
                    disabled={busy || bill.balance <= 0}
                    className={`till-stack:col-span-3 till-stack:h-12 flex-1 ${side} flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none`}
                >
                    <Gift className="w-4 h-4" />
                    {t.owner_vip}
                </button>
                <button
                    onClick={() => {
                        setApprovalError(null)
                        // The bill already names its customer: the debt is
                        // theirs, so skip the picker and go to the manager.
                        if (bill.customer) {
                            setTabCustomerId(bill.customer.id)
                            setApproving("PAY_LATER")
                            return
                        }
                        fetch("/api/customers")
                            .then((r) => (r.ok ? r.json() : []))
                            .then((l) => setCustomers(Array.isArray(l) ? l : (l?.customers ?? [])))
                            .catch(() => setCustomers([]))
                        setApproving("PAY_LATER")
                    }}
                    disabled={busy || bill.balance <= 0}
                    className={`till-stack:col-span-3 till-stack:h-12 flex-1 ${side} flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none`}
                >
                    <Clock3 className="w-4 h-4" />
                    {t.pay_later}
                </button>
                {/* Leaving is the quietest action here, not the loudest. It was
                    solid rose, which everywhere else in the app means money
                    owed or a void. */}
                <button
                    onClick={() => router.push(`/pos?session=${bill.id}`)}
                    className="till-side:hidden till-stack:hidden h-20 bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold text-base flex items-center justify-center gap-2 transition-colors shrink-0"
                >
                    <ArrowLeft className="w-4 h-4" />
                    {t.back}
                </button>
            </aside>

            <Dialog open={!!pendingQr} onOpenChange={(o) => { if (!o) { setPendingQr(null); load() } }}>
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{t.scan_to_pay}</DialogTitle></DialogHeader>
                    {pendingQr && (
                        <div className="text-center space-y-3">
                            <div className="mx-auto w-fit rounded-xl border-2 bg-white p-3">
                                <QRCodeSVG value={pendingQr.qr} size={240} level="H" />
                            </div>
                            <p className="text-2xl font-black tabular-nums">{formatMoney(pendingQr.amount)}</p>
                            <p className="text-sm text-amber-800">{t.waiting_for_payment}</p>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* The shop's own QR. Unlike BCEL there is nothing to poll, so the
                staff member is the confirmation - which is why the amount is
                the loudest thing here: it is what they are agreeing arrived. */}
            <BillQrPicker
                open={pickingQr}
                onOpenChange={setPickingQr}
                onPick={(pick) => printBill(pick)}
                choices={qr.choices}
                defaultPick={qr.defaultPick}
                bankLabel={qr.bankLabel}
                busy={busy}
            />

            <VoidDialog target={voiding} onClose={() => setVoiding(null)} onVoided={() => { voidedHere.current = true; return load() }} />

            <Dialog open={transferAmount !== null} onOpenChange={(o) => { if (!o) closeTransfer() }}>
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{t.pay_transfer}</DialogTitle></DialogHeader>
                    <div className="text-center space-y-3">
                        {transferQrUrl ? (
                            <div className="mx-auto w-fit rounded-xl border-2 bg-white p-3">
                                <img src={transferQrUrl} alt={t.store_transfer_qr} className="w-60 h-60 object-contain" />
                            </div>
                        ) : (
                            <p className="rounded-xl border-2 border-dashed border-orange-300 bg-orange-50 px-4 py-8 text-sm font-bold text-slate-800">
                                {t.no_transfer_qr}
                            </p>
                        )}
                        <p className="text-3xl font-black tabular-nums">{formatMoney(transferAmount ?? 0)}</p>
                        {/* A Lao account takes kip: on a baht till say how much. */}
                        {shopCurrency() === "THB" && bill?.fxRateLAK ? (
                            <p className="text-lg font-bold tabular-nums text-slate-700">{formatLAK(thbToLak(transferAmount ?? 0, bill.fxRateLAK))}</p>
                        ) : null}
                        <p className="text-sm text-slate-500">{t.transfer_show_qr}</p>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <Button variant="outline" className="h-12" onClick={closeTransfer} disabled={busy}>
                                {t.cancel}
                            </Button>
                            <Button
                                className="h-12 bg-purple-600 hover:bg-purple-700 font-bold"
                                onClick={confirmTransfer}
                                disabled={busy}
                            >
                                <Check className="w-4 h-4 mr-2" />
                                {t.transfer_received}
                            </Button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Which deal is on. A list rather than a code box: staff are
                picking from what the owner set up, and a code to type is a code
                to mistype at 1am. A deal that is not running at all is not
                offered, so the only failure left is the minimum - which the
                row states rather than letting the tap quietly do nothing. */}
            <Dialog open={promoOpen} onOpenChange={setPromoOpen}>
                <DialogContent className="max-w-md">
                    <DialogHeader><DialogTitle>{t.choose_promo}</DialogTitle></DialogHeader>
                    <div className="space-y-2 max-h-[55vh] overflow-y-auto no-scrollbar">
                        {promos
                            .filter(pickable)
                            .map((p: any) => (
                                <button
                                    key={p.id}
                                    onClick={() => applyPromo(p.id)}
                                    disabled={busy}
                                    className={`w-full text-left rounded-xl border-2 p-3 transition-all disabled:opacity-40 ${
                                        bill.promoId === p.id ? "border-rose-500 bg-rose-50" : "border-slate-200 hover:border-slate-300"}`}
                                >
                                    <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-900">{p.name}</span>
                                        {bill.promoId === p.id && <Check className="w-4 h-4 text-rose-600 ms-auto" />}
                                    </div>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {p.discountType === "percentage" ? `${p.discountValue}%` : formatMoney(p.discountValue)}
                                        {p.category?.name ? ` · ${p.category.name}` : ""}
                                        {p.minItems ? ` · ${t.promo_min_items.replace("{n}", String(p.minItems))}` : ""}
                                    </p>
                                </button>
                            ))}
                        {promos.filter(pickable).length === 0 && (
                            <p className="py-8 text-center text-sm italic text-slate-400">{t.no_promos_running}</p>
                        )}
                    </div>
                    {bill.promoId && (
                        <Button
                            variant="outline"
                            onClick={() => applyPromo(null)}
                            disabled={busy}
                            className="h-11 w-full text-rose-600 border-rose-200 hover:bg-rose-50"
                        >
                            {t.remove_promo}
                        </Button>
                    )}
                </DialogContent>
            </Dialog>

            <Dialog open={discountOpen} onOpenChange={setDiscountOpen}>
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{t.apply_discount}</DialogTitle></DialogHeader>
                    <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2">
                            {(["PERCENT", "FIXED"] as const).map((k) => (
                                <button
                                    key={k}
                                    onClick={() => setDiscountKind(k)}
                                    className={`h-11 rounded-xl border-2 text-sm font-bold transition-all ${discountKind === k
                                        ? "bg-slate-900 border-slate-900 text-white"
                                        : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
                                >
                                    {k === "PERCENT" ? t.discount_percent : t.discount_fixed}
                                </button>
                            ))}
                        </div>
                        <Input
                            type="number"
                            autoFocus
                            value={discountInput}
                            onChange={(e) => setDiscountInput(e.target.value)}
                            className="h-12 text-lg tabular-nums border-2 rounded-xl"
                        />
                        {/* Off the bill after its promotion, which is what the
                            server takes it from. A discount bigger than that is a
                            typo, so the refusal takes the preview's place: "฿0"
                            beside "too big" reads as an offer. */}
                        {discountCheck.ok ? (
                            <p className="text-sm text-slate-500">
                                {formatMoney(discountBase)} →{" "}
                                <span className="font-bold text-slate-900">
                                    {formatMoney(Math.ceil(discountBase - discountAmount(discountBase, discountKind, Number(discountInput))))}
                                </span>
                            </p>
                        ) : (
                            <p role="alert" className="text-sm font-bold text-slate-900 rounded-lg border-2 border-orange-300 bg-orange-50 px-3 py-2">
                                {discountCheck.reason === "DISCOUNT_OVER_100_PERCENT"
                                    ? t.discount_over_100
                                    : t.discount_exceeds_total.replace("{n}", formatMoney(discountBase))}
                            </p>
                        )}
                        <Button
                            className="w-full h-12 rounded-xl bg-amber-600 hover:bg-amber-700 text-amber-950"
                            disabled={!(Number(discountInput) > 0) || !discountCheck.ok}
                            onClick={() => { setApprovalError(null); setApproving("DISCOUNT") }}
                        >
                            {t.approval_required}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            <Dialog
                open={approving === "PAY_LATER" && !tabCustomerId}
                onOpenChange={(o) => { if (!o) setApproving(null) }}
            >
                <DialogContent className="max-w-sm">
                    <DialogHeader><DialogTitle>{t.select_customer_tab}</DialogTitle></DialogHeader>
                    <div className="space-y-2 max-h-80 overflow-y-auto">
                        {customers.length === 0
                            ? <p className="text-sm text-slate-500 py-6 text-center">{t.no_customers_found}</p>
                            : customers.map((c) => (
                                <button
                                    key={c.id}
                                    onClick={() => setTabCustomerId(c.id)}
                                    className="w-full h-12 px-3 rounded-xl border-2 border-slate-200 text-left text-sm font-bold text-slate-700 hover:bg-slate-50"
                                >
                                    {c.name}
                                </button>
                            ))}
                    </div>
                </DialogContent>
            </Dialog>

            <ManagerApproval
                open={approving !== null && (approving !== "PAY_LATER" || !!tabCustomerId)}
                title={t.approval_required}
                description={
                    approving === "COMP" ? t.comp_confirm
                        : approving === "PAY_LATER" ? `${t.pay_later} · ${formatMoney(bill.balance)}${bill.customer ? ` · ${bill.customer.name}` : ""}`
                            : `${t.apply_discount} · ${discountInput}${discountKind === "PERCENT" ? "%" : ` ${currencySymbol()}`}`
                }
                busy={busy}
                error={approvalError}
                onCancel={() => { setApproving(null); setApprovalError(null); setTabCustomerId("") }}
                onApprove={runApproved}
            />

            {/* Over the till, not in a second window. Closing it is what returns
                to the floor plan on a settled bill, so the slip is never pulled
                out from under whoever is reading it. */}
            <ReceiptDialog
                src={receiptSrc}
                onClose={() => {
                    setReceiptSrc(null)
                    if (returnAfterReceipt) router.push("/tables")
                }}
            />
        </div>
    )
}

export default function SettlePage() {
    // useSearchParams needs a Suspense boundary or `next build` refuses the page.
    return (
        <Suspense fallback={null}>
            <SettleScreen />
        </Suspense>
    )
}
