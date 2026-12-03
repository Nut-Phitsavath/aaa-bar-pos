"use client"

import { setShopCurrency } from "@/lib/currency"

/**
 * Hands the till's currency (read from Settings by the root layout) to
 * lib/currency before any page renders, so formatMoney needs no argument.
 * Set during render, not in an effect: an effect runs after the first paint,
 * which would show a baht till in kip for a frame.
 */
export function CurrencyProvider({ currency, children }: { currency: string; children: React.ReactNode }) {
    setShopCurrency(currency)
    return <>{children}</>
}
