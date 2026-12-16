# Apple Watch — design study (APP-646)

Gather on the Apple Watch: a native SwiftUI companion app for a Member on the
go, hands full. MVP modules are Groceries, Today and Loyalty cards, on a
modular base so more modules can be added later. Managing stays on the phone
and the web. Look: Gather Design System, dark on black like watchOS; colour
only on tiles and check rings, numerals in ink.

**Canvas:** https://claude.ai/artifact/MjFuidkhjo48VAZnMdWVfn ("Gather — Apple Watch").
**Approved:** all pages, by Eric, 25 November 2026 (decision card,
"Goedkeuren"), with direction **A, a module start list**, chosen on
24 November. B (vertical pages, one per module) stays in `Main.dc.html` as
the round's record.

## Files

| File | Artboard | Issue |
| --- | --- | --- |
| `Main.dc.html` | Direction A (chosen) vs B (not chosen) | APP-654 |
| `Shell.dc.html` | Start list, not paired, pairing, key revoked, offline, error | APP-654 |
| `Groceries.dc.html` | List (interactive), dictation, recognised item, offline in the store, empty | APP-655 |
| `Today.dc.html` | Today list, task detail with Done, empty | APP-656 |
| `Cards.dc.html` | Card list, linear barcode, matrix code (QR and others), number only, empty | APP-657 |
| `Phone.dc.html` | iPhone Settings › Apple Watch: paired, not paired, dark | APP-658 |
| `widgets_final/` (`W1102-Energie`, `-Kaarten`, `-Meer`, `-Wijzerplaat`), companion [`widgets_final.md`](widgets_final.md) | Widgets and complications: electricity price, loyalty card, groceries, today, next appointment, dinner, tasks; faces, Smart Stack, not paired (approved 4 Dec 2026, price gauge option A, ink) | APP-1102 |
| `W1192_final/` (`W1192-Energie`, `-Staten`), companion [`W1192_final.md`](W1192_final.md); round record in `W1192_round1/` | Energy screen in the watch app, opened by the electricity widget: start-list row, price now, today's 24 bars, cheapest block with its price, tomorrow; loading, empty, stale, negative price, larger text (approved 8 Dec 2026, chart A whole day, row "29 ct · gemiddeld") | APP-1192 |
| `widgets_final/W1315-Energie.dc.html`, companion [`widgets_final.md`](widgets_final.md) §Electricity price | Rectangular electricity widget, revised: "Nu" before the price, a tick under the current hour, bars over the 8 shown hours (scaled from zero since APP-1445), the cheapest block's price (approved 8 Dec 2026, option A; B kept as the record) | APP-1315 |
| [Widgets](widgets_final/W1187-Widgets.dc.html) and [states](widgets_final/W1187-Staten.dc.html), [companion](widgets_final.md#more-watch-widgets-app-1187) | Pinned note, tasks by list, tomorrow’s dinner and energy usage (approved 12 Dec 2026, 1A, 2A, 3A and kWh) | APP-1187 |
| `W1316_final/` (`W1316-Verbruik`, `-Staten`), companion [`W1316_final.md`](W1316_final.md); round record in `W1316_round1/` | Energy day view, the second vertical page of the Energy screen: usage and cost so far today, usage per hour with solar below the line, the phone's facts; loading, no hours yet, source behind, out of date, no contract, meter readings only, larger text (approved 10 Dec 2026, option A, solar in amber; B kept as the record) | APP-1316 |
| [W1444 final](W1444_final.md) · [canvas source](W1444_final/) · [round 1](W1444_round1/) · [watchOS renders](W1444_verification/) | Power shows the next six prices and opens All hours with one tap. Eric approved A on 12 Dec 2026. | APP-1444 |
| [Card at the shop](W1449_final.md), [round 1](W1449_round1/) | Watch toggle and nearby label, iPhone guidance (approved 12 Dec 2026) | APP-1449 |
| `canvas.json` | Canvas index (pages, boards, notes) | |

## The decision

- The watch opens on a **start list**: the Group's name in the title bar, then
  one row per module with a tile and a one-line summary ("7 open",
  "2 afspraken · 3 taken", "5 kaarten"). Rows follow the module order on the
  phone. A new module is a new row; nothing else in the shell changes.
- Every module screen has a back title ("‹ Boodschappen") to the start list.
- On return the watch reopens on the last used module.

## Behaviour

- **Pairing** is automatic: the iPhone hands over a watch device key
  (APP-653, APP-658). Without it the watch says "Open Gather op je iPhone";
  there is no input on the watch. A revoked key wipes the local copy.
- **Offline:** each module shows its last copy; changes wait in an outbox and
  a footer line says "Offline · N wijzigingen wachten". The error screen
  appears only when there is no copy at all.
- **Groceries:** a tap checks an item off with a wrist tap and moves it to
  "In je mandje"; a tap there puts it back. Adding uses system input
  (dictation, Scribble, keyboard) and the phone's recognition, without a
  confirm button.
- **Today:** appointments by time, then tasks (overdue as a word, in danger
  text), then today's meals. A task opens a detail with one large "Klaar"
  button; a repeating task moves on per the phone's rules. Empty shows the
  first appointment of tomorrow.
- **Loyalty cards:** Group order (APP-440), catalogue logo, no photos. The
  code is drawn on white with whole-pixel bars and a quiet zone, encoded on
  the server (watchOS has no Core Image). Matrix formats share one screen.
  When the server cannot encode, or the format fails the till test, the card
  shows its number only. Always-on does not dim while a card is open.
- **iPhone, Settings › Apple Watch:** pick the Group and grocery list with a
  native list; "Ontkoppelen" asks for a system confirmation. Shown as not
  paired when the watch app is not installed.

Touch targets are at least 44 pt. Copy on the artboards is Dutch; the build
adds the English strings through the message catalogues.
