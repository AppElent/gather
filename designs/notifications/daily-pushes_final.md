# Avondoverzicht and Eten vanavond: final (APP-1261)

Approved on 8 December 2026 by Eric ("Goedkeuren"), with the four recommended
choices of round 1.

- **Study:** [`daily-pushes_final.html`](daily-pushes_final.html) (light, dark
  and system switch at the top). Round 1, the round that decided it:
  [`daily-pushes_round1.html`](daily-pushes_round1.html), screenshots in
  [`daily-pushes_round1/`](daily-pushes_round1/), also on the
  [canvas link](https://claude.ai/artifact/Rtn3ggVDiQXvDQJWoH9mn1).
- **Where it lives:** a local HTML study in `designs/notifications/`, not on
  the canvas.
- **Data model:** [`APP-1261-data-model.md`](APP-1261-data-model.md), approved
  with this design.

Phone only: the web sends no push (`packages/core/src/features.ts`), so it has
no switches and no Home card. Builds on Settings → Notifications (APP-298),
the per-Group Energy push (APP-499), Home "Today" and the Calendar and Meal
planner studies. Group: **Thuis** (Eric, Sanne, Mila, Daan), second Group
**Wijnclub**, Tuesday 8 December. Neutral (ink) accent: Notifications belongs
to no Module; only the tiles carry Calendar's `home` and Meal planner's
`kitchen` colour. Build from this file, the phone's tokens and components
(`apps/mobile/DESIGN_SYSTEM.md`), not from the study's markup. No new
components.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Where the switches live | **One section per Group** in Settings → Notifications, headed by the Group's name, between Agenda and Groepen. Two switches; a **Tijd** row appears under a switch that is on. |
| 2 | The one-time offer | **A card on Home**, under the Now card (when there is one), above Vandaag. Both options ticked. **Aanzetten** or **Nee, bedankt** / ✕ closes it for good in that Group. |
| 3 | Dinner nudge recipients without chosen eaters | **Who eats along by default** (Eetvoorkeuren, `defaultEaters` in `packages/core/src/mealPlanner.ts`) and has the nudge on. This differs from the issue's first text ("every Member who turned it on"); the issue's acceptance criteria are updated. |
| 4 | Names and time steps | **Avondoverzicht** / **Eten vanavond** (EN *Evening briefing* / *Dinner tonight*); time in **15-minute** steps. |

The rejected alternatives (a page per Group, a one-time sheet) are in round 1
only.

## Screens and states

Numbers match the study's captions.

### Settings → Notifications (`apps/mobile/app/(app)/(tabs)/settings/notifications.tsx`)

1. **New section, all off.** What every Member sees after the update. For each
   Group the person belongs to, in the Group switcher's order: section label =
   Group name; `InsetSection` (`apps/mobile/src/ui/inset-list.tsx`) with two
   `InsetRow`s, each title + subtitle (footnote, `muted`) and a trailing
   switch. Footer `Alleen voor jou en alleen voor {group}.` Until settings load,
   the switches are off and disabled, as the existing ones.
2. **Both on, with time.** Turning a switch on shows a sub-row `Tijd` under it
   with a `DateTimeChip` (`apps/mobile/src/components/DateTimeField.tsx`,
   `mode="time"`), 20:00 and 16:00 by default. Turning it off hides the row and
   keeps the time (`enabled: false`, `minutes` kept). Optimistic, as the other
   switches; a failed write rolls back with the existing "kon niet worden
   bewaard" message. The footer grows to the full text (see Copy).
3. **Picking a time.** Tapping the chip opens `DateTimeWheel` under the row
   (iOS wheel in place; Android the system dialog), as in the event editor. It
   saves on each wheel step; a second tap closes it. **15-minute steps:** the
   installed `@expo/ui` 58.0.25 community `DateTimePicker` has no
   `minuteInterval` prop, so the wheel shows every minute and the app snaps to
   the nearest quarter on save (the chip then shows the snapped time). The
   setter refuses anything but a multiple of 15 in 0–1425.
4. **Two Groups, one muted.** Each Group its own section. A muted Group's rows
   are dimmed and disabled (switch and chip), footer
   `{group} is gedempt. Zet hem hieronder aan om deze meldingen te krijgen.`
   A Group whose `timeZone` is not Europe/Amsterdam adds
   `Tijden in {zone}-tijd.` (city name from the zone, e.g. Lissabon).
   The Groepen section with its mute switches stays as it is.
12. **Largest text.** Title and subtitle wrap; the switch stays top-right of the
   row (`alignItems: 'flex-start'`). The chip stays on the `Tijd` row.

### Home: the one-time card (`apps/mobile/src/ui/card.tsx` shape)

5. **Home with the card.** Shown when: the phone, the Current Group is not
   muted, `dailyPushOfferedAt` is absent and neither kind is set
   (`eveningBriefing` and `dinnerNudge` absent). Placed under the Now card
   (when there is one), above Vandaag. Content: title
   `Elke dag weten wat er komt?` (17/600), body
   `Twee korte meldingen uit {group}. Alleen voor jou.`, two option rows each
   with a check disc (ticked), a small tile (Calendar `home`, Meal planner
   `kitchen`), name and `Om 20:00: wat morgen brengt` /
   `Om 16:00: wat er op het menu staat`. Buttons side by side: `Aanzetten`
   (ink, primary) and `Nee, bedankt` (quiet). Footnote
   `Tijden wijzigen kan in Instellingen → Meldingen.` Tapping a row toggles its
   disc. **Aanzetten** with nothing ticked = the same as Nee, bedankt.
   Aanzetten writes the ticked kinds on (default times) and
   `dailyPushOfferedAt` in one mutation; Nee, bedankt and ✕ write only
   `dailyPushOfferedAt`. The card goes at once. It is per Member per Group:
   switching Group can show it again for the other Group.
6. **Permission never asked.** Aanzetten saves first, then asks iOS for
   permission straight away (no extra explainer: the card is the explainer,
   as Settings' button). The Aanzetten button shows its spinner and Nee,
   bedankt is disabled while the alert is up. Allow or deny: the card goes;
   on deny, 7.
7. **iOS blocks notifications.** After Aanzetten with permission denied: the
   choice stays saved; the card turns into
   `Aangezet, maar iOS houdt ze tegen` / `Meldingen staan uit voor Gather in de
   iOS-instellingen, dus {kinds} komt niet aan.` with one quiet wide button
   `iOS-instellingen openen` (`Linking.openSettings()`) and a ✕. ✕ closes it for
   good (session state only; `dailyPushOfferedAt` is already set). Settings'
   existing denied banner stays. `{kinds}`: `het Avondoverzicht`,
   `Eten vanavond`, or `het Avondoverzicht en Eten vanavond`.
13. **iPhone SE with a Now card.** The card sits under the Now card (an overdue
   task is more urgent). Buttons stay side by side; Vandaag moves below the
   fold.
14. **Largest text.** The buttons stack (Aanzetten on top); the tiles drop so
   the names keep room.
- **Failed save:** the card stays, the button stops spinning, and the card
  shows `Kon niet worden bewaard. Probeer het opnieuw.` under the buttons.
- **Offline:** as a failed save (the mutation is not queued).

### The pushes and their taps

8. **On the lock screen.** Title with the Group, as the existing pushes:
   `Morgen · {group}` and `Vanavond · {group}`. Body computed at send time, in
   the receiving phone's `pushLocale` (en/nl). Parts that are zero drop out.
   Examples: `2 afspraken · eten: Lasagne · 3 taken · 7 boodschappen`,
   `1 afspraak`, `Op het menu: Lasagne · 45 min`,
   `Nog niets gepland voor vanavond. Tik om iets te kiezen.`
9. **Tap Avondoverzicht → Calendar on tomorrow.** `open-notification.tsx`
   switches the Current Group first (the existing handoff), then opens
   Calendar's agenda view scrolled to tomorrow (heading
   `Woensdag 9 december · morgen`). Hidden calendars stay hidden, as in the
   count.
10. **Tap Eten vanavond, dinner with a recipe → the recipe.** The existing
   recipe page (photo header); Back goes to Recepten, its parent.
11. **Tap Eten vanavond, nothing planned (or a dinner without a recipe) →
   Meal planner on today.** The week of today, today in view; the empty dinner
   slot's existing action is where to pick something.

## Rules

- **Off until you turn it on.** Existing and new Members, in every Group. The
  existing kinds, their switches and the Group mute work as now.
- **Avondoverzicht** counts for tomorrow (Group time): events the Member can
  see (calendars in their `hiddenCalendarIds` left out), the planned dinner
  (by title), tasks due tomorrow, and open grocery items. Zero parts drop out.
  No events, no dinner and no tasks due = no push (groceries alone are not a
  reason).
- **Eten vanavond** names today's planned dinner (with its cooking time when
  the recipe has one), or says nothing is planned. Recipients: the dinner's
  eaters (`mealEaters(eaterIds, memberIds, defaultEaters(...))`) who have it
  on. Without a planned dinner: the same default eaters for tonight who have
  it on.
