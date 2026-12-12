# Apple Watch Energy screen: final (APP-1192)

Approved by Eric on 8 December 2026 ("Goedkeuren", with the recommended
choices): **chart A**, the whole day 00–24 with past hours dimmed and tomorrow
below once known, as on the phone; and the start-list row reads
**"29 ct · gemiddeld"** (the price now and its judgement). Option B for the
chart (the next 12 hours from now) stays on the `W1192-Energie` artboard as the
record, marked "niet gekozen".

- **Canvas:** https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn, page
  `APP-1192 Energie` (round 1 is the final).
- **Source:** [`W1192_final/`](W1192_final/): `W1192-Energie` (start list,
  screen, scrolled, inside the cheapest block, evening with tomorrow, option B)
  and `W1192-Staten` (loading, empty, stale, negative price, larger text,
  widget tap). Copy on the artboards is Dutch; the English strings are below.
- **Round record:** screenshots in [`W1192_round1/`](W1192_round1/).
- **Data model:** none. No new `/watch/v1` route and no schema change.

## What a tap on the electricity widget does

The widget's tap opens this screen directly, on a warm and a cold launch. The
back title "‹ Stroom" returns to the start list. The special case for a module
without a watch screen in `StartList.follow` goes away.

## Data

- The screen reads the same App Group snapshot the widget reads
  (`SharedSnapshot.energy`, decoded by `watch-core/EnergyPrices.swift`) and
  refreshes it from `GET /watch/v1/energy` on sync. It makes no other call.
- The cheapest block is the three consecutive cheapest hours, as the widget
  computes it. Its price is the **average of those three hours**, computed on
  the watch from the hourly prices in the snapshot; no new field.
- Judgement (`cheap`/`average`/`expensive`) comes from `judgeEnergyPrice`, as
  in the widget.
- The start-list row is shown only when `/watch/v1/modules` lists `energy`. Its
  summary reads the local energy snapshot, not a wider `/modules` payload.

## Start-list row

A row like the other modules: amber (home) tile with the bolt glyph, the name
"Stroom", and a one-line summary from the local snapshot: the price now and its
judgement, "29 ct · gemiddeld". Empty: "Nog geen prijzen". Stale: "Prijzen
verouderd".

## The screen

One scrolling screen, moved with the Digital Crown. No tabs or segments.

1. **Price now.** A small muted line "Nu · 11:00–12:00" above the number, so the
   price is visibly the current hour (lesson from APP-1315). Then the price in
   cents, large, in the rounded numeral font, and the judgement word beside
   it. Ink only.
2. **Today's chart.** 24 bars, 00 to 24, axis labels 00, 06, 12, 18. Past hours
   dimmed (`#2A2E2C`), the cheapest block filled ink, the current hour an ink
   outline with a short ink mark under it, the rest `#4A514E`. Bars scale
   from zero to the highest of the hours shown, so half the price is half the
   height, as on the phone, with a 2 pt minimum (APP-1445). The current hour keeps its outline inside the filled
   block.
3. **Cheapest block.** Title "Goedkoopst vandaag", then "14:00–17:00" and its
   average price "19 ct". During the block the title is "Nu het goedkoopst,
   tot 17:00". Once today's block has passed, the title is "Goedkoopst morgen"
   with tomorrow's block and price, as the widget does; while tomorrow is not
   known yet, the line is left out.
4. **Tomorrow.** Heading "Morgen". Before the prices are published: "De prijzen
   van morgen komen rond 14:00." Once known: 24 bars for tomorrow with the
   cheapest block filled and no "now" outline.
5. **Footer.** "Inclusief btw en energiebelasting · bijgewerkt 11:02" for an
   all-in tariff; "Marktprijs, zonder btw en belasting" for market prices. The
   updated time comes from the snapshot, so an old copy never looks current.

