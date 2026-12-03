// Run: node --experimental-strip-types --test lib/roles.test.ts
//
// The rule worth testing here is the one that is invisible until it is abused:
// a manager who can edit any role can promote themselves, or promote a friend,
// and the owner finds out afterwards.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canManageUser, canManageStaff, isTillRole, isRole, usernameFrom, canOpen, removesLastOwner } from './roles.ts'

test('an admin may manage every role', () => {
    for (const role of ['ADMIN', 'MANAGER', 'STAFF', 'WAITER']) {
        assert.equal(canManageUser('ADMIN', role), true, role)
    }
})

test('a manager may manage staff and servers, and nobody above them', () => {
    assert.equal(canManageUser('MANAGER', 'STAFF'), true)
    assert.equal(canManageUser('MANAGER', 'WAITER'), true)
    // The whole point: no self-promotion, and no minting an owner.
    assert.equal(canManageUser('MANAGER', 'MANAGER'), false)
    assert.equal(canManageUser('MANAGER', 'ADMIN'), false)
})

test('everyone else may manage nobody', () => {
    for (const actor of ['STAFF', 'WAITER', undefined, null, '', 'admin']) {
        assert.equal(canManageUser(actor as string, 'WAITER'), false, String(actor))
    }
})

test('an unknown target role is never manageable', () => {
    // A role that fell out of a typo must not be created by an admin either.
    assert.equal(canManageUser('ADMIN', 'OWNER'), false)
    assert.equal(canManageUser('ADMIN', ''), false)
})

test('the staff screen opens for managers and admins only', () => {
    assert.equal(canManageStaff('ADMIN'), true)
    assert.equal(canManageStaff('MANAGER'), true)
    assert.equal(canManageStaff('STAFF'), false)
    assert.equal(canManageStaff('WAITER'), false)
    assert.equal(canManageStaff(null), false)
})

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

test('STAFF runs the till but not the owner pages (owner\'s call, 23 Nov 2026)', () => {
    assert.equal(canOpen('STAFF', '/dashboard'), false)
    assert.equal(canOpen('STAFF', '/reports'), false)
    assert.equal(canOpen('STAFF', '/users'), false)
    // The shift close still reads its Z, so the report APIs stay open.
    assert.equal(canOpen('STAFF', '/api/reports/z'), true)
    assert.equal(canOpen('STAFF', '/tables'), true)
    assert.equal(canOpen('STAFF', '/pos/settle'), true)
    assert.equal(canOpen('STAFF', '/shifts'), true)
})

test('Accounting never reaches the warehouse, by page or by API', () => {
    assert.equal(canOpen('STAFF', '/inventory'), false)
    assert.equal(canOpen('STAFF', '/inventory/audit-sheet'), false)
    assert.equal(canOpen('STAFF', '/api/inventory'), false)
    assert.equal(canOpen('STAFF', '/api/inventory/withdraw'), false)
    assert.equal(canOpen('STAFF', '/api/inventory-categories'), false)
    assert.equal(canOpen('STAFF', '/api/reports/variance'), false)
    assert.equal(canOpen('STAFF', '/api/reports/export-inventory'), false)
    assert.equal(canOpen('STAFF', '/menu'), false)
    assert.equal(canOpen('STAFF', '/settings'), false)
})

test('a manager opens everything, warehouse included', () => {
    assert.equal(canOpen('MANAGER', '/inventory'), true)
    assert.equal(canOpen('MANAGER', '/api/inventory/withdraw'), true)
    assert.equal(canOpen('ADMIN', '/settings'), true)
})

test('a waiter opens nothing, even with an old signed session', () => {
    assert.equal(canOpen('WAITER', '/tables'), false)
    assert.equal(canOpen('WAITER', '/api/menu'), false)
})

test('Accounting cannot read the stock log or recipes', () => {
    assert.equal(canOpen('STAFF', '/api/stock-transactions'), false)
    assert.equal(canOpen('STAFF', '/api/recipes'), false)
})

test('Accounting reads menu, settings and promotions but cannot change them', () => {
    assert.equal(canOpen('STAFF', '/api/settings', 'GET'), true)
    assert.equal(canOpen('STAFF', '/api/settings', 'POST'), false)
    assert.equal(canOpen('STAFF', '/api/menu', 'GET'), true)
    assert.equal(canOpen('STAFF', '/api/menu', 'POST'), false)
    assert.equal(canOpen('STAFF', '/api/menu/abc', 'PUT'), false)
    assert.equal(canOpen('STAFF', '/api/promotions', 'DELETE'), false)
    assert.equal(canOpen('MANAGER', '/api/settings', 'POST'), true)
})

// A till with no active Owner cannot be fixed from the screen: a manager may
// not edit or create an admin. It happened on the test till (3 Dec 2026).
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
