# Gather mobile design system

Apply the shared [mobile design](../../docs/standards/mobile-design.md) and
[iOS](../../docs/standards/ios-design.md) / [Android](../../docs/standards/android-design.md)
standards, plus [actionable lists](../../docs/standards/lists.md) and
[editors](../../docs/standards/editors.md) when building those interactions.
The decisions below bind them for gather.

The phone owns its look and shares its words ([ADR-0017](../../docs/adr/0017-the-phone-owns-its-look-and-shares-its-words.md)):
`src/theme/` owns typography, neutrals, spacing, radii and glyphs; module tints
and every user-visible word come from `@gather/core`.

**Visual direction: Tiles & Today.** The tokens, type scale, component guidelines
and previews live in the [Gather design system](https://claude.ai/artifact/Rwyfbq38b6YcreQMScCZgy).
The boards it was drawn from, and the council notes, are on the
[directions canvas](https://claude.ai/artifact/RoKALMenqvjekPVR9BcHqv).

The tokens live in `src/theme/`: neutrals in `palette.ts` (`ground`, `surface`,
`surface2`, `ink`, `muted`, `hair`, `hairStrong`, `danger`, `onInk`, where
`hairStrong` is the stronger decorative rule for chart baselines, future-slot
dashed outlines and non-text chart fills); text styles (`TYPE`, `TABULAR`),
spacing (`SPACE`), radii (`RADIUS`), sizes (`SIZE`) and `useTokens(group?)` in
`tokens.ts`. Each Module group's four colours (`fill`,
`on`, `text`, `wash`) are `MODULE_TINTS` in `@gather/core/module-tints`.
`src/theme/contrast.test.ts` holds every allowed text pair to 4.5:1 in both
themes, and `scripts/check-mobile-structure.mjs` rejects a literal `fontSize`
anywhere outside `src/theme/`. Group colour goes only on tiles, a photo-less
pinned card and a Module's primary button (`Button` with `group`); never on
rows, lists, selected states or the tab bar. Group-coloured text (`accentText`,
a group's `text`) and check rings sit on `ground` or `surface`, never on a
wash. The one exception is a recipe's large letter where it has no photo
(`ui/initial-tile.tsx`, `designs/recipes/photos_final.md`). Section labels are sentence case, never uppercased.

A task list may wear one of the four group colours and an icon of its own
(`@gather/core/task-lists`). The same rule holds: that colour goes only on the
list's own tile (`ListTile` in `modules/tasks/listFace.tsx`): its row on the
lists index, its `WashHeader` and the New list preview. It never goes on its
rows or text. A linked list wears no colour: its tile is `surface-2` with the
link glyph. The colour swatches in the New list and Colour and icon sheets are
samples of the fills, not selected states.

The building blocks are in `src/ui/`, one per component guideline:
`ModuleTile` (four sizes; `moduleTile(id)` reads a Module's group and glyph from
the catalogue), `WashHeader`, `PhotoHeader` with `usePhotoTitle`, `FactsStrip`,
`InsetList` / `InsetListItem` / `InsetRow` / `InsetAddRow`, `CompletedSection`,
`PinnedCard` / `PinnedRow`, `RecordThumb`, Home's `NowCard` and `TodayRail`,
and `HeaderIconButton` for an icon bar button. Their native-stack options are
`washScreenOptions` and `photoScreenOptions` in `src/ui/screen-header.ts`.

## Interaction vocabulary

What a press does, what a swipe does, what buzzes, what appears while things
load. Decided 2026-08-21 from the survey in
[`docs/records/2026-08-20-mobile-interaction-vocabulary.md`](../../docs/records/2026-08-20-mobile-interaction-vocabulary.md),
which keeps the alternatives and the reasoning. **A new screen follows these
rules; a rule that turns out wrong is changed here, not excepted in a component.**

**Draw only what the platform cannot.** Menus, sheets, tab bars, alerts and
search bars are the system's own, so iOS 26 renders them in Liquid Glass for
free. iOS is the reference and Android the honest port: the same behaviour,
drawn in each platform's idiom (a ripple where iOS fills the row, a snackbar
where iOS stays quiet).

### Touch

- **Press and hold opens the row's context menu, on every screen**, and means
  nothing else (`src/components/NativeContextMenu.tsx`, `@expo/ui`). Everything
  in a menu is also reachable from the row's detail screen.
- **Rearranging is a mode.** A list with a user-controlled order (task lists'
  `order` column) offers *Reorder* in its menu or header; Done leaves it.
- **Swipe right** does the row's main verb — completing a task. A row with no
  natural verb (a recipe) gets no swipe. **Swipe left** reveals a Delete that
  must be tapped; a full swipe left is reserved for Archive, which does not
  exist yet, so the slot stays empty (`src/components/SwipeableRow.tsx`).
- **Press states:** rows fill (iOS) or ripple (Android) — never React Native's
  default `opacity: 0.6`; buttons may dim or scale. Targets under ~44pt get `hitSlop={12}` — `QuickActionSheet` is the
  example to copy.

### Feedback

Haptics go through `src/feedback/haptics.ts`, named after events
(`haptics.itemCompleted()`), never called with a raw intensity at a call site.

| Event | Wrapper | Plays (iOS) |
| --- | --- | --- |
| Toggle, segmented control, picker step | `selectionChanged` | selection |
| Saved / item completed | `itemSaved` / `itemCompleted` | success |
| A whole set done ("Week planned") | `setCompleted` | success, unless a save just played one |
| Validation failed, write rejected | `actionFailed` | error |
| Swipe passes its threshold | `swipeThresholdPassed` | light impact |
| Hold-menu opens | `menuOpened` | medium impact |
| Pull-to-refresh fires | `refreshStarted` | light impact |
| Taps, scrolling, navigation, sheet detents | — | **nothing** |

A haptic is never the only signal: iOS plays nothing in Low Power Mode, with
haptics off, or while the camera or dictation is active.

- **Messages: usually none.** The confirmation is the screen changing. Words
  appear only for Undo and for a failure the person did not cause.
- **Undo or confirm, never both.** Reversible things just happen, with undo
  (complete, unpin, un-share). Permanent things ask first, in an alert that
  names what is destroyed (`confirmDestructive`, `src/feedback/`). Deleting a note goes to Recently deleted
  for 30 days (APP-346), so it just happens, with undo; deleting it for good
  there, and deleting anything else in gather, is permanent and confirms.
- **Completing puts an item away**, into a collapsed **Completed (n)** section
  at the bottom of its list.

### While you wait

- **Loading:** a skeleton of the eventual layout on first paint
  (`LoadingSkeleton`); nothing when re-querying content already on screen —
  Convex is live; a spinner only inside the control just pressed.
- **Optimistic writes** (`withOptimisticUpdate`) only for small, frequent,
  reversible writes; create new objects inside the update rather than mutating
  existing ones. A failed optimistic write rolls back visibly.
- **Pull to refresh** only where it actually fetches: the Notion- and
  Todoist-backed task lists ([ADR-0021](../../docs/adr/0021-task-backend-capabilities-and-manual-sync.md)).
  Elsewhere `ConnectionLostBanner` is the honest signal.
- **Empty states** are one of three kinds: *nothing yet* (one button that adds
  the first thing), *nothing found* (a way to clear the search or filter, never
  an add button), *nothing here for you* (a placeholder Module, a Group not
  joined: an explanation, no action).

### Chrome

- **Tabs** are the fixed five ([ADR-0018](../../docs/adr/0018-mobile-tabs-are-app-destinations-and-one-of-them-is-a-verb.md));
  `NativeTabs` with `minimizeBehavior="onScrollDown"`, and the Search tab
  carries `role: 'search'` (`src/shell/tabs.ts`). Badges only for something
  that needs counting. The tab bar is already glass; leave it unstyled.
- **Search:** a screen whose job is search uses `Stack.SearchBar` with default
  `placement`. A field that filters a list already on screen is
  `src/components/SearchField.tsx`.
- **Titles:** every screen sets a header `title`, even when nothing draws it
  (VoiceOver and the app switcher read it). Choose by content, defaulting to
  *Pushed* (back button, inline title). *Index*, the root of a tab, uses
  `headerLargeTitle` plus `contentInsetAdjustmentBehavior="automatic"` on a
  scroll view that is **the screen's first subview** — nested one level down it
  silently stops collapsing; make the scroll view and any pinned bar siblings.
  A Module screen without a photo is *Wash*: `washScreenOptions(title)` (a
  transparent bar and the native large title) and a `WashHeader` as the first
  thing inside the scroll view, with no horizontal padding around it — the
  Module's `tile-l` and a one-line summary (the count in `ink` 700, the scope in
  `muted`). A record with a photo is *Photo*: `photoScreenOptions`, a scroll
  view with `contentInsetAdjustmentBehavior="automatic"` (native tabs override
  `"never"`), and a `PhotoHeader` (the photo pulled up by the header's height
  to run full-bleed under the bar, an eyebrow and the record title) wired to
  `usePhotoTitle()` so the native inline title appears only once the in-content
  one has scrolled under the bar. Nothing is laid on the photo. The same record
  without a photo is *Wash* with its group tile, never a placeholder picture.
