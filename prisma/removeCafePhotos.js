/**
 * One-time cleanup for a till installed before the cafe's photos left git.
 * UPDATE-SHOP.bat keeps every photo in public/uploads, so it keeps those too.
 *
 * Lists the photos below that no menu item or setting uses, then deletes them
 * only after Y. Photos the shop uploaded itself are never on the list. Only
 * reads the database. Run it with scripts\remove-cafe-photos.bat.
 */

const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const UPLOADS = path.join(ROOT, 'public', 'uploads')

const SHIPPED = `
1788440539488-beer-lao.jpg
Acai-berry-Smoothie.jpg
Americano.jpeg
Apple-Kale-Smoothie.jpg
Blueberry-Smoothie.jpg
Chocolate-Choux-cream.jpg
Chocolate-Macadamia-Cake.jpg
Egg-White-Sandwich.jpg
Iced-Oat-Milk-Latte.png
Oreo-smoothie.jpg
Red-Velvet-Cake.jpg
Rose-Latte.jpg
Strawberry-Matcha-LatteI.jpg
Strawberry-shortcake.jpg
Strawberry-smoothie.jpg
Yuzu-Soda.jpeg
apple-green-mixed-smoothie.jpg
apple-soda.jpg
avocado-banana-smoothie.jpg
avocado-blend.jpg
banana-caramel-cake.jpeg
banoffee.jpg
basque-brunt-cheesecake.jpg
blue-sky-smoothie.jpg
blueberry-cheesepie.jpg
cacao.jpg
cappuccino.jpg
carrot-cake.jpg
chco-raisin.png
chicken-currey-pie.jpg
chicken-curry-puff.jpg
choco-cake-dark.jpg
choco-cake-grape.jpg
chocolate-cake-old.jpg
chocolate-cake.jpg
chocolate-cream-bun.jpg
chocolate-tart.jpg
coconut-americano.jpg
coconut-cake.jpg
coconut-matcha.jpg
cranberry-smoothie.jpg
cream-steamed-bun.jpg
dark-choc-100.png
dark-choc-70.png
dark-choc-mac.png
eclair-choc.jpg
eclair-custard.jpg
espresso-almond-milk.jpg
espresso.jpg
fresh-milk-cream-bun.jpg
green-tea.jpg
honey-americano.jpg
honey-lemon-matcha.jpg
honey-lemon.jpg
latte.jpg
lemon-cheesecake.jpg
marcha-banoffee.png
marcha-oreo-cake.jpg
matcha-banoffee.jpeg
matcha-latte-almond-milk.jpg
matcha-latte.jpg
matcha-oreo-cake.jpg
micned-pork-steamed-bun.jpg
milk-choc.png
milk-choco-cake.jpg
milk-choux-cream.jpg
mixed-berry-smoothie.jpg
mixed-berry-spread.jpg
mocha.jpg
mulberry-juice.jpg
mung-bean-puff.png
mushroom-black-pepper-pie.jpeg
orange-americano.png
orange-cake.jpg
orange-matcha.jpg
orange-spread.jpg
peach-lemon-soda.jpeg
pineapple-curry-puff.jpg
pineapple-pie.jpg
pomegranate-juice.jpg
pork-seaweed-bun.jpg
premium-latte-almond-milk.jpg
pure-matcha.png
raisin-bun.jpg
sourdough-cranberry-walnut.jpg
sourdough-quinoa-sesame.jpg
sourdough-whole-wheat.jpg
steamed-bun.jpg
thai-tea.jpg
traditional-sandwich.jpg
yuzu-americano.png
yuzu-honey-lemon.jpg
`.trim().split('\n')

/** The shipped photos in `files` whose name appears in none of `texts` (menu images, settings). */
function unusedShipped(files, texts) {
    const shipped = new Set(SHIPPED)
    const used = texts.filter(Boolean).join('\n').toLowerCase()
    return files.filter((f) => shipped.has(f) && !used.includes(f.toLowerCase()))
}

async function main() {
    // A DATABASE_URL already set (tests, a copied database) wins over .env.
    try { process.loadEnvFile(path.join(ROOT, '.env')) } catch { /* no .env */ }
    const { PrismaClient } = require('@prisma/client')
    const prisma = new PrismaClient()
    let texts
    try {
        const menus = await prisma.menu.findMany({ select: { image: true } })
        const settings = await prisma.setting.findMany({ select: { value: true } })
        texts = [...menus.map((m) => m.image), ...settings.map((s) => s.value)]
    } finally {
        await prisma.$disconnect()
    }

    const files = fs.existsSync(UPLOADS) ? fs.readdirSync(UPLOADS) : []
    const remove = unusedShipped(files, texts)
    const inUse = files.filter((f) => SHIPPED.includes(f)).length - remove.length
    if (inUse) console.log(`${inUse} old photo(s) are used by the menu or settings and are kept.`)
    if (!remove.length) { console.log('No unused cafe photos here. Nothing to delete.'); return }

    for (const f of remove) console.log(`  ${f}`)
    const rl = require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question(`Delete these ${remove.length} photos? Type Y for yes, or just Enter for no: `)
    rl.close()
    if (!/^\s*y(es)?\s*$/i.test(answer)) { console.log('Nothing was deleted.'); return }
    for (const f of remove) fs.unlinkSync(path.join(UPLOADS, f))
    console.log(`Deleted ${remove.length} photos.`)
}

module.exports = { SHIPPED, unusedShipped }

if (require.main === module) main().catch((e) => { console.error(e.message || e); process.exitCode = 1 })
