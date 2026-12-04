import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLeftEmpty } from './empty-bill.ts'

const bill = (over = {}) => ({ status: 'OPEN', orders: [] as { status: string }[], total: 0, balance: 0, ...over })

test('a table opened and left with nothing is empty', () => {
    assert.equal(isLeftEmpty(bill(), null), true)
    assert.equal(isLeftEmpty(bill(), '[]'), true)
})

test('a sent round keeps the table', () => {
    assert.equal(isLeftEmpty(bill({ orders: [{ status: 'PENDING' }] }), null), false)
})

test('every sent round voided: the table is empty', () => {
    assert.equal(isLeftEmpty(bill({ orders: [{ status: 'CANCELLED' }, { status: 'CANCELLED' }] }), null), true)
})

test('one live round among voided ones keeps the table', () => {
    assert.equal(isLeftEmpty(bill({ orders: [{ status: 'CANCELLED' }, { status: 'SERVED' }] }), null), false)
})

test('a held round keeps the table', () => {
    assert.equal(isLeftEmpty(bill({ orders: [{ status: 'HOLD' }] }), null), false)
})

test('lines in the cart not yet sent keep the table', () => {
    assert.equal(isLeftEmpty(bill(), '[{"id":"x","quantity":1}]'), false)
})

test('money on the bill keeps the table', () => {
    assert.equal(isLeftEmpty(bill({ total: 0, balance: -500 }), null), false)
})

test('a bill already asked for or closed is left alone', () => {
    assert.equal(isLeftEmpty(bill({ status: 'BILL_REQUESTED' }), null), false)
    assert.equal(isLeftEmpty(bill({ status: 'CLOSED' }), null), false)
})
