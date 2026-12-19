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
function run(url, args, input = '') {
    const env = { ...process.env, DATABASE_URL: url }
    delete env.POS_TILL
    const r = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: 'utf8', input })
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

// --- import, each on a fresh, empty "baht till" ----------------------------

const { toBahtPrice } = require('../prisma/menuCopy.js')
const BACKUPS = path.join(ROOT, 'backups')
const ourBackups = new Set() // removed in after(), so the repo's backups/ is left as it was

function backupsNow() {
    return fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS).filter((f) => f.startsWith('before-menu-import-') || f.startsWith('price-check-')) : []
}

let bahtN = 0
async function freshBaht(currency = 'THB') {
    const url = `file:${path.join(tmp, `baht${++bahtN}.db`).replace(/\\/g, '/')}`
    migrate(url)
    // What npm run setup writes; null leaves the till without a currency.
    if (currency) await withDb(url, (prisma) => prisma.setting.create({ data: { key: 'currency', value: currency } }))
    return url
}

function importInto(url, args, folder = OUT, input = '') {
    const had = new Set(backupsNow())
    const r = run(url, ['prisma/menuImport.js', folder, ...args], input)
    const made = backupsNow().filter((f) => !had.has(f))
    for (const f of made) ourBackups.add(f)
    return { ...r, backups: made.filter((f) => f.endsWith('.db')) }
}

const counts = (url) => withDb(url, async (prisma) => ({
    menus: await prisma.menu.count(),
    ingredients: await prisma.ingredient.count(),
    recipes: await prisma.recipe.count(),
}))

after(() => {
    for (const f of ourBackups) fs.rmSync(path.join(BACKUPS, f), { force: true })
})

let loaded // the baht till the first import filled

test('import loads everything with baht prices', async () => {
    loaded = await freshBaht()
    const r = importInto(loaded, ['--rate', '690', '--yes'])
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(await counts(loaded), { menus: kip.menus, ingredients: kip.ingredients, recipes: kip.recipes })
    await withDb(loaded, async (prisma) => {
        const hong = await prisma.menu.findFirst({ where: { name: kip.hongthong.name } })
        assert.equal(hong.price, toBahtPrice(kip.hongthong.price, 690))
        const recipe = await prisma.recipe.findFirst({ include: { menu: true, ingredient: true } })
        const exp = JSON.parse(fs.readFileSync(path.join(OUT, 'menu.json'), 'utf8'))
        assert.ok(exp.recipes.some((x) => x.menu === recipe.menu.name && x.ingredient === recipe.ingredient.name && x.quantity === recipe.quantity))
        for (const i of await prisma.ingredient.findMany()) {
            assert.deepEqual([i.mainStock, i.subStock, i.maxStockSub], [0, 0, 0], i.name)
        }
    })
    assert.ok(fs.existsSync(PHOTO))
    assert.ok(fs.existsSync(path.join(OUT, 'price-check.csv')))
    assert.equal(r.backups.length, 1)
})

test('a second import is refused and changes nothing', async () => {
    const r = importInto(loaded, ['--rate', '690', '--yes'])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /menu/i)
    assert.deepEqual(await counts(loaded), { menus: kip.menus, ingredients: kip.ingredients, recipes: kip.recipes })
    assert.equal(r.backups.length, 0)
})

test('a till with orders is refused', async () => {
    const url = await freshBaht()
    await withDb(url, (prisma) => prisma.order.create({ data: { orderNumber: 'ITEST-1', total: 0, subtotal: 0, tax: 0 } }))
    const r = importInto(url, ['--rate', '690', '--yes'])
    assert.equal(r.code, 1, r.out)
    assert.equal((await counts(url)).menus, 0)
})

test('a till where staff already made a category is refused', async () => {
    for (const make of [
        (prisma) => prisma.category.create({ data: { name: 'Beer' } }),
        (prisma) => prisma.ingredientCategory.create({ data: { name: 'Beer' } }),
    ]) {
        const url = await freshBaht()
        await withDb(url, make)
        const r = importInto(url, ['--rate', '690', '--yes'])
        assert.equal(r.code, 1, r.out)
        assert.match(r.out, /not empty/)
        assert.equal(r.backups.length, 0)
        assert.equal((await counts(url)).menus, 0)
    }
})

