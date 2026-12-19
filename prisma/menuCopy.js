/**
 * Rules for copying the menu from the kip till to a new baht till, once, at
 * setup (`npm run menu:export` there, `npm run menu:import <folder>` here).
 * No database access: menuExport.js and menuImport.js do that around these.
 *
 * Everything travels by name, never by id: the two tills' ids mean nothing to
 * each other. Stock amounts, sales, staff and settings are not copied.
 */

/** Menu price in baht: nearest 5 ฿, at least 5 ฿. 0 (unpriced) stays 0. */
function toBahtPrice(kip, rate) {
    if (!kip) return 0
    return Math.max(5, Math.round(kip / rate / 5) * 5)
}

/** Stock cost in baht: whole baht, at least 1 ฿ so a cheap item never looks free. 0 stays 0. */
function toBahtCost(kip, rate) {
    if (!kip) return 0
    return Math.max(1, Math.round(kip / rate))
}

/** Kip per 1 baht as typed: a positive number, else null. */
function parseRate(text) {
    const s = String(text ?? '').trim()
    if (!/^\d+(\.\d+)?$/.test(s)) return null
    const n = Number(s)
    return n > 0 ? n : null
}

/** How staff see a name: case and extra spaces don't make it a different item. */
function nameKey(name) {
    return String(name).trim().replace(/\s+/g, ' ').toLowerCase()
}

/** The names whose nameKey already appeared earlier in the list. */
function findDuplicates(names) {
    const seen = new Set()
    const dups = []
    for (const n of names) {
        const k = nameKey(n)
        if (seen.has(k)) dups.push(n)
        else seen.add(k)
    }
    return dups
}

/** Prisma rows from the kip till -> the menu.json shape (names, no ids, no stock amounts). */
function buildExport({ categories, menus, ingredientCategories, ingredients, recipes }) {
    const catName = new Map(categories.map((c) => [c.id, c.name]))
    const ingCatName = new Map(ingredientCategories.map((c) => [c.id, c.name]))
    const menuName = new Map(menus.map((m) => [m.id, m.name]))
    const ingName = new Map(ingredients.map((i) => [i.id, i.name]))
    return {
        version: 1,
        exportedAt: new Date().toISOString(),
        categories: categories.map((c) => ({ name: c.name, station: c.station, displayOrder: c.displayOrder })),
        menu: menus.map((m) => ({
            name: m.name,
            localName: m.localName,
            description: m.description,
            isAvailable: m.isAvailable,
            displayOrder: m.displayOrder,
            price: m.price,
            image: m.image,
            category: catName.get(m.categoryId),
        })),
        ingredientCategories: ingredientCategories.map((c) => ({ name: c.name })),
        ingredients: ingredients.map((i) => ({
            name: i.name,
            unit: i.unit,
            measureType: i.measureType,
            baseUnit: i.baseUnit,
            purchaseUnit: i.purchaseUnit,
            purchaseMultiplier: i.purchaseMultiplier,
            minStock: i.minStock,
            maxStock: i.maxStock,
            minStockSub: i.minStockSub,
            cost: i.cost,
            category: i.categoryId ? ingCatName.get(i.categoryId) : null,
        })),
        recipes: recipes.map((r) => ({ menu: menuName.get(r.menuId), ingredient: ingName.get(r.ingredientId), quantity: r.quantity })),
    }
}

/**
 * One line per item + ingredient, as the database requires. An older kip till can
 * hold the same pair twice and deducts both on a sale, so the amounts are added.
 */
function mergeRecipes(recipes) {
    const byPair = new Map()
    for (const r of recipes) {
        const key = JSON.stringify([nameKey(r.menu), nameKey(r.ingredient)])
        const line = byPair.get(key)
        if (line) line.quantities.push(r.quantity)
        else byPair.set(key, { menu: r.menu, ingredient: r.ingredient, quantities: [r.quantity] })
    }
    const lines = [...byPair.values()]
    return {
        recipes: lines.map(({ quantities, ...r }) => ({ ...r, quantity: quantities.reduce((a, b) => a + b, 0) })),
        mergedRecipes: lines.filter((l) => l.quantities.length > 1),
    }
}

/** The export with prices and costs in baht, plus the list staff check. Throws DUPLICATE_NAMES. */
function convertForImport(exp, rate) {
    const dups = [
        ...findDuplicates(exp.categories.map((c) => c.name)),
        ...findDuplicates(exp.ingredientCategories.map((c) => c.name)),
        ...findDuplicates(exp.menu.map((m) => m.name)),
        ...findDuplicates(exp.ingredients.map((i) => i.name)),
    ]
    if (dups.length) throw new Error(`DUPLICATE_NAMES: ${dups.join(', ')}`)
    const menu = exp.menu.map((m) => ({ ...m, price: toBahtPrice(m.price, rate) }))
    return {
        ...exp,
        ...mergeRecipes(exp.recipes),
        menu,
        ingredients: exp.ingredients.map((i) => ({ ...i, cost: toBahtCost(i.cost, rate) })),
        priceCheck: exp.menu.map((m, n) => ({ name: m.name, kip: m.price, baht: menu[n].price })),
    }
}

function csvField(v) {
    const s = String(v)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** item, kip price, baht price - with a BOM so Excel reads the Lao names as UTF-8. */
function priceCheckCsv(rows) {
    const lines = ['Item,Kip price,Baht price', ...rows.map((r) => [r.name, r.kip, r.baht].map(csvField).join(','))]
    return '﻿' + lines.join('\r\n') + '\r\n'
}

/** The uploaded file behind an item's image, or null for a placeholder or anything odd. */
function photoFile(image) {
    const m = /^\/(?:api\/)?uploads\/(.+)$/.exec(image ?? '')
    if (!m) return null
    const file = m[1]
    if (/[/\\]/.test(file) || file.includes('..')) return null
    return file
}

module.exports = { toBahtPrice, toBahtCost, parseRate, nameKey, findDuplicates, buildExport, convertForImport, priceCheckCsv, photoFile }
