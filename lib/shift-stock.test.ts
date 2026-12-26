// Run: node --experimental-strip-types --test lib/shift-stock.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shiftStock, totalOf, type ShiftStockTx } from './shift-stock.ts'

const at = (h: number) => new Date(Date.UTC(2026, 11, 20, h))
const tx = (h: number, type: string, quantity: number, fromStore: string | null, toStore: string | null): ShiftStockTx =>
    ({ type, quantity, fromStore, toStore, createdAt: at(h) })
const A = { id: 'a', startTime: at(10), endTime: at(14) }
const B = { id: 'b', startTime: at(18), endTime: null }

test('two warehouses: each move is listed, and one made while closed belongs to the next shift', () => {
    // Before A: Big 100, Small 0.
    const rows = shiftStock({ mainStock: 60, subStock: 25 }, [
        tx(9, 'MOVE', 24, 'MAIN', 'SUB'),
        tx(11, 'SALE', 5, 'SUB', null),
        tx(12, 'MOVE', 12, 'MAIN', 'SUB'),
        tx(16, 'MOVE', 4, 'MAIN', 'SUB'),
        tx(19, 'SALE', 10, 'SUB', null),
    ], [A, B], true)
    assert.deepEqual(rows.a.small, { start: 0, transfer: 36, sold: 5, left: 31 })
    assert.deepEqual(rows.a.big, { start: 100, transfer: -36, sold: 0, left: 64 })
    assert.deepEqual(rows.a.moves, [{ at: at(9), small: 24 }, { at: at(12), small: 12 }])
    assert.deepEqual(rows.b.small, { start: 31, transfer: 4, sold: 10, left: 25 })
    assert.deepEqual(rows.b.moves, [{ at: at(16), small: 4 }])
})

test('moved there and back: both are listed though the transfer comes to nothing; a delivery while closed is in the start', () => {
    const rows = shiftStock({ mainStock: 106, subStock: 20 }, [
        tx(15, 'DEPOSIT', 6, null, 'MAIN'),
        tx(16, 'MOVE', 10, 'MAIN', 'SUB'),
        tx(19, 'MOVE', 10, 'SUB', 'MAIN'),
    ], [A, B], true)
    assert.deepEqual(rows.b.big, { start: 106, transfer: 0, sold: 0, left: 106 })
    assert.deepEqual(rows.b.moves.map((m) => m.small), [10, -10])
    assert.deepEqual(rows.a.big, { start: 100, transfer: 0, sold: 0, left: 100 })
    assert.deepEqual(rows.a.moves, [])
})

test('a shift that ended before it began (clock put back) does not hand its moves to the next', () => {
    const rows = shiftStock({ mainStock: 90, subStock: 10 }, [tx(11, 'MOVE', 10, 'MAIN', 'SUB')], [{ ...A, startTime: at(12), endTime: at(2) }, B], true)
    assert.deepEqual(rows.b.moves, [])
    assert.equal(rows.b.small.start, 10)
})

test('moves made after the last shift closed wait for the next one', () => {
    const rows = shiftStock({ mainStock: 90, subStock: 10 }, [tx(16, 'MOVE', 10, 'MAIN', 'SUB')], [A], true)
    assert.deepEqual(rows.a.small, { start: 0, transfer: 0, sold: 0, left: 0 })
    assert.deepEqual(rows.a.moves, [])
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
