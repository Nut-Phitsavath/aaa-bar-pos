// Run: node --experimental-strip-types --test lib/close-out.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closeOutTable } from './close-out.ts'

/** Just enough of a Prisma transaction to see what close-out writes. */
const fakeTx = (stillOpen: number) => {
    const writes: string[] = []
    return {
        writes,
        tx: {
            payment: { updateMany: async (a: any) => { writes.push(`payment:${a.data.paymentStatus}`) } },
            tableSession: { count: async () => stillOpen },
            table: { update: async (a: any) => { writes.push(`table:${a.where.id}:needsClearing=${a.data.needsClearing}`) } },
        },
    }
}

test('the last bill on a table leaves it to be cleared, and retires its printed QR', async () => {
    const { tx, writes } = fakeTx(0)
    await closeOutTable(tx as any, 's1', 't1')
    assert.deepEqual(writes, ['payment:CANCELLED', 'table:t1:needsClearing=true'])
})

test('a split table with a bill still open is not marked for clearing', async () => {
    const { tx, writes } = fakeTx(1)
    await closeOutTable(tx as any, 's1', 't1')
    assert.deepEqual(writes, ['payment:CANCELLED'])
})
