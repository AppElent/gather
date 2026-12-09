# Touch a chart: the value of one bar: final (APP-1314)

Approved on 9 December 2026 by Eric ("Goedkeuren"), with the five recommended
choices of round 1.

- **Study:** [`chart-callout_final.html`](chart-callout_final.html) (light, dark
  and system switch at the top; every chart works with a finger, mouse or
  keyboard), screenshots in [`chart-callout_final/`](chart-callout_final/).
  Round 1, the round that decided it:
  [`chart-callout_round1.html`](chart-callout_round1.html), screenshots in
  [`chart-callout_round1/`](chart-callout_round1/), also as a
  [Claude Artifact](https://claude.ai/artifact/8w5FEpcNstpmyY5AtvF9Ur).
- **Where it lives:** a local HTML study in `designs/energy/`, not on the
  Energy canvas.
- **Builds on:** the Energy study ([README](README.md) §3 Prices, §11 Charts,
  APP-577). Same tokens, no new colours, no new data.

Eric's ask (8 December): touching a bar chart gives haptic feedback and shows
the value (price, usage, whatever the chart shows). One pattern for **every bar
chart in Gather**, starting with Energy: Prices today/tomorrow, Home "Prijs per
uur vandaag" and "Verbruik en zon per uur", Verbruik Dag/Maand/Jaar, Zon en
batterij (solar per hour, state of charge, self-sufficiency per day) and Kosten
(per day, per month 2026 vs 2025). Phone and web. Build from this file and the
phone's tokens and components (`apps/mobile/DESIGN_SYSTEM.md`), not from the
study's markup.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Where the value appears | **A: the label follows the bar**, with a 1 pt `ink` line from the label to the bar. It stays inside the card with a 12 pt margin: at an edge the label shifts, the line stays on the bar. Not B (fixed top left). |
| 2 | What happens on release | **The label stays.** It closes on a tap beside the chart, a second tap on the same bar, switching Vandaag/Morgen or Dag/Maand/Jaar, or leaving the screen. Scrolling does not close it. |
| 3 | How a price reads | **"€ 0,24 per kWh"**, the same as the Stroom nu card, not "24 ct/kWh" from the issue. |
| 4 | VoiceOver | The chart is **one adjustable element**: the existing summary stays its label, swiping up or down steps per bar. Not one element per bar. |
| 5 | Charts that open a screen (Home) | A tap **beside** the chart still opens Prijzen or Verbruik; a tap **on** the chart selects a bar. |

## The gesture

Numbers match the study's section 1.

1. **At rest.** The chart as today, no selection.
2. **Touch.** A tap on a bar selects it: one light haptic tick, that bar keeps
   its own look, every other bar goes to 32% opacity, the line and the label
   appear. The label covers the card's header (title and summary fade out in
   120 ms), so the chart never moves.
3. **Drag.** A horizontal drag selects the bar under the finger at once and
   follows it. **One tick per new bar**; staying on a bar does not tick.
4. **Released.** The label stays (decision 2).
5. **Edge and tomorrow.** At the first or last bar the label shifts inside the
   card; the line stays at the bar.

Rules:

- The whole column is the hit area, also above a short bar. With 31 days the
  finger picks the nearest column.
- A vertical swipe that starts on a chart scrolls the screen and selects
  nothing. A horizontal drag never scrolls.
- One selection per screen: touching another chart closes the previous one.
- Haptics are never the only signal: dimming, line and label always show. With
  Reduce Motion the header swaps without the fade.

## Every chart

Section 2 of the study. The grammar: first the value(s) with unit, then the
period. Two series in one chart name both. An hour or day still to come says
so, never 0.

| Chart | Selected look | Line ends at |
| --- | --- | --- |
| Price per hour (Prices, Home) | Bar keeps its colour: past `surface-2`, cheapest 3 `ink`, now an `ink` outline, rest `hairStrong` | Top of the bar |
| Usage and solar per hour (mirrored) | Both halves of the column stay full | The baseline |
| Hour or day still to come | Dashed outline stays | The dashed bar |
| Per day (month view) | Bar stays `ink` | Top of the bar |
| Year, 2026 next to 2025 | The month's pair is one target; both bars stay full | Top of the taller bar |
| State of charge | A 10 pt `ink` dot (2 pt `surface` ring) on the line; the strip cell stays full, the line goes to 45% | The dot |

## Look

