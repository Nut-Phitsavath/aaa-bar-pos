"use client"

import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { FormattedNumberInput } from "@/components/ui/formatted-number-input"
import { MinusCircle } from "lucide-react"
import { useTranslation } from "@/hooks/use-translation"
import { notify } from "@/components/ui/sonner"
import { formatStockOf, toBase, type UnitBearing } from "@/lib/units"
import { ReasonChips } from "@/components/inventory/reason-chips"
import type { StockReason } from "@/lib/stock-mode"

/** Reasons stock leaves the Big warehouse outside a move; a count has its own. */
const DEDUCT_REASONS: StockReason[] = ['PERSONAL_USE', 'BROKEN', 'ACCIDENT', 'OTHER']

interface DeductDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    ingredient: (UnitBearing & { id: string; name: string; mainStock: number }) | null
    onSuccess: () => void
}

export function DeductDialog({ open, onOpenChange, ingredient, onSuccess }: DeductDialogProps) {
    const { t } = useTranslation()
    const [quantity, setQuantity] = useState("")
    const [reason, setReason] = useState<StockReason | "">("")
    const [notes, setNotes] = useState("")
    const [isLoading, setIsLoading] = useState(false)

    const handleClose = () => {
        setQuantity("")
        setReason("")
        setNotes("")
        onOpenChange(false)
    }

    if (!ingredient) return null
    const qtyBase = toBase(parseFloat(quantity) || 0, ingredient.purchaseMultiplier)

    const handleSubmit = async () => {
        setIsLoading(true)
        try {
            const res = await fetch('/api/inventory/deduct', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ingredientId: ingredient.id, quantity: qtyBase, reason, notes }),
            })
            if (res.ok) {
                notify.success(t.deducted, { description: ingredient.name })
                handleClose()
                onSuccess()
            } else {
                const body = await res.json().catch(() => ({}))
                notify.error(body.error === 'NOT_ENOUGH_BIG' ? t.not_enough_big : t.adjust_failed)
            }
        } catch {
            notify.error(t.adjust_failed, { description: t.please_try_again })
        } finally {
            setIsLoading(false)
        }
    }

    return (
        <Dialog open={open} onOpenChange={handleClose}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 leading-[1.7]">
                        <MinusCircle className="w-5 h-5 text-orange-600" />
                        {t.deduct_from_big}: {ingredient.name}
                    </DialogTitle>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                        <p className="text-sm text-muted-foreground">{t.big_warehouse}</p>
                        <p className="text-2xl font-bold tabular-nums">{formatStockOf(ingredient.mainStock, ingredient)}</p>
                    </div>

                    <div className="space-y-2">
                        <Label>{t.quantity} ({ingredient.purchaseUnit}) *</Label>
                        <FormattedNumberInput value={quantity} onChange={setQuantity} allowDecimals className="tabular-nums" />
                        {qtyBase > ingredient.mainStock && <p className="text-xs text-orange-700">{t.not_enough_big}</p>}
                    </div>

                    <div className="space-y-2">
                        <Label>{t.reason} *</Label>
                        <ReasonChips reasons={DEDUCT_REASONS} value={reason} onChange={setReason} />
                    </div>

                    <div className="space-y-2">
                        <Label>{t.notes_optional}</Label>
                        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
                    </div>
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={handleClose} disabled={isLoading}>{t.cancel}</Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={isLoading || qtyBase <= 0 || qtyBase > ingredient.mainStock || !reason}
                    >
                        {isLoading ? t.saving : t.deduct}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
