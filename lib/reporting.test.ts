// Run: node --experimental-strip-types --test lib/reporting.test.ts
//
// The drift these guard against is not hypothetical. Every case below is a
// figure that was actually wrong on the reports page before 2026-09-16.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { periodDiscounts, netRevenue, COUNTED_ORDER, COUNTED_LINE } from './reporting.ts'

const order = (total: number, status = 'COMPLETED') => ({ status, total })

test('a period with no discounted bills gives back nothing', () => {
    assert.equal(periodDiscounts([]), 0)
})

test('a percent discount is priced off the bill, round-up included', () => {
    // 1,000 less 10% is 900 exactly, so nothing to round.
    assert.equal(
        periodDiscounts([{ discountType: 'PERCENT', discountValue: 10, promoDiscount: null, orders: [order(1000)] }]),
        100
    )
    // 999 less 10% is 899.1, which the customer pays as 900 - so the bar gave
    // away 99, not 99.9. The round-up is the house's, and the discount figure
    // has to agree with the bill the customer was handed.
    assert.equal(
        periodDiscounts([{ discountType: 'PERCENT', discountValue: 10, promoDiscount: null, orders: [order(999)] }]),
        99
    )
})

test('a fixed discount comes straight off', () => {
    assert.equal(
        periodDiscounts([{ discountType: 'FIXED', discountValue: 250, promoDiscount: null, orders: [order(1000)] }]),
        250
    )
})

test('a discount bigger than the bill makes it free, never negative', () => {
    assert.equal(
        periodDiscounts([{ discountType: 'FIXED', discountValue: 5000, promoDiscount: null, orders: [order(1000)] }]),
        1000
    )
})

test('an undiscounted session contributes nothing', () => {
    assert.equal(
        periodDiscounts([{ discountType: null, discountValue: null, promoDiscount: null, orders: [order(1000)] }]),
        0
    )
})

test('discounts sum across bills', () => {
    const total = periodDiscounts([
        { discountType: 'PERCENT', discountValue: 10, promoDiscount: null, orders: [order(1000)] },
        { discountType: 'FIXED', discountValue: 50, promoDiscount: null, orders: [order(400)] },
    ])
    assert.equal(total, 150)
})

test('a session is priced over the orders it is given, not everything on the table', () => {
    // The caller filters to COUNTED_ORDER. A round left SENT is not passed in,
    // and must not widen the base the discount comes off - that mismatch is
    // exactly what put the reports page and its own cross-check ฿297 apart.
    const counted = periodDiscounts([
        { discountType: 'PERCENT', discountValue: 10, promoDiscount: null, orders: [order(1000)] },
    ])
    const ifSentLeaked = periodDiscounts([
        { discountType: 'PERCENT', discountValue: 10, promoDiscount: null, orders: [order(1000), order(500, 'SENT')] },
    ])
    assert.equal(counted, 100)
    assert.equal(ifSentLeaked, 150)
    assert.notEqual(counted, ifSentLeaked)
})

test('net revenue is gross less what was given away', () => {
    assert.equal(netRevenue(642365, 8041), 634324)
})

test('the shared filters say what six routes used to each decide alone', () => {
    // Pinned so a route cannot widen them by editing its own copy: a HOLD or
    // CANCELLED order is not revenue, a comped order stays out, and a struck
    // line is not a sale.
    assert.deepEqual(COUNTED_ORDER, { status: 'COMPLETED', isReportable: true })
    assert.deepEqual(COUNTED_LINE, { voidedAt: null })
})


// --- methodTakings: the payment-type split nets refunds out -----------------

import { methodTakings } from './reporting.ts'

const S = new Date('2026-12-01T10:00:00Z')
const E = new Date('2026-12-01T22:00:00Z')
const at = (h: number) => new Date(Date.UTC(2026, 11, 1, h))

test('a refunded cash payment inside the period is not cash taken', () => {
    const rows = methodTakings([
        { method: 'CASH', amount: 100, createdAt: at(12) },
        { method: 'CASH', amount: 40, createdAt: at(13), voidedAt: at(14) },
    ], S, E)
    assert.deepEqual(rows, [{ method: 'CASH', amount: 100, count: 1 }])
})

test('a payment refunded after the period still counts in it', () => {
    const rows = methodTakings([{ method: 'CASH', amount: 40, createdAt: at(13), voidedAt: at(23) }], S, E)
    assert.deepEqual(rows, [{ method: 'CASH', amount: 40, count: 1 }])
})

test('cash handed back in the period for an earlier bill comes off this period', () => {
    const rows = methodTakings([
        { method: 'CASH', amount: 100, createdAt: at(12) },
        { method: 'CASH', amount: 30, createdAt: at(2), voidedAt: at(15) },
    ], S, E)
    assert.deepEqual(rows, [{ method: 'CASH', amount: 70, count: 1 }])
})

test('an unconfirmed QR is not money; bank notes are cash; comps and tabs stay out', () => {
    const rows = methodTakings([
        { method: 'ONEPAY', amount: 50, createdAt: at(12), paymentStatus: 'PENDING' },
        { method: 'ONEPAY', amount: 60, createdAt: at(12), paymentStatus: 'PAID' },
        { method: 'BANK_NOTE', amount: 10, createdAt: at(12) },
        { method: 'OWNER_VIP', amount: 99, createdAt: at(12) },
        { method: 'PAY_LATER', amount: 99, createdAt: at(12) },
    ], S, E)
    assert.deepEqual(rows, [
        { method: 'ONEPAY', amount: 60, count: 1 },
        { method: 'CASH', amount: 10, count: 1 },
    ])
})
