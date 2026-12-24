"use client"

import { useEffect, useMemo, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import { sendOnce } from "@/lib/once"
import { Button } from "@/components/ui/button"
import { FormattedNumberInput } from "@/components/ui/formatted-number-input"
import { ArrowRightLeft } from "lucide-react"
import { useTranslation } from "@/hooks/use-translation"
import { notify } from "@/components/ui/sonner"
import { formatStockOf, fromBase, toBase, type UnitBearing } from "@/lib/units"
import { suggestMove, type MoveDirection } from "@/lib/stock-mode"

type Item = UnitBearing & { id: string; name: string; mainStock: number; subStock: number; maxStockSub: number }

interface MoveDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    /** Every item, for the suggested list. */
    items: Item[]
    /** One item from its row: a move either way. Null: the suggested list, Big to Small. */
    focus: Item | null
    onDone: () => void
}

/**
 * The day's hand-over from the Big warehouse to the Small one. The list starts
 * from each item's Small target (target - Small, capped at what Big holds) and
 * every amount can be changed before moving.
 */
export function MoveDialog({ open, onOpenChange, items, focus, onDone }: MoveDialogProps) {
    const { t } = useTranslation()
    const [direction, setDirection] = useState<MoveDirection>("TO_SMALL")
    const [qty, setQty] = useState<Record<string, string>>({})
    const [isLoading, setIsLoading] = useState(false)

    const rows = useMemo(
        () => focus ? [focus] : items.filter((i) => suggestMove(i.maxStockSub, i.subStock, i.mainStock) > 0),
        [focus, items],
    )

    // Fresh suggestions each time it opens, in the unit staff count in.
    useEffect(() => {
        if (!open) return
        setDirection("TO_SMALL")
        setQty(Object.fromEntries(rows.map((i) => {
            return [i.id, focus ? "" : shown(i)]
        })))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])

    // An untouched suggestion goes as the exact base amount: 300 ml shows as 0.429
    // bottle, and 0.429 bottle back is 300.3 ml, more than Big holds.
    const shown = (i: Item) => String(Math.round(fromBase(suggestMove(i.maxStockSub, i.subStock, i.mainStock), i.purchaseMultiplier) * 1000) / 1000)
    const base = (i: Item) => !focus && qty[i.id] === shown(i)
        ? suggestMove(i.maxStockSub, i.subStock, i.mainStock)
        : toBase(parseFloat(qty[i.id] ?? "") || 0, i.purchaseMultiplier)
    const tooMuch = (i: Item) => direction === "TO_SMALL" ? base(i) > i.mainStock : base(i) > i.subStock
    const toSend = rows.filter((i) => base(i) > 0)

    const handleSubmit = async () => {
        setIsLoading(true)
        let moved = 0
        try {
            for (const i of toSend) {
                const res = await sendOnce('/api/inventory/move', { ingredientId: i.id, quantity: base(i), direction })
                if (res.ok) {
                    if ((await res.json()).replayed) notify.warn(t.once_replayed, { description: i.name })
                    moved++
                    continue
                }
                const body = await res.json().catch(() => ({}))
                notify.error(
                    body.error === 'NOT_ENOUGH_BIG' ? t.not_enough_big
                        : body.error === 'NOT_ENOUGH_SMALL' ? t.not_enough_small : t.adjust_failed,
                    { description: i.name },
                )
            }
        } catch {
            notify.error(t.adjust_failed, { description: t.please_try_again })
        } finally {
            setIsLoading(false)
            if (moved) {
                notify.success(t.moved_items.replace("{n}", String(moved)))
                onDone()
                if (moved === toSend.length) onOpenChange(false)
            }
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 leading-[1.7]">
                        <ArrowRightLeft className="w-5 h-5 text-slate-700" />
                        {focus ? `${t.move}: ${focus.name}` : t.refill_small}
                    </DialogTitle>
                </DialogHeader>

                {focus && (
                    <div className="grid grid-cols-2 gap-2" role="group">
                        {(["TO_SMALL", "TO_BIG"] as const).map((d) => (
                            <button
                                key={d}
                                type="button"
                                aria-pressed={direction === d}
                                onClick={() => setDirection(d)}
                                className={`min-h-11 rounded-lg border text-sm font-medium leading-[1.7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                                    direction === d ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                }`}
                            >
                                {d === "TO_SMALL" ? t.move_to_small : t.move_back_to_big}
                            </button>
                        ))}
                    </div>
                )}

                {rows.length === 0 ? (
                    <p className="py-8 text-center text-muted-foreground leading-[1.7]">{t.nothing_to_move}</p>
                ) : (
                    <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 -mx-1 px-1">
                        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_5.5rem_8rem] gap-3 pb-2 text-xs font-medium text-muted-foreground">
                            <span>{t.item}</span>
                            <span className="text-right">{t.big_short}</span>
                            <span className="text-right">{t.small_short}</span>
                            <span className="text-right">{t.small_target}</span>
                            <span className="text-right">{t.quantity}</span>
                        </div>
                        {rows.map((i) => (
                            <div key={i.id} className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_5.5rem_8rem] gap-3 py-2 items-center">
                                <span className="min-w-0 font-medium leading-[1.7]">{i.name}</span>
                                <span className="text-right tabular-nums text-sm">{formatStockOf(i.mainStock, i)}</span>
                                <span className={`text-right tabular-nums text-sm ${i.subStock < 0 ? "text-rose-600" : ""}`}>{formatStockOf(i.subStock, i)}</span>
                                <span className="text-right tabular-nums text-sm text-muted-foreground">{formatStockOf(i.maxStockSub, i)}</span>
                                <div>
                                    <FormattedNumberInput
                                        allowDecimals
                                        aria-label={`${t.quantity} ${i.name}`}
                                        className={`tabular-nums text-right ${tooMuch(i) ? "border-orange-400" : ""}`}
                                        value={qty[i.id] ?? ""}
                                        onChange={(v: string) => setQty((q) => ({ ...q, [i.id]: v }))}
                                    />
                                    <span className="block text-right text-[11px] text-muted-foreground mt-0.5">{i.purchaseUnit}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>{t.cancel}</Button>
                    <Button onClick={handleSubmit} disabled={isLoading || toSend.length === 0 || toSend.some(tooMuch)}>
                        {isLoading ? t.moving : focus ? t.move : `${t.refill_small} (${toSend.length})`}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
