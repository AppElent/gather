---
type: decision
description: Read before changing what the phone does with Groceries without signal, the grocery outbox, `groceryChanges.apply`, or what else may work offline.
version: 1.0.0
status: accepted
date: 2026-12-24
---

# Groceries work offline on the phone

Gather's phone app is **Connected-only**: it needs a live connection for
service data and actions, and promises no cached content or offline writes.
Loyalty cards were the one thing it could show offline, read-only, at the
till ([APP-143](https://linear.app/appelent/issue/APP-143)). Shops often have
no signal, and a shopping list that goes blank in the aisle fails at the one
moment it is needed.
[APP-1255](https://linear.app/appelent/issue/APP-1255) asked for the grocery
list to keep working there.

## Decision

**Groceries are the one exception to Connected-only, and only on the phone.**
Without signal, the phone shows the last synced copy of every grocery list of
the Current Group. It takes four changes: check, uncheck, put back from
Recent, and a free-text add. Nothing else works offline, in Groceries or
anywhere else. The web stays connected-only.

- **The copy.** While connected, the phone keeps every local grocery list of
  the Current Group, with its open rows, its newest 100 checked rows and the
  Group's Recent. They are saved as durable entries in the last-known store
  (`apps/mobile/src/convex/lastKnown.ts`), keyed by account. They survive an
  over-the-air update. They are deleted on confirmed sign-out
  (`clearLastKnown`) and when Convex confirms another account on the phone.
- **The outbox.** Without signal, the four changes go into an ordered outbox
  that survives a restart. They show at once on the list. An add is queued as
  typed and shows "Waiting to sync"; it gets its amount and aisle when it
  syncs. A check and its undo cancel out before anything is sent.
- **Replay.** When Convex is back, the outbox is sent oldest first, one change
  at a time, through `groceryChanges.apply`, modelled on `watchChanges.ts`:
  - each change is its own transaction, and is applied once per change id;
  - the receipt is an `idempotencyKeys` row named `phone:grocery.<kind>:<id>`,
    kept apart from the Watch's `watch:` keys;
  - it runs the same code as `tasks.toggleDone`, `tasks.putBack` and
    `tasks.add`, with the same ownership and access checks;
  - a check is a check, not a toggle, so sending it twice changes nothing.
- **Nothing is dropped silently.** A change the server cannot apply (the item
  was removed, the list is gone, the Member left the household) is reported
  on the list: "1 change not applied: melk was removed". The rest of the
  outbox still applies.
- **Groups stay apart.** Each change names its Group, and the server applies
  it there or not at all. A Group switch never moves a change into another
  Group.
- **Opened without signal.** The auth gate's offline fallback shows the saved
  grocery lists beside the Loyalty cards, and writes to the same outbox. The
  running app sends that outbox once Convex authenticates.

## Consequences

- Connected behaviour is unchanged. The outbox is used only while the Convex
  socket is down.
- No Convex schema change. Receipts reuse `idempotencyKeys`.
- Without signal, the other grocery actions still need the connection:
  composed details (note, aisle, staple, repeat), Put back all, Clear checked
  and Done shopping's clear. Done shopping just leaves.
- An app opened without signal waits for the gate's splash timeout before the
  fallback shows. A list already open when the signal goes shows at once.
- The outbox is not shared with the Watch or Fairway.
- This overrides the offline-readable rule of
  [Convex query caching](../standards/convex-query-caching.md) for Groceries
  only. The local binding in `CODING_STANDARDS.md` records it.
