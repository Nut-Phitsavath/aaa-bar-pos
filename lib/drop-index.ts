/**
 * Where a dragged row or tile lands, from boxes measured once at pick-up.
 *
 * The index is into the list WITHOUT the dragged item, which is what
 * moveInList(list, from, to) expects. Pure, so the drag hook and its tests
 * agree on the arithmetic.
 */

export type Box = { left: number; top: number; width: number; height: number }

/** A vertical list: the dragged row goes below every row whose middle is above the pointer. */
export function listDropIndex(boxes: Box[], from: number, y: number): number {
    let to = 0
    boxes.forEach((b, i) => { if (i !== from && y > b.top + b.height / 2) to++ })
    return to
}

/**
 * A wrapping grid: the nearest tile to the pointer, then before or after it by
 * which half the pointer is on. Also says which tile and side, for the marker.
 */
export function gridDropIndex(boxes: Box[], from: number, x: number, y: number): { index: number; near: number; after: boolean } {
    let near = -1
    let best = Infinity
    boxes.forEach((b, i) => {
        if (i === from) return
        const d = Math.hypot(x - (b.left + b.width / 2), y - (b.top + b.height / 2))
        if (d < best) { best = d; near = i }
    })
    if (near < 0) return { index: from, near: from, after: false }
    const after = x > boxes[near].left + boxes[near].width / 2
    const index = near + (after ? 1 : 0) - (near > from ? 1 : 0)
    return { index, near, after }
}
