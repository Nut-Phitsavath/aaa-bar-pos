/**
 * First-time setup on the bar's till: the Owner account, and nothing else.
 *
 * The till starts empty - no menu, no tables, no sales, no test staff. The
 * owner enters the menu (or it is imported from SambaPOS) and builds the floor
 * plan in the app. What the app cannot start without is someone who can sign
 * in, so this creates the Owner (username "admin") with a PIN typed here, on
 * the till, by the person who will use it.
 *
 * On a clone of the repo (how the bar's till is set up) this is the whole of
 * first-time setup, as `npm run setup`:
 *   1. .env: writes it, or fills in what it lacks - DATABASE_URL, a
 *      SESSION_SECRET of this till's own, and POS_TILL=1, which stops the
 *      test-data scripts running here (notOnTill.js). Values already there,
 *      such as OnePay keys, are kept.
 *   2. builds the database, or brings it up to date (prisma migrate deploy)
 *   3. the shop's currency: Lao kip or Thai baht (Settings key `currency`)
 *   4. how it keeps stock: one figure, or Big + Small warehouse (Settings key `stock_mode`)
 *   5. the Owner and their PIN
 *
 * It never deletes anything: before this, first-time setup wiped and
 * re-seeded on "type YES", which on a live till is the whole night's takings
 * gone. Run again later and it just brings the Owner back - resets the PIN and
 * makes "admin" an active Owner again - and on a till with sales it skips the
 * currency and stock questions.
 *
 *   npm run setup                                  asks for the PIN (twice, hidden)
 *   OWNER_PIN=4821 node prisma/setupFirstInstall.js   (for scripted installs/tests)
 *   SHOP_CURRENCY=THB ...                          skips the currency question
 *   SHOP_STOCK=two ...                             skips the stock question (single or two)
 *
 * The currency is chosen once. Prices are stored as plain numbers in it and
 * nothing converts them, so a till that already has a currency keeps it.
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const readline = require('node:readline')
const bcrypt = require('bcryptjs')

const ROOT = path.join(__dirname, '..')

/** Fill in what .env lacks; keep everything it has. */
function ensureEnv() {
    const file = path.join(ROOT, '.env')
    let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    const added = []
    const need = (key, value, good) => {
        const line = new RegExp(`^${key}=(.*)$`, 'm')
        const found = text.match(line)
        if (found && good(found[1].trim().replace(/^"(.*)"$/, '$1'))) return
        const entry = `${key}="${value}"`
        text = found ? text.replace(line, entry) : text + (text && !text.endsWith('\n') ? '\n' : '') + entry + '\n'
        added.push(key)
    }
    need('DATABASE_URL', 'file:./dev.db', (v) => v !== '')
    // .env.example ships SESSION_SECRET="", and without one nobody can sign in.
    need('SESSION_SECRET', crypto.randomBytes(48).toString('base64url'), (v) => v.length >= 32)
    need('POS_TILL', '1', (v) => v !== '')
    if (added.length) {
        fs.writeFileSync(file, text)
        console.log(`.env: wrote ${added.join(', ')}.`)
    }
}

/** The prisma CLI by path: in the deploy package there is no node_modules/.bin for npx. */
function migrate() {
    console.log('Building the database (prisma migrate deploy)...')
    const cli = path.join(ROOT, 'node_modules', 'prisma', 'build', 'index.js')
    const run = spawnSync(process.execPath, [cli, 'migrate', 'deploy'], { cwd: ROOT, stdio: 'inherit' })
    if (run.status !== 0) throw new Error('Building the database failed - see above. Nothing else was done.')
}

let prisma

// The seed's PINs are printed in README.md; an Owner using one of them has a
// PIN anyone with the repo knows.
const PUBLISHED_TEST_PINS = new Set(['1675', '2468', '3978', '2267'])

function pinProblem(pin) {
    if (!/^\d{4,8}$/.test(pin)) return 'Use 4 to 8 digits.'
    if (PUBLISHED_TEST_PINS.has(pin)) return 'That is one of the test PINs in the README - choose another.'
    if (/^(\d)\1+$/.test(pin)) return 'All the same digit is too easy to guess - choose another.'
    return null
}

/** Ask without echoing the digits (a "*" per key instead). */
function askHidden(question) {
    return new Promise((resolve, reject) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
        rl.stdoutMuted = true
        rl._writeToOutput = (s) => {
            if (!rl.stdoutMuted || s.includes(question)) rl.output.write(s)
            else rl.output.write(s.replace(/[^\r\n]/g, '*'))
        }
        // No keyboard (input piped and ended): stop, rather than wait forever
        // or loop on empty answers.
        let answered = false
        rl.on('close', () => { if (!answered) reject(new Error('No PIN was entered - nothing was changed.')) })
        rl.question(question, (answer) => { answered = true; rl.close(); process.stdout.write('\n'); resolve(answer.trim()) })
    })
}

/** Ask with the answer shown (a menu choice, not a secret). */
function ask(question) {
    return new Promise((resolve, reject) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
        let answered = false
        rl.on('close', () => { if (!answered) reject(new Error('No answer was entered - nothing was changed.')) })
        rl.question(question, (answer) => { answered = true; rl.close(); resolve(answer.trim()) })
    })
}

