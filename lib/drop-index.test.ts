// Run: node --experimental-strip-types --test lib/drop-index.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listDropIndex, gridDropIndex } from './drop-index.ts'

// Four 60px rows stacked from y=0.
const rows = [0, 60, 120, 180].map((top) => ({ left: 0, top, width: 300, height: 60 }))

test('list: dragging row 0 below the middle of row 2 lands it at index 2', () => {
    assert.equal(listDropIndex(rows, 0, 155), 2)
})

test('list: dragging the last row above everything lands it first', () => {
    assert.equal(listDropIndex(rows, 3, -10), 0)
})

test('list: staying inside its own slot keeps the index', () => {
    assert.equal(listDropIndex(rows, 1, 85), 1)
})

// Three 100px tiles per row, two rows.
const tiles = [0, 1, 2, 3, 4, 5].map((i) => ({ left: (i % 3) * 112, top: Math.floor(i / 3) * 112, width: 100, height: 100 }))

test('grid: dropping tile 0 on the right half of tile 4 puts it after tile 4', () => {
    assert.equal(gridDropIndex(tiles, 0, 112 + 90, 112 + 50).index, 4)
})

test('grid: dropping tile 5 on the left half of tile 0 puts it first', () => {
    assert.equal(gridDropIndex(tiles, 5, 10, 50).index, 0)
})

test('grid: just before its right-hand neighbour is no move', () => {
    assert.equal(gridDropIndex(tiles, 1, 224 + 10, 50).index, 1)
})