- Label: `surface-2`, radius 12, no shadow, padding 6 / 10. Line 1 the value in
  `numeralS` style (rounded 700, 17) with the unit in footnote 600 `muted`;
  line 2 the period in footnote `muted`. Tabular numerals.
- Placed above the plot, centred on the bar, clamped to the card with 12 pt.
- Largest text (AX3): the label may wrap to two lines and 78% of the card's
  width; the header grows with it so nothing overlaps.
- iPhone SE (375 pt): the label fits at every bar.

## Copy

New keys in the Energy messages (`packages/core/src/messages/{nl,en}/energy.ts`).
Formatting goes in `@gather/core` next to `energyPricePresent.ts`, so phone and
web print the same text. Times use an en dash; the last hour is `23:00–24:00`.

| Chart | Line 1 (nl) | Line 2 (nl) | en |
| --- | --- | --- | --- |
| Price per hour | `€ 0,24 per kWh` | `14:00–15:00`, `… · nu`, `… · goedkoopste 3 uur`; tomorrow prefixed `morgen` | `€0.24 per kWh` · `14:00–15:00` · `now` / `cheapest 3 hours`; `tomorrow` |
| Usage and solar per hour | `0,48 kWh verbruikt · 0,22 kWh zon` (solar part only when > 0) | `10:00–11:00`, current hour `… · tot nu` | `0.48 kWh used · 0.22 kWh solar` · `so far` |
| Still to come | `Nog niet bekend` | the hour or day | `Not known yet` |
| Past, no value | `Geen gegevens` | the hour or day | `No data` |
| Per day | `12,3 kWh` | `di 8 december`, today `wo 9 december · tot nu` | `12.3 kWh` · `Tue 8 December` · `so far` |
| Year | `2026: 312 kWh · 2025: 344 kWh` (euro view: amounts) | `maart · 9% minder` / `meer`; running month `december · tot nu`, no difference | `March · 9% less` / `more` · `December · so far` |
| State of charge | `64%` | `13:00–14:00 · laden` / `ontladen` / `rust` | `charging` / `discharging` / `idle` |
| VoiceOver hint | `Veeg omhoog of omlaag om per uur te horen.` (`per dag`, `per maand`) | | `Swipe up or down to hear each hour.` (`each day`, `each month`) |

The spoken value is line 2 then line 1 as one sentence: `15:00–16:00, € 0,26
per kWh`.

## Bindings

**Phone.**

- One shared chart-selection part used by every bar chart (today
  `apps/mobile/src/features/energy/components/energy-price-bars.tsx` and the
  APP-577 charts), not per chart.
- Gesture: React Native Gesture Handler. A `Pan` with `activeOffsetX` (about
  ±8) and `failOffsetY` (about ±8), so a vertical swipe goes to the ScrollView,
  composed with a `Tap`. Column index from the x position over the plot width.
- Haptics: `haptics.selectionChanged()` from `apps/mobile/src/feedback/haptics`
  on each new index, as `DragList` does.
- Accessibility: the chart view is `accessible` with
  `accessibilityRole="adjustable"`, `accessibilityLabel` = the existing
  summary, `accessibilityHint` from the copy table, `accessibilityValue={{ text }}`
  = the spoken value of the selected bar, and
  `onAccessibilityAction` for `increment` / `decrement` (same tick). The bars
  and the visible label stay hidden from VoiceOver. The sentence under the
  chart stays for everyone.
- Selection state lives in the screen; switching the segmented control or
  leaving the screen clears it.

**Web.**

- The same label and text. Mouse: hover shows the label, leaving hides it
  unless a click pinned it. Touch: a tap pins it. Keyboard: the figure has
  `tabindex="0"` and `role="slider"` with `aria-valuetext` = the spoken value;
  focus selects the current hour (or the last bar with data), ← → step,
  Home / End go to the first / last bar, Esc closes. `aria-valuemin`,
  `aria-valuemax`, `aria-valuenow` are the bar indexes. The visible label is
  `aria-hidden`.

## States to cover in the build

- At rest, touched, dragging, released, closed (each close path from decision 2).
- First and last bar (label clamped), current hour, cheapest block, tomorrow.
- Future hour or day, a past hour without data, a mirrored hour without solar.
- Year view in kWh and in euro; the running month.
- State of charge before and after now.
- Home: tap beside the chart opens the screen; tap on it selects.
- Dark, largest text (AX3), iPhone SE, Reduce Motion, VoiceOver; web hover,
  touch and keyboard.
