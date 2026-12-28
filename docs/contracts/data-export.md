---
type: contract
description: Read when adding a Convex table, changing what "Export your data" contains, or changing who may see a row or column.
version: 2.10.0
status: current
---

# Data export

A person can download everything Gather holds that is theirs or their
households' as one JSON file — GDPR access and portability — from Account on
the web and Settings → Account on the phone. It is the read-only twin of
[account deletion](account-deletion.md), and it is scoped by the same rule:
everything user-owned belongs to a Group or to a person
([ADR-0030](../adr/0030-groups-are-the-only-user-owned-scope.md)).

## Behavior

- **`convex/lib/dataExport.ts` cannot be forgotten.** `EXPORT_TABLES` is keyed by
  every table in the schema, so a new table fails `pnpm typecheck` until it
  states a treatment: read for the person, read per Group, or excluded with a
  reason. A table with a `groupId` (`GroupScopedTable`, derived in
  `groupAccess.ts`) may only be read per Group or excluded, and a table with a
  `userId` and no `groupId` only for the person.
- **Scope is the person's account and every Group they are a Member of.** A
  Group's content goes in whole, because a Group's Members can already see all
  of it ([ownership and access](ownership-and-access.md)). Recipes Shared *into*
  one of their Groups are not included: they belong to, and are exported with,
  their home Group.
- **Another Member's own records stay theirs.** A person's own tables (today
  `aiUsage` and `calendarEventReminders`) are read by the caller's own id and nothing else. Another Member's `memberships` row keeps
  only who they are and their role; their Pins and calendar choices are theirs
  ([ADR-0005](../adr/0005-pins-belong-to-a-person-in-a-group.md)).
- **People by display name, never by identifier.** Every user id anywhere in a
  row is written as that person's name, or `null` for somebody no longer in the
  Group (a task's `assigneeId` and its `assignmentNotice.by`, and a staple's `keptBy`,
  included). No email, Clerk id or user id of anyone leaves; the person's own email
  is in their `users` row.
- **A Group's time zone goes out with it** (`groups.timeZone`, APP-475).
- **Undo's links stay out** (APP-2025). `plannedDinnerRestores` and
  `groceryRestores` record which row an Undo put back for which, so a later
  Undo finds it, and `groceryUndos` marks an Undo of taking groceries off
  that is not used yet. They hold only ids and dish keys, and the rows they
  name go out as themselves. One exception: an unused Undo of an item it
  deleted keeps that item's reminder (APP-2131) until the Undo is used or
  pruned. It stays out too: it is a copy of a reminder the Member chose and
  had in the item, kept for at most a week, and cleared when they leave. An item's links and unused Undos a week old are
  pruned as new ones are made, a dinner's links stay, and all go with the
  Group.
- **Emergency kit** (APP-1625). A Group's items, batches and review lead
  time go out together. Only the caller's membership includes their reminder
  preference. Command receipts, delivery markers, shortage keys and revision
  numbers are internal bookkeeping and stay out.
- **Groups by slug.** A Group id becomes the Group's slug when it is one of the
  person's Groups and is dropped otherwise, so the file names no Group they
  cannot see.
- **Shared tables owned by nobody stay out.** The grocery aisle cache
  (`groceryCategoryCache`) is keyed by a product name and shared by every
  Group, and `groceryAiUsage` is one global counter per day. Neither carries
  a Group or person id, so neither can be scoped to an export and both are
  excluded. The cache's names are text Members typed, but with no record of
  who typed them; the Group's own copies of those names are its tasks, which
  are exported. While a question is out its cache row lists the items
  waiting on it (`waitingTaskIds`), cleared when the answer or the give-up
  comes in; those items go out with their Group. A Group's own aisle
  corrections (`groceryCategoryOverrides`) are Group content and go out with
  the Group, and so do the store products it chose for its grocery names
  (`groceryRetailerProducts`, APP-1185); which store a list is for
  (`taskLists.retailer`) goes out with the list. The AH login is on the
  phone only, so no export has it. Its Staples (`groceryStaples`, APP-314) go out with the Group,
  and so do the Pantry rows they were copied from (`pantryEntries`) until the
  contract step drops that table. Its per-day question count
  (`groceryAiGroupUsage`) is spend bookkeeping, excluded like the global one,
  and deleted with the Group.
- **No secrets or server addresses.** `integrationConnections.accessToken`,
  `groups.inviteCode`, the Energy tokens and keys (`energySources.secret`,
  `energyPriceFeeds.secret`), Home Assistant's address
  (`energySources.baseUrl`, APP-696), a HomeWizard meter's home network
  address (`energyHomeWizardDevices.lastIp`, APP-498), and a subscribed
  calendar's link and cache headers (`calendarFeeds.url`, `etag`,
  `lastModified`, APP-332; a feed link often carries its own token) are
  omitted columns, listed in the file's
  `omittedFields`. An `energySources` row still goes out with its non-secret
  metadata so the file records that the connection exists.
- **A note's search text stays out** (APP-701): `notes.searchText` repeats its
  title and body for the search index, so it is an omitted column.
