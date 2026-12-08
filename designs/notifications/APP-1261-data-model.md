# APP-1261 data model: Avondoverzicht and Eten vanavond

Approved on 8 December 2026 by Eric ("Goedkeuren"), with the design
([`daily-pushes_final.md`](daily-pushes_final.md)). Built in APP-1261.

Three new optional fields on `memberships`, two new notification kinds and two
new targets. No new table and no new index. Pattern:
`convex/energyCheapestPush.ts` (APP-499), a once-a-day opt-in per Membership.

## `memberships` (changed)

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `eveningBriefing` (new) | `v.optional(dailyPushValidator)` | no | Avondoverzicht in this Group. Absent means off, 20:00. |
| `dinnerNudge` (new) | `v.optional(dailyPushValidator)` | no | Eten vanavond in this Group. Absent means off, 16:00. |
| `dailyPushOfferedAt` (new) | `v.optional(v.number())` | no | When the Home card was answered (Aanzetten, Nee, bedankt or ✕). Absent means not yet offered. |

`dailyPushValidator` (in `convex/lib/notificationFields.ts`):
`v.object({ enabled: v.boolean(), minutes: v.number() })`. `minutes` is minutes
after midnight in the Group's time zone, a multiple of 15 in 0–1425
(`isDailyPushMinutes` in core). `enabled` sits beside `minutes` so turning off
and on again keeps the time.

- The Home card shows only when `dailyPushOfferedAt`, `eveningBriefing` and
  `dinnerNudge` are all absent.
- Writable only by the Member for their own Membership (like
  `energyCheapestPush` and `hiddenCalendarIds`); another Member never reads
  them.
- Setters: `notifications.setDailyPush({ groupId, kind, enabled, minutes })`
  and `notifications.answerDailyPushOffer({ groupId, evening, dinner })`
  (writes the ticked kinds with default times and `dailyPushOfferedAt` in one
  mutation; both false = only the marker).

## `convex/lib/notificationFields.ts` (changed)

| What | New |
| --- | --- |
| `notificationKindValidator` | `'eveningBriefing'`, `'dinnerNudge'` |
| `SWITCH_OF_KIND` (core) | both `null`: the Membership opt-in is the switch, as Energy |
| `notificationTargetValidator` | `{ type: 'calendarDay', day }` and `{ type: 'dinner', day }`, `day` = `YYYY-MM-DD` in Group time |
| `notificationPath` (core) | `calendarDay` → `/g/<slug>/calendar/day/<day>`. `dinner` is resolved at send time: `/g/<slug>/recipes/<recipeId>` when that day's dinner has a recipe, else `/g/<slug>/meal-planner/<day>` |
| `recordOfSegments` (core) | recognises the three paths, so a tap and a link open the same screen |

Stored in `scheduledNotifications.payload` as now. Dedupe key per user:
`eveningBriefing:<groupId>:<day>` and `dinnerNudge:<groupId>:<day>`, so at most
one of each per Member per Group per day. `day` is the day the push is about
for the nudge (today) and the send day for the briefing.

```mermaid
erDiagram
  groups ||--o{ memberships : has
  users ||--o{ memberships : holds
  memberships ||--o{ scheduledNotifications : "eveningBriefing / dinnerNudge (new kinds)"
  groups ||--o{ plannedDinners : plans
  plannedDinners }o..o| recipes : "dinner target resolves to"
```

## Scheduling and sending

| Step | What |
| --- | --- |
| Daily cron | Plans, for each Membership with either kind enabled, tomorrow's send at `day + minutes` in Group time (DST-safe, through the Group's `timeZone`, else Europe/Amsterdam), via `schedule` with the dedupe key. Runs through `jobFailures.runCron`, 50 memberships per step. |
| Setter | Turning on or changing the time reschedules today when the time is still ahead; turning off removes the waiting send. |
| At send | Re-reads: the Membership exists, the kind is `enabled`, `minutes` unchanged, the Group not muted. Computes the content in the phone's `pushLocale`; empty = send nothing. Eten vanavond: the recipient must be among that dinner's eaters (`mealEaters`, else `defaultEaters` in `packages/core/src/mealPlanner.ts`). |

## Existing data

- All changes are additive: optional fields and new union members. **No
  backfill**; absent means off and not yet offered.
- OTA-safe: installed apps ignore the new fields. A push of a new kind that
  reaches an old app opens the Group (its path is unknown to the old
  `recordOfSegments`), as an unknown link does now.
- **Data export:** the fields go out with the Member's own Membership of that
  Group, e.g. `Avondoverzicht: aan, 20:00`, `Eten vanavond: uit`,
  `dailyPushOfferedAt` as a date. Another Member's fields are not exported.
- **Group deletion and account deletion:** the fields go with the Membership
  row; waiting sends are removed through `scheduledNotifications.by_group` and
  the user's cascade, as now. No new cascade entry.
