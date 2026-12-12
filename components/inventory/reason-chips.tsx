"use client"

import { useTranslation } from "@/hooks/use-translation"
import type { StockReason } from "@/lib/stock-mode"

const LABEL_KEY: Record<StockReason, string> = {
    PERSONAL_USE: 'reason_personal_use',
    BROKEN: 'reason_broken',
    ACCIDENT: 'reason_accident',
    COUNT_DIFFERENCE: 'reason_count_difference',
    OTHER: 'other',
}

/** One tap per reason, sized for a finger on the touch till (no keyboard there). */
export function ReasonChips({ reasons, value, onChange }: {
    reasons: readonly StockReason[]
    value: StockReason | ""
    onChange: (reason: StockReason) => void
}) {
    const { t } = useTranslation()
    return (
        <div className="flex flex-wrap gap-2" role="group">
            {reasons.map((r) => (
                <button
                    key={r}
                    type="button"
                    aria-pressed={value === r}
                    onClick={() => onChange(r)}
                    className={`min-h-11 px-4 rounded-lg border text-sm font-medium leading-[1.7] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                        value === r
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                >
                    {(t as Record<string, string>)[LABEL_KEY[r]]}
                </button>
            ))}
        </div>
    )
}
