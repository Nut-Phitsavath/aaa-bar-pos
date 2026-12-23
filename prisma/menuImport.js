/**
 * `npm run menu:import -- <folder> [--rate N] [--yes]`, on a new baht till: loads
 * the menu that `npm run menu:export` wrote on the kip till. Without the `--`,
 * npm keeps --rate and --yes for itself and the script asks both questions.
 *
 * Once, at setup; not a sync. It refuses (and changes nothing) unless this is a
 * baht till (currency THB, set by npm run setup) and
 * has no orders, menu items, stock items or categories. It asks for the rate (kip
 * per 1 baht; rate_lak is the default if set), shows three sample prices and
 * asks to go on; --rate and --yes answer both. Then it backs the database up
 * to backups/, writes everything in one transaction, copies the photos into
 * public/uploads and saves <folder>/price-check.csv for staff to check the
 * converted prices against. Stock starts at 0. Rules are in menuCopy.js.
 */

const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { convertForImport, parseRate, priceCheckCsv, photoFile, nameKey } = require('./menuCopy')

const ROOT = path.join(__dirname, '..')

/** A refusal: printed as is, exit 1, nothing written. */
class Refused extends Error {}

// One reader for every question: its line iterator queues answers, so typed or
// piped answers each reach their own question (a reader per question lost the second).
let rl, lines
async function ask(question) {
    if (!lines) {
        rl = readline.createInterface({ input: process.stdin })
        lines = rl[Symbol.asyncIterator]()
    }
    process.stdout.write(question)
    const { value, done } = await lines.next()
    if (done) throw new Refused('No answer was entered - nothing was changed.')
    return value.trim()
}

function option(name) {
    const i = process.argv.indexOf(name)
    return i === -1 ? undefined : (process.argv[i + 1] ?? '')
}

/** The database file DATABASE_URL names; a relative one is relative to prisma/, as Prisma reads it. */
function databaseFile() {
    const url = process.env.DATABASE_URL || ''
    if (!url.startsWith('file:')) throw new Refused(`DATABASE_URL is not a SQLite file (${url}) - nothing was changed.`)
    return path.resolve(__dirname, url.slice(5).split('?')[0])
}

