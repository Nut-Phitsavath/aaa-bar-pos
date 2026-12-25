// Refusals a till only meets when its screen is behind: somebody else got there first.
const TAKEN = [
    'BILL_ALREADY_SETTLED', 'SESSION_ALREADY_CLOSED', 'SESSION_NOT_OPEN', 'NOTHING_TO_VOID', 'REFUND_ALREADY_VOIDED',
    'NOTHING_OUTSTANDING', 'ALREADY_REVERSED', 'ALREADY_CHARGED', 'ALREADY_KEPT', 'ALREADY_CANCELLED', 'LINE_VOIDED',
    'ORDER_CANCELLED', 'MORE_THAN_ORDERED', 'LINE_NOT_ON_BILL', 'There is already an open shift', 'SHIFT_ALREADY_CLOSED',
]

/** The server's refusal as staff should read it; any other code comes back as it was. */
export const refusalText = (code: string | undefined, t: Record<string, string>) =>
    code && TAKEN.includes(code) ? t.other_till_first : code
