# Verbruik: usage charts, final (APP-1313)

Approved on 9 December 2026 by Eric ("Goedkeuren"), with both recommended
choices of round 1.

- **Study:** [`usage_final.html`](usage_final.html) (light, dark and system
  switch at the top), screenshots in [`usage_final/`](usage_final/). Round 1,
  the round that decided it: [`usage_round1.html`](usage_round1.html),
  screenshots in [`usage_round1/`](usage_round1/).
- **Where it lives:** a local HTML study in `designs/energy/`, not on the
  Energy canvas (no `APP-1313 Usage` page was made).
- **Data model:** none. No new table or field. Week and the comparisons need a
  new query and two new fields in the hour return shape (see Data); a monthly
  rollup table would be a data-model deviation that goes back to Eric first.

Phone and web, within direction A and the APP-577 chart grammar
([README §11](README.md#11-charts-app-577)). Group **Home**; no new colours:
`ink`, `home-text` (light) / `home-fill` (dark) for "uit zon en batterij",
`muted` for comparison bars, `hairStrong` baseline and dashed future, a
`home-text` on `home-wash` hatch for "teruggeleverd". Sample data (Thuis,
Zonneplan dynamic, 4,200 Wp, 10 kWh battery, gas meter, Wednesday 9 December
2026 19:55) is illustration only. Build from this file and the phone's tokens
and components (`apps/mobile/DESIGN_SYSTEM.md`), not from the study's markup.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | The stacked bar | **Where your power came from.** Above the baseline one bar per slot (hour, day or month) = the home's consumption, stacked: bottom **van het net** (`ink`), top **uit zon en batterij** (`home-text` / `home-fill`). Below the baseline only **teruggeleverd** (hatched). Nothing is counted twice. Replaces the APP-577 mirror (usage above, all solar below). |
| 2 | Comparison | **A card "Vergeleken"** under the chart: this period, the previous one and the same period a year earlier as three horizontal bars (this one `ink`, the others `muted`) with the value right, and one sentence with the differences. A running day compares completed hours ("t/m 19:00"). A running week or month compares completed days only (APP-1560). Exclude today from all three rows and the percentages. The total and chart still include today. No ghost bars in the chart. |
| 3 | Periods | **Dag · Week · Maand · Jaar**. Week runs Monday to Sunday (ISO week) and shows its number. |
| 4 | Unit | **kWh / €** as a mini segmented control at the right of the chart card's header, for every period (today only Jaar has it). In euro: what the grid import cost per slot at that slot's price above the line, what export earned below it (hatched). |
| 5 | Gas | Its own card in m³, only when the site has a gas channel. Bars in `ink`; the running slot an `ink` outline; future dashed. Per hour only when the gas channel has hourly data, else the card is left out on Dag. |
| 6 | Touch | Follows APP-1314: touching or dragging lights the bar, dims the rest to 35%, shows a callout (slot, total, split, price, cost), one selection haptic per new bar. Web: hover, tap and arrow-key focus show the same callout. |

## Journey

1. Energie › card "Verbruik en zon per uur" or row **Verbruik** (unchanged from
   APP-577).
2. Verbruik opens on **Dag, vandaag**. The segmented control switches period;
   the stepper ‹ › moves back in time (› disabled on the running period). The
   chosen date carries across a switch (day 3 Dec → Week shows week 49 → Maand
   shows December).
3. Touch or drag the chart for values; kWh / € switches the unit (kept per
   session across periods).
4. Bottom: row **Kosten per maand** to the month of the shown period. Back with
   ‹ Energie or swipe.

## Screens

Every period has the same order: segmented control, stepper, total card
(`home-wash`), chart card, Vergeleken (not on Jaar), battery (Dag only), gas
card, facts (Dag and Week), Kosten per maand row.

### Dag

- Stepper: `Woensdag 9 december`, sub `Vandaag` / `Gisteren` / nothing.
- Total: caption `{date}, tot nu` (today) or `{date}`; `numeral-xl` kWh with
  `kWh verbruikt`; note 1 `{kwh} kWh kwam van je dak en je batterij.` (only with
  solar or battery); note 2 (muted) `{€} stroom tot nu · {n} kWh minder|meer
  dan vorige {weekday}`.
- Chart card `Per uur`, 24 bars, 96–104 pt up, 40 pt down, axis 00/06/12/18/24.
  The running hour is a 2 pt `ink` outline; later hours a 4 pt dashed
  `hairStrong` outline at 28% height. Legend: Van het net, Uit zon en
  batterij, Teruggeleverd, Nog niet. Sentence: the peak so far and the export
  window.
- In €: card title `Kosten per uur`, legend Kosten van het net, Teruglevering
  bracht op, Dit uur, Nog niet. Total card switches to euro (`euro stroom`,
  note `{€} van het net, {€} terug voor teruglevering.`).
- Vergeleken `Vergeleken, t/m {HH}:00`: Vandaag / Vorige {weekday} (date) /
  Een jaar eerder ({weekday} {date} {year}, 364 days back so the weekday
  matches).
- Laadstand card as APP-577 (only with `batterySoc`).
- Gas per uur (hourly gas only).
- Facts 2×2: Van het net, Uit zon en batterij, Teruggeleverd, Energie kostte
  (Stroom kostte without gas).

### Week

- Stepper `30 nov – 6 dec`, sub `Week 49` (running: `Week 50, lopend`).
- Total caption `Week {n}, maandag t/m zondag`; notes `Gemiddeld {kwh} kWh
  per dag · {€} stroom` and the solar line.
- Chart `Per dag`, 7 bars labelled ma … zo, 110 pt up, 36 pt down. Sentence:
  busiest and quietest day.
- Vergeleken: Week {n} / Week {n−1} / Week {n}, {year−1} (each with its dates).
  In a running week, `Vergeleken, t/m {weekday}` names the last day compared,
  at latest yesterday. Hide the card on Monday.
- Gas per dag; facts; Kosten per maand (month of the week's Thursday).

### Maand

- Stepper `December 2026`, sub `Lopende maand`.
- Total caption `1 t/m {d} {month}, tot nu`; note `Gemiddeld {kwh} kWh per
  dag. {previous}: {kwh} per dag.` (existing `noteMonthPrevious`).
- Chart `Per dag in {month}`, 28–31 bars, axis 1/10/20/31; today outlined,
  later days dashed. Sentence: busiest day.
- Vergeleken `Vergeleken, 1 t/m {d}`: this month / previous month, same days /
  same month last year, same days. In a running month, `{d}` is the last day
  compared, at latest yesterday. Hide the card on the first of the month.
- Gas per dag; Kosten per maand.

### Jaar

- As APP-577 (paired months, last year `muted`, this year `ink`, running month
  outlined), with kWh / € moved into the chart card header instead of its own
  segmented row. Rows this year / last year / difference for the same
  completed months stay (no Vergeleken card). Gas per maand below.
  Kosten row sub `Per maand in euro: zet kWh / € op €`.

### Web (`src/routes/_app/energy/usage.tsx`)

Same functions in the module's web layout: breadcrumb `Energie › Verbruik`,
title with the segmented control right, stepper under it. Two columns: chart
card and gas left (chart wide enough for a label every 2 hours), total,
Vergeleken and facts right (380 px). Callout on hover, tap and keyboard focus;
←/→ move through bars.

## States

| State | What shows |
| --- | --- |
| Loading | Segmented control and stepper at once; skeletons in the shape of the period (total, 7/24/31 bars, Vergeleken lines). When switching, the previous chart stays until the new data arrives. |
| Empty period | Total `—` with `Nog geen verbruik in deze periode.`; a card `Geen data voor {period}` that says why (source linked since / history starts on) and `Bronnen bekijken`. No zeros, no empty chart, no Vergeleken card. |
| Partial | Hours (or days) without data are a finer dotted outline at half height, distinct from "Nog niet". The total note says what is missing and that the total excludes it: `Van {from} tot {to} ontbreekt: {source} gaf geen data. Het totaal is zonder die uren.` Vergeleken compares the same hours only; the hour a clock change skips or repeats is left out too, and a day known from meter readings only then gets `—`. Whole days are compared only when they are equally long: 23, 24 or 25 hours. While the grid meter is silent, use is not known: the other meters (sun, battery, export) count only for hours a grid import row can hold (APP-1513). An hour between two rows was caught up by the next one (Home Assistant, Enelogic and HomeWizard put missed hours in their next row): the total counts it, the chart draws it as a gap, and the note says so: `Van {from} tot {to} is er geen cijfer per uur. Het totaal telt die uren wel mee.` Hours after the meter's last row are left out until it comes back. A gap over midnight puts one day's use in another day's row, which cannot be split: those days get `—` with `Geen totaal voor deze dag: …`, and their week and month totals still count them, so day, week and month always add up. The missed hours' use counts with the row that holds their import, on its day, in the same month: a gap from Sunday into Monday counts Sunday evening in Monday's week, with all of its meters, never the sun in one week and the import in the other. Over the end of a month each month keeps its own part. |
| Only meter readings | No hour chart on Dag (existing `noHours` note); Week and Maand bars `ink` only, legend `Van het net, geschat`, `estimatedNote` under the total, a sentence naming the reading dates. |
| No solar or battery | No amber part, no hatch, legend and facts leave those out (not zeros). |
| No gas channel | No gas card; Energie kostte becomes Stroom kostte. |
| No prices or contract | € switch disabled with `Nog niet beschikbaar` (existing `costNotAvailable`). |
| Small screen, larger text | iPhone SE at +2 steps: stepper shortens the date (`Wo 9 dec`), legend wraps, numerals `maxFontSizeMultiplier` 1.5. |
| Dark | Amber becomes `home-fill`; the hatch stays readable. Dag and Week dark are in the study. |

Every chart is a `figure` with an `aria-label` that says the answer (peak,
total, split, comparison); bars hidden from VoiceOver; the sentence under the
chart says the same for everyone.

## Copy

New keys under `energy.usage` in `packages/core/src/messages/{nl,en}/energy.ts`.
Existing keys reused: `day`, `month`, `year`, `kwh`, `used`, `todayCaption`,
`perHour`, `perDayIn`, `perMonth`, `legendFuture`, `legendRunning`,
`noteDaySolar`, `noteMonthPrevious`, `noHours`, `estimatedNote`, `socTitle`,
`factFromGrid`, `factFromSolar`, `factExported`, `factCost`,
`factCostWithGas`, `costsRow`, `chartEmpty`, `costNotAvailable`, previous/next
labels. `euro` stays as the accessible label of the `€` segment.

| Key | NL | EN |
| --- | --- | --- |
| `week` | Week | Week |
| `weekNumber` | Week {n} | Week {n} |
| `weekRunning` | Week {n}, lopend | Week {n}, running |
| `weekCaption` | Week {n}, maandag t/m zondag | Week {n}, Monday to Sunday |
| `today` / `yesterday` | Vandaag / Gisteren | Today / Yesterday |
| `runningMonth` / `runningYear` | Lopende maand / Lopend jaar | Running month / Running year |
| `perDay` | Per dag | Per day |
| `costPerHour` | Kosten per uur | Cost per hour |
| `legendFromGrid` | Van het net | From the grid |
| `legendFromSolar` | Uit zon en batterij | From solar and battery |
| `legendExported` | Teruggeleverd | Returned |
| `legendGridCost` | Kosten van het net | Grid cost |
| `legendExportEarned` | Teruglevering bracht op | Export earned |
| `legendThisHour` / `legendToday` | Dit uur / Vandaag | This hour / Today |
| `legendEstimated` | Van het net, geschat | From the grid, estimated |
| `compareTitle` | Vergeleken | Compared |
| `compareUntilHour` | Vergeleken, t/m {hour} | Compared, up to {hour} |
| `compareUntilDay` | Vergeleken, 1 t/m {day} | Compared, 1 to {day} |
| `comparePreviousWeekday` | Vorige {weekday} | Last {weekday} |
| `compareYearEarlier` | Een jaar eerder | A year earlier |
| `compareLess` / `compareMore` / `compareSame` | {percent}% minder dan {what} / {percent}% meer dan {what} / Even veel als {what} | {percent}% less than {what} / {percent}% more than {what} / The same as {what} |
| `peakSoFar` | Piek tot nu: {hour}, {kwh} kWh. | Peak so far: {hour}, {kwh} kWh. |
| `exportWindow` | Tussen {from} en {to} ging {kwh} kWh terug het net op. | Between {from} and {to}, {kwh} kWh went back to the grid. |
| `busiestDay` | {day} was de drukste dag: {kwh} kWh. | {day} was the busiest day: {kwh} kWh. |
| `quietestDay` | {day} de rustigste: {kwh} kWh. | {day} the quietest: {kwh} kWh. |
| `weekAverage` | Gemiddeld {kwh} kWh per dag · {cost} stroom | On average {kwh} kWh a day · {cost} electricity |
| `dayCostNote` | {cost} stroom tot nu | {cost} electricity so far |
| `euroTotal` | euro stroom | euro electricity |
| `euroSplit` | {import} van het net, {export} terug voor teruglevering. | {import} from the grid, {export} back for export. |
| `missingHours` | Van {from} tot {to} ontbreekt: {source} gaf geen data. Het totaal is zonder die uren. | {from} to {to} is missing: {source} sent no data. The total leaves those hours out. |
| `emptyTitle` | Geen data voor {period} | No data for {period} |
| `emptySources` | Bronnen bekijken | View sources |
| `gasPerHour` / `gasPerDay` / `gasPerMonth` | Gas per uur / Gas per dag / Gas per maand | Gas per hour / Gas per day / Gas per month |
| `gasSoFar` | Tot nu {m3} m³. | {m3} m³ so far. |
| `previousWeek` / `nextWeek` | Vorige week / Volgende week | Previous week / Next week |

The empty-state body names the real cause from the source (linked since,
history start); write it per cause in the build, in the same voice.

## Bindings

Phone (`apps/mobile/src/features/energy/`):

- `energy-usage-screen.tsx`, route `apps/mobile/app/(app)/(tabs)/all/energy/usage.tsx`:
  `EnergyUsageRange` gains `'week'`.
- `components/energy-period-stepper.tsx`: week labels and the ISO week sub.
- `components/energy-total-card.tsx`: unchanged shape, new notes.
- `components/energy-day-bars.tsx` + `energy-mirror-chart.tsx`: becomes the
  stacked chart of decision 1 (import + self-used stacked above, export
  hatched below), for hours, days and (in €) costs. The mirror stays only
  where APP-577 uses it outside Verbruik (Home card), unless the build moves
  that too; Home's card is out of scope.
- `components/energy-year-chart.tsx`: unchanged; the unit moves into the card
  header.
- `components/energy-soc-chart.tsx`, `energy-fact-grid.tsx`,
  `energy-number-row.tsx`: reused.
- New: a comparison card (three bars + sentence) and a gas card; a mini
  segmented control for kWh / € in the card header (existing segmented
  component at small size).
- Touch: the APP-1314 chart-touch hook and callout.

Web (`src/components/energy/`): `EnergyUsagePage.tsx` and `energySeries.ts`
the same, with `energyShared.tsx` for the card shapes.

## Data

- **Week:** new query `energyUsage.week({ groupSlug, week: 'YYYY-Www', month,
  today })` returning the same `periodValidator` as `month` (the week's days in
  that month; a week over two months is asked for twice). Shared week
  helpers in `packages/core` (ISO week of a civil date, its Monday–Sunday).
- **Comparisons:** a query (`energyUsage.compare`) or fields on each period
  result with three totals: this period, previous, same period last year, each
  cut at the same point (hour for a running day, last completed day for a running week or
  month). Day compares with 7 and 364 days earlier.
- **Hours:** `energyHourValidator` gains `gasM3: number | null` (only from an
  hourly gas channel) and the hour's import cost and export credit in cents
  from `energyPrices` and the contract, so € per hour and the callout's
  price come from the server.
- Year keeps reading `month` per month; if that is too slow, a rollup table
  goes back to Eric as a data model first.
- No schema change. Blast radius stays `med`.

## Open runtime questions

- APP-1314 (chart touch) may land after this build; then build the callout
  here in its pattern and let APP-1314 reuse it, or wait. Decide when
  APP-1314's state is known.
- Whether Home Assistant's gas statistic is hourly for most sites; if not, Dag
  has no gas card and that is fine.
- With net metering, what "cost per hour" means: the study shows import at
  the hour's price and export at its price, before netting. Check against
  `computeEnergyRange` that the hours add up to the day's cost; if they don't,
  say so under the € chart.
