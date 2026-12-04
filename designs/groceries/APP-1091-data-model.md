# APP-1091 data model: Naar AH

Approved on 4 December 2026, with the design ([`naar-ah_final.md`](naar-ah_final.md)),
by the Head of Engineering on Eric's behalf. Built in APP-1092.

Three pieces: which store a grocery list is for, the AH product a Group chose
for a name, and the AH login, which stays on the phone.

## `taskLists` (changed)

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `retailer` (new) | `v.optional(v.literal('albert-heijn'))` | no | The store a grocery list is for. Absent means none. Only set on `kind: 'groceries'` lists; the mutation refuses it elsewhere. The union may grow later (Jumbo), not now. |

- Set from the list's settings (Winkel row). A new grocery list whose name,
  after trimming and lower-casing, is `ah`, `albert heijn` or starts with
  `albert heijn ` gets it prefilled in the New list sheet; the Member can
  clear it before saving.
- Writable by any Member who can write the list (same check as `aisleOrder`).

## `groceryRetailerProducts` (new)

The AH product a Group picked for a grocery name, so the choice is made once.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `groupId` | `v.id('groups')` | yes | Group content |
| `name` | `v.string()` | yes | `groceryKey` of the item's title (`packages/core/src/groceries/normalise.ts`) |
| `retailer` | `v.literal('albert-heijn')` | yes | |
| `productId` | `v.number()` | yes | AH `webshopId` |
| `title` | `v.string()` | yes | Product title at the time of choosing, e.g. `AH Halfvolle melk` |
| `unitSize` | `v.string()` | yes | AH `salesUnitSize`, e.g. `1 l`, `500 g` |
| `updatedBy` | `v.id('users')` | yes | Who chose it ("gekozen door Sanne") |
| `updatedAt` | `v.number()` | yes | |

- Index `by_group_retailer_name` on `['groupId', 'retailer', 'name']`; at most
  one row per key (the setter upserts).
- No price, Bonus or image is stored: they go stale. The picker shows them live.
- "Als tekst sturen" for a name deletes its row. "Niet meer koppelen" in the
  item sheet does the same.
- Group content: any Member may read and write it, like
  `groceryCategoryOverrides`.

```mermaid
erDiagram
  groups ||--o{ taskLists : owns
  groups ||--o{ groceryRetailerProducts : "remembers (new)"
  taskLists ||--o{ tasks : holds
  users ||--o{ groceryRetailerProducts : "updatedBy"
  tasks }o..o| groceryRetailerProducts : "groceryKey(title) = name, when list.retailer matches"
```

## On the phone only (not in Convex)

| Key | Store | Content |
| --- | --- | --- |
| `ah.session.v1.<userId>` | `expo-secure-store` | `{ accessToken, refreshToken, expiresAt, linkedAt, memberName }` |
| `ah.installationId` | `expo-secure-store` | Random id sent as `x-fraud-detection-installation-id` |
| `ah.lastPush.<listId>` | preferences (not secret) | `{ at, count }` for the status line on the list |

- AH calls are made from the device. The token never reaches Convex, logs or
  Sentry; the scrubber covers `Authorization`, `code` and `refresh_token`.
- A 401 or 403 never deletes the session; it offers "Opnieuw inloggen".
- Signing out of Gather, switching Clerk user, and account deletion on this
  phone delete the `ah.*` keys for that user.

## Existing data

- Both Convex changes are additive: an optional field and a new table. **No
  backfill**; Eric sets Winkel once on his AH list.
- OTA-safe: installed apps ignore `retailer` and never read the new table.
- **Data export:** `retailer` goes out with its list. `groceryRetailerProducts`
  is read per Group (Group content), with `updatedBy` rewritten to a name like
  every user id. The phone-only keys are not Gather data held by Gather and are
  not exported.
- **Group deletion:** `groceryRetailerProducts` joins the Group cascade, next
  to `groceryCategoryOverrides`.
- **Account deletion / merge:** `groceryRetailerProducts.updatedBy` is
  `repoint` in `convex/maintenance.ts`, like `groceryCategoryOverrides`; in a
  shared Group the row stays with the household.
- **Contracts to update in APP-1092:** `docs/contracts/data-export.md`,
  `docs/contracts/account-deletion.md`, and `docs/contracts/ownership-and-access.md`
  (the remembered product is Group content).