test('a folder the price list cannot be written to still imports, and the list goes to backups/', async () => {
    const url = await freshBaht()
    const ro = path.join(tmp, 'readonly')
    fs.cpSync(OUT, ro, { recursive: true })
    const exp = JSON.parse(fs.readFileSync(path.join(ro, 'menu.json'), 'utf8'))
    exp.menu[0].image = '/api/uploads/itest-unreadable.jpg'
    fs.writeFileSync(path.join(ro, 'menu.json'), JSON.stringify(exp))
    // A folder where a file should be: the write and the copy both fail, as on a locked USB stick.
    fs.rmSync(path.join(ro, 'price-check.csv'), { force: true })
    fs.mkdirSync(path.join(ro, 'price-check.csv'))
    fs.mkdirSync(path.join(ro, 'photos', 'itest-unreadable.jpg'))
    const r = importInto(url, ['--rate', '690', '--yes'], ro)
    assert.equal(r.code, 0, r.out)
    assert.equal((await counts(url)).menus, kip.menus)
    assert.match(r.out, /itest-unreadable\.jpg/)
    const csv = backupsNow().filter((f) => f.startsWith('price-check-') && f.endsWith('.csv'))
    assert.equal(csv.length, 1, r.out)
    assert.match(r.out, new RegExp(csv[0]))
    assert.ok(fs.readFileSync(path.join(BACKUPS, csv[0]), 'utf8').startsWith('﻿Item,'))
})

test('typed answers (what IMPORT-MENU.bat asks): rate, then y', async () => {
    const url = await freshBaht()
    const r = importInto(url, [], OUT, '690\ny\n')
    assert.equal(r.code, 0, r.out)
    assert.equal((await counts(url)).menus, kip.menus)
})

test('answering n at OK? changes nothing', async () => {
    const url = await freshBaht()
    const r = importInto(url, [], OUT, '690\nn\n')
    assert.equal(r.code, 1, r.out)
    assert.equal((await counts(url)).menus, 0)
    assert.equal(r.backups.length, 0)
})

test('a bad rate is refused before anything is written', async () => {
    const url = await freshBaht()
    for (const rate of ['0', '-5', 'abc']) {
        const r = importInto(url, ['--rate', rate, '--yes'])
        assert.equal(r.code, 1, r.out)
        assert.equal(r.backups.length, 0)
    }
    assert.equal((await counts(url)).menus, 0)
})

test('a kip till, or one without a currency, is refused', async () => {
    for (const currency of ['LAK', null]) {
        const url = await freshBaht(currency)
        const r = importInto(url, ['--rate', '690', '--yes'])
        assert.equal(r.code, 1, r.out)
        assert.match(r.out, /baht/)
        assert.equal(r.backups.length, 0)
        assert.equal((await counts(url)).menus, 0)
    }
})

test('duplicate names stop the import and are listed', async () => {
    const url = await freshBaht()
    const dup = path.join(tmp, 'dup')
    fs.cpSync(OUT, dup, { recursive: true })
    const exp = JSON.parse(fs.readFileSync(path.join(dup, 'menu.json'), 'utf8'))
    exp.menu.push({ ...exp.menu[0], name: 'coke ' }, { ...exp.menu[0], name: 'Coke' })
    fs.writeFileSync(path.join(dup, 'menu.json'), JSON.stringify(exp))
    const r = importInto(url, ['--rate', '690', '--yes'], dup)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /Coke/)
    assert.equal((await counts(url)).menus, 0)
    assert.equal(r.backups.length, 0)
})

test('a recipe line listed twice in the export loads as one line with the total', async () => {
    const folder = path.join(tmp, 'twice')
    fs.mkdirSync(folder)
    const exp = JSON.parse(fs.readFileSync(path.join(OUT, 'menu.json'), 'utf8'))
    const line = exp.recipes[0]
    exp.recipes.push({ ...line })
    fs.writeFileSync(path.join(folder, 'menu.json'), JSON.stringify(exp))
    const url = await freshBaht()
    const r = importInto(url, ['--rate', '690', '--yes'], folder)
    assert.equal(r.code, 0, r.out)
    assert.ok(r.out.includes(`Warning: ${line.menu} lists ${line.ingredient} 2 times`), r.out)
    assert.equal((await counts(url)).recipes, kip.recipes)
    const row = await withDb(url, (prisma) => prisma.recipe.findFirst({ where: { menu: { name: line.menu }, ingredient: { name: line.ingredient } } }))
    assert.equal(row.quantity, line.quantity * 2)
})
