# Komt later terug: a waiting repeating grocery item: final (APP-987)

Approved on 8 December 2026 by Eric ("Goedkeuren"), with the four recommended
choices of round 1.

- **Study:** [`waiting-repeats_final.html`](waiting-repeats_final.html) (all
  boards; each board has a fixed theme). Round 1, the round that decided it:
  [`waiting-repeats_round1.html`](waiting-repeats_round1.html), screenshots in
  [`waiting-repeats/`](waiting-repeats/).
- **Where it lives:** a local HTML study in `designs/groceries/`, as Naar AH
  (APP-1091). The issue's Design row named a canvas page `APP-987 Waiting
  repeats` on the Groceries canvas; there is no such page. This file and the
  study replace it.
- **Data model:** none. `waitsToRepeat`, `tasks.bringForward` and
  `tasks.update` exist.

Phone and web. Builds on the Groceries study ([README](README.md) §1 List,
§3 Item sheet, §4 Recent) and its web companion ([web.md](web.md)). Group:
**Kitchen**. Build from this file, the phone's tokens and components
(`apps/mobile/DESIGN_SYSTEM.md`) and the web's design system, not from the
study's markup. No new components: Afgevinkt (`apps/mobile/src/ui/completed-section.tsx`)
gives the shape of the row, Recent the plus button, Tasks the hold menu and
the undo bar.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Where waiting items are | A collapsible row **Komt later terug (n)** at the bottom of the list, under Afgevinkt, collapsed by default. Same shape as Afgevinkt, with a repeat disc. The web has the same card. |
| 2 | Put on the list now | A visible **plus button** on every row, as in Recent, and also in the menus (hold, swipe, web ⋯). |
| 3 | Stop repeating | **At once, with Ongedaan maken.** No confirm. The item becomes a plain checked item (Afgevinkt and Recent). |
| 4 | Opening a waiting item | The normal item sheet (phone) or item panel/page (web), with a **Kitchen card** on top: when it comes back and the two actions. On the web that card is the only place to stop the repeat (the web editor has no Herhalen field). |

Recent is unchanged: its plus on a waiting item already brings it forward
(APP-1000).

## Which items

`waitsToRepeat(item, today)` from `packages/core/src/groceries/list.ts`: open
(`!done`), `everChecked`, has `repeat`, `dueDate` after the Group's today.
Sorted by `dueDate`, soonest first; ties by name. They count nowhere: list
count, aisle counts, the lists sheet, shopping mode (APP-992 stays fixed).
They do not appear in aisle sections, Misschien nodig or shopping mode.

## Screens and states

Numbers match the study's captions.

1. **List, collapsed.** README §1 unchanged above. Under the `Afgevinkt (n)`
   row, one more `surface` row: 24 pt repeat disc (`kitchen-wash` fill,
   `kitchen-text` repeat glyph), `Komt later terug` + count `(n)` in `muted`,
   tabular, chevron down trailing. No trailing action. Collapsed on every
   open; the open state is per screen session, as Afgevinkt.
2. **Expanded.** Under the toggle, an inset card of rows, soonest first. Row:
   24 pt repeat disc in `surface-2`/`muted` (not a check disc: the item is
   not checked here), name (body), meta (footnote, `muted`) = when + how
   often, amount trailing in `muted` 600 tabular, then a 36 pt plus button
   (`surface-2` disc, `ink` plus; hit area 44 pt). Tap the row opens the item
   (6). Tap the plus brings it back (4).
3. **Hold menu (and swipe).** Lifted row with a context menu: `Openen`,
   `Nu op de lijst`, `Niet meer herhalen`, separator, `Verplaatsen naar
   lijst`, `Verwijderen` (`danger`). No check/uncheck item. Swipe leading:
   `Nu op de lijst` (Kitchen fill); trailing: `Verwijderen`, as in Tasks.
4. **After the plus.** `tasks.bringForward`; the item appears at once in its
   aisle, the list count goes up by one, the section count down. Undo bar:
   `{name} staat weer op de lijst` + `Ongedaan maken`. Undo puts the
   previous `dueDate` back (`tasks.update` with the old `dueDate`), so it
   waits again.
5. **After Niet meer herhalen.** No confirm. The item's `repeat` is cleared and
   it is marked done (a plain checked item): it moves into Afgevinkt and
   Recent, with `Zet terug` and Recent's plus as always. Undo bar:
   `{name} herhaalt niet meer` + `Ongedaan maken`. Undo restores `repeat`,
   `dueDate` and the open state.
6. **Open a waiting item.** The normal item sheet (README §3), edits save as
   for any item. On top, a `kitchen-wash` card: repeat glyph +
   `Komt morgen terug, zaterdag 5 december` (17/600), under it
   `Herhaalt elke week. Afgevinkt door Sanne op za 28 november.` (footnote,
   `muted`), then two `surface` pills `Nu op de lijst` and `Niet meer
   herhalen`. Either closes the sheet with the undo bar of 4 or 5. Setting
   **Herhalen → Niet** in the sheet and saving does the same as `Niet meer
   herhalen`, never leaves an open item with a future date and no repeat.
   The "Afgevinkt door" part is left out when `doneBy` is unknown or no
   longer a Member.
7. **Dark.** `kitchen-text` on the header's repeat disc; rows in `muted`,
   plus on `surface-2`.
8. **iPhone SE.** Meta wraps to two lines; amount and plus stay put.
9. **Largest text.** Amount moves under the meta; the plus grows to 52 pt and
   stays trailing.
10. **All checked, three waiting.** The list's empty state stays as it is
    (`{list} is leeg`, waiting items do not count), with Afgevinkt and Komt
    later terug under it.
11. **Nothing waits.** No row at all, as Afgevinkt at 0.

### Web

- **W1 Desktop.** Under the Afgevinkt card, a `Komt later terug (n)` card with
  the same toggle (button with `aria-expanded`). Rows: repeat disc, name +
  meta, amount, plus button, `⋯`. Clicking the name selects the item
  (`?item=…`, side panel) like any item; the panel shows the same Kitchen card
  above its fields.
- **W2 ⋯ menu.** `Openen`, `Nu op de lijst`, `Niet meer herhalen`, separator,
  `Verplaatsen naar lijst`, `Verwijderen` (with `ConfirmAction`, as for any
  item).
- **W3 375 px.** Same card; plus and ⋯ always visible (no hover needed).
- **W4 375 px, item as page.** `/groceries/item/$id` with its breadcrumb,
  Kitchen card on top.
- **W5 After the plus.** The item in its aisle, section count down, toast with
  `Ongedaan maken`.

### Other states

- **Linked list** (an external source Gather may not write to): rows without
  the plus; the menu has only `Openen`; the item's card has no buttons.
- **Offline:** as Tasks; the plus and Niet meer herhalen join the queue.
- **Date edge:** `dueDate` next year shows the year.
- **Read-only Member / refusal:** a refused mutation shows the usual task
  refusal toast and the row stays.

## Copy

Dates in the Group's locale and time zone (`groupToday`). "Morgen" when
`dueDate` is the Group's tomorrow.

| Key (suggested) | NL | EN |
| --- | --- | --- |
| `groceries.waiting.title` | Komt later terug | Coming back later |
| section count | Komt later terug ({n}) | Coming back later ({n}) |
| `groceries.waiting.tomorrow` | Komt morgen terug | Back tomorrow |
| `groceries.waiting.on` | Komt terug op {wd} {d} {mnd} | Back on {wd} {d} {mon} |
| meta | {when} · {repeat} (e.g. `Komt morgen terug · elke week`, `Komt terug op do 10 dec · 2 weken na afvinken`) | {when} · {repeat} (e.g. `Back tomorrow · every week`, `Back on Thu 10 Dec · 2 weeks after checking`) |
| card title | Komt morgen terug, {weekday} {d} {month} / Komt terug op {weekday} {d} {month} | Back tomorrow, {weekday} {d} {month} / Back on {weekday} {d} {month} |
| card subline | Herhaalt {repeat}. Afgevinkt door {name} op {wd} {d} {month}. | Repeats {repeat}. Checked by {name} on {wd} {d} {month}. |
| `groceries.waiting.bringBack` | Nu op de lijst | Put on the list now |
| `groceries.waiting.stop` | Niet meer herhalen | Stop repeating |
| `groceries.waiting.open` | Openen | Open |
| toast after plus | {name} staat weer op de lijst | {name} is back on the list |
| toast after stop | {name} herhaalt niet meer | {name} no longer repeats |
| undo | Ongedaan maken | Undo |
| footnote under the expanded card | Herhalende items wachten hier tot hun volgende keer. Plus zet ze nu al op de lijst. | Repeating items wait here until their next time. Plus puts them on the list now. |

Repeat phrases (`elke week`, `elke maand`, `2 weken na afvinken`) reuse the
existing repeat labels; do not add new ones.

## Accessibility

- Section toggle: button, label `Komt later terug, {n}, ingeklapt` /
  `Coming back later, {n}, collapsed` (`uitgeklapt` / `expanded`).
- Row: `{name}, {when}, {repeat}, {amount}`, e.g. `Koffiebonen, komt morgen
  terug, elke week, 1 zak`; actions on the row: `Nu op de lijst`, `Niet meer
  herhalen`, `Openen` (accessibility actions, so the hold menu is not the only
  path).
- Plus: `{name} nu op de lijst zetten` / `Put {name} on the list now`.
- Undo bar announced politely.

## Bindings

- Filter: `waitsToRepeat` from `@gather/core` for the section;
  `onShoppingList` stays the filter for everything else. Check the list query
  the screens read returns `everChecked` (`withEverChecked`,
  `convex/lib/taskRepeat.ts`).
- Phone list: `TaskListScreen.tsx` / `GroceryListBody.tsx`, under the
  Afgevinkt section (`completed-section.tsx`).
- Web list: `src/components/groceries/GroceriesPage.tsx`,
  `GroceriesNestedPages.tsx`.
- Put on the list now: `api.tasks.bringForward` (as the composers do, APP-1000).
  Undo: `api.tasks.update` with the previous `dueDate`.
- Stop repeating: `api.tasks.update` clearing `repeat` and marking the item
  done (it was checked before; `doneAt` now). Undo: `api.tasks.update`
  restoring `repeat`, `dueDate` and open. Confirm in `changeTask` that
  clearing `repeat` on an open item with a future `dueDate` is allowed and
  that marking done does not create a next occurrence once `repeat` is gone.
- Herhalen → Niet in the phone item sheet on a waiting item: same mutation
  as Stop repeating.

## Open runtime questions

- Whether `tasks.update` can clear `repeat` and set done in one call, or
  needs two (prefer one, so undo and offline stay a single step).
- Whether undo of the plus should go through `update`'s `dueDate` or a small
  `tasks.sendBack` mutation; pick what keeps the APP-991 rules intact.
