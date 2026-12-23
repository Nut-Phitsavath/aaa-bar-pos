// Run: node --experimental-strip-types --test lib/public-files.test.ts
//
// Everything in git's public/ lands on every shop's PC. The cafe's photos, logo
// and QR once reached the bar that way.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import cleanup from '../prisma/removeCafePhotos.js'

const tracked = execFileSync('git', ['ls-files', '-z', 'public'], { encoding: 'utf8' }).split('\0').filter(Boolean)

test('no uploaded photo is in git: they belong to one shop', () => {
    assert.deepEqual(tracked.filter((f) => f.startsWith('public/uploads/')), [])
})

test('every file in public/ is used by the code', () => {
    const unused = tracked.filter((f) => !f.startsWith('public/uploads/') && spawnSync('git',
        ['grep', '-qF', '--', `/${path.posix.relative('public', f)}`, ':!public', ':!*.md', ':!lib/public-files.test.ts']).status !== 0)
    assert.deepEqual(unused, [], 'delete these, or use them')
})

test("the till cleanup takes only unused cafe photos, never the shop's own", () => {
    const files = ['Americano.jpeg', 'cacao.jpg', 'banoffee.jpg', '1799999999999-our-beer.jpg']
    const texts = ['/api/uploads/Americano.jpeg', null, '/uploads/CACAO.jpg']
    assert.deepEqual(cleanup.unusedShipped(files, texts), ['banoffee.jpg'])
})
