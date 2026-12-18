# Home: the household's day, final (APP-1253)

Eric approved round 1 unchanged ("Goedkeuren") on 18 December 2026.

- **Study:** [`home-day_final.html`](home-day_final.html), with screenshots in
  [`home-day_final/`](home-day_final/). It decides the same as round 1:
  [`home-day_round1.html`](home-day_round1.html).
- **Data model:** [`APP-1253-data-model.md`](APP-1253-data-model.md),
  approved together with this study.

This builds on Home "Today" (Tiles & Today, APP-640) on the phone and Start on
the web. It adds no new tokens or components: Tonight uses the kitchen wash,
calendar events use their calendar's colour bar, and the setup card is a
surface card made of rows. Build from this file and each platform's design
system, not from the study's markup.

## Order

The setup card, Now card, Tonight, Today (rail), Anytime today, groceries and
Pinned. The web also shows Recent activity. From 1024 px the web uses two
columns: the day on the left, and groceries, Pinned and Recent activity on the
right. Below 1024 px they stack. A part with nothing to show is left out.

## Parts, states and bindings

| Part | Shows | Opens | Data (`convex/home.ts` `day`) |
| --- | --- | --- | --- |
| Setup card | The title, "n of 3 done", a Hide button, and three steps. A done step has a check, is struck through, and does not open anything. | **Invite:** on the phone, the share sheet with the invite link (APP-84); on the web, Group settings, which has Copy invite link. **Dinner:** the Meal planner on today's week. **Calendar:** Calendar settings on the phone, Calendar on the web. | `setup`. It is null when the Group is 14 days old or older (counted in the Group's time zone), when all steps are done, or when this Member hid the card (`memberships.homeSetupDismissedAt`). |
| Tonight | The recipe photo (56 pt) or the Meal planner's tile; the title; then minutes · who eats. | The recipe. A meal without a recipe opens its meal sheet (web `/meal-planner/meal/$mealId`, phone `/all/meal-planner?day&meal`). | `tonight.meal`. `tonight` is null when the week has no dinner slot, and then the section is hidden. |
| Tonight, nothing planned | "Nothing planned tonight" and a kitchen-fill **Choose dinner** button. | The Meal planner on today's week or day. | `tonight.meal === null` |
| Today rail | All-day events as chips on one line above the axis. Timed events and baby log entries sorted by time. Events have a calendar-colour bar and their place on a second line. Past items are muted; upcoming items are ink 600. | The event's page. | `events`, from the Member's visible calendars, with hidden calendars and the person filter applied. |
| Groceries | "7 grocery items" with "on Weekly shop" for one list, or "on 2 lists" for more. | The one list on the web; Groceries on the phone. | `groceries`: local grocery lists with open items. |
| Quiet sentence | "Nothing else is planned today." under Tonight, or "Nothing is planned today." when there is no Tonight. | — | Shown when the rail, Anytime today and groceries are all empty, and only once `day` has loaded. |

Who eats: on its own when one Member eats; "everyone eats" when all do;
otherwise the names joined with the Meal planner's "{rest} and {last}". It is
left out in a Group of one Member.

The daily-push offer (APP-1261) waits on the phone until `setup` is null, so a
new Group sees one card at a time.

## Copy

| Key (`shell.today.*`) | English | Nederlands |
| --- | --- | --- |
| `tonight.heading` | Tonight | Vanavond |
| `tonight.nothing` | Nothing planned tonight | Nog niets gepland |
| `tonight.choose` | Choose dinner | Eten kiezen |
| `tonight.everyone` | everyone eats | iedereen eet mee |
| `tonight.eaters` | {names} eats / {names} eat | {names} eet mee / {names} eten mee |
| `allDay` (screen reader, per chip) | All day: {event} | Hele dag: {event} |
| `quiet` | Nothing else is planned today. | Verder staat er vandaag niets gepland. |
| `quietDay` | Nothing is planned today. | Er staat vandaag niets gepland. |
| `groceries.items` | {count} grocery item / items | {count} boodschap / boodschappen |
| `groceries.onList` | on {list} | op {list} |
| `groceries.onLists` | on {count} lists | op {count} lijsten |
| `setup.title` | Set up {group} | {group} inrichten |
| `setup.progress` | {done} of {total} done | {done} van {total} gedaan |
| `setup.hide` / `setup.hideLabel` | Hide / Hide setting up {group} | Verbergen / {group} inrichten verbergen |
| `setup.done` | Done | Gedaan |
| `setup.invite` | Invite someone · Share this Group's invite link | Nodig iemand uit · Deel de uitnodigingslink van deze Groep |
| `setup.dinner` | Plan the first dinner · Choose a recipe or type a meal | Plan het eerste avondeten · Kies een recept of typ een maaltijd |
| `setup.calendar` | Add a calendar · Your own, or an iCal link | Voeg een agenda toe · Een eigen agenda of een iCal-link |

## Decided in round 1

- The setup card has three steps. The issue's fourth step, "choose the grocery
  list", is dropped: each phone remembers the list it last used, so a Group
  has nothing to choose.
- Tonight has no placeholder picture. Without a photo it shows the Meal
  planner's tile, until APP-1258 decides otherwise.
