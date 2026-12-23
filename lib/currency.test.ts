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
    usdRate,
    usdLine,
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


// --- Shop currency: kip by default, baht for a shop installed in baht --------

import { setShopCurrency, shopCurrency, formatMoney, formatTHB, currencySymbol, cashDenominations, onepayKip } from './currency.ts'

test('a till with no currency chosen is a kip till', () => {
    setShopCurrency(undefined)
    assert.equal(shopCurrency(), 'LAK')
    assert.equal(formatMoney(4120), '4,120 ₭')
    assert.equal(currencySymbol(), '₭')
})

test('a baht till prints baht everywhere money is formatted', () => {
    setShopCurrency('THB')
    try {
        assert.equal(shopCurrency(), 'THB')
        assert.equal(formatMoney(1250), '1,250 ฿')
        assert.equal(currencySymbol(), '฿')
    } finally { setShopCurrency('LAK') }
})

test('anything but THB is kip, so a typo never turns a till into baht', () => {
    setShopCurrency('thb ')
    assert.equal(shopCurrency(), 'LAK')
    setShopCurrency('LAK')
})

test('formatTHB groups thousands with the baht sign in front', () => {
    assert.equal(formatTHB(1250), '1,250 ฿')
    assert.equal(formatTHB(NaN), '0 ฿')
})

test('a baht till makes change in baht notes and coins', () => {
    setShopCurrency('THB')
    try {
        assert.deepEqual(cashDenominations(), [1, 2, 5, 10, 20, 50, 100, 500, 1000])
        const { totalChange, denominations } = calculateChange(165, 500)
        assert.equal(totalChange, 335)
        assert.deepEqual(denominations, [
            { denom: 100, count: 3 }, { denom: 20, count: 1 }, { denom: 10, count: 1 }, { denom: 5, count: 1 },
        ])
    } finally { setShopCurrency('LAK') }
})

test('OnePay is always charged in kip: a baht bill converts at the rate', () => {
    assert.equal(onepayKip(4120, 'LAK', 680), 4120)
    assert.equal(onepayKip(100, 'THB', 680), 68000)
})

import { lakToThb, otherCurrencyLine } from './currency.ts'

test('lakToThb divides by the rate, whole baht', () => {
    assert.equal(lakToThb(68000, 680), 100)
    assert.equal(lakToThb(50000, 680), 74)
    assert.equal(lakToThb(1000, 0), 0)
})

test('a kip till shows the baht figure under the total', () => {
    assert.deepEqual(otherCurrencyLine(68000, 680, 'LAK'), { rate: '1 ฿ = 680 ₭', amount: '100 ฿' })
})

test('a baht till shows the kip figure under the total', () => {
    assert.deepEqual(otherCurrencyLine(100, 680, 'THB'), { rate: '1 ฿ = 680 ₭', amount: '68,000 ₭' })
})

test('no rate, no conversion line', () => {
    assert.equal(otherCurrencyLine(100, null, 'LAK'), null)
    assert.equal(otherCurrencyLine(100, 0, 'THB'), null)
})

test('usdRate: only when the switch is on and a real rate is typed', () => {
    assert.equal(usdRate('true', '35'), 35)
    assert.equal(usdRate('true', '34.85'), 34.85)
    assert.equal(usdRate(undefined, '35'), null)
    assert.equal(usdRate('false', '35'), null)
    for (const bad of [undefined, '', '0', '-35', 'abc', 'Infinity']) assert.equal(usdRate('true', bad), null)
})

test('usdLine: dollars to the cent, half a cent up, figures worked by hand', () => {
    const baht = (amount: number, rate: number) => usdLine(amount, rate, null, 'THB')?.amount
    assert.equal(baht(650, 35), '$18.57')     // 18.5714
    assert.equal(baht(45, 35), '$1.29')       // 1.2857
    assert.equal(baht(1, 8), '$0.13')         // 0.125
    assert.equal(baht(201, 200), '$1.01')     // 1.005, which a float holds as 1.00499
    assert.equal(baht(70000, 35), '$2,000.00')
    assert.equal(baht(0, 35), '$0.00')
    assert.equal(usdLine(650, 35, null, 'THB')?.rate, '1 $ = 35 ฿')
})

test('usdLine: a kip till goes through the baht rate', () => {
    // 442,000 kip / 680 = 650 baht; / 35 = 18.5714
    assert.equal(usdLine(442000, 35, 680, 'LAK')?.amount, '$18.57')
    assert.equal(usdLine(442000, 35, null, 'LAK'), null)
})

test('usdLine: no rate prints nothing', () => {
    for (const rate of [null, undefined, 0, -1, NaN]) assert.equal(usdLine(650, rate, 680, 'THB'), null)
})
