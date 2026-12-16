# Power hourly prices on watchOS 27

These are SwiftUI content renders from a temporary XCTest target on Apple
Watch SE 3 (40 mm, 162 pt) and Series 10 (46 mm, 208 pt) simulators.
Compare them with the [approved design](../W1444_final.md).

| Case | Power | All hours |
| --- | --- | --- |
| Daytime · NL 40 mm | [Six upcoming hours](nl40-day-power.png) | [Now to 23:00](nl40-day-all.png) |
| Evening · NL 40 mm | [Across midnight](nl40-late-power.png) | [Both days](nl40-late-all.png) |
| Evening · NL 46 mm | [Across midnight](nl46-late-power.png) | [Both days](nl46-late-all.png) |
| Tomorrow unavailable · EN 40 mm | [Two remaining hours](en40-unknown-power.png) | [Pending prices](en40-unknown-all.png) |
| Negative prices · NL 40 mm | [Signed bars](nl40-negative-power.png) | [Shared zero](nl40-negative-all.png) |
| Negative prices · EN 46 mm | [Signed bars](en46-negative-power.png) | [Shared zero](en46-negative-all.png) |
| Larger text · EN 40 mm | [Stacked bars](en40-large-power.png) | [Full list](en40-large-all.png) |

The test passed synthetic hourly prices through EnergyScreen.at. It rendered
the two SwiftUI view bodies with ImageRenderer at 2×, using the watch string
catalog in the test bundle. The test expanded the scroll containers to show
all rows in one image and allowed 8 pt on each side. The larger text case
uses Dynamic Type accessibility2. Tests also checked localized row labels
for negative prices, the cheapest block and tomorrow.

These images omit navigation chrome and do not establish how the live
viewport, Crown, Back, widget links or VoiceOver behave. In particular,
the full height of an image is the scrollable content height.
