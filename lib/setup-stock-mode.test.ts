// Run: node --experimental-strip-types --test lib/setup-stock-mode.test.ts
//
// First-time setup asks how the shop keeps stock: one figure (kip till) or Big +
// Small warehouse (baht till). Asked once; a till that has an answer keeps it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { chooseStockMode } = createRequire(import.meta.url)('../prisma/setupFirstInstall.js')

/** A stand-in for prisma.setting, and the answers someone types. */
function till(saved?: string, answers: string[] = []) {
    const rows = new Map<string, string>(saved ? [['stock_mode', saved]] : [])
    const asked: string[] = []
    return {
        rows,
        asked,
        prisma: {
            setting: {
                findUnique: async ({ where }: any) => (rows.has(where.key) ? { key: where.key, value: rows.get(where.key) } : null),
                create: async ({ data }: any) => { rows.set(data.key, data.value); return data },
            },
        },
        ask: async (q: string) => { asked.push(q); return answers.shift() ?? '' },
        log: () => {},
    }
}

test('a till that already chose keeps its choice and is not asked', async () => {
    const t = till('two')
    assert.equal(await chooseStockMode({ ...t, env: { SHOP_STOCK: 'single' } }), 'two')
    assert.equal(t.asked.length, 0)
})

test('SHOP_STOCK answers without asking', async () => {
    const t = till()
    assert.equal(await chooseStockMode({ ...t, env: { SHOP_STOCK: 'Two' } }), 'two')
    assert.equal(t.rows.get('stock_mode'), 'two')
    assert.equal(t.asked.length, 0)
})

test('a wrong SHOP_STOCK stops setup instead of guessing', async () => {
    await assert.rejects(chooseStockMode({ ...till(), env: { SHOP_STOCK: 'big' } }), /SHOP_STOCK/)
})

test('Enter takes the default, one stock figure', async () => {
    const t = till(undefined, [''])
    assert.equal(await chooseStockMode({ ...t, env: {} }), 'single')
    assert.equal(t.rows.get('stock_mode'), 'single')
})

test('a wrong key asks again; 2 is Big + Small warehouse', async () => {
    const t = till(undefined, ['x', '2'])
    assert.equal(await chooseStockMode({ ...t, env: {} }), 'two')
    assert.equal(t.asked.length, 2)
    assert.equal(t.rows.get('stock_mode'), 'two')
})
