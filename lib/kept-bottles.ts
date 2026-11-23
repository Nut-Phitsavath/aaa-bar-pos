/**
 * Kept bottles (D5): the rest of a set's bottle, kept on the shelf for the
 * customer to finish another night.
 *
 * Pure functions, no Prisma, so the bill and the keep route answer "can this be
 * kept?" the same way.
 */

/** How long a bottle is kept, from keeping or from the last extension. */
export const KEEP_DAYS = 30

type RecipeLine = {
    ingredientId: string
    quantity: number
    ingredient: { measureType: string; purchaseUnit: string; purchaseMultiplier: number; unit: string }
}

/**
 * Whether a set hands over a whole bottle of spirit - the only thing worth
 * keeping. Sodas and beer are bottles too, but nobody keeps half a soda: they
 * are sold one at a time, so `soldSingly` (the single-serve index from
 * lib/packages) rules them out. A bottle is either measured in ml (700 of a
 * 700ml bottle) or, on plain seeded stock, counted as 1 "bottle".
 */
export function holdsWholeBottle(recipe: RecipeLine[], soldSingly: { has(id: string): boolean }): boolean {
    return recipe.some(({ ingredientId, quantity, ingredient: i }) => {
        if (soldSingly.has(ingredientId)) return false
        if (i.purchaseUnit !== 'bottle' && i.unit !== 'bottle') return false
        return i.measureType === 'VOLUME' ? quantity >= i.purchaseMultiplier : quantity >= 1
    })
}

/** The number written on the next bottle: one past the highest ever used. */
export function nextTag(tags: string[]): string {
    const highest = Math.max(0, ...tags.map((t) => Number(t.replace(/^K-/, '')) || 0))
    return `K-${String(highest + 1).padStart(3, '0')}`
}
