// Run: node --experimental-strip-types --test lib/currency.test.ts
//
// Baht is the only money; LAK is a display conversion. These cover
// the cases where the screen, the bill and the stored order would disagree.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    formatKip, formatLAK,
    thbToLak,
    calculateChange,
    DEFAULT_RATE_LAK,
    billRates,
} from './currency.ts'

test('formatKip groups thousands and shows no decimals', () => {
    // Bar prices are whole baht. Satang on a bill is noise.
    assert.equal(formatKip(4120), '4,120 ₭')
    assert.equal(formatKip(0), '0 ₭')
    assert.equal(formatKip(120), '120 ₭')
})

test('formatKip rounds rather than printing a fraction', () => {
    assert.equal(formatKip(2499.5), '2,500 ₭')
})

test('formatLAK keeps the kip suffix the tills already show', () => {
    assert.equal(formatLAK(2801600), '2,801,600 ₭')
})

test('formatters never emit NaN onto a bill', () => {
    assert.equal(formatKip(NaN), '0 ₭')
    assert.equal(formatLAK(undefined as unknown as number), '0 ₭')
})

test('thbToLak multiplies by the configured rate', () => {
    // Rate is configured the way a person says it: 1 THB = 680 LAK.
    assert.equal(thbToLak(4120, 680), 2801600)
})

test('thbToLak rounds to whole kip', () => {
    // There is no sub-kip note; a bill must never show a fraction of one.
    assert.equal(thbToLak(1.5, 681), 1022)
})

test('conversion at a zero or missing rate yields zero, never Infinity', () => {
    // A rate left unset in settings must not print "$Infinity" on a bill.
    assert.equal(thbToLak(100, 0), 0)
})

test('conversion is pure: the same rate always gives the same figure', () => {
    // This is what makes requirement #18 work. A closed bill stores its rate
    // and re-renders identically no matter what settings say later.
    const atClose = thbToLak(4120, 680)
    const rateChangedInSettings = 700
    assert.equal(thbToLak(4120, 680), atClose)
    assert.notEqual(thbToLak(4120, rateChangedInSettings), atClose)
})

test('change is broken into real kip notes', () => {
    const { totalChange, denominations } = calculateChange(78000, 100000)
    assert.equal(totalChange, 22000)
    assert.deepEqual(denominations, [
        { denom: 20000, count: 1 },
        { denom: 2000, count: 1 },
    ])
})

test('change short of the total is reported negative, not broken up', () => {
    const { totalChange, denominations } = calculateChange(1000, 800)
    assert.equal(totalChange, -200)
    assert.deepEqual(denominations, [])
})

test('shipped defaults are sane', () => {
    // Market was ~680 LAK/THB when this was written; the owner
    // sets the real counter rate in settings.
    assert.ok(DEFAULT_RATE_LAK > 100 && DEFAULT_RATE_LAK < 2000)
})

// Requirement #18: the exchange rate is a per-transaction fact, stamped at
// close. VAT was removed (on-site feedback, Nov 2026): every bill shows none,
// whatever an old bill had stamped.

test('a closed bill keeps the exchange rate it was settled at, and shows no VAT', () => {
    const bill = { status: 'CLOSED', fxRateLAK: 690, taxRate: 7 }
    assert.deepEqual(billRates(bill, { lak: 720 }), { lak: 690, tax: 0 })
})

test('an open bill quotes the current exchange rate, and no VAT', () => {
    const bill = { status: 'OPEN', fxRateLAK: null, taxRate: null }
    assert.deepEqual(billRates(bill, { lak: 720 }), { lak: 720, tax: 0 })
})

test('a bill closed before rates were stamped shows no conversion and no VAT', () => {
    const bill = { status: 'CLOSED', fxRateLAK: null, taxRate: null }
    assert.deepEqual(billRates(bill, { lak: 720 }), { lak: null, tax: 0 })
})
