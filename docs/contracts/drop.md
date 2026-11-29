---
type: contract
description: Read when changing the share sheet, a Drop, its destinations, host rules, or expo-share-intent.
version: 1.9.0
status: current
---

# Drop

Gather takes one row in the phone's share sheet and opens on a chooser. What
arrives is a **Drop** — a link, some text, a photo — with no Group and no Module
until a person names them ([ADR-0028](../adr/0028-a-drop-is-nothing-until-a-person-names-its-destination.md);
glossary in [GLOSSARY.md](../../GLOSSARY.md)). *Share* is not the word for it:
that already means making Group content visible to a second Group.

## Behavior

- **`apps/mobile/src/drop/dropTargets.ts` is where a Module says what it
  accepts.** `DROP_TARGETS` is an exhaustive record keyed by `ModuleId`: a
  Module that accepts nothing declares an empty list, and a new Module fails
  `pnpm typecheck` until somebody answers. `DROP_ORDER` is the declared order
  per kind (`url`, `text`, `image`).
- **Lines of a note reuse the registry** (APP-350). ⋯ › Select lines in a
  note sends the chosen lines to the destinations `NOTE_LINE_ORDER` names
  (`grocery-line`, `task-new`), one row per line through `useDropCommit` as a
  text Drop with the list already picked, so a line lands exactly as a shared
  one does. No Drop is pending and no chooser opens; the note is not changed.
- **A photo can go to Notes** (APP-349): "Keep as a note" makes a note holding
  only the photo (`noteImages.createWithPhoto`), and "Add to a note" puts it on
  the note's last line in the same write (`noteImages.add` with `append`), so no
  newer version can be overwritten. Both prepare it as `notePhoto`.
- **Host rules preselect and never restrict.** `packages/core/src/dropRules.ts`
  (`DROP_HOST_RULES`) may put a destination on top; it may never take one off
  the sheet. A stale rule then costs one extra tap rather than a dead end.
- Confirming switches the app's Group to the chosen one and, once that Group
  is on screen, lands the person on what they made: the screen changing is the
  confirmation. The switch and the landing go through `useOpenInGroup`, the
  same path a tapped notification takes; navigating in the same tick as the
  switch would be undone by the switch's unwind of the tab stacks.
- **Every arrival opens the chooser on top.** A share closes any open
  `NativeSheet` or keyboard composer first, the way its Close does (`onClose`
  runs once), because both are presented above the stack and would hide the
  chooser (`src/components/openSheets.ts`). Nothing a share closed reopens
  what was under it: Repeat does not bring its composer back.
- **A share waits for a prompt.** An OS dialog cannot be closed from JS, so the
  chooser waits until a `usePrompt` prompt is answered; the answer lands in the
  form, which is then closed and kept like any other. The wait also ends when
  the form that asked is gone. There is no time limit, which would lose what is
  being typed. Outside iOS a prompt does nothing and holds nothing. A
  share also waits, at most five minutes (`ALERT_HOLD_MS`), for an alert whose
  answer opens a sheet (`showAlert` with `holdsShare`: the calendar's
  unsaved-changes questions). After the answer it waits a moment
  more (`PROMPT_SETTLE_MS`), for what the answer opened to present — and any
  share or link arriving during that settle window waits too. Any other alert stays in
  front of the chooser and loses nothing.
- **A link waits the same way** (`src/shell/linkAfterSheets.ts`, APP-747). Any
  link that reaches a running app, `gather-dev://drop` included, closes the open
  sheets and waits for a prompt before the router navigates: on iOS a sheet
  whose screen has been covered no longer closes. A tapped notification, a
  home-screen action and the Control Center control take the same path
  (APP-774); only the quick sheet, when it is already up and nothing is closing
  it, takes a new request in place. A link that launches the app is never held.
- **One arrival waits, and the newest wins** (APP-774), so a link's screen never
  covers the chooser and the chooser never covers a link's screen. A share's own
  link ends the wait of a link even when Gather cannot place the share, but not
  the wait of an earlier share. A share that loses to a link, notification or
  quick action opens no chooser at that moment, and its Drop stays pending.
- **A Drop that lost comes back** (APP-817), with no new control. When the
  newer arrival (the link, notification or quick action) has opened, `DropGate`
  waits `REOFFER_SETTLE_MS` for what that arrival presents, and pushes the same
  chooser for the Drop still pending, so Back from it returns to the newer
  screen. The arrival opening starts it, never the person's next move: a
  navigation afterwards brings nothing back. It waits while the notification's
  hand-off route or `/quick` is still up (at most `REOFFER_WINDOW_MS`), and gives
  up when a sheet or prompt is in front (or still settling), when something else waits, when the Drop
  was cleared or replaced meanwhile, or once the chooser (or its pick screen) has been reached. A link to the screen already in front still brings it back. A chooser
  that was already open and is left by a notification or link is not brought
  back: the person went elsewhere, as they do when they swipe it away, and the
  Drop stays pending until a newer share replaces it.