Chart accessibility label, for VoiceOver: "Prijs per uur vandaag. Nu 29 cent.
Goedkoopst 14:00 tot 17:00, gemiddeld 19 cent. Duurst om 08:00, 35 cent." The
axis and the current-hour mark are hidden from VoiceOver.

## States (`W1192-Staten`)

- **Loading:** first sync, no copy yet: a skeleton in the screen's shape. With
  a copy, the copy stays on screen while it refreshes.
- **Empty, no address** (`address` is false): bolt glyph, "Nog geen prijzen",
  hint "Voeg een adres toe in Energie op je iPhone."
- **Empty, no prices** (an address but no price source, or today's prices
  missing): "Nog geen prijzen", hint "Kies een prijsbron in Energie." (the
  widget's words).
- **Stale** (the snapshot no longer holds the current hour): "Prijzen
  verouderd", "Laatste kopie: zo 6 dec, 22:10. Gather kon ze niet bijwerken."
  and an "Opnieuw" button that syncs again (the base's retry pattern). The
  widget's "Open Gather op je watch." makes no sense inside the app.
- **Negative price** (market prices): bars below zero hang under a zero line;
  the price shows a minus ("−4 ct"); a line "Negatief tot 15:00" replaces the
  cheapest-block title; the footer says it is the market price.
- **Larger text** (accessibility sizes): price and judgement stack; the chart
  stays (it has no text); the block follows after scrolling.

## Copy (nl / en)

| Key | nl | en |
| --- | --- | --- |
| Module name | Stroom | Power |
| Row summary | {price} ct · {judgement} | {price} ct · {judgement} |
| Judgement | Goedkoop / Gemiddeld / Duur (row: lower case) | Cheap / Average / Expensive (row: lower case) |
| Now | Nu · {from}–{to} | Now · {from}–{to} |
| Price | {price} ct | {price} ct |
| Cheapest today | Goedkoopst vandaag | Cheapest today |
| Cheapest now | Nu het goedkoopst, tot {to} | Cheapest now, until {to} |
| Cheapest tomorrow | Goedkoopst morgen | Cheapest tomorrow |
| Block | {from}–{to} · {price} ct | {from}–{to} · {price} ct |
| Tomorrow | Morgen | Tomorrow |
| Tomorrow pending | De prijzen van morgen komen rond 14:00. | Tomorrow's prices arrive around 14:00. |
| Footer, all-in | Inclusief btw en energiebelasting · bijgewerkt {time} | Including VAT and energy tax · updated {time} |
| Footer, market | Marktprijs, zonder btw en belasting | Market price, excluding VAT and tax |
| Negative | Negatief tot {to} | Negative until {to} |
| No prices | Nog geen prijzen | No prices yet |
| No address, hint | Voeg een adres toe in Energie op je iPhone. | Add an address in Energy on your iPhone. |
| No source, hint | Kies een prijsbron in Energie. | Choose a price source in Energy. |
| Stale | Prijzen verouderd | Prices out of date |
| Stale, hint | Laatste kopie: {date}. Gather kon ze niet bijwerken. | Last copy: {date}. Gather couldn't update them. |
| Retry | Opnieuw (existing key "Try again") | Try again |
| Chart label | Prijs per uur vandaag. Nu {price} cent. Goedkoopst {from} tot {to}, gemiddeld {avg} cent. Duurst om {hour}, {max} cent. | Price per hour today. Now {price} cents. Cheapest {from} to {to}, average {avg} cents. Most expensive at {hour}, {max} cents. |

All strings go in `apps/mobile/targets/watch/Localizable.xcstrings` with NL and
EN. Reuse the widget's strings where they match ("Nog geen prijzen",
"Kies een prijsbron in Energie.", "Prijzen verouderd").

## Leftover

- The day overview (APP-1316) is the second vertical page under this screen:
  [`W1316_final.md`](W1316_final.md).
- Energy usage, cost or solar on the watch stays in APP-1187.
