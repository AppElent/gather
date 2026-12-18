---
type: contract
description: Read when changing what a paired Apple Watch may call, its key, or the /watch/v1 routes.
version: 1.8.0
status: current
---

# Watch API

A paired Apple Watch calls `/watch/v1/*` on the Convex deployment's
`.convex.site` origin by itself, with a key the phone gave it. The key stands
for one Member in one Group (APP-653).

## Behavior

- **Pairing.** `watch.pair` returns `{ deviceId, key, siteUrl }`. The key is
  `gw_` and 64 hex digits (256 random bits), returned once; `watchDevices`
  keeps its SHA-256. Pairing the same `installId` again replaces that person's
  key. A person has at most ten watches: the least recently seen goes first.
- **What ends a key.** `watch.revoke`; the end of the Clerk session that paired
  it (`watch.forgetSession` on sign-out, Clerk's `session.ended`,
  `session.removed` and `session.revoked` events, and
  `notifications.forgetEndedSessions`); a session that expires counts as ended;
  leaving or being removed from the
  Group; deleting the Group or the account ([account deletion](account-deletion.md)).
- **Every call checks again.** The key, the person, the Group and the
  Membership are resolved in the transaction that reads or writes
  (`convex/lib/watchAccess.ts`), never cached.
- **Handoff.** The phone sends the key to the watch app as WatchConnectivity's
  application context, never by URL or file:
  `{ deviceKey, siteUrl, groupId, groupName, moduleOrder }`, or
  `{ unpaired: true }` to end the pairing (`modules/watch-connectivity`,
  `src/features/watch/pairing/watch-pairing-context.ts`). The watch keeps it
  in its own Keychain only, takes a `siteUrl` only over https, and ignores a
  key that is not `gw_` and 64 lower-case hex digits.
- **The phone pairs by itself** (APP-658,
  `src/features/watch/pairing/watch-pairing-provider.tsx`). Once the watch is
  paired with the iPhone and has Gather, the phone asks `watch.pair` for the
  Current Group, with one `installId` per phone, so a new watch replaces the
  old one's key. It keeps the pairing in its own Keychain (unlocked, this
  device only) and hands the same key over again on each launch; the native
  module resends it when the watch app is installed or the active watch
  changes. Switching the Current Group re-pairs the watch in the new Group, unless
  the watch already shows that Group: then it keeps its key and its unsent
  changes. A
  Group or grocery list picked on Settings › Apple Watch re-pairs it too.
  Ontkoppelen there revokes the key and sends `{ unpaired: true }`, and the
  phone pairs again only when asked. Sign-out sends `{ unpaired: true }` and
  calls `watch.forgetSession`. A kept key the server no longer lists is
  dropped.
- **The watch forgets.** A 401 or 403 on any route, or `unpaired`, deletes the
  key, every Module's copy and the outbox on the watch, and reloads every
  widget into "not paired". A revoke that happens only on the server (a
  Member removed, a key ended on the web) reaches the watch through its own
  background check (APP-1193): while it holds a key, the watch app asks
  watchOS for a background app refresh about every 30 minutes (watchOS may
  run it less often, and runs it only while a Gather complication is on the
  active face) and reads `modules`, so a 401 or 403 wipes without
  anyone opening the app. A 429, an error or no network keeps the copies, and
  a locked Keychain (before the first unlock) skips the run; a pairing the
  phone hands over then waits until the stored key can be read, so the same
  key is never taken for a new one. A background run never sends the
  outbox. Whether a run reaches a closed app's widgets on a real watch is
  not verified yet (`docs/runbooks/mobile-verification.md`, APP-1272). The key lives in
  the watch app's own Keychain access group, its application identifier, so
  neither widget extension can read it.
- **Widgets read copies only** (APP-1102, `targets/watch-widgets/`). The watch
  app keeps every Module's copy in an App Group per variant,
  `group.<phone app>.watch` (`targets/watch-core/AppGroup.swift`), shared with
  its two Watch widget extensions. After reading `modules` it fetches
  only listed widget answers (`groceries`, `today`, `cards`, `energy`) that
  are missing or stale, then reloads every widget. Background checks use a
  15-minute limit. Coming to the front flushes the outbox, reads `modules`
  and refreshes copies older than 5 minutes or whose version or counts
  changed. Each copy keeps the row it was fetched under, so a change skipped
  in the background is still seen on the next foreground refresh.
  Opening a Module and "Try again" still fetch fresh data.
  Widgets make no call and never see the key. The loyalty-card widget draws
  a card's Catalog logo from its own bundle, found by `catalogKey`
  (APP-1194): `plugins/with-watch-logos.js` converts the 96 px files of
  `packages/core/assets/retailer-logos/` to PNG into it at prebuild, since
  watchOS does not decode WebP. The watch app's card list draws the same
  files, read from the extension it embeds (APP-1273). The widget shows the
  store, the `cardName` and what a tap does, never the holder. A wipe empties
  the App Group, so every widget shows "not paired"; it reads `modules`' copy
  as the sign of a pairing.