- **At most one** of each per Member per Group per day. Turning a kind off,
  muting the Group or changing the time before the send time applies to today.
- **Time** in the Group's time zone (`groups.timeZone`), else
  Europe/Amsterdam.
- **VoiceOver:** switch `{group}: Avondoverzicht`; time row
  `{group}: Avondoverzicht om 20:00, aanpassen`; card options
  `Avondoverzicht om 20:00, geselecteerd` / `niet geselecteerd`.

## Copy

New keys in both catalogues (Localization binding in `CODING_STANDARDS.md`).

| Where | NL | EN |
| --- | --- | --- |
| Row | Avondoverzicht · *Wat morgen brengt* | Evening briefing · *What tomorrow holds* |
| Row | Eten vanavond · *Wat er op het menu staat* | Dinner tonight · *What's on the menu* |
| Row | Tijd | Time |
| Footer (both off) | Alleen voor jou en alleen voor {group}. | Only for you, and only for {group}. |
| Footer (one on) | Alleen voor jou en alleen voor {group}. Geen Avondoverzicht op een dag zonder afspraken, eten of taken. Eten vanavond gaat naar wie die avond meeëet. (each sentence only when its kind is on) | Only for you, and only for {group}. No briefing on a day without events, dinner or tasks. Dinner tonight goes to whoever eats along that evening. |
| Footer, muted | {group} is gedempt. Zet hem hieronder aan om deze meldingen te krijgen. | {group} is muted. Turn it on below to get these. |
| Footer, time zone | Tijden in {zone}-tijd. | Times in {zone} time. |
| Card | Elke dag weten wat er komt? · Twee korte meldingen uit {group}. Alleen voor jou. | Know what's coming, every day? · Two short notifications from {group}. Only for you. |
| Card options | Om {time}: wat morgen brengt · Om {time}: wat er op het menu staat | At {time}: what tomorrow holds · At {time}: what's on the menu |
| Card buttons | Aanzetten · Nee, bedankt · Tijden wijzigen kan in Instellingen → Meldingen. | Turn on · No thanks · Change the times in Settings → Notifications. |
| Card, failed | Kon niet worden bewaard. Probeer het opnieuw. | Couldn't be saved. Try again. |
| Card, blocked | Aangezet, maar iOS houdt ze tegen · Meldingen staan uit voor Gather in de iOS-instellingen, dus {kinds} komt niet aan. · iOS-instellingen openen | On, but iOS blocks them · Notifications are off for Gather in iOS Settings, so {kinds} won't arrive. · Open iOS Settings |
| Push title | Morgen · {group} / Vanavond · {group} | Tomorrow · {group} / Tonight · {group} |
| Push, briefing | {n} afspraak/afspraken · eten: {title} · {n} taak/taken · {n} boodschap/boodschappen | {n} event(s) · dinner: {title} · {n} task(s) due · {n} grocery item(s) |
| Push, dinner | Op het menu: {title} (· {minutes} min) / Nog niets gepland voor vanavond. Tik om iets te kiezen. | On the menu: {title} (· {minutes} min) / Nothing planned tonight. Tap to pick something. |

