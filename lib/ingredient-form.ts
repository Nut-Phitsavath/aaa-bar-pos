/**
 * What may still be changed about an ingredient, and by whom.
 *
 * "Stock has moved" means at least one StockTransaction row references this
 * ingredient - not that stock is non-zero. An ingredient received and fully
 * consumed is back at zero and must stay locked, because the rows recording
 * that consumption were computed with the old multiplier.
 *
 * Pure: the form greys the control and the route refuses the write, and both
 * have to agree about when. Re-implementing the role list in the component is
 * how a form and its endpoint start disagreeing.
 */

import { canOverrideUnits, type Access } from './access.ts'

export type EditCheck ={ ok: true } | { ok: false; reason: string }

export function canEditUnits(input: { hasMovements: boolean; access: Access | null | undefined }): EditCheck {
    if (!input.hasMovements) return { ok: true }
    // A manager can still fix a genuinely wrong first entry. It is logged by
    // the ordinary update path; what it must not be is quiet and universal.
    if (input.access && canOverrideUnits(input.access)) return { ok: true }
    return { ok: false, reason: 'UNITS_LOCKED_AFTER_MOVEMENT' }
}
