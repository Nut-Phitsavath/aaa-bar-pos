import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paymentSummary } from './payment-summary.ts'

test('cash, BCEL One and bank transfer add up to the total', () => {
    const s = paymentSummary([
        { paymentMethod: 'CASH', revenue: 500000, orders: 5 },
        { paymentMethod: 'ONEPAY', revenue: 300000, orders: 3 },
        { paymentMethod: 'TRANSFER', revenue: 200000, orders: 2 },
    ])
    assert.deepEqual(s.cash, { amount: 500000, count: 5 })
    assert.deepEqual(s.bcelOne, { amount: 300000, count: 3 })
    assert.deepEqual(s.transfer, { amount: 200000, count: 2 })
    assert.deepEqual(s.allTransfers, { amount: 500000, count: 5 })
    assert.deepEqual(s.total, { amount: 1000000, count: 10 })
})

test('a night with no payments is all zero', () => {
    const s = paymentSummary(undefined)
    assert.deepEqual(s.total, { amount: 0, count: 0 })
    assert.deepEqual(s.allTransfers, { amount: 0, count: 0 })
})

test('anything that is not cash or a transfer stays out of the total', () => {
    const s = paymentSummary([
        { paymentMethod: 'CASH', revenue: 100, orders: 1 },
        { paymentMethod: 'OWNER_VIP', revenue: 999, orders: 1 },
    ])
    assert.deepEqual(s.total, { amount: 100, count: 1 })
})
