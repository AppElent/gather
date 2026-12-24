---
type: decision
description: Read before changing what the phone does with Groceries without signal, the grocery outbox, `groceryChanges.apply`, or what else may work offline.
version: 1.1.0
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
  (`apps/mobile/src/convex/lastKnown.ts`), keyed by account and by the
  Group's id, which a rename keeps. They survive an over-the-air update. They
  are deleted on confirmed sign-out (`clearLastKnown`), when Convex confirms
  another account on the phone, and when Convex says the account is no longer
  a Member of the Group, for every Group the phone kept, not only the
  current one. The copy and the outbox carry a shape version; one of an
  older shape is not read. The first shipped shape is version 2: version 1
  only ever ran on development and preview builds before this decision
  merged, so no
  phone holds a version 1 outbox to migrate.
- **The outbox.** Without signal, the four changes go into an ordered outbox
  that survives a restart. They show at once on the list. An add is queued as
  typed and shows "Waiting to sync"; it gets its amount and aisle when it
  syncs. A check and its undo cancel out before anything is sent, and an add
  taken back with Undo leaves the outbox. A change is marked as sent, on the
  phone, before it first goes: from then on nothing cancels it, because the
  server may have applied it, and a later change goes after it. While a
  Group's outbox still drains, that Group's new grocery changes queue behind
  it too, so none can pass a change made before it; which grocery lists there are is
  Convex's answer whenever it has one, so a list newer than the copy queues too. A change the phone could
  not keep is refused on the spot, never shown as queued. So is unchecking
  a repeating item whose check was sent: the server may have moved it on to
  its next date, which only Undo takes back, with a connection. An item with
  open subtasks asks "Complete all" first, in the fallback too. Done shopping
  does not clear Checked while that list's changes are still on their way;
  it leaves the trip as it is.
- **Replay.** When Convex is back, the outbox is sent oldest first, one change
  at a time, through `groceryChanges.apply`, modelled on `watchChanges.ts`:
  - each change is its own transaction, and is applied once per change id;
  - the receipt is an `idempotencyKeys` row named
    `phone:grocery:<id>#<digest>`, kept apart from the Watch's `watch:`
    keys; the digest is of the change, its kind and its Group, so the same id
    sent with another change of any kind is refused as `key-reused` and
    reported, never answered as applied;
  - an applied change answers with the item it applied to. A check of a
    waiting add names the add's row until then; when the add is answered,
    the phone names the item it became in the check instead, and drops the
    check with an add that was refused. A later Undo or Shopping row still
    naming the row follows it to that item. The server never resolves a
    row's id itself, so a reused id cannot point a check at another item;
  - it runs the same code as `tasks.toggleDone`, `tasks.putBack` and
    `tasks.add`, with the same ownership and access checks;
  - a check is a check, not a toggle, so sending it twice changes nothing;
  - a check of a repeating item names the date it was checked for, so a
    check that waited while someone else bought it completes nothing twice;
  - it names the Group by id, so a rename while changes wait changes nothing;
  - it names the account it was made under, and the server refuses it for
    any other, so another account signed in on the same phone, in the same
    Group even, never applies it. The phone stops a run when its account or
    session goes, and writes nothing for an answer that comes after: the
    next run sends that change again, and its receipt answers;
  - a change goes only once its sent mark is kept, and leaves only once its
    removal and any refusal are kept; when the phone cannot write, the run
    stops and tries again, rather than sending a change twice or losing it.
- **Nothing is dropped silently.** A change the server cannot apply (the item
  was removed, the list is gone, the Member left the household) is reported
  on the list: "1 change not applied: melk was removed", and over whatever
  other screen is open ("Groceries: …") until it is dismissed or shown on a
  grocery list, on screen: a list scrolled past its notice has not shown
  it. The rest of the
  outbox still applies. The refusal is kept on the phone before the change
  leaves the outbox. The outbox is sent from above the Group gate, so a
  Member removed from their last Group still has their changes answered.
- **Groups stay apart.** Each change names its Group, and the server applies
  it there or not at all. A Group switch never moves a change into another
  Group.
- **Opened without signal.** The auth gate's offline fallback shows the saved
  grocery lists beside the Loyalty cards, and writes to the same outbox. The
  running app sends that outbox once Convex authenticates.
- **Session lost mid-trip.** When the connection takes the Convex session
  with it while the app runs (a token it could not refresh), the session
  gate closes, and the same fallback stands in for its wait.

## Consequences

- Connected behaviour is unchanged. The outbox is used only while the Convex
  socket is down, and until it has drained after that.
- No Convex schema change. Receipts reuse `idempotencyKeys`.
- Without signal, the other grocery actions still need the connection:
  composed details (note, aisle, staple, repeat; the composer keeps the draft
  and offers Try again), Put back all, Clear checked, Reorder while an add
  waits, and Done shopping's clear. Done shopping just leaves.
- An app opened without signal shows the fallback as soon as a request to the
  backend fails without an answer, which it does at once without signal or in
  aeroplane mode, once Clerk has restored the account the saved copy belongs
  to (so the gate never shows first). A slow or captive network still waits
  for the gate's splash timeout. A list already open when the signal goes queues at once; the
  groceries' offline line and the app's connection banner show after the
  connection has been gone for a second, so a short reconnect flashes
  neither.
- The outbox is not shared with the Watch or Fairway.
- This overrides the offline-readable rule of
  [Convex query caching](../standards/convex-query-caching.md) for Groceries
  only. The local binding in `CODING_STANDARDS.md` records it.
