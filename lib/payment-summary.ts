/**
 * The report's payment cards: how much came in as cash, and how much as a
 * transfer of any kind - BCEL One (method ONEPAY) and a plain bank transfer
 * (TRANSFER) are one group on the card, with BCEL One shown on its own line
 * because the owner reconciles it against the BCEL statement.
 *
 * Reads the same rows as the payment pie (paymentMethods from
 * /api/reports/analytics), so the cards and the chart cannot disagree.
 * The total is cash + BCEL One + transfer: comps and pay-later are already
 * left out of those rows, and any other method is not money the bar holds.
 */
export type MethodRow = { paymentMethod: string; revenue: number; orders: number }

export type PaymentSummary = {
    cash: { amount: number; count: number }
    bcelOne: { amount: number; count: number }
    transfer: { amount: number; count: number }
    /** BCEL One + bank transfer */
    allTransfers: { amount: number; count: number }
    /** Cash + BCEL One + bank transfer */
    total: { amount: number; count: number }
}

export function paymentSummary(rows: MethodRow[] | null | undefined): PaymentSummary {
    const sum = (methods: string[]) => {
        let amount = 0
        let count = 0
        for (const r of rows ?? []) {
            if (!methods.includes(r.paymentMethod)) continue
            amount += Number(r.revenue) || 0
            count += Number(r.orders) || 0
        }
        return { amount, count }
    }
    const cash = sum(['CASH', 'BANK_NOTE'])
    const bcelOne = sum(['ONEPAY'])
    const transfer = sum(['TRANSFER'])
    const allTransfers = { amount: bcelOne.amount + transfer.amount, count: bcelOne.count + transfer.count }
    return {
        cash,
        bcelOne,
        transfer,
        allTransfers,
        total: { amount: cash.amount + allTransfers.amount, count: cash.count + allTransfers.count },
    }
}
