/**
 * `npm run menu:export [folder]`, on the kip till: writes the menu to a folder
 * (default menu-export/) for `npm run menu:import` on a new baht till.
 *
 * Only reads, so it is safe while the bar is open. Writes menu.json (menu
 * categories, items, stock items, stock categories and recipes, by name) and
 * photos/ (the uploaded photos the items use). No stock amounts, sales,
 * staff, tables or settings. Rules are in menuCopy.js.
 */

const fs = require('node:fs')
const path = require('node:path')
const { buildExport, photoFile } = require('./menuCopy')

const ROOT = path.join(__dirname, '..')

async function main() {
    // A DATABASE_URL already set (tests, a copied database) wins over .env.
    try { process.loadEnvFile(path.join(ROOT, '.env')) } catch { /* no .env */ }
    const { PrismaClient } = require('@prisma/client')
    const prisma = new PrismaClient()
    let exp
    try {
        exp = buildExport({
            categories: await prisma.category.findMany({ orderBy: { displayOrder: 'asc' } }),
            menus: await prisma.menu.findMany({ orderBy: [{ categoryId: 'asc' }, { displayOrder: 'asc' }] }),
            ingredientCategories: await prisma.ingredientCategory.findMany(),
            ingredients: await prisma.ingredient.findMany({ orderBy: { name: 'asc' } }),
            recipes: await prisma.recipe.findMany(),
        })
    } finally {
        await prisma.$disconnect()
    }

    const out = path.resolve(process.argv[2] || path.join(ROOT, 'menu-export'))
    const photos = path.join(out, 'photos')
    fs.mkdirSync(photos, { recursive: true })
    let copied = 0
    const missing = []
    for (const file of new Set(exp.menu.map((m) => photoFile(m.image)).filter(Boolean))) {
        const from = path.join(ROOT, 'public', 'uploads', file)
        if (fs.existsSync(from)) { fs.copyFileSync(from, path.join(photos, file)); copied++ }
        else missing.push(file)
    }
    fs.writeFileSync(path.join(out, 'menu.json'), JSON.stringify(exp, null, 2))

    console.log(`Menu exported to ${out}`)
    console.log(`  ${exp.categories.length} menu categories, ${exp.menu.length} menu items`)
    console.log(`  ${exp.ingredientCategories.length} stock categories, ${exp.ingredients.length} stock items, ${exp.recipes.length} recipe lines`)
    console.log(`  ${copied} photos`)
    for (const file of missing) console.log(`  Warning: photo ${file} is not in public/uploads; that item will show its image path without a picture.`)
    console.log('Put this folder next to IMPORT-MENU.bat on the baht till and double-click it (or: npm run menu:import -- <folder>).')
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1 })
