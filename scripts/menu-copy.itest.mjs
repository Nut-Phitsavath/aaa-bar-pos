// Run: npm run test:menu-copy
//
// menu:export and menu:import end to end, on throwaway SQLite files in the OS
// temp folder: a seeded "kip till" is exported, then imported into fresh
// "baht tills". Never touches prisma/dev.db.

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { PrismaClient } = require('@prisma/client')
const ROOT = path.resolve(import.meta.dirname, '..')
const UPLOADS = path.join(ROOT, 'public', 'uploads')
const PHOTO = path.join(UPLOADS, 'itest-photo.jpg')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'menu-copy-'))
const OUT = path.join(tmp, 'out')
const KIP_URL = `file:${path.join(tmp, 'kip.db').replace(/\\/g, '/')}`

/** Runs a script in the repo with this database; POS_TILL left out so the seed may run. */
function run(url, args) {
    const env = { ...process.env, DATABASE_URL: url }
    delete env.POS_TILL
    const r = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: 'utf8' })
    return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }
}

function migrate(url) {
    const r = run(url, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'])
    assert.equal(r.code, 0, r.out)
}

async function withDb(url, fn) {
    const prisma = new PrismaClient({ datasources: { db: { url } } })
    try { return await fn(prisma) } finally { await prisma.$disconnect() }
}

function hash(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

let kip // counts and prices on the kip till, read before the export

before(async () => {
    migrate(KIP_URL)
    const seeded = run(KIP_URL, ['prisma/seedBarData.js'])
    assert.equal(seeded.code, 0, seeded.out)
    kip = await withDb(KIP_URL, async (prisma) => {
        const [a, b] = await prisma.menu.findMany({ orderBy: { name: 'asc' }, take: 2 })
        await prisma.menu.update({ where: { id: a.id }, data: { image: '/api/uploads/itest-photo.jpg' } })
        await prisma.menu.update({ where: { id: b.id }, data: { image: '/api/uploads/itest-missing.jpg' } })
        return {
            menus: await prisma.menu.count(),
            ingredients: await prisma.ingredient.count(),
            recipes: await prisma.recipe.count(),
            hongthong: await prisma.menu.findFirst({ where: { name: { contains: 'Hongthong' } } }),
        }
    })
})

after(() => {
    fs.rmSync(PHOTO, { force: true })
    fs.rmSync(tmp, { recursive: true, force: true })
})

test('export writes the menu and leaves the kip database untouched', () => {
    fs.mkdirSync(UPLOADS, { recursive: true })
    fs.writeFileSync(PHOTO, 'not really a jpeg')
    try {
        const before = hash(path.join(tmp, 'kip.db'))
        const r = run(KIP_URL, ['prisma/menuExport.js', OUT])
        assert.equal(r.code, 0, r.out)
        const exp = JSON.parse(fs.readFileSync(path.join(OUT, 'menu.json'), 'utf8'))
        assert.equal(exp.menu.length, kip.menus)
        assert.equal(exp.ingredients.length, kip.ingredients)
        assert.equal(exp.recipes.length, kip.recipes)
        assert.equal(kip.menus, 24)
        assert.equal(kip.ingredients, 24)
        assert.ok(fs.existsSync(path.join(OUT, 'photos', 'itest-photo.jpg')))
        assert.match(r.out, /itest-missing\.jpg/)
        assert.equal(hash(path.join(tmp, 'kip.db')), before)
    } finally {
        fs.rmSync(PHOTO, { force: true })
    }
})
