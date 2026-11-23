import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assertTestDb } from './test-db.ts'

test('refuses the real dev.db', () => {
    assert.throws(() => assertTestDb('file:./dev.db'), /refusing/)
})

test('refuses an unset DATABASE_URL', () => {
    assert.throws(() => assertTestDb(undefined), /refusing/)
})

test('accepts only the situations database', () => {
    assert.doesNotThrow(() => assertTestDb('file:./e2e.db'))
})
