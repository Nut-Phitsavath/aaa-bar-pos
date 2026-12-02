/**
 * Database checks for update-shop.ps1. Not meant to be run by hand.
 *
 *   node update-db.js <command> <project root> <result.json> <db> [other db]
 *
 *   info     integrity, applied/failed migrations, tables, open bills
 *   settle   fold the WAL into the file, leaving one self-contained .db
 *   print    a fingerprint of every table, row and value
 *   compare  what the second database lost or changed compared with the first
 *
 * The result goes to a file, not stdout: PowerShell 5.1 mangles piped output.
 * Values are read through SQLite's quote(), because Prisma's raw queries throw
 * on a DATETIME column that holds both numbers and text.
 */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const [command, root, resultFile, dbFile, otherFile] = process.argv.slice(2)
const { PrismaClient } = require(path.join(root, 'node_modules', '@prisma', 'client'))

const id = (name) => `"${name.replace(/"/g, '""')}"`
const text = (value) => `'${value.replace(/'/g, "''")}'`

function open(file) {
    // Never let SQLite create an empty database where one should be.
    if (!fs.existsSync(file)) throw new Error(`No database at ${file}`)
    return new PrismaClient({ datasourceUrl: 'file:' + file.replace(/\\/g, '/') + '?connection_limit=1' })
}

async function tables(db) {
    const rows = await db.$queryRawUnsafe(
        `SELECT CAST(name AS TEXT) AS name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    return rows.map((r) => r.name)
}

async function columns(db, table) {
    const rows = await db.$queryRawUnsafe(
        `SELECT CAST(name AS TEXT) AS name, CAST(pk AS TEXT) AS pk FROM pragma_table_info(${text(table)})`)
    return rows.map((r) => ({ name: r.name, pk: Number(r.pk) }))
}

/** Every row as { column: quoted value }, in key order. */
async function rows(db, table, cols) {
    const select = cols.map((c, i) => `quote(${id(c.name)}) AS c${i}`).join(', ')
    const found = await db.$queryRawUnsafe(`SELECT ${select} FROM ${id(table)}`)
    return found.map((r) => Object.fromEntries(cols.map((c, i) => [c.name, r[`c${i}`]])))
}

async function info(db) {
    const check = await db.$queryRawUnsafe(`SELECT CAST(integrity_check AS TEXT) AS result FROM pragma_integrity_check`)
    const names = await tables(db)
    let migrations = []
    if (names.includes('_prisma_migrations')) {
        migrations = (await db.$queryRawUnsafe(
            `SELECT CAST(migration_name AS TEXT) AS name,
                    CASE WHEN rolled_back_at IS NOT NULL THEN 'rolledback'
                         WHEN finished_at IS NOT NULL THEN 'applied' ELSE 'failed' END AS state
             FROM _prisma_migrations ORDER BY started_at`))
    }
    let openBills = 0
    if (names.includes('TableSession')) {
        const [r] = await db.$queryRawUnsafe(`SELECT CAST(COUNT(*) AS TEXT) AS n FROM TableSession WHERE status <> 'CLOSED'`)
        openBills = Number(r.n)
    }
    return {
        integrity: check.map((r) => r.result).join('; '),
        tables: names.filter((n) => n !== '_prisma_migrations'),
        applied: migrations.filter((m) => m.state === 'applied').map((m) => m.name),
        failed: migrations.filter((m) => m.state === 'failed').map((m) => m.name),
        ingredientHasBaseUnits: names.includes('Ingredient') &&
            (await columns(db, 'Ingredient')).some((c) => c.name === 'measureType'),
        openBills,
    }
}

async function settle(db) {
    await db.$queryRawUnsafe('PRAGMA busy_timeout=5000')
    const [checkpoint] = await db.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE)')
    if (Number(checkpoint.busy) !== 0) throw new Error('Another program is using the database.')
    // Fails while anything else has the file open, so it also proves nothing does.
    const [mode] = await db.$queryRawUnsafe('PRAGMA journal_mode=DELETE')
    if (String(mode.journal_mode).toLowerCase() !== 'delete') throw new Error('Another program is using the database.')
    return { ok: true }
}

async function print(db) {
    const hash = crypto.createHash('sha256')
    const schema = await db.$queryRawUnsafe(
        `SELECT quote(type) || quote(name) || quote(sql) AS s FROM sqlite_master ORDER BY type, name`)
    hash.update(JSON.stringify(schema))
    for (const table of await tables(db)) {
        const found = (await rows(db, table, await columns(db, table))).map((r) => JSON.stringify(r)).sort()
        hash.update(JSON.stringify([table, found]))
    }
    return { fingerprint: hash.digest('hex') }
}

async function compare(before, after) {
    const warnings = []
    const afterTables = new Set(await tables(after))
    for (const table of await tables(before)) {
        if (table === '_prisma_migrations') continue
        const oldCols = await columns(before, table)
        const oldRows = await rows(before, table, oldCols)
        if (!oldRows.length) continue
        if (!afterTables.has(table)) {
            warnings.push(`${table}: the whole table is removed (${oldRows.length} rows)`)
            continue
        }
        const newCols = await columns(after, table)
        const newNames = new Set(newCols.map((c) => c.name))
        for (const c of oldCols.filter((c) => !newNames.has(c.name))) {
            const filled = oldRows.filter((r) => r[c.name] !== 'NULL').length
            if (filled) warnings.push(`${table}.${c.name}: the column is removed (${filled} rows had a value)`)
        }
        const keys = oldCols.filter((c) => c.pk).sort((a, b) => a.pk - b.pk).map((c) => c.name)
        const newRows = await rows(after, table, newCols)
        if (!keys.length || keys.some((k) => !newNames.has(k))) {
            warnings.push(`${table}: rows cannot be matched one by one (${oldRows.length} rows before, ${newRows.length} after)`)
            continue
        }
        const keyOf = (r) => JSON.stringify(keys.map((k) => r[k]))
        const byKey = new Map(newRows.map((r) => [keyOf(r), r]))
        const missing = oldRows.filter((r) => !byKey.has(keyOf(r))).length
        if (missing) warnings.push(`${table}: ${missing} of ${oldRows.length} rows are missing`)
        for (const c of oldCols.filter((c) => newNames.has(c.name))) {
            const changed = oldRows.filter((r) => byKey.has(keyOf(r)) && byKey.get(keyOf(r))[c.name] !== r[c.name]).length
            if (changed) warnings.push(`${table}.${c.name}: the value changes in ${changed} of ${oldRows.length} rows`)
        }
    }
    const broken = async (db) => Number((await db.$queryRawUnsafe(
        `SELECT CAST(COUNT(*) AS TEXT) AS n FROM pragma_foreign_key_check`))[0].n)
    const [was, is] = [await broken(before), await broken(after)]
    if (is > was) warnings.push(`${is - was} new broken links between tables`)
    return { warnings }
}

async function main() {
    const db = open(dbFile)
    const other = otherFile ? open(otherFile) : null
    try {
        const result = await { info, settle, print, compare }[command](db, other)
        fs.writeFileSync(resultFile, JSON.stringify(result))
    } finally {
        await db.$disconnect()
        if (other) await other.$disconnect()
    }
}

main().catch((error) => {
    console.error(error.message)
    process.exit(1)
})
