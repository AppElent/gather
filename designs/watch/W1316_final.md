# Apple Watch Energy day view: final (APP-1316)

Approved by Eric on 10 December 2026 ("Goedkeuren", with the recommended
choices): **A, a second vertical page** under Prices, and **solar under the
line in amber**, as on the phone. Option B (a section at the bottom of the
prices screen) stays on the `W1316-Verbruik` artboard as the record, marked
"niet gekozen".

- **Canvas:** https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn, page
  `APP-1316 Verbruik vandaag` (round 1 is the final).
- **Source:** [`W1316_final/`](W1316_final/): `W1316-Verbruik` (page 1 with the
  page indicator, page 2, scrolled to the facts, evening, a sunny day, option B)
  and `W1316-Staten` (loading, just after midnight, source behind, out of date,
  no contract and no solar, meter readings only, larger text, opening and
  returning). Copy on the artboards is Dutch; the English strings are below.
- **Round record:** screenshots in [`W1316_round1/`](W1316_round1/).
- **Data model:** none. `GET /watch/v1/energy` gains a field; no schema change.

## Where it sits

- Power (`EnergyModule`) becomes two vertical pages
  (`TabView` with `.verticalPage`). Page 1 is the prices screen of
  [`W1192_final.md`](W1192_final.md), unchanged. Page 2 is today so far.
- The Digital Crown scrolls a page and goes on to the next one past its end.
  watchOS draws the page indicator (two dots); build none.
- Page 2 exists only when the site has an electricity meter (`usage` is not
  null). Otherwise Power stays the one prices screen, without an indicator.
- From the start list, Power opens on the page last viewed. The electricity
  widget always opens page 1. A later usage widget (APP-1187) opens page 2, so
  give the page its own link target.
- "‹ Stroom" returns to the start list from both pages. The start-list row
  stays "29 ct · gemiddeld".
- Page 2 does not depend on prices: without a price source page 1 shows its
  own empty state and page 2 still shows usage.

## Page 2: today so far

One scrolling page, top to bottom.

1. **Heading.** "Vandaag tot 11:00", small and muted: the end of the last hour
   with data, so the running hour never looks complete.
2. **Usage and cost.** Usage in kWh, one decimal, 40 pt in the rounded numeral
   font with a small "kWh". On the right the cost, "€ 1,21". It is the phone's
   day total (`cost.totalCents`), so it includes the day's fixed costs and, with
   a gas meter, gas. Below zero it gets a minus ("−€ 1,36") and no colour.
3. **Chart.** Every hour of the day. Usage above the line in ink `#F1F3F1`,
   solar below it in amber `#D99B2B`, both from zero on one shared scale. The
   line is `#5E6764`. Hours still to come are a 2 px stub `#2A2E2C`. A short ink
   mark sits under the hour now, as on page 1. Axis labels 00, 06, 12, 18.
   Without a solar channel there is no lower half. On a clock-change day the
   chart has 23 or 25 hours: reuse the axis rule of `EnergyDayChart`.
4. **Facts**, label left and value right:
   - Van het net: `importKwh`.
   - Zon en batterij: `consumptionKwh − importKwh`, never below 0. Only with a
     solar or battery channel.
   - Teruggeleverd: `exportKwh`. Only with an export channel.
   - Stroom kostte, or Energie kostte with a gas channel: the same total as at
     the top.
5. **Footer.** "Home Assistant · bijgewerkt 11:04": the source's label and its
   last sync.

Chart label for VoiceOver: "Verbruik per uur vandaag, tot 11:00. Het hoogst om
07:00, 0,7 kWh. Zon het hoogst om 10:00, 0,3 kWh." Without solar the last
sentence goes. The axis and the mark are hidden from VoiceOver. Usage and cost
read as one element.

## States (`W1316-Staten`)

- **Loading:** first sync, no copy yet: a skeleton in the page's shape. With a
  copy, the copy stays on screen while it refreshes. Without a copy the watch
  does not know yet whether page 2 exists, so the skeleton shows only when
  page 2 is opened directly.
- **No hours yet** (just after midnight): heading "Vandaag", "Nog geen uren
  vandaag" instead of a zero, the chart with only hours to come, and "Het
  eerste uur verschijnt kort na 01:00." After 03:00 that line is replaced by
  "Kijk bij Bronnen in Energie.", since the source is then behind.
- **Source behind:** when the copy was fetched more than 2 hours after the last
  hour with data. "Geen nieuwe uren sinds 07:00" and "Kijk bij Bronnen in
  Energie." above the chart. Compare with the time of the copy, not with now:
  a watch that is offline has an old copy, not a broken source, and keeps the
  shell's offline footer.
- **Out of date** (the copy is of an earlier Amsterdam day): "Verbruik
  verouderd", "Laatste kopie: di 8 dec, 22:10. Gather kon het niet bijwerken."
  and "Opnieuw", the pattern of the prices page.
