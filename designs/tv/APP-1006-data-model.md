# APP-1006 data model: signed-in TVs (`tvGrants`)

Approved by Eric on 28 Nov 2026, with the design on the Gather — TV canvas
(page `APP-1006 Tv's onder Apparaten`). Builds on ADR-0053.

## Why Gather needs its own grant

Clerk gives no stable id for a device grant: each refresh brings a new access
token with a new `jti`, and Clerk's revoke call needs the refresh token, which
only the TV holds. So Gather keeps its own record of each signed-in TV and ties
it to a **TV key** that Gather hands out once.

How the swap at `POST /tv/v1/token` changes:

1. **First swap after the QR sign-in** (no key in the body): the TV sends its
   own name (tvOS device name, for example "Woonkamer"). Convex creates a
   `tvGrants` row, returns a random 32-byte **TV key** once, and stores only its
   SHA-256. The TV keeps the key in its keychain next to the Clerk tokens.
2. **Every later swap** sends the key. Convex finds the row by hash and checks
   it belongs to the same Clerk user. No row (revoked) or another user:
   `401 revoked`. The TV already signs out on a 401 after a fresh refresh, and
   its sign-out revokes the Clerk refresh token itself, so an honest TV also
   ends its Clerk grant.
3. The signed Convex token gains one claim, `grant` (the row id).
   `getGatedIdentity` in `connectedApps.ts` reads that row on every TV call and
   refuses when it is gone. **Revoking ends access at once**, not within the
   token's hour: the TV's live queries re-run when the row is deleted.

## Table

`tvGrants` (new). Personal: a `userId`, no `groupId`, because a TV reads every
Group its Member is in.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `userId` | `v.id('users')` | yes | The Member whose Groups the TV reads |
| `keyHash` | `v.string()` | yes | SHA-256 (hex) of the TV key. The key is returned once and never stored |
| `name` | `v.string()` | yes | The TV's own name from tvOS, trimmed to 60 characters; `Apple TV` when it sends none |
| `createdAt` | `v.number()` | yes | When the TV signed in ("Ingelogd 24 nov") |
| `lastSeenAt` | `v.number()` | yes | Last swap, about hourly ("Laatst gebruikt vandaag") |

Indexes:

- `by_key_hash` (`keyHash`): the swap finds the TV's row.
- `by_user` (`userId`): the Devices list, the cap, and account deletion.

There is no `revokedAt`: revoking deletes the row, as `watchDevices` does.
At most 10 TVs per Member; an eleventh sign-in is refused with
`403 too_many_tvs` and the TV says to sign one out on the phone.

New functions: `tvGrants.list` (query, own rows, newest first) and
`tvGrants.revoke` (mutation, `rejectConnectedApps`, own row only; somebody
else's id and a missing one give the same answer).

## Relations

```mermaid
erDiagram
  users ||--o{ tvGrants : "signed in on"
  users ||--o{ watchDevices : "paired"
```

## Existing data

- New, empty table. No backfill, no migration.
- A TV signed in before this ships has no key. Its next swap is refused with
  `401`, so it signs out and shows the QR code again. Only development and
  TestFlight builds exist (the TV is not in the App Store), so nobody outside
  testing sees this.
- **Account deletion**: `cascade.finishAccount` deletes the person's
  `tvGrants` (the swap already refuses a deleted account).
- **Deleting or leaving a Group**: untouched. The grant is per person; the TV
  simply stops showing that Group.
- **Export**: left out as bookkeeping, like `watchDevices` and push tokens.

## What it does not solve

Someone who phished a sign-in (ADR-0053 § Device-code phishing) holds a Clerk
refresh token Gather cannot revoke. After a Member signs that "TV" out, the
holder can swap without a key and appears again as a new TV in the list, so it
is visible and can be signed out again, but only Clerk's expiry or deleting
the account ends it for good. A push "A new TV signed in to your account" would
make this visible right away; that is a possible follow-up, not in this issue.