- **There is one chooser.** The chooser route is singular
  (`app/(app)/drop/_layout.tsx`): a second share, or `gather-dev://drop`, while
  one is open brings it back to the top and does not stack another. It shows
  the Drop pending now, so a replacing share replaces what it showed.
- Arrivals are counted for the whole session, so a share after a finished or
  abandoned one opens the chooser again.
- **A share keeps what was typed.** The person did not ask for that close,
  so every sheet form with input keeps it, in memory, per account and Group
  ([editors](../standards/editors.md), APP-622). A form whose state lives in
  the sheet uses `useSheetDraft` (`src/ui/sheet-drafts.ts`, on the composer
  draft store) and opens on the draft next time. A finance screen holds its
  sheet's state itself, so it uses `useSheetResume`, which keeps the values in
  the same store and puts them back instead of seeding. A close the person chose (Cancel, Close, a swipe) still
  discards, as before. Nothing is kept while a save is on its way, unless that
  save then fails, and a save that lands late closes nothing opened since. No form needed to ask instead. Covered:
  - **Tasks:** quick sheet task line (`QuickAddTask`, APP-618), New list,
    Rename task or list, Labels, Sections (new section, rename), Reminder, Repeat.
  - **Baby log:** Quick log (types, fields, notes, time, photos), quick to-do
    or question.
  - **Calendar:** new calendar name; the event editor opened from an event
    resumes its kept draft, a copy or a failed save included (it was already
    kept from the calendar screen). The calendar keeps one draft per Group: an
    event edited next replaces it. A draft being saved is locked.
  - **Kitchen:** Add to groceries (ticks, retyped lines, list, servings or
    days), Pick (search, filters, quick meal), Plan my week, Swap (wish, chip,
    and the answers already paid for), a planned meal's changes (a share saves
    nothing; any other close still saves).
  - **Tasting:** the subject picker's typed name, a vocabulary's search.
  - **Finances:** Add savings goal, saved so far and monthly, Add recurring
    cost, its amount, note and split, Add holding, Add transaction, Update
    price, buying-cost values, house and calculation fields, loan-part
    fields, Duplicate calculation, Add payment and Save scenario, New
    house, Add asset or liability.

  A photo a form uploaded belongs to its draft: a reopened form takes up the
  upload its closed row started, and the upload is forgotten with the draft, so
  a new or discarded draft never takes up an earlier one (`photo/uploads.ts`,
  APP-734). Add to groceries keeps its ticks, retyped lines and open editor
  under the ingredient's own text, not its position, so a reordered recipe
  leaves each on its own row (`ingredientKeys`).

  Not forms, so nothing to keep: pickers and menus whose taps apply at once.
  Custom allocation edits the Split screen's own state, which lives as long as
  that screen. The keyboard composer (task, note, event, grocery item) keeps its
  own draft on every close, a share included.
- **The commit clears the Drop.** A target that has not written by the time it
  navigates declares `keepsDrop` (today only `recipe-import`): its screen is
  pushed over the chooser with the Drop still pending, in its tab over the
  tab's root. Back from it (header button, swipe, Android back) returns to the
  chooser, so Back still has somewhere else to put the Drop; reselecting the
  tab still pops to the tab's root (`useBackToChooser`, APP-972; checked on
  iOS, not yet on Android). That screen's
  own successful save clears the Drop the way every other commit does, and
  goes down past the chooser first, so Back from what it made never finds the
  form again. The Group a Drop is aimed at is held
  as a Group id, and stage two lists and writes into that same Group.
- **A Drop is native surface.** `expo-share-intent` is a config plugin, so
  touching it moves the fingerprint and the change cannot ship over the air
  ([ADR-0029](../adr/0029-a-javascript-change-ships-over-the-air-and-a-native-one-does-not.md)).
- **`expo-share-intent` is the only way in.** `expo-sharing` is installed to
  share *out* ([data export](data-export.md)) and its config plugin is kept
  out of `app.json`: its share-into half would register a second receiver for
  the same intents and extension.

## Acceptance

- Link and text Drops are verified through the `gather-dev://drop` harness. A
  real share is driven on the iOS simulator with `agent-device`: open Safari,
  tap its Share button, then tap Gather's row with coordinate taps, because the
  share sheet's accessibility refs report stale frames. That is how a Drop over
  an open sheet or prompt is checked. Image Drops are verified by sharing a photo
  from the Photos app by hand
  ([mobile verification](../runbooks/mobile-verification.md#verifying-a-drop)).