/** Kip ('LAK') or baht ('THB'). Asked once; a till that has one keeps it. */
async function chooseCurrency() {
    const existing = await prisma.setting.findUnique({ where: { key: 'currency' } })
    if (existing) {
        console.log(`Currency: ${existing.value === 'THB' ? 'Thai baht' : 'Lao kip'} (already set, kept).`)
        return
    }
    let currency = (process.env.SHOP_CURRENCY || '').trim().toUpperCase()
    if (currency && currency !== 'LAK' && currency !== 'THB') {
        throw new Error('SHOP_CURRENCY: use LAK or THB.')
    }
    while (!currency) {
        console.log('')
        console.log('Which currency does this shop set its prices in?')
        console.log('  1 = Lao kip (LAK)')
        console.log('  2 = Thai baht (THB)   OnePay QR is still charged in kip, at the rate set in Settings')
        const answer = await ask('Type 1 or 2: ')
        if (answer === '1') currency = 'LAK'
        else if (answer === '2') currency = 'THB'
        else console.log('Type 1 or 2.')
    }
    await prisma.setting.create({ data: { key: 'currency', value: currency } })
    console.log(`Currency: ${currency === 'THB' ? 'Thai baht' : 'Lao kip'}. This cannot be changed later.`)
}

/** One stock figure or Big + Small warehouse (Settings `stock_mode`). Asked once; a till that has one keeps it, and Settings can change it later. */
async function chooseStockMode({ prisma, env, ask, log }) {
    const existing = await prisma.setting.findUnique({ where: { key: 'stock_mode' } })
    if (existing) {
        log(`Stock: ${existing.value === 'two' ? 'Big + Small warehouse' : 'one stock figure'} (already set, kept).`)
        return existing.value
    }
    let mode = (env.SHOP_STOCK || '').trim().toLowerCase()
    if (mode && mode !== 'single' && mode !== 'two') {
        throw new Error('SHOP_STOCK: use single or two.')
    }
    while (!mode) {
        log('')
        log('How does this shop keep stock?')
        log('  1 = One stock figure (default)')
        log('  2 = Big + Small warehouse (deliveries into Big, refill Small daily)')
        const answer = await ask('Type 1 or 2, or press Enter for 1: ')
        if (answer === '' || answer === '1') mode = 'single'
        else if (answer === '2') mode = 'two'
        else log('Type 1 or 2.')
    }
    await prisma.setting.create({ data: { key: 'stock_mode', value: mode } })
    log(`Stock: ${mode === 'two' ? 'Big + Small warehouse' : 'one stock figure'}. Settings can change it later.`)
    return mode
}

async function choosePin() {
    if (process.env.OWNER_PIN) {
        const problem = pinProblem(process.env.OWNER_PIN)
        if (problem) throw new Error(`OWNER_PIN: ${problem}`)
        return process.env.OWNER_PIN
    }
    for (;;) {
        const pin = await askHidden('Choose the Owner PIN (4-8 digits): ')
        const problem = pinProblem(pin)
        if (problem) { console.log(problem); continue }
        const again = await askHidden('Type it again: ')
        if (again !== pin) { console.log('The two did not match - try again.'); continue }
        return pin
    }
}

async function main() {
    ensureEnv()
    migrate()
    // Read .env ourselves: the client only does if .env existed when `npm ci`
    // generated it, which on a fresh clone it did not.
    process.loadEnvFile(path.join(ROOT, '.env'))
    const { PrismaClient } = require('@prisma/client')
    prisma = new PrismaClient()

    // On a till with sales this only brings the Owner back (lost PIN, or the
    // Owner was deactivated or demoted); it touches no sale and no setting.
    const sales = await prisma.order.count()
    if (sales > 0) {
        console.log(`This till already has ${sales} order(s): only the Owner sign-in will be reset.`)
    } else {
        await chooseCurrency()
        await chooseStockMode({ prisma, env: process.env, ask, log: console.log })
    }
    const pin = await choosePin()
    const hash = await bcrypt.hash(pin, 10)
    const existing = await prisma.user.findUnique({ where: { username: 'admin' } })
    if (existing) {
        await prisma.user.update({ where: { username: 'admin' }, data: { pin: hash, role: 'ADMIN', isActive: true } })
        console.log('Owner PIN reset.')
    } else {
        await prisma.user.create({ data: { name: 'Owner', username: 'admin', role: 'ADMIN', pin: hash } })
        console.log('Owner account created.')
    }
    console.log('')
    console.log('Sign in as "Owner" with that PIN, then:')
    console.log('  - Settings: shop name, receipt footer, bank QR (and the kip rate on a baht shop)')
    console.log('  - User Management: managers, staff and waiters')
    console.log('  - Menu, and Tables -> Manage floor')
}

// Run as a script; loaded by lib/setup-stock-mode.test.ts it only lends chooseStockMode.
if (require.main === module) {
    main()
        .catch((e) => { console.error(e.message || e); process.exitCode = 1 })
        .finally(() => prisma?.$disconnect())
}

module.exports = { chooseStockMode }
