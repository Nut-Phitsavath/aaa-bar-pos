"use client"

import { useState, useEffect, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "@/hooks/use-translation"
import { Button } from "@/components/ui/button"
import { Printer, Plus, Minus, Trash2, Ban, Repeat, ArrowRightLeft, StickyNote, ShoppingBag, Wine } from "lucide-react"
import { KeepBottleDialog } from "@/components/pos/keep-bottle-dialog"
import { formatMoney } from "@/lib/currency"
import { canPrintBill } from "@/lib/table-ops"
import { VoidDialog, type VoidTarget } from "@/components/pos/void-dialog"
import { ExchangeDialog } from "@/components/pos/exchange-dialog"
import { SwapSummary } from "@/components/pos/swap-summary"
import { TableOpsDialog } from "@/components/pos/table-ops-dialog"
import { NumberPad } from "@/components/number-pad"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"

export type TicketOrder = {
    id: string
    status: string
    total: number
    createdAt: string
    tableOrderNumber: number | null
    /** Set when the round came over from another table with Send. */
    sentFromTable?: string | null
    waiter: { id: string; name: string } | null
    user: { id: string; name: string } | null
    items: {
        id: string; name: string; localName: string | null; quantity: number; total: number
        /** Carried so the till can spot the same drink sent twice in minutes. */
        menuId?: string | null
        note?: string | null
        swappable?: boolean
        /** A set with a whole bottle in it, so the rest can be kept (D5). */
        keepable?: boolean
        keptBottle?: { tag: string; customer: { name: string } } | null
        swaps?: { lines: { direction: string; name: string; quantity: number }[] }[]
        voidedAt?: string | null; voidReason?: string | null; voidNote?: string | null
        voidedBy?: { name: string } | null
    }[]
}

export type TicketBill = {
    id: string
    status: string
    openedAt: string
    table: { name: string; area: string }
    orders: TicketOrder[]
    gross: number
    discount: number
    total: number
    balance: number
    customer?: { id: string; name: string; phone: string | null } | null
    /** What this guest owes on other nights, so the banner can warn now. */
    customerOwes?: number
}

export type PendingLine = {
    id: string
    name: string
    localName?: string
    price: number
    quantity: number
    /** Both carried here so the ticket can show what the bar was told, and so
     *  tapping the line can edit it. A table order is the common case; the
     *  walk-in cart is not the only place these exist. */
    isTakeaway?: boolean
    note?: string
}

/**
 * The table ticket: everything about this table on one screen.
 *
 * Modelled on the SambaPOS ticket view, which keeps the running ticket, the
 * menu and the settle action together rather than making staff navigate
 * between an order screen and a bill screen. Submitted rounds sit under their
 * own order numbers; lines not yet sent show below them as NEW.
 *
 * SambaPOS persists its New lines to the ticket so another terminal can see
 * them. Here they stay in the client cart: one POS staffer keys at one till,
 * so a half-typed round is nobody else's business.
 */
export function TicketPanel({
    bill,
    cart,
    onQtyChange,
    onRemove,
    onEditLine,
    flush,
    onPrint,
    onVoided,
    busy,
}: {
    bill: TicketBill
    cart: PendingLine[]
    onQtyChange: (lineId: string, delta: number) => void
    onRemove: (lineId: string) => void
    /** Open the note / takeaway editor on an unsent line. Omitted, the line is
     *  not tappable and nothing about it suggests it would be. */
    onEditLine?: (lineId: string) => void
    /** Send the NEW lines; true when they went (or there were none). Print,
     *  Settle and Table run it first, so there is no Send button. */
    flush: () => Promise<boolean>
    onPrint: () => void
    /** Reload the bill after a void: the round is worth less than it was. */
    onVoided: () => void
    busy?: boolean
}) {
    const { t } = useTranslation()
    const router = useRouter()
    const [now, setNow] = useState(() => new Date())
    const [voiding, setVoiding] = useState<VoidTarget | null>(null)
    const [exchanging, setExchanging] = useState<string | null>(null)
    const [keeping, setKeeping] = useState<{ id: string; name: string } | null>(null)
    const [opsOpen, setOpsOpen] = useState(false)
    const [qtyLine, setQtyLine] = useState<{ id: string; quantity: number; name: string } | null>(null)
    const [qtyDraft, setQtyDraft] = useState("")

    useEffect(() => {
        const tick = setInterval(() => setNow(new Date()), 30000)
        return () => clearInterval(tick)
    }, [])

    const rounds = [...bill.orders]
        .filter((o) => o.status !== "HOLD")
        .sort((a, b) => (a.tableOrderNumber ?? 0) - (b.tableOrderNumber ?? 0))

    const pendingTotal = cart.reduce((sum, l) => sum + l.price * l.quantity, 0)
    const hasPending = cart.length > 0
    // NEW lines go out as the first step of Print, so they never block it.
    const printable = hasPending ? { ok: true as const } : canPrintBill({ rounds, unsentLines: 0 })
    const thenDo = (next: () => void) => async () => { if (await flush()) next() }

    const itemCount = [...cart, ...rounds.flatMap((o) => o.status === "CANCELLED" ? [] : o.items.filter((i) => !i.voidedAt))]
        .reduce((sum, l) => sum + l.quantity, 0)

    return (
        <BillShell
            count={itemCount}
            total={bill.balance + pendingTotal}
            onSend={hasPending ? () => void flush() : undefined}
            busy={busy}
        >
            <div className="flex-1 min-h-0 overflow-y-auto">
                {rounds.length === 0 && !hasPending && (
                    <p className="text-center text-sm text-slate-400 py-10">{t.no_orders_yet}</p>
                )}

                {rounds.map((order) => {
                    const voided = order.status === "CANCELLED"
                    return (
                        <section key={order.id} className={voided ? "opacity-50" : ""}>
                            <div className="flex items-baseline justify-between gap-2 px-4 py-1.5 bg-slate-100 text-sm text-slate-600">
                                <span className="font-bold truncate">
                                    {t.round_no} #{order.tableOrderNumber ?? "-"}
                                    {order.sentFromTable && <> · {t.from_label} {order.sentFromTable}</>}
                                    {" "}· {order.user?.name || "—"} · {order.waiter?.name || "—"}
                                </span>
                                <span className="flex items-center gap-2 shrink-0">
                                    <span className="tabular-nums text-xs">
                                        {new Date(order.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                                    </span>
                                    {/* The duplicate-order case req #5 names: two staff
                                        key the same table, one whole round has to go. */}
                                    {!voided && (
                                        <button
                                            onClick={() => setVoiding({
                                                orderId: order.id,
                                                label: `${t.round_no} #${order.tableOrderNumber ?? "-"}`,
                                                value: order.total,
                                            })}
                                            aria-label={t.void_round}
                                            className="h-7 px-2 rounded-md text-rose-600 hover:bg-rose-100 transition-colors duration-150"
                                        >
                                            <Ban className="w-4 h-4" />
                                        </button>
                                    )}
                                </span>
                            </div>
                            {order.items.map((item) => {
                                const lineVoid = Boolean(item.voidedAt)
                                const struck = voided || lineVoid
                                return (
                                    <div key={item.id} className="flex items-start gap-3 px-4 py-2.5 border-b border-slate-100 max-sm:flex-wrap max-sm:justify-end max-sm:gap-y-0">
                                        <span className="w-8 text-lg font-black text-slate-500 tabular-nums shrink-0 leading-tight">
                                            {item.quantity}
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <p className={`text-base leading-snug ${struck ? "text-slate-400 line-through" : "text-slate-900"}`}>
                                                {item.localName || item.name}
                                            </p>
                                            {/* The note is the whole point of the
                                                ticket for the bar: louder than the
                                                status line, not a footnote to it. */}
                                            {item.note && (
                                                <p className={`text-sm font-bold mt-0.5 ${struck ? "text-slate-400 line-through" : "text-amber-800"}`}>
                                                    {item.note}
                                                </p>
                                            )}
                                            {/* What this package actually delivered
                                                after an exchange (req #9). On the
                                                ticket because the bar pours from
                                                this, not from the package's name. */}
                                            <SwapSummary swaps={item.swaps} struck={struck} />
                                            {item.keptBottle && (
                                                <p className="inline-flex items-center gap-1 mt-1 rounded-md bg-amber-100 px-2 text-xs font-bold text-amber-900 leading-[1.7]">
                                                    <Wine className="w-3.5 h-3.5" aria-hidden />
                                                    {t.kept_badge.replace("{tag}", item.keptBottle.tag).replace("{name}", item.keptBottle.customer.name)}
                                                </p>
                                            )}
                                            <p className={`text-[11px] font-bold tracking-wide mt-0.5 ${struck ? "text-rose-500" : "text-emerald-600"}`}>
                                                {struck ? t.state_void : t.state_submitted}
                                            </p>
                                            {/* Who struck it and why, on the ticket itself.
                                                The manager asking "what happened on table 4"
                                                should not have to open a report to find out. */}
                                            {lineVoid && (
                                                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                                    {item.voidReason ? (t[`void_${item.voidReason.toLowerCase()}` as keyof typeof t] as string ?? item.voidReason) : ""}
                                                    {item.voidedBy?.name ? ` · ${item.voidedBy.name}` : ""}
                                                    {item.voidNote ? ` · ${item.voidNote}` : ""}
                                                </p>
                                            )}
                                        </div>
                                        <span className={`text-base font-semibold tabular-nums shrink-0 ${struck ? "line-through text-slate-400" : "text-slate-800"}`}>
                                            {formatMoney(item.total)}
                                        </span>
                                        {!struck && <span className="basis-full sm:hidden" />}
                                        {/* The customer wants different drinks in
                                            the set they already bought (req #8). */}
                                        {!struck && item.swappable && (
                                            <button
                                                onClick={() => setExchanging(item.id)}
                                                aria-label={t.exchange_items}
                                                className="h-8 w-8 grid place-items-center rounded-md text-slate-300 hover:text-amber-800 hover:bg-amber-50 shrink-0 transition-colors duration-150"
                                            >
                                                <Repeat className="w-4 h-4" />
                                            </button>
                                        )}
                                        {/* They did not finish the bottle (D5). */}
                                        {!struck && item.keepable && !item.keptBottle && (
                                            <button
                                                onClick={() => setKeeping({ id: item.id, name: item.localName || item.name })}
                                                aria-label={t.keep_bottle}
                                                className="h-8 w-8 grid place-items-center rounded-md text-slate-300 hover:text-amber-800 hover:bg-amber-50 shrink-0 transition-colors duration-150"
                                            >
                                                <Wine className="w-4 h-4" />
                                            </button>
                                        )}
                                        {/* One of the five beers came back. */}
                                        {!struck && (
                                            <button
                                                onClick={() => setVoiding({
                                                    orderId: order.id,
                                                    itemIds: [item.id],
                                                    label: `${item.quantity} × ${item.localName || item.name}`,
                                                    value: item.total,
                                                })}
                                                aria-label={t.void_item}
                                                className="h-8 w-8 grid place-items-center rounded-md text-slate-300 hover:text-rose-600 hover:bg-rose-50 shrink-0 transition-colors duration-150"
                                            >
                                                <Ban className="w-4 h-4" />
                                            </button>
                                        )}
                                    </div>
                                )
                            })}
                        </section>
                    )
                })}

                {/* Not sent yet. Editable, and the only lines Send acts on. */}
                {hasPending && (
                    <section>
                        <div className="px-4 py-1.5 bg-amber-100 text-sm font-bold text-amber-900">
                            {t.state_new}
                        </div>
                        {cart.map((line) => (
                            <div key={line.id} className="group/pending flex items-center gap-3 px-4 py-2.5 border-b border-amber-100 bg-amber-50/40 max-sm:flex-wrap max-sm:gap-y-1">
                                {/* Tapping the name opens the note and takeaway
                                    for this line. Adding a drink no longer asks
                                    those questions up front, so this is where
                                    they live - and it is where a bartender
                                    already looks when a customer says "no ice"
                                    after the round is on the ticket. The qty and
                                    remove controls keep their own hit areas, so
                                    a mis-tap edits a note, never a total. */}
                                <button
                                    type="button"
                                    onClick={() => onEditLine?.(line.id)}
                                    disabled={!onEditLine}
                                    aria-label={`${t.edit} ${line.localName || line.name}`}
                                    className="flex-1 max-sm:basis-full min-w-0 text-left rounded-lg px-2 py-1 -mx-2 transition-colors duration-150
                                               enabled:hover:bg-white focus-visible:outline-none focus-visible:ring-2
                                               focus-visible:ring-amber-500 disabled:cursor-default"
                                >
                                    <p className="text-base text-slate-900 leading-snug truncate">
                                        {line.localName || line.name}
                                    </p>
                                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                                        <span className="text-[11px] font-bold tracking-wide text-amber-800">{t.state_new}</span>
                                        {line.isTakeaway && (
                                            <span className="flex items-center gap-1 text-[11px] font-bold text-blue-700">
                                                <ShoppingBag className="w-3.5 h-3.5 shrink-0" /> {t.takeaway}
                                            </span>
                                        )}
                                        {line.note && (
                                            <span className="flex items-center gap-1 text-[11px] font-bold text-amber-900 min-w-0">
                                                <StickyNote className="w-3.5 h-3.5 shrink-0" />
                                                <span className="truncate">{line.note}</span>
                                            </span>
                                        )}
                                        {/* Nothing set yet, so say the capability is
                                            there. Always visible on the till's touch
                                            screen; on a mouse only on hover, where it
                                            would otherwise repeat down every row. */}
                                        {onEditLine && !line.note && !line.isTakeaway && (
                                            <span className="flex items-center gap-1 text-[11px] text-slate-400 transition-opacity duration-150
                                                             pointer-fine:opacity-0 pointer-fine:group-hover/pending:opacity-100">
                                                <StickyNote className="w-3.5 h-3.5 shrink-0" /> {t.prep_note}
                                            </span>
                                        )}
                                    </div>
                                </button>
                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        onClick={() => onQtyChange(line.id, -1)}
                                        aria-label="-"
                                        className="h-10 w-10 grid place-items-center rounded-lg border-2 border-slate-300 text-slate-600 hover:bg-white"
                                    >
                                        <Minus className="w-4 h-4" />
                                    </button>
                                    {/* Tap the number to type it: 15 beers is not 15 taps. */}
                                    <button
                                        onClick={() => { setQtyLine({ id: line.id, quantity: line.quantity, name: line.localName || line.name }); setQtyDraft("") }}
                                        aria-label={t.enter_quantity}
                                        className="h-10 min-w-10 px-1 rounded-lg text-center text-lg font-black tabular-nums underline decoration-dotted decoration-slate-400 underline-offset-4 hover:bg-white"
                                    >
                                        {line.quantity}
                                    </button>
                                    <button
                                        onClick={() => onQtyChange(line.id, 1)}
                                        aria-label="+"
                                        className="h-10 w-10 grid place-items-center rounded-lg border-2 border-slate-300 text-slate-600 hover:bg-white"
                                    >
                                        <Plus className="w-4 h-4" />
                                    </button>
                                    <button
                                        onClick={() => onRemove(line.id)}
                                        aria-label={t.remove}
                                        className="h-10 w-10 grid place-items-center rounded-lg text-rose-500 hover:bg-rose-50"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                                <span className="w-20 max-sm:ms-auto text-right text-base font-semibold tabular-nums text-slate-800 shrink-0">
                                    {formatMoney(line.price * line.quantity)}
                                </span>
                            </div>
                        ))}
                    </section>
                )}
            </div>

            <footer className="border-t border-slate-200 p-3 space-y-2 till-side:min-h-0 till-side:overflow-y-auto till-side:border-t-0 till-side:border-l">
                {bill.discount > 0 && (
                    <div className="flex justify-between text-xs text-rose-600">
                        <span>{t.apply_discount}</span>
                        <span className="tabular-nums">− {formatMoney(bill.discount)}</span>
                    </div>
                )}
                {hasPending && (
                    <div className="flex justify-between text-sm text-amber-800">
                        <span>{t.state_new}</span>
                        <span className="tabular-nums">+ {formatMoney(pendingTotal)}</span>
                    </div>
                )}
                <div className="flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-slate-700">{t.balance_due}</span>
                    <span className="text-2xl font-bold text-slate-900 tabular-nums">
                        {formatMoney(bill.balance + pendingTotal)}
                    </span>
                </div>
                {!printable.ok && (
                    <p className="text-xs text-slate-600">
                        {t.print_bill_nothing_sent}
                    </p>
                )}

                <div className="grid grid-cols-3 max-sm:grid-cols-2 till-side:grid-cols-2 gap-2 pt-1">
                    {/* Move, merge and split (req #2). One door for the three,
                        because they are the same thought - "this bill is not
                        shaped like the room any more" - and the footer already
                        carries print and settle. */}
                    <Button
                        variant="outline"
                        className="h-12 border-slate-300"
                        disabled={busy || (rounds.length === 0 && !hasPending)}
                        onClick={thenDo(() => setOpsOpen(true))}
                    >
                        <ArrowRightLeft className="w-4 h-4 mr-2" />
                        {t.table_operations}
                    </Button>
                    <Button
                        variant="outline"
                        className="h-12 border-slate-300"
                        disabled={busy || !printable.ok}
                        onClick={thenDo(onPrint)}
                    >
                        <Printer className="w-4 h-4 mr-2" />
                        {t.print_bill}
                    </Button>
                    <Button
                        className="h-12 max-sm:col-span-2 till-side:col-span-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                        disabled={busy || bill.balance + pendingTotal <= 0}
                        onClick={thenDo(() => router.push(`/pos/settle?session=${bill.id}`))}
                    >
                        {t.settle_bill}
                    </Button>
                </div>
            </footer>

            <ExchangeDialog
                itemId={exchanging}
                onClose={() => setExchanging(null)}
                onDone={onVoided}
            />

            <KeepBottleDialog
                line={keeping}
                defaultCustomerId={bill.customer?.id ?? null}
                onClose={() => setKeeping(null)}
                onDone={onVoided}
            />

            <TableOpsDialog
                sessionId={bill.id}
                tableName={bill.table.name}
                lines={rounds.flatMap((o) =>
                    o.status === "CANCELLED" ? [] : o.items
                        .filter((i) => !i.voidedAt)
                        .map((i) => ({
                            id: i.id, name: i.name, localName: i.localName,
                            quantity: i.quantity, total: i.total,
                        })))}
                open={opsOpen}
                onClose={() => setOpsOpen(false)}
                onDone={onVoided}
            />

            <VoidDialog
                target={voiding}
                onClose={() => setVoiding(null)}
                onVoided={onVoided}
            />

            <Dialog open={!!qtyLine} onOpenChange={(open) => { if (!open) setQtyLine(null) }}>
                <DialogContent className="sm:max-w-xs">
                    <DialogHeader>
                        <DialogTitle className="truncate leading-[1.7]">{qtyLine?.name}</DialogTitle>
                    </DialogHeader>
                    {/* Empty draft shows the current count greyed, so it reads as "unchanged". */}
                    <div className={`h-14 grid place-items-center rounded-lg border-2 border-slate-300 text-3xl font-black tabular-nums ${qtyDraft ? "text-slate-900" : "text-slate-400"}`}>
                        {qtyDraft || qtyLine?.quantity}
                    </div>
                    <NumberPad value={qtyDraft} onChange={(v) => setQtyDraft(v.replace(/^0+/, ""))} maxLength={3} label={t.enter_quantity} />
                    <div className="grid grid-cols-2 gap-2 pt-1">
                        <Button variant="outline" className="h-12" onClick={() => setQtyLine(null)}>
                            {t.cancel}
                        </Button>
                        <Button
                            className="h-12 bg-amber-600 hover:bg-amber-700 text-amber-950"
                            disabled={!qtyDraft}
                            onClick={() => {
                                if (qtyLine) onQtyChange(qtyLine.id, Number(qtyDraft) - qtyLine.quantity)
                                setQtyLine(null)
                            }}
                        >
                            {t.confirm}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </BillShell>
    )
}

/** Narrower or shorter than a desktop till. Keep in step with the till-* variants in globals.css. */
const SHELLS = {
    phone: "(max-width: 639px)",
    side: "(min-width: 640px) and (max-width: 1023px) and (max-height: 500px) and (orientation: landscape)",
    mid: "(min-width: 640px) and (max-width: 819px)",
}
type Shell = keyof typeof SHELLS | "column"
/** The first match wins, so a short landscape screen is "side" before it is "mid". */
const readShell = (): Shell =>
    (Object.keys(SHELLS) as (keyof typeof SHELLS)[]).find((k) => window.matchMedia(SHELLS[k]).matches) ?? "column"
const watchShell = (onChange: () => void) => {
    const queries = Object.values(SHELLS).map((q) => window.matchMedia(q))
    queries.forEach((q) => q.addEventListener("change", onChange))
    return () => queries.forEach((q) => q.removeEventListener("change", onChange))
}

/** The bill: a column beside the menu. Smaller screens get a button that opens it
    as a sheet: from the bottom on a phone, from the right on a small tablet, and
    over the whole screen in two columns on a phone held sideways. */
function BillShell({ count, total, onSend, busy, children }: {
    count: number
    total: number
    /** Set while there are unsent lines. */
    onSend?: () => void
    busy?: boolean
    children: React.ReactNode
}) {
    const { t } = useTranslation()
    const shell = useSyncExternalStore(watchShell, readShell, () => "column" as Shell)

    if (shell === "column") {
        return (
            <div className="w-[440px] xl:w-[520px] flex flex-col bg-white border-l border-slate-200 shrink-0">
                {children}
            </div>
        )
    }

    return (
        <Sheet>
            <div className="flex gap-2 shrink-0 border-t border-slate-200 bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] till-side:w-40 till-side:flex-col till-side:border-t-0">
                <SheetTrigger asChild>
                    <button className="flex-1 min-w-0 min-h-14 flex items-center justify-between gap-2 rounded-lg bg-slate-900 text-white px-3 py-1 till-side:flex-col till-side:justify-center">
                        <span className="text-left till-side:text-center leading-normal">
                            <span className="block text-xs text-slate-300">{t.view_bill}</span>
                            <span className="block font-bold tabular-nums">{count} {t.items}</span>
                        </span>
                        <span className="text-xl font-bold tabular-nums">{formatMoney(total)}</span>
                    </button>
                </SheetTrigger>
                {onSend && (
                    <Button
                        className="h-auto min-w-20 till-side:h-16 text-base font-bold bg-amber-600 hover:bg-amber-700 text-amber-950"
                        disabled={busy}
                        onClick={onSend}
                    >
                        {t.send_order}
                    </Button>
                )}
            </div>
            <SheetContent
                side={shell === "phone" ? "bottom" : "right"}
                data-side={shell === "phone" ? "bottom" : "right"}
                aria-describedby={undefined}
                // Only its own backdrop closes it: the note editor opens above it from
                // outside this tree, and a tap there must not take the bill away.
                onInteractOutside={(e) => {
                    if (!(e.target as Element).closest('[data-slot="sheet-overlay"]')) e.preventDefault()
                }}
                className={`${SHEET[shell]} gap-0 overflow-hidden [&>button]:top-1.5 [&>button]:right-2 [&>button]:grid [&>button]:place-items-center`}
            >
                <SheetHeader className="h-14 shrink-0 justify-center border-b border-slate-200 py-0 till-side:col-span-2">
                    <SheetTitle className="leading-[1.7]">{t.bill}</SheetTitle>
                </SheetHeader>
                {children}
            </SheetContent>
        </Sheet>
    )
}

const SHEET = {
    phone: "h-[92dvh] rounded-t-2xl",
    mid: "w-[26rem] sm:max-w-none",
    side: "w-full sm:max-w-none grid grid-cols-[minmax(0,1fr)_18rem] grid-rows-[3.5rem_minmax(0,1fr)]",
}
