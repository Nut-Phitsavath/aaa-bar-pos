// Run: node --experimental-strip-types --test lib/access.test.ts
//
// What these pin down: a shop that updates opens exactly what it opened under
// the fixed MANAGER/STAFF rules (plus the dashboard for staff), and nobody
// short of the owner can hand out more than they hold.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    accessFor, canOpen, canAssignRole, canEditFloorPlan, canOverrideUnits, parsePages,
    STAFF_DEFAULT, MANAGER_DEFAULT, type RoleGrant,
} from './access.ts'

// Today's STAFF_DENIED, copied so the test still means something after it is deleted.
const OLD_STAFF_DENIED = [
    '/inventory', '/api/inventory', '/api/reports/variance', '/api/reports/export-inventory',
    '/api/stock-transactions', '/api/recipes',
    '/menu', '/settings', '/promotions',
    '/users', '/reports', '/dashboard',
]

const staff = accessFor('STAFF', STAFF_DEFAULT)
const manager = accessFor('STAFF', MANAGER_DEFAULT)
const owner = accessFor('ADMIN', null)

test('owner opens everything, waiter nothing', () => {
    assert.equal(canOpen(owner, '/settings', 'POST'), true)
    assert.equal(canOpen(owner, '/api/users', 'POST'), true)
    const waiter = accessFor('WAITER', MANAGER_DEFAULT)
    for (const p of ['/tables', '/dashboard', '/api/orders']) assert.equal(canOpen(waiter, p), false, p)
})

test('missing grant falls back to Staff, never to everything', () => {
    const none = accessFor('STAFF', null)
    assert.equal(canOpen(none, '/dashboard'), true)
    assert.equal(canOpen(none, '/shifts'), true)
    for (const p of ['/reports', '/inventory', '/users', '/settings']) assert.equal(canOpen(none, p), false, p)
    // An old MANAGER string with no grant is no better than staff.
    assert.equal(canOpen(accessFor('MANAGER', null), '/reports'), false)
})

test('Manager default opens exactly what MANAGER opened before', () => {
    for (const p of OLD_STAFF_DENIED) {
        assert.equal(canOpen(manager, p), true, p)
        assert.equal(canOpen(manager, p, 'POST'), true, p)
    }
})

test('Staff default opens what STAFF opened before, plus dashboard and shifts', () => {
    for (const p of OLD_STAFF_DENIED.filter((p) => p !== '/dashboard')) assert.equal(canOpen(staff, p), false, p)
    for (const p of ['/dashboard', '/shifts', '/api/dashboard/stats', '/tables', '/api/orders', '/tabs', '/kept-bottles', '/pos']) {
        assert.equal(canOpen(staff, p), true, p)
    }
})

test('Bill history needs its own tick, which Staff does not have', () => {
    const ticked = accessFor('STAFF', { pages: ['orders'], canApprove: false, canManageStaff: false })
    for (const p of ['/orders', '/api/bills']) {
        assert.equal(canOpen(staff, p), false, p)
        assert.equal(canOpen(ticked, p), true, p)
        assert.equal(canOpen(manager, p), true, p)
    }
})

test('the till keeps reading what it sells with', () => {
    for (const p of ['/api/menu', '/api/settings', '/api/promotions', '/api/reports/z', '/api/reports/analytics']) {
        assert.equal(canOpen(staff, p, 'GET'), true, p)
    }
    for (const p of ['/api/menu', '/api/settings', '/api/promotions']) assert.equal(canOpen(staff, p, 'PUT'), false, p)
    assert.equal(canOpen(staff, '/api/customers', 'POST'), true)
})

test('a ticked page opens its API too', () => {
    const wh = accessFor('STAFF', { pages: ['warehouse'], canApprove: false, canManageStaff: false })
    assert.equal(canOpen(wh, '/api/recipes', 'POST'), true)
    assert.equal(canOpen(wh, '/inventory'), true)
    assert.equal(canOpen(wh, '/menu'), false)
})

test('the warehouse tick guards moving, deducting and the Stock out report', () => {
    const reportsOnly = accessFor('STAFF', { pages: ['reports'], canApprove: false, canManageStaff: false })
    for (const p of ['/api/inventory/move', '/api/inventory/deduct', '/api/reports/stock-out']) {
        assert.equal(canOpen(reportsOnly, p, 'POST'), false, p)
    }
    const wh = accessFor('STAFF', { pages: ['warehouse'], canApprove: false, canManageStaff: false })
    assert.equal(canOpen(wh, '/api/reports/stock-out'), true)
})

test('people screens follow manage-staff, not a page tick', () => {
    assert.equal(canOpen(manager, '/users'), true)
    assert.equal(canOpen(staff, '/users'), false)
    assert.equal(canOpen(staff, '/api/users', 'GET'), false)
})

test('canAssignRole: staff manager cannot give an action tick or touch an owner', () => {
    const target = (role: string, grant: RoleGrant | null) => ({ role, grant })
    assert.equal(canAssignRole(manager, target('STAFF', STAFF_DEFAULT)), true)
    assert.equal(canAssignRole(manager, target('WAITER', null)), true)
    assert.equal(canAssignRole(manager, target('STAFF', MANAGER_DEFAULT)), false)
    assert.equal(canAssignRole(manager, target('STAFF', { pages: [], canApprove: true, canManageStaff: false })), false)
    assert.equal(canAssignRole(manager, target('ADMIN', null)), false)
    assert.equal(canAssignRole(staff, target('WAITER', null)), false)
    assert.equal(canAssignRole(owner, target('ADMIN', null)), true)
    assert.equal(canAssignRole(owner, target('STAFF', MANAGER_DEFAULT)), true)
})

test('parsePages drops junk and never throws', () => {
    assert.deepEqual(parsePages('["menu","nope"]'), ['menu'])
    assert.deepEqual(parsePages('garbage'), [])
    assert.deepEqual(parsePages('{"a":1}'), [])
})

test('floor plan and unit override follow their ticks', () => {
    assert.equal(canEditFloorPlan(manager), true)
    assert.equal(canEditFloorPlan(staff), false)
    assert.equal(canEditFloorPlan(owner), true)
    assert.equal(canOverrideUnits(manager), true)
    assert.equal(canOverrideUnits(accessFor('STAFF', { pages: ['warehouse'], canApprove: false, canManageStaff: false })), false)
    assert.equal(canOverrideUnits(owner), true)
})

test('a staff manager cannot hand out screens they do not have themselves', () => {
    const lead = accessFor('STAFF', { pages: ['dashboard'], canApprove: false, canManageStaff: true })
    const senior: RoleGrant = { pages: ['dashboard', 'reports', 'settings'], canApprove: false, canManageStaff: false }
    assert.equal(canAssignRole(lead, { role: 'STAFF', grant: senior }), false)
    assert.equal(canAssignRole(lead, { role: 'STAFF', grant: STAFF_DEFAULT }), true)
    // The migrated Manager has every screen, so it can still give any non-manager role.
    assert.equal(canAssignRole(manager, { role: 'STAFF', grant: senior }), true)
})
