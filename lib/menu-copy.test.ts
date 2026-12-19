// Run: node --experimental-strip-types --test lib/menu-copy.test.ts
//
// Copying the menu from the kip till to a new baht till: the rules for prices,
// costs, names and photos. The scripts around them are in scripts/menu-copy.itest.mjs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const {
    toBahtPrice, toBahtCost, parseRate, findDuplicates, buildExport,
    convertForImport, priceCheckCsv, photoFile,
} = createRequire(import.meta.url)('../prisma/menuCopy.js')

/** A small kip till: two categories, two items, two stock items, one recipe. */
function kipTill() {
    return {
        categories: [
            { id: 'c1', name: 'Spirits', station: 'BAR', displayOrder: 0 },
            { id: 'c2', name: 'Soft', station: 'BAR', displayOrder: 1 },
        ],
        menus: [
            { id: 'm1', name: 'Gin Tonic', localName: 'ຈິນໂທນິກ', description: null, isAvailable: true, displayOrder: 0, price: 25000, image: '/placeholder.svg', categoryId: 'c1' },
            { id: 'm2', name: 'Coke', localName: null, description: 'can', isAvailable: false, displayOrder: 0, price: 0, image: '/api/uploads/coke.jpg', categoryId: 'c2' },
        ],
        ingredientCategories: [{ id: 'ic1', name: 'Spirits' }],
        ingredients: [
            { id: 'i1', name: 'Gin (bottle)', unit: 'bottle', measureType: 'VOLUME', baseUnit: 'ml', purchaseUnit: 'bottle', purchaseMultiplier: 700, minStock: 2, maxStock: 10, minStockSub: 1, maxStockSub: 4, cost: 1150000, categoryId: 'ic1', mainStock: 3, subStock: 5 },
            { id: 'i2', name: 'Tonic', unit: 'can', measureType: 'EACH', baseUnit: 'each', purchaseUnit: 'each', purchaseMultiplier: 1, minStock: 6, maxStock: 48, minStockSub: 0, maxStockSub: 0, cost: 200, categoryId: null, mainStock: 0, subStock: 12 },
        ],
        recipes: [{ id: 'r1', menuId: 'm1', ingredientId: 'i1', quantity: 45 }],
    }
}

function expWithTwo(a: string, b: string) {
    const exp = buildExport(kipTill())
    exp.menu[0].name = a
    exp.menu[1].name = b
    return exp
}

test('menu prices round to 5 baht, never below 5, 0 stays unpriced', () => {
    assert.equal(toBahtPrice(25000, 690), 35)   // 36.2
    assert.equal(toBahtPrice(3000, 690), 5)     // 4.3 -> min 5
    assert.equal(toBahtPrice(240000, 690), 350) // 347.8
    assert.equal(toBahtPrice(0, 690), 0)
})

test('costs round to whole baht, at least 1 when not 0', () => {
    assert.equal(toBahtCost(1150000, 690), 1667)
    assert.equal(toBahtCost(200, 690), 1)
    assert.equal(toBahtCost(0, 690), 0)
})

test('a rate must be a positive number', () => {
    assert.equal(parseRate('690'), 690)
    assert.equal(parseRate(' 690.5 '), 690.5)
    for (const bad of ['0', '-5', 'abc', '', '690abc', 'Infinity']) assert.equal(parseRate(bad), null, bad)
})

test('names that differ in case or spaces are duplicates', () => {
    assert.deepEqual(findDuplicates(['Beer Lao', 'beer  lao ', 'Coke']), ['beer  lao '])
})

test('recipes travel by name and survive the round trip', () => {
    const exp = JSON.parse(JSON.stringify(buildExport(kipTill())))
    assert.equal(exp.version, 1)
    assert.deepEqual(exp.recipes, [{ menu: 'Gin Tonic', ingredient: 'Gin (bottle)', quantity: 45 }])
    assert.equal(exp.menu[0].category, 'Spirits')
    assert.equal(exp.ingredients[0].category, 'Spirits')
    assert.equal(exp.ingredients[1].category, null)
    assert.ok(!JSON.stringify(exp).includes('"id"'), 'no ids in the export')
    assert.ok(!JSON.stringify(exp).includes('Stock":3'), 'no stock amounts in the export')
})

test('convertForImport turns prices and costs into baht and lists them for checking', () => {
    const out = convertForImport(buildExport(kipTill()), 690)
    assert.equal(out.menu[0].price, 35)
    assert.equal(out.menu[1].price, 0)
    assert.equal(out.ingredients[0].cost, 1667)
    assert.equal(out.ingredients[1].cost, 1)
    assert.equal(out.ingredients[0].minStock, 2)
    assert.equal(out.ingredients[0].minStockSub, 1)
    assert.deepEqual(out.priceCheck, [
        { name: 'Gin Tonic', kip: 25000, baht: 35 },
        { name: 'Coke', kip: 0, baht: 0 },
    ])
})

test('convertForImport refuses duplicate names instead of guessing', () => {
    assert.throws(() => convertForImport(expWithTwo('Coke', 'coke'), 690), /DUPLICATE_NAMES: .*coke/)
})

test('stock categories that differ only in case are duplicates too', () => {
    const exp = buildExport(kipTill())
    exp.ingredientCategories.push({ name: 'spirits ' })
    assert.throws(() => convertForImport(exp, 690), /DUPLICATE_NAMES: spirits/)
})

test('the price list opens in Excel with Lao intact', () => {
    const csv = priceCheckCsv([{ name: 'ເບຍລາວ, large', kip: 25000, baht: 35 }, { name: 'Say "hi"', kip: 0, baht: 0 }])
    assert.ok(csv.startsWith('﻿Item,Kip price,Baht price\r\n'))
    assert.ok(csv.includes('"ເບຍລາວ, large",25000,35\r\n'))
    assert.ok(csv.includes('"Say ""hi""",0,0'))
})

test('only uploaded photos are copied, and only plain file names', () => {
    assert.equal(photoFile('/api/uploads/a1.jpg'), 'a1.jpg')
    assert.equal(photoFile('/uploads/a1.jpg'), 'a1.jpg')
    assert.equal(photoFile('/placeholder.svg'), null)
    assert.equal(photoFile('/api/uploads/../.env'), null)
    assert.equal(photoFile('/api/uploads/..'), null)
    assert.equal(photoFile('/api/uploads/a\\b.jpg'), null)
    assert.equal(photoFile(null), null)
})

test('an ingredient listed twice on one item becomes one line with the amounts added', () => {
    const exp = buildExport(kipTill())
    exp.recipes.push({ menu: 'Gin Tonic', ingredient: 'Tonic', quantity: 1 }, { menu: 'Gin Tonic', ingredient: 'Gin (bottle)', quantity: 30 })
    const data = convertForImport(exp, 690)
    assert.deepEqual(data.recipes, [
        { menu: 'Gin Tonic', ingredient: 'Gin (bottle)', quantity: 75 },
        { menu: 'Gin Tonic', ingredient: 'Tonic', quantity: 1 },
    ])
    assert.deepEqual(data.mergedRecipes, [{ menu: 'Gin Tonic', ingredient: 'Gin (bottle)', quantities: [45, 30] }])
})
