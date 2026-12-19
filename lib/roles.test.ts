// Run: node --experimental-strip-types --test lib/roles.test.ts
//
// The rule worth testing here is the one that is invisible until it is abused:
// a manager who can edit any role can promote themselves, or promote a friend,
// and the owner finds out afterwards.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isTillRole, isRole, usernameFrom, removesLastOwner } from './roles.ts'

test('a server is not a till role, so never needs a credential', () => {
    assert.equal(isTillRole('ADMIN'), true)
    assert.equal(isTillRole('MANAGER'), true)
    assert.equal(isTillRole('STAFF'), true)
    assert.equal(isTillRole('WAITER'), false)
})

test('isRole rejects anything not in the list', () => {
    assert.equal(isRole('ADMIN'), true)
    assert.equal(isRole('admin'), false)
    assert.equal(isRole(undefined), false)
})

test('a username can be derived from any name', () => {
    assert.equal(usernameFrom('Nok'), 'nok')
    assert.equal(usernameFrom('Mai Souk'), 'maisouk')
    // A fully Lao name leaves nothing typeable behind, so it gets a handle.
    assert.equal(usernameFrom('ນົກ'), 'server')
    assert.equal(usernameFrom(''), 'server')
})

test('the last active owner cannot be deactivated or demoted', () => {
    const owner = { role: 'ADMIN', isActive: true }
    assert.equal(removesLastOwner(owner, { role: 'ADMIN', isActive: false }, 0), true)
    assert.equal(removesLastOwner(owner, { role: 'MANAGER', isActive: true }, 0), true)
    assert.equal(removesLastOwner(owner, { role: 'ADMIN', isActive: true }, 0), false)
    // isActive left out of the body leaves it as it was
    assert.equal(removesLastOwner(owner, { role: 'ADMIN' }, 0), false)
    assert.equal(removesLastOwner(owner, { role: 'ADMIN', isActive: false }, 1), false)
    assert.equal(removesLastOwner({ role: 'ADMIN', isActive: false }, { role: 'STAFF', isActive: false }, 0), false)
    assert.equal(removesLastOwner({ role: 'MANAGER', isActive: true }, { role: 'STAFF', isActive: false }, 0), false)
})