- **Getting out:** the native back button and edge swipe. No breadcrumbs on the
  phone; the web's rule that back goes to the parent, never to history, still
  holds, so every deep-linkable screen opens cold with a working parent.
- **Sheets** are `src/components/NativeSheet.tsx` around `@expo/ui`'s
  `BottomSheetModal`; the platform owns drag, keyboard, backdrop and dismissal.
  A share closes every open sheet, and a sheet form keeps what was typed as a
  draft: `useSheetDraft`, or `useSheetResume` when the screen holds the state
  (`src/ui/sheet-drafts.ts`). A new sheet form uses one of them; the covered
  list is in [Drop](../../docs/contracts/drop.md).
- **Glass** (`expo-glass-effect`) only on chrome floating over scrolling
  content, and every layout must read correctly as the plain `View` it becomes
  below iOS 26 and on Android.

### Forms and quick actions

- First field autofocused; `returnKeyType` chains `next` → `done`; the last
  field submits; the primary action is disabled until valid and submitting
  twice saves once. A validator returns a message key, not a sentence.
- Quick action kinds are ADR-0018's: `row` grows a field in the launcher,
  `handoff` pushes the Module's own screen. There is no `sheet` kind any more:
  "Log a meal", its only user, left the Add tab.
- **A quick capture returns you where you started.** **A review-and-save lands
  you on what you made** (recipe import), and the form leaves the stack so Back
  cannot reach something that would save a second copy.
