// Run: node --experimental-strip-types --test lib/ingredient-form.test.ts
//
// Changing a multiplier after stock has moved silently rewrites history: every
// past deduction was computed with the old number and none of them get
// recalculated. The guard is here rather than only on the form because a form
// is one client and the route is the boundary.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canEditUnits } from './ingredient-form.ts'
import { accessFor, STAFF_DEFAULT, MANAGER_DEFAULT } from './access.ts'

const staff = accessFor('STAFF', STAFF_DEFAULT)

test('a brand new ingredient is fully editable by anyone who can reach the form', () => {
    assert.deepEqual(canEditUnits({ hasMovements: false, access: staff }), { ok: true })
})

test('once stock has moved, staff can no longer change the conversion', () => {
    assert.deepEqual(
        canEditUnits({ hasMovements: true, access: staff }),
        { ok: false, reason: 'UNITS_LOCKED_AFTER_MOVEMENT' },
    )
})

test('a manager may override, because sometimes the first entry was wrong', () => {
    assert.deepEqual(canEditUnits({ hasMovements: true, access: accessFor('STAFF', MANAGER_DEFAULT) }), { ok: true })
    assert.deepEqual(canEditUnits({ hasMovements: true, access: accessFor('ADMIN', null) }), { ok: true })
})

test('warehouse without the approve tick is refused', () => {
    const wh = accessFor('STAFF', { pages: ['warehouse'], canApprove: false, canManageStaff: false })
    assert.deepEqual(canEditUnits({ hasMovements: true, access: wh }), { ok: false, reason: 'UNITS_LOCKED_AFTER_MOVEMENT' })
})

test('no access at all is refused too', () => {
    // An unauthenticated caller must never be the one that slips through.
    assert.deepEqual(
        canEditUnits({ hasMovements: true, access: null }),
        { ok: false, reason: 'UNITS_LOCKED_AFTER_MOVEMENT' },
    )
})
