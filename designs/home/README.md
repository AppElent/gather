# Home: design studies

Phone and web Home (`apps/mobile/app/(app)/(tabs)/home/index.tsx`,
`src/components/home/GroupHome.tsx`).

## Files

| File | What | Issue |
| --- | --- | --- |
| `home-day_round1.html`, screenshots in `home-day_round1/`, `home-day_final.html`, screenshots in `home-day_final/`, companion [`home-day_final.md`](home-day_final.md), data model [`APP-1253-data-model.md`](APP-1253-data-model.md) | The household's day: Tonight, events on the Today rail, the groceries line and the setup card of a new Group. Round 1 approved unchanged 18 Dec 2026 | APP-1253 |

## Decided in round 1

- **Order:** setup card, Now card, Tonight, Today, Anytime today, groceries,
  Pinned, and Recent activity on the web only. From 1024 px the web's right
  column holds groceries, Pinned and Recent activity.
- **Tonight:** opens the recipe, or the planned meal when it has none. Without
  a photo it shows the Meal planner's tile: the design system allows no
  placeholder picture, until APP-1258 decides otherwise. Hidden on a day whose
  dinner slot is off.
- **Today:** all-day events on one line at the top; timed events carry their
  calendar's colour bar and sit between the baby log entries.
- **Groceries:** one list with open items is named; more lists give the total.
- **Setup card:** three steps. The issue's fourth, "choose the grocery list",
  is dropped: each phone remembers the list last used on it, so there is
  nothing for a Group to choose.
- **Daily pushes offer (APP-1261):** waits until the setup card is gone, so a
  new Group gets one card at a time.
