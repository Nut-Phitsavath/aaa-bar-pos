// Run: node --experimental-strip-types --test lib/stock-mode.test.ts
//
// The rules for a till that keeps two warehouses: what a move or a deduction
// may do to the Big warehouse (never below zero) and the Small one (sales may
// take it below zero, a move back may not).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    parseStockMode, isStockReason, isAdjustReason, suggestMove, checkMove, checkDeduct, canSwitchOff,
} from './stock-mode.ts'

test('only the exact value "two" turns two warehouses on', () => {
    assert.equal(parseStockMode('two'), 'two')
    assert.equal(parseStockMode(undefined), 'single')
    assert.equal(parseStockMode(null), 'single')
    assert.equal(parseStockMode('TWO'), 'single')
})

test('stock reasons are a fixed list', () => {
    assert.equal(isStockReason('PERSONAL_USE'), true)
    assert.equal(isStockReason('COUNT_DIFFERENCE'), true)
    assert.equal(isStockReason('DUPLICATE'), false)
    assert.equal(isStockReason(undefined), false)
})

test('suggested move tops Small up to its target, capped at what Big holds', () => {
    assert.equal(suggestMove(12, 5, 20), 7)
    assert.equal(suggestMove(12, -2, 20), 14)
    assert.equal(suggestMove(12, 5, 3), 3)
    assert.equal(suggestMove(12, 15, 20), 0)
    assert.equal(suggestMove(1, 0.7, 5), 0.3)
    assert.equal(Object.is(suggestMove(0, 0, 5), -0), false)
})

test('a move may not take Big below zero', () => {
    assert.equal(checkMove('TO_SMALL', 5, 4, 0), 'NOT_ENOUGH_BIG')
    assert.equal(checkMove('TO_SMALL', 4, 4, -3), null)
})

test('a move back may not return more than Small holds', () => {
    assert.equal(checkMove('TO_BIG', 2, 0, 1), 'NOT_ENOUGH_SMALL')
    assert.equal(checkMove('TO_BIG', 1, 0, -1), 'NOT_ENOUGH_SMALL')
    assert.equal(checkMove('TO_BIG', 1, 0, 1), null)
})

test('a move needs a positive quantity', () => {
    assert.equal(checkMove('TO_SMALL', 0, 4, 0), 'BAD_QTY')
    assert.equal(checkMove('TO_SMALL', NaN, 4, 0), 'BAD_QTY')
    assert.equal(checkMove('TO_SMALL', -1, 4, 0), 'BAD_QTY')
})

test('a deduction comes out of Big and may not take it below zero', () => {
    assert.equal(checkDeduct(3, 2), 'NOT_ENOUGH_BIG')
    assert.equal(checkDeduct(2, 2), null)
    assert.equal(checkDeduct(-1, 2), 'BAD_QTY')
})

test('two warehouses switch off only with Big empty', () => {
    assert.equal(canSwitchOff('two', []), true)
    assert.equal(canSwitchOff('two', [0, 0]), true)
    assert.equal(canSwitchOff('two', [0, 0.001]), false)
    // One item's +5 must not hide behind another's -5.
    assert.equal(canSwitchOff('two', [5, -5]), false)
    // Below the 3 dp stock shows, a float crumb is not stock.
    assert.equal(canSwitchOff('two', [0.0004]), true)
    // A one-figure till (kip) saving "single" again is never blocked, even by old Big figures from before Nov 2026.
    assert.equal(canSwitchOff('single', [5]), true)
})

test('personal use leaves only through Deduct, never an adjust or a count', () => {
    assert.equal(isAdjustReason('PERSONAL_USE'), false)
    for (const r of ['COUNT_DIFFERENCE', 'BROKEN', 'ACCIDENT', 'OTHER']) assert.equal(isAdjustReason(r), true)
    assert.equal(isAdjustReason('free text'), false)
})
