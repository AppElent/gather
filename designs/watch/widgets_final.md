# Apple Watch widgets and complications: final (APP-1102)

Approved by Eric on 4 December 2026 ("Goedkeuren", with the recommended
choices): the price gauge is **option A, ink with a gauge, like the Energy
module, no traffic-light colours**. Option B (a green-to-red gradient) stays on
the energy board as the record; a relayed decision for B earlier that morning
was superseded by Eric's own answer. The follow-ups in [Leftover](#leftover)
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
  `W1102-Kaarten`, `W1102-Meer`, `W1102-Wijzerplaat`, and `W1315-Energie`
  (the revised rectangular electricity widget, APP-1315). Copy on the artboards is
  Dutch; the English strings are below.
- **Data model:** none. No settings are stored on the server; only the
  loyalty-card widget has a per-widget choice, held by WidgetKit.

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
| Dinner tonight | — | tonight's meal | meal | — | none |
| Tasks today | open count | open, overdue, first task | count | count | none |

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

### Groceries, Today, Next appointment, Dinner, Tasks (`W1102-Meer`)

- **Groceries:** open items of the list the watch follows (chosen on the
  iPhone); rectangular shows the count, the first three items, the list name.
  Empty: "Alles in je mandje"; circular a check.
- **Today:** same order as the Today screen: next appointment, tasks ("te laat"
  as a word), tonight's dinner. Circular: what is left today (appointments still to come plus open
  tasks), no progress ring: the Today payload holds open tasks only, so a
  done-of-total ring would be wrong after tasks were completed elsewhere. Empty: "Niets meer vandaag" and tomorrow's first appointment.
- **Next appointment:** from today's and tomorrow's appointments in the Today
  snapshot; all-day: "Vandaag · Koningsdag". Empty: "Geen afspraken meer".
- **Dinner tonight:** rectangular and inline only. Empty: "Nog niets gepland".
- **Tasks today:** all lists together. Empty: "Alles gedaan"; circular a check.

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

## Leftover

Approved as follow-up issues, not in this build:

- A pinned note (rectangular), tasks per list, tomorrow's dinner, and energy
  usage or cost: each needs a new or wider `/watch/v1` route.
- A loyalty-card Smart Stack card that surfaces near the shop: needs location
  permission.
