---
type: contract
description: Read when uploading, preparing, replacing, or deleting a photo or any Convex stored file.
version: 2.8.0
status: current
---

# Stored files

Every stored photo is **prepared, never stored as chosen**
([ADR-0010](../adr/0010-a-photo-is-stored-as-prepared-never-as-chosen.md)), and
no blob outlives the last row that points at it.

## Behavior

- **One table of sizes.** `packages/core/src/photoPresets.ts` is the only place
  a dimension, aspect or JPEG quality is written, shared by web and phone. Call
  sites name a preset and pass nothing else; a new kind of photo is a new
  preset there, never a number at a call site.
- **A stored file is registered** in `FILE_HOLDERS` (`convex/lib/storedFiles.ts`),
  typed off the schema, as a list of its table's `_storage` columns, so a new
  column fails to compile until it is listed — including a second column on a
  table already listed (a Loyalty card's front and back photos). That registry is what stops a blob being deleted from under a table
  nobody registered. Each column also needs a `by_<column>` index in the schema
  (fails to compile without it), so a release reads at most one row however many
  there are (APP-876). A file one level down in an object column is listed by
  its dotted path (`potExpenses` `receipt.storageId`, APP-326) and indexed as
  `by_receipt_storageId`.
- **A stored file lives exactly as long as some row points at it.** Every
  path that orphans a file calls `deleteStoredFile` / `replaceStoredFile`
  *after* the write that let go, behind the access check the mutation already
  made, so a photo nobody can reach is not a thing storage holds — and a photo
  two rows hold survives the first of them going.
- **A chosen photo that cannot be prepared is not stored at all.** An image
  Gather fetches for itself is neither chosen nor prepared.
- **The bytes go up before the row exists.** Convex's upload ends in an id, so
  the id is passed into the mutation and never patched on afterwards. A save
  whose upload failed never became a row. The photo is always optional, so
  "save without it" is the fallback, not a retry queue.
- **A photo sent as bytes is prepared in Convex** (APP-1031). A recipe photo
  from the Gather MCP server arrives unprepared, so the Node action
  `recipePhotos.attach` prepares it with `sharp` (`convex/lib/preparePhotoBytes.ts`)
  to the same preset (no crop), stores it, and hands the id to
  `recipes.setPhoto`; when that refuses, the action deletes the file it stored.
  Bytes `sharp` cannot read as JPEG, PNG or WebP are refused and nothing is
  stored.
- **One prepared file is uploaded once** on the phone (`uploadPhotoOnce`): a form
  reopened on a kept draft takes up the upload its closed row started.
- On the phone, local files are read with `expo-file-system`
  ([mobile bindings](../../apps/mobile/CODING_STANDARDS.md#bindings)).
- **A note's photo lives as long as its line** (APP-349). A `noteImages` row is
  shown by a line of the note's body, `![caption](note-image:<id>)`. A save of
  the body that takes the line out deletes the row and its file
  (`releaseUnreferenced`, only rows of that note), and destroying a note, for
  good or with its Group, deletes all of its photos. A note in Recently deleted
  keeps them. A photo is prepared as `notePhoto`, at most 20 to a note.
- **A note's photo is private to its Group** (APP-349). It never gets a
  `getUrl` address. `noteImages.list` answers `/notes/photo?id=<id>` on the
  deployment's `.convex.site`, which hands the file only to a signed-in Member
  of the photo's Group (the Convex token as `Authorization: Bearer`), while its
  note is not in Recently deleted, and says 404 to everyone else. The data
  export leaves the file out.
- **An expense's receipt is private to its Group** (APP-326), the same way:
  `pots.get` answers `/pots/receipt?id=<expenseId>`, which hands the file only
  to a signed-in Member of the expense's Group and says 404 to everyone else.
  Its file id never leaves the server either: "Read receipt" names a saved
  receipt by its expense, and a save refuses a file some row already holds,
  so a receipt cannot be borrowed onto another row or kept past its expense.
  The data export leaves the receipt out.
- **The web draws a receipt from a signed address** (APP-1828). An image
  element cannot send a token, so `pots.get` also answers, after its own
  access check, the same route with a short-lived signature,
  `/pots/receipt?id=<expenseId>&k=<keyId>&s=<signature>`, signed with the
  recipe photos' keys and lifetime (below) under its own purpose, so a recipe
  photo's signature never opens a receipt. It signs the expense together with
  the file it holds, yet names only the expense, so the file id still never
  leaves the server, and an address signed before the receipt was replaced or
  its expense deleted is 404. An address that carries a signature is judged by
  it alone, never by a token; a changed, expired or unsigned one is 404. The
  phone keeps the Bearer address. As with a recipe photo, leaving the Group
  does not revoke an address already handed out: it works until its key goes.
- **A recipe's photo is private to its Groups** (APP-1039). It never gets a
  `getUrl` address. Every read that draws one (`recipes.list` and `get`, the
  meal planner's queries, a URL import) signs a short-lived address on the
  deployment's `.convex.site`, `/recipes/photo?id=<storageId>&k=<keyId>&s=<signature>`
  (`convex/lib/photoAddresses.ts`), after its own access check, so a signed-out
  caller or a non-Member gets none. The address is the credential rather than
  a token because every place that draws a recipe photo is a plain image
  element: the web, installed phone builds and the MCP recipe card. The
  signature is an HMAC of the file id under the newest `photoAddressKeys` row;
  a cron adds a key every 12 hours and keeps the newest two, so an address
  works for 12 to 24 hours, and a read that signed re-runs when a key is added.
  A changed, expired or unsigned address is 404, and so is one for a photo that
  was replaced or deleted, since its file is gone. The data export leaves the
  file out.
- **Group deletion carries storage ids through its steps** rather than deleting
  inline; `cascade.releaseFiles` lets them go after the last page
  ([account deletion](account-deletion.md)). Deleting one child does the same
  with its log's photos (APP-878).
- **An action that reads a file's bytes checks whose file it is** with
  `storedFileHolder`: "Read receipt" sends a photo to the AI only when it is a
  receipt on one of the caller’s Group’s expenses, named by that expense, or a fresh upload no row
  holds yet (APP-326).

## Out of scope

- A file uploaded before any row references it. It is the exception to the
  lifetime rule and is not yet handled.
- Private files other than a note's photos, a receipt and a recipe's photo. `ctx.storage.getUrl` returns an unguessable but
  unauthenticated URL that never expires: accepted for avatars, headers and
  keepsakes, not for anything a household would mind being readable by whoever
  holds a link.

- A `getUrl` address handed out for a recipe photo before APP-1039. It keeps
  working until that photo is replaced or deleted.

## Acceptance

- Replacing or clearing a photo, and deleting its record, leaves no unreferenced
  blob; a blob shared by two rows survives until the second lets go.
