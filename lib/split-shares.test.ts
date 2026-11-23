// Run: node --experimental-strip-types --test lib/split-shares.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitShares } from './payments.ts'

const sum = (a: number[]) => Math.round(a.reduce((x, y) => x + y, 0) * 100) / 100

test('divides exactly', () => {
    assert.deepEqual(splitShares(480, 4), [120, 120, 120, 120])
})

test('first people pay 1 baht more when it does not divide', () => {
    assert.deepEqual(splitShares(500, 3), [167, 167, 166])
})

test('a satang remainder from a percent discount lands on the last person', () => {
    const s = splitShares(432.5, 4)
    assert.deepEqual(s, [108, 108, 108, 108.5])
    assert.equal(sum(s), 432.5)
})

test('always adds back to the balance', () => {
    for (const rem of [1, 7, 99.99, 1234.56, 3680]) {
        for (let n = 1; n <= 9; n++) assert.equal(sum(splitShares(rem, n)), rem, `${rem} / ${n}`)
    }
})