- **A note's photos go out without their files** (APP-349): each
  `noteImages` row, with its size and, as a name, its `createdBy`; the note's
  body names it by id. Its `storageId` is an omitted column: a note's photo is
  private to its Group ([stored files](stored-files.md)), and a file address in
  the export would work for whoever holds it.
- **A recipe's photo is left out** (APP-1039): `recipes.imageId` is an
  omitted column, for the same reason. The recipe itself goes out.
- **An expense's receipt is left out** (APP-326): `potExpenses.receipt` is an
  omitted column, for the same reason. The expense itself goes out.
- **Recently deleted notes go out** (APP-346): a note in Recently deleted is
  still the Group's, so it is in the file with its `deletedAt` and, as a name,
  its `deletedBy`.
- **Energy goes out with its Group, prices stay in** (ADR-0051). Addresses,
  contracts, sources, paired HomeWizard meters (`energyHomeWizardDevices`), channels, assets, readings and hourly intervals are
  Group content. `energyPrices` is excluded as reference data: a market price
  belongs to no Group, and an account price is the provider's published
  tariff, fetchable again with the Group's key.
- **Photos as links, not bytes.** A column registered in `FILE_HOLDERS`
  ([stored files](stored-files.md)) becomes `…Url` with `ctx.storage.getUrl`.
  Those links need no sign-in and do not expire, and the screen says so.
- **Reference data and bookkeeping are excluded**: `tastingCatalog` and
  `retailerCatalog` (`reference-data`), `seedRuns`, `idempotencyKeys`,
  `recipeShares` (`bookkeeping`; it indexes `recipes.sharedGroupIds`, which goes
  out with each recipe), and `pushDevices` and `scheduledNotifications`
  (`bookkeeping`: a phone's push token is a way to reach that phone, not
  something the person wrote), and `appleSignInLinks` (`bookkeeping`: Clerk's
  record of the login's Apple user ids, mirrored for web Apple revocation, an
  identifier like the Clerk id the file never writes), and `watchDevices`
  (`bookkeeping`: a paired watch's key hash and session, a way in rather than
  something the person wrote), and `tvGrants` (`bookkeeping`: a signed-in
  TV's key hash and name, APP-1006), and `photoAddressKeys` (`bookkeeping`:
  the keys recipe photo addresses are signed with, APP-1039). Tasks in a Notion- or
  Todoist-backed list live in that service and are not in the file.
- **Bounded reads, assembled on the client.** `dataExport.manifest` names the
  tables and Groups; `dataExport.page` returns at most `PAGE_SIZE` rows of one
  table from one index range, and stops early at `PAGE_BYTES` (4 MiB) so a
  table of large rows stays inside a query's read limit. A child table is paged across its parents with a
  compound cursor that names the parent by id, so a parent deleted mid-export
  never skips a later parent's rows. `collectExport` in
  `@gather/core/data-export` drains them in order, so web and phone write the
  same file.
- **The account portal reads the same pages.** `convex/accountPortal.ts`
  (AppElent `standards/account-portal.md`) serves account.appelent.nl:
  `exportPage` walks the manifest's steps one `readExportPage` at a time
  behind an opaque cursor (table, Group by id with its slug at the start,
  page cursor), rechecks the membership on every page, keys a Group's rows
  `groups/<slug>/<table>` and puts the file's header under `export` on the
  first page; `summary` counts on the registry's indexes
  (`countGroupRows`), at most 1,000 rows a key, with House, Finance and
  Energy one key each; a key cut short by the query's read limits says `more`.
  A caller with no account, or one being deleted, gets `null` and an empty
  export; connected apps are refused.
- **The file is versioned.** It opens with `format: "gather.data-export"` and
  `version`, then `conventions`, `notIncluded`, `excludedTables` and
  `omittedFields`. Bump `EXPORT_VERSION` when a reader of the previous version
  would misread the new one; a new table is not a bump.
- **Delivery is the platform's own.** The web downloads a Blob. The phone
  (`apps/mobile/src/features/account/export/`) writes the file to the cache
  with `expo-file-system` and opens the system share sheet with `expo-sharing`,
  on iOS and Android alike; a phone with nowhere to share to is told so before
  anything is read. The file stays in the cache until the next export replaces
  it, because Android's sheet can close before the receiving app has read it.
- **`expo-sharing` is a native dependency.** It moved the fingerprint, so the
  feature reaches phones with a native build, not over the air
  ([ADR-0029](../adr/0029-a-javascript-change-ships-over-the-air-and-a-native-one-does-not.md)).
  Its config plugin is not in `app.json`: sharing out needs none, and its
  share-*into* half would compete with `expo-share-intent` ([Drop](drop.md)).

## Out of scope

- Importing a file back. Portability here is the file; nothing reads it.
- Photo bytes. A zip with the blobs would make the file self-contained, at the
  cost of a server-side job and a much larger download.
- Data held by Clerk (sign-in methods, sessions) and by connected services.

## Acceptance

- Every table in the schema is either in the manifest or in `excludedTables`.
- An export by one Member of a shared Group contains the Group's content and
  the other Member's display name, and none of the other Member's AI usage,
  Pins, email or ids, and no access token or invite code.
