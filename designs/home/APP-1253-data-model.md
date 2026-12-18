# APP-1253 data model: the setup card's dismissal

Approved with the design on 18 Dec 2026 ([`home-day_final.md`](home-day_final.md)).
Built in APP-1253. One new optional field; no new table or index and
no backfill.

## `memberships` (changed)

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `homeSetupDismissedAt` (new) | `v.optional(v.number())` | no | When this Member hid the setup card in this Group. Absent means not hidden. |

It sits beside `dailyPushOfferedAt`, the same kind of answer. Only the Member
writes it, for their own Membership, and no other Member reads it.

## Derived, not stored

| What | From |
| --- | --- |
| Card shows | Group younger than 14 days (`groups._creationTime`), a step open, field absent |
| Invite someone | more than one Membership |
| Plan the first dinner | any `plannedDinners` row with slot `dinner` |
| Add a calendar | any `calendars` row, own or subscribed |

## Existing data

- Installed apps ignore the field. Existing Groups read absent; those older
  than 14 days never show the card.
- **Data export:** goes out with the Member's own Membership.
- **Leaving, Group deletion and account deletion:** goes with the Membership
  row. No new cascade entry.
