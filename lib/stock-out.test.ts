// Run: node --experimental-strip-types --test lib/stock-out.test.ts
//
// The "Stock out" report on a two-warehouse till: per item, what was moved to
// Small, sold, deducted per reason, and corrected at a count.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stockOutRows, type StockOutTx } from './stock-out.ts'

const tx = (t: Partial<StockOutTx>): StockOutTx => ({
    ingredientId: 'rb', type: 'SALE', quantity: 0, fromStore: null, toStore: null, reason: null, cost: null, ...t,
})

test('a move from Big to Small counts as moved to Small; back counts as moved to Big', () => {
    const rows = stockOutRows([
        tx({ type: 'MOVE', quantity: 48, fromStore: 'MAIN', toStore: 'SUB' }),
        tx({ type: 'MOVE', quantity: 2, fromStore: 'SUB', toStore: 'MAIN' }),
    ])
    assert.equal(rows.rb.movedToSmall, 48)
    assert.equal(rows.rb.movedToBig, 2)
})

test('sold is sales net of voids and returns', () => {
    const rows = stockOutRows([
        tx({ type: 'SALE', quantity: 45, fromStore: 'SUB' }),
        tx({ type: 'SALE_VOID', quantity: 1, toStore: 'SUB' }),
        tx({ type: 'EXCHANGE', quantity: 2, fromStore: 'SUB' }),
        tx({ type: 'EXCHANGE_REVERSE', quantity: 1, toStore: 'SUB' }),
        tx({ type: 'RETURN_UNOPENED_STOCK', quantity: 1, toStore: 'SUB' }),
    ])
    assert.equal(rows.rb.sold, 44)
})

test('a deduction is kept per reason with its cost', () => {
    const rows = stockOutRows([
        tx({ type: 'DEDUCT', quantity: 0.5, fromStore: 'MAIN', reason: 'PERSONAL_USE', cost: 450 }),
        tx({ type: 'DEDUCT', quantity: 1, fromStore: 'MAIN', reason: 'BROKEN', cost: 900 }),
        tx({ type: 'DEDUCT', quantity: 1, fromStore: 'MAIN', reason: 'BROKEN', cost: 900 }),
    ])
    assert.deepEqual(rows.rb.deducted.PERSONAL_USE, { qty: 0.5, cost: 450 })
    assert.deepEqual(rows.rb.deducted.BROKEN, { qty: 2, cost: 1800 })
})

test('a delivery is not stock out', () => {
    const rows = stockOutRows([tx({ type: 'DEPOSIT', quantity: 10, toStore: 'MAIN' })])
    assert.equal(rows.rb, undefined)
})

test('count corrections are signed and kept per warehouse', () => {
    const rows = stockOutRows([
        // the count sheet: signed quantity, toStore = the store counted
        tx({ type: 'SHOP_ADJUST', quantity: -2, toStore: 'SUB' }),
        tx({ type: 'SHOP_ADJUST', quantity: 1, toStore: 'MAIN' }),
        // the Adjust dialog: positive quantity, direction in from/to
        tx({ type: 'SHOP_ADJUST', quantity: 3, fromStore: 'MAIN' }),
    ])
    assert.equal(rows.rb.countDiff.small, -2)
    assert.equal(rows.rb.countDiff.big, -2)
})

test('rows are kept apart per item', () => {
    const rows = stockOutRows([
        tx({ ingredientId: 'a', type: 'SALE', quantity: 1, fromStore: 'SUB' }),
        tx({ ingredientId: 'b', type: 'SALE', quantity: 2, fromStore: 'SUB' }),
    ])
    assert.equal(rows.a.sold, 1)
    assert.equal(rows.b.sold, 2)
})