- **Card at the shop proof** (APP-1449). Only the card extension
  (`targets/watch-card/`) declares `NSWidgetWantsLocation`. The other
  widgets remain in `targets/watch-widgets/` without that permission.
  After opt-in the Watch asks for When In Use access and searches Apple Maps
  for Albert Heijn. Only the matched branch coordinates and card ID go in
  the watch's shared snapshot directory. Turning the switch off or wiping
  the pairing removes the clue. Location stays out of the Watch API and logs.
- **Connected apps cannot pair**, list or revoke watches.
- **Nothing else is reachable.** Reads and writes name no Group and no person;
  a task of another Group and one that does not exist are one answer
  ([ownership and access](ownership-and-access.md)).

## Routes

Send `Authorization: Bearer <key>`. Answers are JSON, `cache-control: no-store`,
and carry `version`.

| Route | Answers |
| --- | --- |
| `GET /watch/v1/modules` | The Group's name and, for `groceries`, `today`, `cards` and `energy`, the version and counts (`energy`: `address`, whether the Group has one). The Member's own Module order is kept on the phone, so this order is Gather's. `energy` opens the watch's Energy screen (APP-1192), whose start-list summary comes from the local `energy` copy, not from this answer |
| `GET /watch/v1/groceries` | The watch's grocery list by aisle, and what is in the basket. The watch's own list when it has one, else the Group's; `list: null` when Gather keeps none itself. Every item carries its `aisle`, and `aisleOrder` lists every aisle in the list's order, so an item put back from the basket offline returns to its place (APP-655) |
| `GET /watch/v1/today` | The Group's day: events (the Member's calendar filters apply) with their calendar's name, due and overdue tasks, meals, tomorrow's first event and the widget fields below |
| `GET /watch/v1/cards` | The Group's own loyalty cards, each with `barcode`, and `cardName`: the programme's name for a Catalog card ("Bonuskaart", APP-1194), from `@gather/core/retailer-card-names` by `catalogKey`, else `null` (a custom store, a gone Catalog entry, a retailer without one). It never names the card holder |
| `GET /watch/v1/energy` | The electricity prices of the Group's address (APP-1102): `address` (false, with everything else null, when the Group has none), `basis` (`allIn` with a dynamic contract, `market` without one: excl. VAT and taxes), and `today` and `tomorrow` as Amsterdam days. Each day is `{ day, average, cheapest: { start, end } \| null, hours: [{ start, price, judgement }] }`, times in milliseconds, prices in euro per kWh, `judgement` one of `cheap`, `average`, `expensive` (`judgeEnergyPrice`), `cheapest` the cheapest three hours in a row. A day without every hour is `null`, so `tomorrow` is `null` until its prices are published. `usage` is today's usage and cost so far (APP-1316), from the same computation as the phone's day (`convex/lib/energyDay.ts`), and `null` without an electricity meter or when part of today's use came in with another day's row while the grid meter was silent (APP-1513): `{ day, hasHourly, throughHour, channels: { solar, battery, gridExport, gas }, consumptionKwh, importKwh, exportKwh, costCents, costStatus, hours: [{ start, consumptionKwh, solarKwh }], source, updatedAt }`. `throughHour` is the end of the last hour whose use is known, `costCents` is `null` unless `costStatus` is `ok`, an hour without its use (no data, or the grid meter silent) has a `null` `consumptionKwh`, and `hours` is empty with typed meter readings alone. `source` and `updatedAt` are the label and last sync of the source that measures the import |
| `POST /watch/v1/changes` | `{ changes: [...] }`, 1 to 50, at most 64 KB. `{ results: [...] }` in the same order |

Today v1 adds three fields (APP-1187). Older copies can omit them. All
choices resolve locally by ID against the paired Group's current copy.

