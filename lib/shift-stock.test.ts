// Run: node --experimental-strip-types --test lib/shift-stock.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shiftStock, totalOf, type ShiftStockTx } from './shift-stock.ts'

const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h))
const tx = (h: number, type: string, quantity: number, fromStore: string | null, toStore: string | null): ShiftStockTx =>
    ({ type, quantity, fromStore, toStore, createdAt: at(h) })
const A = { id: 'a', startTime: at(10), endTime: at(14) }
const B = { id: 'b', startTime: at(18), endTime: null }

test('two warehouses: a move before the shift is in its start, a move during it is its transfer', () => {
    // Before A: Big 100, Small 0.
    const rows = shiftStock({ mainStock: 60, subStock: 25 }, [
        tx(9, 'MOVE', 24, 'MAIN', 'SUB'),
        tx(11, 'SALE', 5, 'SUB', null),
        tx(12, 'MOVE', 12, 'MAIN', 'SUB'),
        tx(16, 'MOVE', 4, 'MAIN', 'SUB'),
        tx(19, 'SALE', 10, 'SUB', null),
    ], [A, B], true)
    assert.deepEqual(rows.a.small, { start: 24, transfer: 12, sold: 5, left: 31 })
    assert.deepEqual(rows.a.big, { start: 76, transfer: -12, sold: 0, left: 64 })
    assert.deepEqual(rows.b.small, { start: 35, transfer: 0, sold: 10, left: 25 })
})

test('a drink that went back to stock comes off sold; corrections are not sales', () => {
    const rows = shiftStock({ mainStock: 0, subStock: 16 }, [
        tx(11, 'SALE', 5, 'SUB', null),
        tx(12, 'SALE_VOID', 2, null, 'SUB'),
        tx(13, 'SHOP_ADJUST', -1, null, 'SUB'),
    ], [A], true)
    assert.deepEqual(rows.a.small, { start: 20, transfer: 0, sold: 3, left: 16 })
})

test('a one-figure till: its deliveries say MAIN but went into the one stock', () => {
    const rows = shiftStock({ mainStock: 0, subStock: 30 }, [tx(11, 'DEPOSIT', 24, null, 'MAIN')], [A], false)
    assert.equal(rows.a.small.start, 6)
    assert.equal(rows.a.small.left, 30)
})

test('several shifts together: first start, last left, the rest added up', () => {
    assert.deepEqual(totalOf([
        { start: 24, transfer: 12, sold: 5, left: 31 },
        { start: 35, transfer: 0, sold: 10, left: 25 },
    ]), { start: 24, transfer: 12, sold: 15, left: 25 })
    assert.equal(totalOf([]), null)
})