function backup(dbFile) {
    const dir = path.join(ROOT, 'backups')
    fs.mkdirSync(dir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const to = path.join(dir, `before-menu-import-${stamp}.db`)
    fs.copyFileSync(dbFile, to)
    for (const side of ['-wal', '-shm']) {
        if (fs.existsSync(dbFile + side)) fs.copyFileSync(dbFile + side, to + side)
    }
    return to
}

async function chooseRate(prisma) {
    if (option('--rate') !== undefined) {
        const rate = parseRate(option('--rate'))
        if (!rate) throw new Refused(`--rate must be a number above 0 (kip per 1 baht), not "${option('--rate')}" - nothing was changed.`)
        return rate
    }
    const saved = parseRate((await prisma.setting.findUnique({ where: { key: 'rate_lak' } }))?.value)
    const typed = await ask(`Kip per 1 baht${saved ? ` [${saved}]` : ''}: `)
    const rate = typed === '' && saved ? saved : parseRate(typed)
    if (!rate) throw new Refused(`"${typed}" is not a number above 0 - nothing was changed.`)
    return rate
}

async function main() {
    const folder = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : null
    if (!folder) throw new Refused('Usage: npm run menu:import -- <folder> [--rate 690] [--yes]')
    const jsonFile = path.join(folder, 'menu.json')
    if (!fs.existsSync(jsonFile)) throw new Refused(`No menu.json in ${folder} - nothing was changed.`)
    const exp = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))

    // A DATABASE_URL already set (tests, a rehearsal copy) wins over .env.
    try { process.loadEnvFile(path.join(ROOT, '.env')) } catch { /* no .env */ }
    const dbFile = databaseFile()
    const { PrismaClient } = require('@prisma/client')
    const prisma = new PrismaClient()
    try {
        const [orders, menus, ingredients, categories, stockCategories] = await Promise.all([
            prisma.order.count(), prisma.menu.count(), prisma.ingredient.count(),
            prisma.category.count(), prisma.ingredientCategory.count(),
        ])
        if (orders + menus + ingredients + categories + stockCategories > 0) {
            throw new Refused(`This till is not empty (${orders} orders, ${menus} menu items, ${ingredients} stock items, `
                + `${categories} menu categories, ${stockCategories} stock categories). `
                + 'The menu is only copied onto a new till - nothing was changed.')
        }
        // Prices are divided into baht: on a kip till that would leave Beer at 15 kip.
        const currency = (await prisma.setting.findUnique({ where: { key: 'currency' } }))?.value
        if (currency !== 'THB') {
            throw new Refused('This till is not set up as a baht till (run npm run setup and pick Thai baht first) - nothing was changed.')
        }

        const rate = await chooseRate(prisma)
        let data
        try {
            data = convertForImport(exp, rate)
        } catch (e) {
            if (!String(e.message).startsWith('DUPLICATE_NAMES')) throw e
            throw new Refused(`The export has names used twice (case and spaces ignored): ${e.message.slice('DUPLICATE_NAMES: '.length)}\n`
                + 'Rename them on the kip till, export again, then import - nothing was changed.')
        }
        console.log(`At ${rate} kip per baht, for example:`)
        for (const p of data.priceCheck.filter((p) => p.kip > 0).slice(0, 3)) {
            console.log(`  ${p.name}: ${p.kip} kip -> ${p.baht} baht`)
        }
        for (const r of data.mergedRecipes) {
            console.log(`  Warning: ${r.menu} lists ${r.ingredient} ${r.quantities.length} times (${r.quantities.join(' + ')}); it becomes one line with the total. Check its recipe.`)
        }
        if (!process.argv.includes('--yes') && !/^y/i.test(await ask('OK? (y/n) '))) {
            throw new Refused('Stopped - nothing was changed.')
        }

        console.log(`Backed up to ${backup(dbFile)}`)
        await prisma.$transaction(async (tx) => {
            const catId = new Map()
            for (const c of data.categories) {
                const row = await tx.category.create({ data: { name: c.name, station: c.station, displayOrder: c.displayOrder } })
                catId.set(nameKey(c.name), row.id)
            }
            const ingCatId = new Map()
            for (const c of data.ingredientCategories) {
                const row = await tx.ingredientCategory.create({ data: { name: c.name } })
                ingCatId.set(nameKey(c.name), row.id)
            }
            const ingId = new Map()
            for (const { category, ...i } of data.ingredients) {
                const row = await tx.ingredient.create({
                    data: { ...i, mainStock: 0, subStock: 0, maxStockSub: 0, categoryId: category ? ingCatId.get(nameKey(category)) : null },
                })
                ingId.set(nameKey(i.name), row.id)
            }
            const menuId = new Map()
            for (const { category, ...m } of data.menu) {
                const row = await tx.menu.create({ data: { ...m, categoryId: catId.get(nameKey(category)) } })
                menuId.set(nameKey(m.name), row.id)
            }
            for (const r of data.recipes) {
                await tx.recipe.create({ data: { menuId: menuId.get(nameKey(r.menu)), ingredientId: ingId.get(nameKey(r.ingredient)), quantity: r.quantity } })
            }
        }, { timeout: 120000 })

        const uploads = path.join(ROOT, 'public', 'uploads')
        fs.mkdirSync(uploads, { recursive: true })
        // The menu is saved by now and a re-run is refused, so a file that won't copy is a warning, not a failure.
        let photos = 0
        const photoFailures = []
        for (const file of new Set(data.menu.map((m) => photoFile(m.image)).filter(Boolean))) {
            const from = path.join(folder, 'photos', file)
            const to = path.join(uploads, file)
            try {
                if (fs.existsSync(from) && !fs.existsSync(to)) { fs.copyFileSync(from, to); photos++ }
            } catch (e) {
                photoFailures.push(`${file} (${e.code || e.message})`)
            }
        }
        const csv = priceCheckCsv(data.priceCheck)
        let csvFile = path.join(folder, 'price-check.csv')
        try {
            fs.writeFileSync(csvFile, csv)
        } catch {
            // A locked USB stick or read-only share: keep the list next to the backup instead.
            csvFile = path.join(ROOT, 'backups', `price-check-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`)
            fs.writeFileSync(csvFile, csv)
        }

        const priced = data.menu.filter((m) => m.price > 0).length
        console.log('Menu imported:')
        console.log(`  ${data.categories.length} menu categories, ${data.menu.length} menu items (${priced} priced)`)
        console.log(`  ${data.ingredientCategories.length} stock categories, ${data.ingredients.length} stock items (stock 0), ${data.recipes.length} recipe lines`)
        console.log(`  ${photos} photos copied`)
        for (const f of photoFailures) console.log(`  Warning: photo ${f} could not be copied; add it again on the Menu screen.`)
        console.log(`Check the baht prices: ${csvFile} - fix any on the Menu screen.`)
    } finally {
        rl?.close()
        await prisma.$disconnect()
    }
}

main().catch((e) => {
    console.error(e instanceof Refused ? e.message : (e.stack || e))
    process.exitCode = 1
})