Plurals through the catalogue's plural forms, not string concatenation.

## Bindings

| Part | Binding |
| --- | --- |
| Section, rows, footer | `InsetSection`, `InsetRow` (`apps/mobile/src/ui/inset-list.tsx`), as the existing sections on the screen |
| Time chip and wheel | `DateTimeChip` + `DateTimeWheel` (`apps/mobile/src/components/DateTimeField.tsx`), `mode="time"`, value built from `minutes` in Group time |
| Home card | `apps/mobile/src/ui/card.tsx`, placed after `now-card.tsx` on Home |
| Settings data | `notifications.settings` returns, per Group, `{ groupId, name, muted, timeZone, eveningBriefing, dinnerNudge }`; setters per the data model |
| Tap handoff | `apps/mobile/app/(app)/open-notification.tsx`, `notificationPath` / `recordOfSegments` in `packages/core/src/notifications.ts` |
| Permission | the existing request and denied banner of Settings → Notifications |

## Open runtime questions

- **Day routes.** The phone has no `calendar/day/<day>` or
  `meal-planner/<day>` route yet, and recipes open at `recipes/recipe`. The
  build adds the day entries (route or search param) to Calendar's agenda
  and the Meal planner and teaches `recordOfSegments` the three paths, so a
  tap and a link open the same screen.
- **Wheel steps.** Check on device that snapping to the quarter after a wheel
  step does not fight the wheel (it re-renders with the snapped value). If it
  does, snap on close instead of on each step.
- **Time zone name.** `Tijden in {zone}-tijd.` needs a localized city name for
  the zone; use `Intl` where it gives one, else the IANA city part.
