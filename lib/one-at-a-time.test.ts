import { test } from 'node:test'
import assert from 'node:assert/strict'
import { queued, oneAtATime } from './one-at-a-time.ts'

const later = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('the second job starts after the first has saved', async () => {
    let paid = 0
    const pay = () => queued(async () => {
        const seen = paid
        await later(5)
        if (seen) return 'BILL_ALREADY_SETTLED'
        paid = seen + 1
        return 'ok'
    })
    assert.deepEqual(await Promise.all([pay(), pay()]), ['ok', 'BILL_ALREADY_SETTLED'])
})

test('a job that throws does not stop the line', async () => {
    await assert.rejects(queued(async () => { throw new Error('no') }))
    assert.equal(await queued(async () => 'next'), 'next')
})

test('a wrapped handler still gets the body and its params', async () => {
    const handler = oneAtATime(async (request: Request, context: { id: string }) => Response.json({ ...(await request.json()), id: context.id }))
    const res = await handler(new Request('http://till/x', { method: 'POST', body: '{"amount":5}' }), { id: 'a' })
    assert.deepEqual(await res.json(), { amount: 5, id: 'a' })
})