- `pinnedNotes` contains live pins in descending edit order, up to 200 rows
  or a 2 MiB read budget. Each has `id`, `title` and a plain-text `excerpt`
  of up to 200 Unicode code points. The note body stays on the server.
- `taskLists` contains local non-grocery lists in order, even empty ones,
  with `id`, `name`, `open`, `overdue` and nullable `first` task title.
  These Today counts precede the combined 200-row display limit.
- Each of `tasks` carries nullable `dueTime` (`HH:MM` on the Group's clock,
  APP-1259) beside `dueDate`. `overdue`, there and in `taskLists`, counts a
  timed task once the Group's clock is past its minute, an all-day task from
  the next day. Older watches ignore `dueTime` and read the server's `overdue`.
- `nextDinner` gives tomorrow's Group-local `date` and nullable live `title`.
  The dinner widget advances at 20:00. Usage reads the existing Energy
  `usage` field. Widgets never request data or hold a device key.

`barcode` is linear `{ sbs, bhs, bbs, quietLeft, quietRight }`, a matrix
`{ size, pixs, quiet }` (`size` is the width in modules), or `null` when the
number does not encode, and then the watch shows the number. `sbs` starts
with a bar and may end with a space (Code 39, Codabar, ITF); `bhs` is
relative, all bars being equally tall, so the watch chooses the height. EAN and
UPC guard bars are flat. PDF417 rows are repeated so every module is square. Code
93 carries its two check characters, which scanners require.

The watch draws the code in whole device pixels with its quiet zone
(`targets/watch-core/LoyaltyCards.swift`), and shows the number alone when
it has no code or the code does not fit at one pixel a module. It keeps the
last `cards` answer as its offline copy: no photos, nothing to edit. A field
added to an answer (such as `cardName` or `usage`) keeps its Module's version: the watch
decodes it as optional, so an older server's answer and an older copy still
read. The version moves only when a shape breaks older watches.

A change is one of these, with the watch's own `key` (8 to 64 characters):

| `kind` | Fields |
| --- | --- |
| `grocery.add` | `text`, read by the same recognition the apps use |
| `grocery.check`, `grocery.uncheck` | `taskId` |
| `task.done` | `taskId`, and `occurrence` (the due date shown) for a repeating task |

- **Each change is its own transaction**, so a refused one never holds up the
  rest. A result is `{ key, ok: true, taskId }` or
  `{ key, ok: false, kind: 'watch:…' }`. Only `watch:failed` is worth sending
  again; every other kind is final.
- **A key counts once** per person and kind, whichever watch or pairing sends
  it. A repeat answers what the first did and changes nothing, even when the
  row has been changed or deleted since, so the watch makes a fresh UUID for
  every change: a `grocery.add` with a used key and other text adds nothing.
  A refused change leaves no receipt.
- **The watch's outbox** (`targets/watch-core/Outbox.swift`) keeps changes
  in the order made, sends up to 50 at once when it is back online, resends
  `watch:failed` with the same key (at most five times), and drops any other
  refusal so the Module undoes it.

## Refusals

| Status | `kind` |
| --- | --- |
| 401 | `groups:not-signed-in`: no key, a malformed one, an unknown or revoked one, an account being deleted |
| 403 | `groups:not-a-member` |
| 429 | `watch:rate-limited`, with `Retry-After` in seconds |
| 400, 413 | `watch:bad-request` |

Limits per watch: 60 requests a minute (burst 120) and 120 changes a minute
(burst 300). Pairing: 20 an hour per person (`convex/lib/watchRateLimits.ts`).
A caller without a valid key is not counted: it costs one indexed read.

## Acceptance

- The raw key is in no table, log or later answer.
- A revoked key and an ended Membership refuse the very next call, reads and
  writes alike.
- The same change sent twice leaves one row.
- `energy` answers only the key's own Group's address: another Group's
  prices and usage, a revoked key and no key are refused or answer nothing
  (`convex/watch.test.ts`).
- `energy` never carries an energy source's secret, URL or error.
- Every `BARCODE_FORMATS` entry encodes; `convex/watch.test.ts` covers all of
  this.
- Every format, drawn at a 40 mm watch's pixels, decodes with Vision
  (`watch-core-tests/LoyaltyCardsTests.swift`, on the server's own encoding in
  `Fixtures/cards.json`, which `convex/lib/watchBarcodes.fixture.test.ts`
  keeps current). A till's scanner is still tested by hand.
