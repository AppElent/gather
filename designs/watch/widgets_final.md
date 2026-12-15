# Apple Watch widgets and complications: final (APP-1102)

Approved by Eric on 4 December 2026 ("Goedkeuren", with the recommended
choices): the price gauge is **option A, ink with a gauge, like the Energy
module, no traffic-light colours**. Option B (a green-to-red gradient) stays on
the energy board as the record; a relayed decision for B earlier that morning
was superseded by Eric's own answer. The follow-ups below
were approved as recommended.

**Rectangular electricity widget, revised (APP-1315):** approved by Eric on
8 December 2026 ("Goedkeuren", with the recommended choices): **option A**,
"Nu" before the price and a tick under the current hour's bar, the bars beside
it as before, and the third line "Goedkoopst 14:00 · 19 ct" (start time and
the block's mean price, not the full range). Canvas page `APP-1315
Energie-widget`; source `widgets_final/W1315-Energie.dc.html`. Option B stays
on that artboard as the record.

- **Canvas:** https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn, page
  `APP-1102 Widgets en complicaties` (round 1 is the final; option A stays on
  the energy board as the record).
- **Source:** [`widgets_final/`](widgets_final/): `W1102-Energie`,
  `W1102-Kaarten`, `W1102-Meer`, `W1102-Wijzerplaat`, `W1315-Energie`
  (the revised rectangular electricity widget, APP-1315), and
  [`W1187-Widgets` and `W1187-Staten`](#more-watch-widgets-app-1187).
  The artboards are in Dutch. English strings appear below.
- **Data model:** none. No settings are stored on the server. WidgetKit
  holds the per-widget card, note and task list choices.

## Rules for every widget

- A widget reads the snapshot the watch app already keeps, through an App Group
  shared by the watch app and the widget extension. It makes no network call
  and never reads the device key. The watch app reloads timelines after a sync.
- Families: `accessoryCircular`, `accessoryRectangular` (also the Smart Stack),
  `accessoryInline`, `accessoryCorner`, where the table below says so.
- Look: as the watch app (`README.md`): numerals in ink, rounded font for
  numbers, the module's group text colour only on the small title
  (kitchen `#6FD6CD`, home `#F2C060`). No traffic-light colours anywhere,
  the price gauge included (option A).
- A tap opens that module in the watch app; the loyalty card opens its code.
- **Tinted faces** (`widgetRenderingMode == .accented`/`.vibrant`): everything
  takes the face's tint. Meaning stays in shape: filled
  against outlined bars, the dot's place on the gauge, the words.
- **Larger text** (accessibility sizes): the rectangular energy widget drops
  the bars and keeps "Nu" with the price, the judgement and the cheapest line;
  lists drop to one line.
- **Not paired**: unpairing, a 401/403 or `{ unpaired: true }` wipes the shared
  snapshots; every widget then shows "Open Gather op je iPhone" (rectangular,
  inline) or a link glyph (circular, corner). No Group data stays visible.

## The widgets

| Widget | Circular | Rectangular / Smart Stack | Inline | Corner | Config |
| --- | --- | --- | --- | --- | --- |
| Electricity price (required) | gauge + cents | price now, judgement, next 8 hours, cheapest block and its price | price + cheapest hour | gauge + price | none |
| Loyalty card (required) | logo | logo, shop, card name | — | logo + curved name | card (AppIntent) |
| Groceries | open count | count, first items, list name | count | count | none (the watch's list) |
| Today | items left today | next appointment, tasks, dinner | summary | — | none |
| Next appointment | time + short title | title, time, calendar | time + title | — | none |
| Dinner | — | tonight and tomorrow, tomorrow from 20:00 | one meal | — | none |
| Pinned note | — | title and two lines | — | — | note |
| Usage today | kWh | kWh, cost when known, detail | kWh and optional cost | kWh | none |
| Tasks today | count and list | open, overdue, first task | count | count | list |

### Electricity price (`W1102-Energie`, rectangular `W1315-Energie`)

- **Rectangular (`W1315-Energie`, option A, replaces the `W1102-Energie`
  layout):** bolt glyph and "Stroom" in home text, the judgement
  (`energy.cheap`/`average`/`expensive`, from `judgeEnergyPrice`) in muted at
  the right. Middle row: "Nu" in muted, then the price now in cents, large;
  the eight bars from the current hour sit to its right. The cheapest three
  consecutive hours are filled ink, the rest `#4A514E`, as on the phone's
  Prices chart (`energyPriceChart`). The current hour has a 3 pt ink tick
  under its bar, always: an ink outline outside the cheapest block, filled
  (and still ticked) inside it, so one bar always reads as "now". Bars scale
  from zero to the highest of the eight bars shown, also when they run into
  tomorrow, so half the price is half the height, as on the phone; a zero or
  negative price keeps a 2 pt bar (APP-1445, Eric, 10 Dec 2026; the artboard
  still draws the earlier lowest-to-highest scale). A 4 pt extra gap marks
  midnight. Third line: before the block
  "Goedkoopst {start} · {price} ct", during it "Goedkoop tot {end} · {price}
  ct" (the cheapest block of today, or of tomorrow once today's has passed);
  {price} is the rounded mean of the block's three hours from the snapshot.
  At accessibility text sizes the bars are dropped: "Nu" with the price, the
  judgement and the third line stay, the line shrinking to 80% before it
  wraps. Option B (price as heading, full-width bars with times under them)
  stays on the canvas as the record (APP-1315, approved 8 Dec 2026).
- **Circular (A):** a 270° gauge from today's cheapest to most expensive hour,
  track `#4A514E` (SwiftUI `Gauge` with `.accessoryCircular`, no gradient); a
  white dot with a black edge marks the price now; the cents in the middle,
  "ct" under it. The judgement word carries cheap or expensive, not colour.
- **Corner:** the price as curved text, the same gauge along the edge.
- **Inline:** before the cheapest block "29 ct · goedkoopst 14:00"; during it
  "19 ct · goedkoop tot 17:00"; after it tomorrow's cheapest hour if known,
  else only the price.
- **Timeline:** one entry per hour from the snapshot (today and tomorrow), so
  it advances without the network. Relevance (Smart Stack): high during the
  cheapest block and the hour before it; no location.
- **Empty:** no address, no price source, or today's prices missing:
  "Nog geen prijzen" / "Kies een prijsbron in Energie."; circular "–".
- **Stale:** the snapshot no longer holds the current hour: "Prijzen verouderd"
  with the snapshot's time, "Open Gather op je watch."
- Needs `GET /watch/v1/energy` (today and tomorrow's hourly prices, the
  judgement inputs and the cheapest block), and `energy` in `/watch/v1/modules`.

### Loyalty card (`W1102-Kaarten`)

- **Circular:** the catalogue logo cropped to a circle; tinted: outline and
  initials only. **Corner:** logo in the corner, shop name curved.
  **Rectangular:** logo, shop name, "Bonuskaart · tik voor de code".
- **Configuration:** an AppIntent lists the Group's cards in Group order
  (APP-440), from the snapshot. Picked when editing the face or in the iPhone's
  Watch app.
- **Tap:** deep link to that card's code screen (APP-657), white, no dimming.
- **Empty:** no card chosen: "Kies een kaart" / "Houd de wijzerplaat
  ingedrukt."; card removed: "Kaart niet gevonden"; no cards in the Group:
  "Voeg kaarten toe op je iPhone".

### Groceries, Today, Next appointment (`W1102-Meer`)

- **Groceries:** open items of the list the watch follows (chosen on the
  iPhone); rectangular shows the count, the first three items, the list name.
  Empty: "Alles in je mandje"; circular a check.
- **Today:** same order as the Today screen: next appointment, tasks ("te laat"
  as a word), tonight's dinner. Circular: what is left today (appointments still to come plus open
  tasks), no progress ring: the Today payload holds open tasks only, so a
  done-of-total ring would be wrong after tasks were completed elsewhere. Empty: "Niets meer vandaag" and tomorrow's first appointment.
- **Next appointment:** from today's and tomorrow's appointments in the Today
  snapshot; all-day: "Vandaag · Koningsdag". Empty: "Geen afspraken meer".

### Faces and states (`W1102-Wijzerplaat`)

Modular face, a corners face, the Smart Stack, not paired, larger text. These
show placement only; Gather does not ship faces.

## Copy (nl / en)

| Key | nl | en |
| --- | --- | --- |
| Energy title | Stroom | Power |
| Judgement | Goedkoop / Gemiddeld / Duur | Cheap / Average / Expensive |
| Price now | Nu | Now |
| Cheapest block, before | Goedkoopst {from} · {price} ct | Cheapest {from} · {price} ct |
| Cheapest block, during | Goedkoop tot {to} · {price} ct | Cheap until {to} · {price} ct |
| Inline before | {price} ct · goedkoopst {hour} | {price} ct · cheapest {hour} |
| Inline during | {price} ct · goedkoop tot {to} | {price} ct · cheap until {to} |
| No prices | Nog geen prijzen | No prices yet |
| No prices, hint | Kies een prijsbron in Energie. | Choose a price source in Energy. |
| Stale | Prijzen verouderd | Prices out of date |
| Stale, hint | Open Gather op je watch. | Open Gather on your watch. |
| Card hint | {card} · tik voor de code | {card} · tap for the code |
| Pick card | Kies een kaart | Choose a card |
| Pick card, hint | Houd de wijzerplaat ingedrukt. | Touch and hold the watch face. |
| Card gone | Kaart niet gevonden | Card not found |
| No cards | Voeg kaarten toe op je iPhone | Add cards on your iPhone |
| Groceries | Boodschappen · {count} / {count} boodschappen | Groceries · {count} / {count} groceries |
| Groceries empty | Alles in je mandje | All in your basket |
| Today inline | Vandaag: {n} afspraak, {m} taken | Today: {n} event, {m} tasks |
| Today empty | Niets meer vandaag | Nothing left today |
| Next event | Volgende afspraak | Next event |
| No events | Geen afspraken meer | No more events |
| Dinner | Vanavond | Tonight |
| Dinner empty | Nog niets gepland | Nothing planned yet |
| Tasks | Taken vandaag / {n} open · {m} te laat | Tasks today / {n} open · {m} overdue |
| Tasks empty | Alles gedaan | All done |
| Not paired | Open Gather op je iPhone | Open Gather on your iPhone |
| Not paired, hint | Dan koppelt je watch vanzelf. | Your watch then pairs by itself. |

Plurals go through the string catalogue's plural variants.

## Open runtime questions

- `@bacons/apple-targets` support for a watchOS widget extension and App Group
  entitlements per variant (see the issue's agent notes).
- Logo images in complications: size limits of the widget archive; fall back
  to initials on the brand colour.

## More Watch widgets (APP-1187)

Eric [approved round 1](https://helm.appelent.nl/i/js7ckbtxmw94cb52ensr6yjg2n8kwqr0)
on 12 December 2026. Use **1A, 2A, 3A and kWh**. The alternatives on the
[widgets](widgets_final/W1187-Widgets.dc.html) and
[states](widgets_final/W1187-Staten.dc.html) boards document the decision.
See the [canvas](https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn#page-app-1187)
and [approved light and dark screenshots](https://github.com/AppElent/gather/tree/9c7f9223cd8bfeb81dfa4fd2e26e71a76a10242c/designs/watch/W1187_round1).

All four follow the pairing, offline and tint rules above. Pairing takes
precedence over every other state, including picker labels. Never display a
saved entity name or excerpt after the shared copy is cleared. Use the link
glyph in circles and corners and the iPhone prompt above elsewhere. In tint,
keep headings bold and secondary text dim. Truncate long names with an ellipsis.

### Pinned note (1A)

Rectangular and Smart Stack only. A home-colour pin and title sit above two
lines of plain text, also at larger sizes. Strip formatting and join list
items with commas. A tap opens Gather on the watch.

The Note App Intent offers the Group's pinned notes by last edit, newest
first. Default to the newest and show “1 of {n}” when there are several.
A specific choice follows its ID. If it disappears on sync, clear the text
and show the removed state. Only the automatic choice follows a new pin.
With no pins, offer no note entities and explain how to pin one.

### Tasks today (2A)

Keep the existing widget kind and Today destination. Default existing
placements to all lists. The List App Intent includes every task list in
Group order, even when empty. Exclude grocery lists. For a chosen list,
use Today's open tasks due today or earlier. Overdue is a subset of open.

- Rectangle and Smart Stack show the list name, counts and first task,
  overdue first. At larger sizes drop the task. Keep the name when done.
- Circle shows the count over a short name. Corner puts the name on the
  rim. Use a check when done and a dash for a missing list.
- Inline shows the name and counts or the done text. A lost list never
  falls back to all lists. Yesterday's copy shows the watch refresh prompt.

### Dinner (3A)

Keep the Dinner kind and Today destination. Schedule entries at 20:00 and
midnight in the Group time zone. Use calendar dates across clock changes.

- Before 20:00 show Tonight, the meal and tomorrow's line. Use the empty
  copy for either missing meal. If both are empty, show it once.
- From 20:00 show Tomorrow with its weekday, the meal or empty copy, and
  the look-ahead hint when a meal is known.
- Inline shows only the active heading and meal or empty text. Larger
  rectangles omit line three. Yesterday's tomorrow can serve as tonight.
  For dates outside the snapshot show the refresh prompt.

### Usage today (kWh)

Open [Energy page two](W1316_final.md). Reuse its day, totals, source
freshness and cost status from `GET /watch/v1/energy` → `usage`.

- Rectangle and Smart Stack show Usage and the end of the last measured
  hour. Show consumption in rounded figures and the phone's cost beside it,
  including a minus sign below zero. At larger sizes stack kWh and cost
  and omit the time and detail.
- Line three explains missing cost or a source over two hours behind at
  fetch time. Otherwise show returned energy, solar and battery contribution
  or the source and sync time. Keep measured values when the source lags.
- Circle and corner show kWh only. Inline adds known cost and “today”.
  Use a dash in compact numeric slots without data. Distinguish no meter,
  manual readings only and no hours yet. Change the early hint at 03:00.
  On a previous day's copy show its timestamp and the refresh prompt.
  Never substitute zero or yesterday's total.

### Additional copy

Use the existing strings above and Energy page two's units and number
formatting. The system supplies Done in the pickers.

| State | nl | en |
| --- | --- | --- |
| Note picker | Notitie / Nieuwste vastgezette / 1 van {n} | Note / Latest pinned / 1 of {n} |
| Removed | Niet meer vastgezet / Kies een andere notitie. | No longer pinned / Choose another note. |
| No pins | Geen vastgezette notities / Zet er een vast op je iPhone. | No pinned notes / Pin one on your iPhone. |
| List picker | Lijst / Alle lijsten | List / All lists |
| List heading | {list} vandaag | {list} today |
| Inline | {list}: {n} · {m} te laat / {list}: alles gedaan | {list}: {n} · {m} overdue / {list}: all done |
| Done hint | Niets meer voor vandaag. | Nothing left today. |
| Missing list | Taken / Lijst niet gevonden / Kies een andere lijst. | Tasks / List not found / Choose another list. |
| Next dinner | Morgen / Morgen: {meal} / Morgen: nog niets gepland | Tomorrow / Tomorrow: {meal} / Tomorrow: nothing planned yet |
| Look-ahead | Daarna nog niets bekend | Nothing known after that yet |
| Usage | Verbruik / tot {time} / {kWh} · {cost} vandaag | Usage / until {time} / {kWh} · {cost} today |
| Detail | Zon en batterij / Teruggeleverd / Bron loopt achter | Solar and battery / Returned / Source behind |
| Cost absent | Kosten: geen contract / Kosten nog niet bekend | Cost: no contract / Cost not yet known |
| No meter | Geen stroommeter / Koppel een meter in Energie. | No electricity meter / Connect a meter in Energy. |
| Manual only | Geen verbruik per uur / Koppel Home Assistant. | No usage per hour / Connect Home Assistant. |
| No hours | Nog geen uren vandaag / Eerste uur na 01:00. | No hours yet today / First hour after 01:00. |
| From 03:00 | Kijk bij Bronnen in Energie. | Check Sources in Energy. |
| Stale | Verbruik verouderd / Open Gather op je watch. | Usage out of date / Open Gather on your watch. |

### Snapshot and runtime checks

Extend the authenticated Today read with Group-scoped note IDs, titles and
short excerpts, ordered list IDs and names with Today summaries, and dated
dinner data. Keep additions optional for older snapshots. No schema change.
Resolve picker IDs against the current shared copy in `watch-core`. Keep
network access and the key in the watch app. Test revocation and foreign
Group IDs. Verify existing Tasks placements survive the configuration
change, picker availability from the phone, and the 20:00 and midnight
transitions offline. Compare both locales and themes, tinted faces, larger
text, empty states and unpairing with the boards on watchOS.

## Leftover

- A loyalty-card Smart Stack card that surfaces near the shop: needs location
  permission.
