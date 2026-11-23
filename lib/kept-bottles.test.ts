// Run: node --experimental-strip-types --test lib/kept-bottles.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdsWholeBottle, nextTag } from './kept-bottles.ts'

// Measured stock (Inventory's measure types) and the plain seed both occur on a till.
const chivasMl = { ingredientId: 'chivas', ingredient: { measureType: 'VOLUME', purchaseUnit: 'bottle', purchaseMultiplier: 700, unit: 'bottle' } }
const chivasEach = { ingredientId: 'chivas', ingredient: { measureType: 'EACH', purchaseUnit: 'each', purchaseMultiplier: 1, unit: 'bottle' } }
const soda = { ingredientId: 'soda', ingredient: { measureType: 'EACH', purchaseUnit: 'bottle', purchaseMultiplier: 1, unit: 'bottle' } }
const ice = { ingredientId: 'ice', ingredient: { measureType: 'EACH', purchaseUnit: 'each', purchaseMultiplier: 1, unit: 'kg' } }
// Soda and beer are sold on their own, so they are in the single-serve index.
const sold = new Set(['soda'])

test('a Chivas set holds a whole bottle that can be kept, measured or plain', () => {
    assert.equal(holdsWholeBottle([{ ...soda, quantity: 4 }, { ...chivasMl, quantity: 700 }, { ...ice, quantity: 4000 }], sold), true)
    assert.equal(holdsWholeBottle([{ ...soda, quantity: 4 }, { ...chivasEach, quantity: 1 }, { ...ice, quantity: 4 }], sold), true)
})

test('a beer bucket and a single measure cannot be kept', () => {
    assert.equal(holdsWholeBottle([{ ...soda, quantity: 5 }, { ...ice, quantity: 2 }], sold), false)
    assert.equal(holdsWholeBottle([{ ...chivasMl, quantity: 30 }], sold), false)
})

test('tags count up from the highest, never reuse a number', () => {
    assert.equal(nextTag([]), 'K-001')
    assert.equal(nextTag(['K-009', 'K-013', 'K-011']), 'K-014')
    assert.equal(nextTag(['K-999']), 'K-1000')
})
