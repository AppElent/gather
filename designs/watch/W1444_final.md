# Apple Watch Power · coming hours (APP-1444)

Eric [approved round 1](https://helm.appelent.nl/i/js75hrbg5wxhh6n1760fmt2s1x8kwq02)
on 12 December 2026. **Build A**, the scrolling list. Both lists use one
scale. Show the All hours button only when more future hours are available.
The six-column strip (B) remains on the board for comparison.

[Watch canvas · APP-1444](https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn#page-app-1444)
extends [Power](W1192_final.md) on the first page. Leave the
[usage page](W1316_final.md), widgets and existing chart scales unchanged.

| Final canvas source | Approved round 1 renders |
| --- | --- |
| [W1444-Uren](W1444_final/W1444-Uren.dc.html) · scrolling, opening and returning | [Light](W1444_round1/W1444-Uren-light.png) · [Dark](W1444_round1/W1444-Uren-dark.png) |
| [W1444-Staten](W1444_final/W1444-Staten.dc.html) · evening, signed prices, clock changes, accessibility, English and 40 mm | [Light](W1444_round1/W1444-Staten-light.png) · [Dark](W1444_round1/W1444-Staten-dark.png) |

## Reading prices

1. Keep the current price, today's chart and the cheapest block in place.
   Start Coming hours immediately below the block, or below the chart when
   there is no block. The Crown scrolls through the next six actual hours,
   excluding Now. At 11:20 the list runs from 12:00 through 17:00.
2. At 21:30 show 22:00 and 23:00, a Tomorrow heading, then 00:00 through
   03:00 if known. Keep tomorrow's chart below the list and button. When
   prices run out, stop. Show the pending message once under Tomorrow,
   replacing the usual separate Tomorrow section if already shown inline.
   With no future rows, omit the empty Coming hours heading.
3. When more than six future hours are known, show a full-width All hours
   button with a chevron and a minimum height of 44 pt. Tapping the chart
   also opens All hours. Keep the chart shortcut when the button is absent.
   Preserve the footer and Crown navigation to the usage page.
4. Push All hours onto the existing navigation stack. Start Today with Now,
   then the remaining hours. Follow with Tomorrow and its localized short
   date and every published hour, or the pending message without a date.
   Repeat the price basis and update time. Rows are read-only. Back returns
   to Power at the previous scroll position.

## Rows and scale

Use tabular times on the left, an 8 pt bar in the flexible middle and rounded
numerals with a smaller ct unit on the right. The reference row is 21 pt
high with 15 pt text, 40 and 46 pt outer columns and 6 pt gaps. On 40 mm
(162 pt wide), use 14 pt, 38 and 40 pt columns and 4 pt gaps. Give numbers
priority over bar width. At accessibility sizes let the row grow, with time
and price above a full-width 10 pt bar. Never truncate a price or sign.

Compute one range from Now through the last known hour, including tomorrow.
Use the lesser of zero and the minimum price, and the greater of zero and
the maximum. Draw from zero toward the value. With negative prices, mark
zero and extend negatives left and positives right. Keep the minus sign
(−6 ct). An all-zero range has no length to draw. The same price takes the
same proportion in either list.

Use muted bars (#4A514E), an ink outline for Now and solid ink (#F1F3F1)
with a bold price for hours in the cheapest block. Preserve the Now label
when those coincide. Use the existing negative-block summary. Never rely
on colour alone.

## Data and states

Use watchOS 11 SwiftUI, EnergyPricesView and EnergyChart in
[EnergyModule.swift](../../apps/mobile/targets/watch/Modules/EnergyModule.swift).
Derive both lists in [watch-core](../../apps/mobile/targets/watch-core/EnergyScreen.swift)
from the same EnergyScreen.at result. The existing App Group copy of
GET /watch/v1/energy supplies today.hours and tomorrow.hours. No API,
schema or additional fetch is needed.

- Use each start instant as the row identity. In local time insert the
  forward marker between 01:00 and 03:00, or the back marker between the
  two 02:00 rows. Neither marker counts toward six. Preserve both repeated
  hours in chronological order in both lists.
- Recompute at hour changes, including while detail is open. At midnight
  promote the copy's tomorrow to today as Power already does.
- A usable offline copy follows the same rules. Keep the existing loading,
  missing source, stale and retry states. Show no extra skeleton or stale
  future rows when prices are unavailable.

## Copy and VoiceOver

Use the watch [string catalog](../../apps/mobile/targets/watch/Localizable.xcstrings)
and existing time, price, chart, summary and footer wording. Dates below are
examples. English clock and accessibility strings are proposed translations.

| Nederlands | English |
| --- | --- |
| Komende uren | Coming hours |
| Alle uren | All hours |
| Vandaag · Nu | Today · Now |
| Morgen | Tomorrow |
| Morgen · za 12 dec | Tomorrow · Sat 12 Dec |
| De prijzen van morgen komen rond 14:00. | Tomorrow's prices arrive around 14:00. |
| Klok een uur vooruit | Clocks go forward one hour |
| Klok een uur terug | Clocks go back one hour |
| Tik voor alle uren. | Tap for all hours. |

Mark section titles as headings. Keep the chart summary and add the action
hint above. Read each row as one element, hiding the decorative bar. Examples
include “14:00, 20 cent, goedkoopste blok” / “14:00, 20 cents, cheapest block”,
“13:00, min 6 cent” / “13:00, minus 6 cents” and “morgen 00:00, 25 cent” /
“tomorrow 00:00, 25 cents”. Announce clock changes in reading order.

## Build verification

Cover the six-hour cutoff, midnight, missing prices, signed and zero ranges
and both clock changes in watch-core tests. On the simulator compare both
screens to the boards in Dutch and English, including 40 mm, larger text,
VoiceOver, daytime, both evening cases and negative prices. Check that Back
restores the list position and the Crown still reaches usage. The renders
above document intent. Runtime checks belong to the native build.