- **No cost** (`costStatus` is not `ok`): nothing on the right of the usage, and
  "—" as the cost fact, with a hint under it: "Kies een contract in Energie."
  for `noContract`, "Nog niet beschikbaar" (the phone's words) for `noPrices`.
- **Meter readings only** (`hasHourly` is false): bolt glyph, "Geen verbruik per
  uur", "Met alleen meterstanden is er geen verbruik per uur. Koppel Home
  Assistant in Energie."
- **Larger text** (accessibility sizes): usage and cost stack, the chart stays,
  and each fact puts its value under its label.

## Data for the build

`GET /watch/v1/energy` gains **`usage`**. `today` in that answer already holds
today's prices, so it cannot be the name.

```text
usage: null | {
  day,                     // Amsterdam day, YYYY-MM-DD
  hasHourly,               // false: meter readings only
  throughHour,             // ms, end of the last hour with data; null: none yet
  channels: { solar, battery, gridExport, gas },
  consumptionKwh, importKwh, exportKwh,
  costCents,               // null unless costStatus is ok
  costStatus,              // ok | noData | noContract | noPrices
  hours: [{ start, consumptionKwh, solarKwh }],   // every hour of the day
  source,                  // label, or null
  updatedAt,               // the source's lastSyncedAt in ms, or null
}
```

- `usage` is null without an address or without a `gridImport` channel.
- An hour without data has `consumptionKwh: null`; `solarKwh` is null without
  solar. Times are in milliseconds, as `start` in the price hours.
- The numbers come from the same computation as the phone's day
  (`convex/energyUsage.ts` `day`), shared rather than copied, so the watch and
  the phone never differ. With net metering that day reads its month so far.
- `source` and `updatedAt` are those of the source behind the `gridImport`
  channel. Never return its secret, URL or error.
- Scope stays the key's own Group, as for the prices.
- **Keep `WATCH_MODULES.energy` at 1.** The field is an addition, and a watch
  build hides a Module whose version it does not read, so a bump would take
  Power and the electricity widget away from every installed build. The watch
  decodes `usage` as optional, as it does `aisleOrder` and `cardName`; a copy
  without it has no page 2 until the next sync.
- The copy is the App Group snapshot the prices already use. The page makes no
  other call.
- Update the route's row in
  [`docs/contracts/watch-api.md`](../../docs/contracts/watch-api.md).

## Copy (nl / en)

Words the phone already has come from `packages/core/src/messages/*/energy.ts`.

| Key | nl | en |
| --- | --- | --- |
| Heading | Vandaag tot {time} | Today until {time} |
| Heading, no hours | Vandaag | Today |
| Usage | {kwh} kWh | {kwh} kWh |
| From the grid | Van het net | From the grid |
| Solar and battery | Zon en batterij | Solar and battery |
| Exported | Teruggeleverd | Returned |
| Cost | Stroom kostte | Electricity cost |
| Cost, with gas | Energie kostte | Energy cost |
| Footer | {source} · bijgewerkt {time} | {source} · updated {time} |
| No hours yet | Nog geen uren vandaag | No hours yet today |
| No hours yet, hint | Het eerste uur verschijnt kort na 01:00. | The first hour appears shortly after 01:00. |
| Source behind | Geen nieuwe uren sinds {time} | No new hours since {time} |
| Source behind, hint | Kijk bij Bronnen in Energie. | Check Sources in Energy. |
| Out of date | Verbruik verouderd | Usage out of date |
| Out of date, hint | Laatste kopie: {date}. Gather kon het niet bijwerken. | Last copy: {date}. Gather couldn't update it. |
| Retry | Opnieuw (existing key "Try again") | Try again |
| No contract, hint | Kies een contract in Energie. | Choose a contract in Energy. |
| No prices, hint | Nog niet beschikbaar | Not available yet |
| Meter readings only | Geen verbruik per uur | No usage per hour |
| Meter readings only, hint | Met alleen meterstanden is er geen verbruik per uur. Koppel Home Assistant in Energie. | Meter readings alone give no usage per hour. Connect Home Assistant in Energy. |
| Chart label | Verbruik per uur vandaag, tot {time}. Het hoogst om {hour}, {kwh} kWh. | Usage per hour today, until {time}. Highest at {hour}, {kwh} kWh. |
| Chart label, solar | Zon het hoogst om {hour}, {kwh} kWh. | Solar highest at {hour}, {kwh} kWh. |
| Chart label, source behind | Verbruik per uur vandaag, tot {time}. Geen nieuwe uren sinds {time}. | Usage per hour today, until {time}. No new hours since {time}. |
| Chart label, no hours | Nog geen verbruik vandaag. | No usage yet today. |

All strings go in `apps/mobile/targets/watch/Localizable.xcstrings` with NL and
EN.

## Open runtime questions

- Whether the Crown moves from the end of a scrolling page 1 to page 2 without
  a catch, and back: check on a simulator and on a real watch.
- Whether the native page indicator covers the right end of the heading on the
  smallest watch.

## Out of scope

- Gas usage in m³, week, month and year on the watch.
- The usage widget (APP-1187).
