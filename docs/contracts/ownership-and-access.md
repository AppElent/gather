---
type: contract
description: Read when changing who owns, sees, writes to, or is refused Group content, or how the Current Group is chosen.
version: 2.3.0
status: current
---

# Ownership and access

Every user-owned record belongs to one Group, and a Group's membership is the
only thing that decides who sees it and who may change it
([ADR-0030](../adr/0030-groups-are-the-only-user-owned-scope.md)). Terms are
defined in the [glossary](../../GLOSSARY.md).

## Behavior

- **Group-scoped content is either Private to its home Group or Public to
  other Groups.** Privacy comes from Group membership; a person does not own a
  private subset inside a Group
  ([ADR-0019](../adr/0019-public-recipe-collections-are-group-settings.md)).
- **The Current Group is selected by the person and validated against their
  memberships.** Web and mobile use the same ambient selection model; no hidden
  default determines ownership or access
  ([ADR-0031](../adr/0031-the-current-group-is-ambient-on-web-and-mobile.md)).
- **Whether you may change something follows its home Group from anywhere.**
  The Current Group is the destination for ordinary writes, and authorization
  still checks that the person is a Member of it
  ([ADR-0007](../adr/0007-a-write-happens-at-the-address-that-names-its-group.md)).
- **A refusal inside a Group never says which refusal it is.** "No such
  record" and "not in this Group" are one answer; refusing the Group itself is a
  separate, distinct one
  ([ADR-0009](../adr/0009-a-refusal-inside-a-group-never-says-which-refusal-it-is.md)).
- **A refusal meant for a reader crosses the wire as a kind.** The server throws
  a `ConvexError` from the vocabulary in `@gather/core/refusals`, and the client
  reads it with that module's reader and resolves it in the reader's language
  ([ADR-0011](../adr/0011-the-ui-is-english-at-the-source-and-translations-are-typed-dictionaries.md)).
  A plain `Error` will not do: production redacts its message. Refusing the
  Group itself (`convex/lib/groupAccess.ts`) is keyed too, as
  `groups:not-signed-in`, `groups:unknown-slug` and `groups:not-a-member`
  (APP-429); read it with `readGroupRefusal`. The sign-in helpers in
  `convex/lib/sharing.ts` throw the same `groups:not-signed-in`, and the Group
  mutations that name a Group by id throw `groups:unknown-group` (APP-581). The
  account, AI-usage, export and account-portal (`portalCaller`) paths throw it
  too (APP-620, APP-682). Its data also carries the English
  sentence it threw before the keys, as `message`, so a reader without wording
  for the kind shows what it always showed.
- **A paired watch is its Member in one Group** (APP-653). Its key is a caller
  like a signed-in person, held to the Group it was paired with and to that
  Membership, and refused with the same `groups:` kinds
  ([watch API](watch-api.md)).
- **The store product for a grocery name is Group content; the store login is
  not** (APP-1185). Any Member reads and changes `groceryRetailerProducts`, one
  row per name for every list of the Group, and sets `taskLists.retailer`. The
  Albert Heijn login behind Naar AH is one person's, on one phone: it never
  reaches Convex, and no other Member sees that it exists.
- **Provenance is permission-checked on read and safe to dangle.** A copied
  or planned recipe keeps what it needs to render when the recipe it points at
  is gone or out of reach.

## Acceptance

- A record outside the caller's Groups and a record that does not exist return
  the same refusal; an unknown Group and a Group the caller is not a Member of
  return different ones.
