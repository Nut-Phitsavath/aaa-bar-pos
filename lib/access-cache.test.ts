// Run: node --experimental-strip-types --test lib/access-cache.test.ts
//
// The proxy runs before every page and API call, so it must not hit the
// database each time; but a tick the owner removes has to bite soon after.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeAccessCache } from './access-cache.ts'
import { canOpen, MANAGER_DEFAULT, STAFF_DEFAULT } from './access.ts'

function fakes() {
    let t = 0
    let calls = 0
    let grant = MANAGER_DEFAULT
    const cache = makeAccessCache(async () => { calls++; return { role: 'STAFF', grant } }, 15_000, () => t)
    return { cache, tick: (ms: number) => { t += ms }, calls: () => calls, set: (g: typeof grant) => { grant = g } }
}

test('a second look within the window does not reload', async () => {
    const f = fakes()
    await f.cache.get('u1', 'STAFF')
    f.tick(10_000)
    await f.cache.get('u1', 'STAFF')
    assert.equal(f.calls(), 1)
})

test('after the window a removed tick bites', async () => {
    const f = fakes()
    assert.equal(canOpen(await f.cache.get('u1', 'STAFF'), '/reports'), true)
    f.set(STAFF_DEFAULT)
    f.tick(15_001)
    assert.equal(canOpen(await f.cache.get('u1', 'STAFF'), '/reports'), false)
    assert.equal(f.calls(), 2)
})

test('clear forces a reload', async () => {
    const f = fakes()
    await f.cache.get('u1', 'STAFF')
    f.cache.clear()
    await f.cache.get('u1', 'STAFF')
    assert.equal(f.calls(), 2)
})

test('a user who is gone opens nothing', async () => {
    const cache = makeAccessCache(async () => null)
    const a = await cache.get('ghost', 'ADMIN')
    assert.equal(canOpen(a, '/tables'), false)
})

test('a database hiccup keeps the last known access instead of failing', async () => {
    let t = 0
    let fail = false
    const cache = makeAccessCache(async () => { if (fail) throw new Error('SQLITE_BUSY'); return { role: 'STAFF', grant: MANAGER_DEFAULT } }, 1_000, () => t)
    await cache.get('u1', 'STAFF')
    fail = true
    t += 5_000
    assert.equal(canOpen(await cache.get('u1', 'STAFF'), '/reports'), true)
    // Nobody known yet: the error goes to the caller, which refuses.
    await assert.rejects(cache.get('u2', 'STAFF'))
})
