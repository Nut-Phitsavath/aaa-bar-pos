# Samba-style ordering (no Send button)

Date: 2026-12-04 · Size: small change · Status: approved

## Why

Client feedback (AAA bar, moving from SambaPOS): too many taps per round during
a rush. Today: tap table → tap items into the cart → tap "Send order → Table".
They want tapping an item to be the order, like SambaPOS.

## Goals

- Tapping an item puts it on the bill as a **new** line. No Send button.
- New lines are sent (saved as a round, exactly as the Send button does today)
  automatically:
  - on every way out of the table: Back to tables, Print bill, Settle, Hold,
    switching table;
  - after **30 seconds** with no taps on the table.
- Until sent, a new line can still be removed or changed for free (no void).

## Non-goals

- How the bill prints (preview step, Windows print dialog). Discussed next,
  separately.
- Dockets: none print. Docket printer addresses in Settings stay blank, which
  already means nothing is attempted. No code change.
- Database, API and till update steps: unchanged. Normal pull + build.

## Anti-goals

- A wrong tap must not need a manager void (that is why we don't send per tap).
- A round must not be silently lost or left unsent when staff walk away.

## Approaches

- **A. Send on leaving the table (chosen).** Keep the client-side cart; call the
  existing send on every exit and on a 30 s idle timer. Till screen only.
  Trade-off: other tills don't see unsent lines (same as SambaPOS).
- B. Save each tap to the DB as "new", confirm on leaving. Other tills see lines
  at once and a crash loses nothing, but needs a schema change and a till
  migration. Rejected: the idle timer covers most of the risk.
- C. Send on every tap. Rejected by the user: every mistake becomes a void.

## Decided

- The duplicate-order popup (`recentDuplicates` / "send anyway") is removed, with
  its e2e test. SambaPOS has no such check and requirement #5 only asks for
  void-with-reason and an audit trail, which stay. The AAA checklist row for the
  warning needs telling the client.
- Sending reuses `performSend` in `app/pos/page.tsx` (same POST /api/orders).

## Left to the builder

- Finding every exit from the table screen and routing it through one
  "send pending, then go" step; how the 30 s timer resets.
- How new lines look on the bill versus sent ones (keep the current cart styling
  unless it reads wrong).
- e2e tests that tap "Send order" move to the new flow; one new test checks that
  leaving the table sends the round.
