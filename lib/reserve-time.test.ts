// Run: node --experimental-strip-types --test lib/reserve-time.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextSlots, nudge } from './reserve-time.ts'

test('the chips are the next half-hours, never the one already started', () => {
    assert.deepEqual(nextSlots(new Date(2026, 10, 13, 18, 10), 4), ['18:30', '19:00', '19:30', '20:00'])
    assert.deepEqual(nextSlots(new Date(2026, 10, 13, 18, 30), 2), ['19:00', '19:30'])
})

test('the chips run past midnight on a 24-hour clock', () => {
    assert.deepEqual(nextSlots(new Date(2026, 10, 13, 23, 20), 3), ['23:30', '00:00', '00:30'])
})

test('a nudge moves by 15 minutes and wraps round the clock', () => {
    assert.equal(nudge('20:00', 15), '20:15')
    assert.equal(nudge('20:00', -15), '19:45')
    assert.equal(nudge('23:50', 15), '00:05')
    assert.equal(nudge('00:05', -15), '23:50')
})
