import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { now, setTestNow, testClockEnabled } from './clock.ts'

const env = process.env as Record<string, string | undefined>
const saved = { clock: env.SITUATIONS_CLOCK, node: env.NODE_ENV }
const near = (a: number, b: number) => Math.abs(a - b) < 1000

afterEach(() => {
    env.SITUATIONS_CLOCK = '1'
    env.NODE_ENV = 'test'
    setTestNow(null)
    env.SITUATIONS_CLOCK = saved.clock
    env.NODE_ENV = saved.node
})

test('now() is real time when the switch is off', () => {
    delete env.SITUATIONS_CLOCK
    setTestNow(new Date('2026-01-01T00:00:00Z'))
    assert.ok(near(now().getTime(), Date.now()))
})

test('now() follows the test time when the switch is on', () => {
    env.SITUATIONS_CLOCK = '1'
    env.NODE_ENV = 'test'
    const at = new Date('2026-11-24T00:30:00+07:00')
    setTestNow(at)
    assert.ok(near(now().getTime(), at.getTime()))
})

test('a production build ignores the switch', () => {
    env.SITUATIONS_CLOCK = '1'
    env.NODE_ENV = 'production'
    assert.equal(testClockEnabled(), false)
    setTestNow(new Date('2026-01-01T00:00:00Z'))
    assert.ok(near(now().getTime(), Date.now()))
})

test('reset brings back real time', () => {
    env.SITUATIONS_CLOCK = '1'
    env.NODE_ENV = 'test'
    setTestNow(new Date('2026-01-01T00:00:00Z'))
    setTestNow(null)
    assert.ok(near(now().getTime(), Date.now()))
})
