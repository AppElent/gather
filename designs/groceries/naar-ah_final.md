# Naar AH: push a grocery list to Albert Heijn's Mijn lijst: final (APP-1091)

Approved on 4 December 2026 by the Head of Engineering on Eric's behalf, with the
four recommended choices. Built in APP-1092.

- **Study:** [`naar-ah_final.html`](naar-ah_final.html) (all screens, light and dark
  through `prefers-color-scheme` or `data-theme`). Round 1, the round that
  decided it: [`naar-ah_round1.html`](naar-ah_round1.html).
- **Data model:** [`APP-1091-data-model.md`](APP-1091-data-model.md).
- **Background:** the APP-1086 verdict (Linear document "APP-1086 verdict: Gather
  grocery list to the AH app (Mijn lijst)"), sections 2, 4 and 5.

Phone only ([ADR-0042](../../docs/adr/0042-the-phone-leads-and-the-web-is-where-a-household-is-managed.md)):
no web screens. Builds on the Groceries study ([README](README.md) §1 List,
§3 Item sheet, §6 Stores) and the Module settings page (APP-611). Group:
**Kitchen**. AH is words only: no AH logo, no AH colours.

Build from this file, the phone's tokens and components
(`apps/mobile/DESIGN_SYSTEM.md`), not from the study's markup.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | How Gather knows a list is an AH list | A **Winkel** row in the list's settings (`Albert Heijn` / `Geen`), stored as `taskLists.retailer`. Prefilled in New list when the name is "AH" or "Albert Heijn". Naar AH appears only on an AH list. |
| 2 | Where Naar AH is | A `surface` pill **Naar AH** in the list's action row, after Winkelen, and the first item of the list's ⋯ menu. |
| 3 | What happens in Gather after a push | **Nothing changes on the items.** A status line under the action row says when it was last pushed (device-local). Checking off happens in the store, or in Gather as always. |
| 4 | Where the AH login lives | **On this phone only**, in `expo-secure-store`; AH calls go from the device. Nothing in Convex, export or deletion. One login per phone; signing out of Gather forgets it. |

Routes, in order: **B** the AH app API with the user's own login (free text plus
`productId`), **A** the `https://www.ah.nl/mijnlijst/add-multiple?p=<webshopId>:<qty>`
link for items with a product (25 per link), **copy as text** for the rest.

## Screens and states

Numbers match the study's captions.

1. **List (AH list).** README §1 unchanged, plus the Naar AH pill (glyph
   `arrow.up.right`) in the action row: Winkelen (fills), Naar AH, In huis.
   On an AH list Recent moves to the ⋯ menu so the row fits.
   Under the row, after a push from this phone: check glyph +
   `ah.lastPush` line, footnote, `muted`. Hidden when never pushed here.
1b. **⋯ menu.** First item `Naar AH`, then the existing items (plus Recent on
   an AH list), then Instellingen.
2. **List settings.** In the list's group: `Winkel` row with a native menu
   (`Albert Heijn`, `Geen`); footer adds the Naar AH sentence when set. A second
   group **Jouw AH-account**, shown only when Winkel is Albert Heijn: not linked,
   one row `Koppel je AH-account` (link glyph, chevron) → 3; linked → 11.
3. **Link explainer.** `NativeSheet`, large. Title, three facts (lock: login at
   AH; phone: stays on this phone; warning in `danger`: not an AH feature),
   primary `Inloggen bij AH`, link `Lukt inloggen niet?` → 4b.
4. **Login.** `WebBrowser.openAuthSessionAsync(authorizeUrl, 'appie://login-exit')`;
   iOS shows its own consent alert. Gather draws nothing here. Success →
   exchange the code, store the session, close 3, return to where it started
   (settings, or 5 when started from 9). Cancel → back to 3, nothing stored.
4b. **Paste the link.** Pushed in the sheet. Three numbered steps for a login
   on a computer (on a phone with the AH app, Safari hands `appie://` to that
   app), `Stuur de inloglink` shares the authorize URL, a field for the
   `appie://login-exit?code=…` URL, `Koppel` enabled when it parses. Invalid or
   expired: inline error under the field.
5. **Review (Naar AH sheet).** `NativeSheet`, large. Summary line
   `{n} items naar Mijn lijst · {p} met product · {t} als tekst`, under it
   `Gekoppeld als {name} · deze telefoon`. Every **open** item of the list,
   grouped by aisle in the list's order. Row: 44 pt thumb (product glyph, or
   text glyph), name, meta = product `title · unitSize` or `Als tekst · Kies
   product` (link in `kitchen-text`), trailing quantity `{q}×`, chevron. Tap →
   6. Primary `Zet {n} op Mijn lijst`; footnote with the not-an-AH-feature
   sentence and "checked items are not sent".
6. **Pick an AH product.** Pushed in the sheet (also from 10). Search field
   prefilled with the item's name; anonymous AH token, so it works unlinked.
   Shows the top 5 of up to 30 hits, ranked by title match and `salesUnitSize`
   against the item's unit; row: thumb (product image when loaded), title,
   `unitSize · € price`, `Bonus` tag. Radio choice; a separate `Als tekst
   sturen` row. Primary `Kies dit product` writes `groceryRetailerProducts`
   (or deletes it for text). Footnote: prices are live; the choice applies to
   the name in the whole Group.
6b. **Picker states.** Loading: two skeleton rows. Nothing found: row with
   `Wissen` (clears the field), never an add button. Offline: explanation, only
   `Als tekst sturen`.
7a. **Pending.** Spinner inside the primary button, `Bezig met sturen…`;
   Annuleren disabled; one push at a time. More than 25 items: batches of 25,
   label `Bezig met sturen… {done} van {n}`.
7b. **Done.** Sheet shrinks to a medium detent: check tile, `{n} items staan
   op Mijn lijst`, the handscanner hint, `Open de AH-app` (quiet) and `Klaar`
   (primary). Writes `ah.lastPush`. Haptic `itemSaved`.
8. **Route B failed.** Note card (warning in `danger`) `AH nam de lijst niet
   aan.` + explanation; group **Zo krijg je hem toch op Mijn lijst**: `Open
   {p} producten in de AH-app` (route A; with more than 25, one row per part,
   `Open deel {i} van {k}`) and `Kopieer {t} items als tekst` (names in the
   meta; toast `{t} items gekopieerd`). Group **Of probeer het nog eens**:
   `Opnieuw proberen`, and `Opnieuw inloggen bij AH` only after a 401/403.
   A partial failure (some batches in) says so: `{done} van {n} staan op Mijn
   lijst` and offers the fallbacks for the rest only. Haptic `actionFailed`.
9. **Not linked on this phone.** Medium sheet: `Koppel eerst je AH-account`
   with primary `Koppel je AH-account` (→ 3, then 5), and **Of zonder
   koppeling**: the same A-link and copy rows as 8.
10. **Item sheet.** On an AH list, the second card gets an `AH-product` row
   after Lijst: thumb, `AH-product`, meta `{title} · {unitSize} · gekozen door
   {name}` or `Nog niet gekozen`; → 6, which then also shows `Niet meer
   koppelen` in `danger` when a product is set. Footnote under the card: how
   the amount maps.
11. **Linked, and unlink.** Row `Gekoppeld als {name}`, meta `Op deze telefoon
   sinds {date}`; row `Ontkoppelen` in `danger` → alert (confirm, because
   linking again costs an AH login with captcha). Unlink deletes the `ah.*`
   session keys only; remembered products stay.
12. **Largest text, empty.** Rows wrap; the quantity moves under the meta.
   Empty or all checked: the review sheet shows `Niets om te sturen` and a
   disabled primary; the Naar AH pill stays enabled and opens that state.

Also: dark (study), iPhone SE (the action row: Winkelen shrinks to its label),
English, VoiceOver labels (below), offline on the list (Naar AH opens 5; the
primary is disabled with `Geen verbinding` and 8's copy row stays available).

## Push rules

- Sent: every unchecked item of the list, at the moment of tapping the
  primary. Checked items never.
- Item → AH: `description` = the item title; `quantity` = the amount when the
  unit is a count (`stuks`, `pak`, `fles`, `pot`, `zak`, `tros`, `bos`, `blik`
  or no unit), else `1` (weights, volumes, spoons); `productId` when the Group
  has a row for `groceryKey(title)`; `type: 'SHOPPABLE'`, `strikeThrough: false`.
- As text, an amount that is not a count stays in the text ("500 g gehakt",
  quantity 1), so nothing typed is lost (APP-1092). With a product, AH gets
  the title and 1 × the product (APP-1185).
- AH merges by description; pushing again sets the same quantities, so a
  second push does not double them. Items already on Mijn lijst stay there,
  unless the Member chose to empty it first (below, APP-1190).
- Batches of 25 (`PATCH /mobile-services/shoppinglist/v2/items`), in aisle
  order. Stop at the first failing batch and go to 8 with the rest.
- Route A link: only items with a product, `p=<productId>:<quantity>`, 25 per
  link, opened with `Linking.openURL` (universal link into the AH app).
- Copy: one line per item, `{amount} {unit} {title}`, aisle order.
- Token refresh: before a push when `expiresAt` is under a day away, and once
  on a 401. A 401/403 after refresh → 8 with `Opnieuw inloggen`. Never delete
  the session on an error.

## Copy

Keys under `groceries.ah.*` (new) unless noted. Message files: shared, per
ADR-0017.

| Key | NL | EN |
| --- | --- | --- |
| push | Naar AH | To AH |
| pushLabel | Zet de lijst op Mijn lijst in de AH-app | Put the list on My list in the AH app |
| lastPush | Op Mijn lijst gezet · {when} · {count} items | Put on My list · {when} · {count} items |
| store | Winkel | Store |
| storeNone | Geen | None |
| storeFooter | Met Winkel Albert Heijn krijgt de lijst de knop Naar AH. | With store Albert Heijn the list gets the To AH button. |
| account | Jouw AH-account | Your AH account |
| link | Koppel je AH-account | Link your AH account |
| linkSub | Zet lijsten op Mijn lijst in de AH-app | Put lists on My list in the AH app |
| accountFooter | Alleen voor jou en alleen op deze telefoon. Niemand anders in {group} ziet je AH-account. | Only for you and only on this phone. Nobody else in {group} sees your AH account. |
| linkedAs | Gekoppeld als {name} | Linked as {name} |
| linkedSince | Op deze telefoon sinds {date} | On this phone since {date} |
| explainTitle | Boodschappen naar Mijn lijst | Groceries to My list |
| explainBody | Log in bij Albert Heijn. Daarna zet één tik je lijst op Mijn lijst in de AH-app, en laadt de handscanner hem na je Bonuskaart. | Log in to Albert Heijn. After that, one tap puts your list on My list in the AH app, and the hand scanner loads it after your Bonus card. |
| factLogin | Je logt in op de site van AH. Gather ziet je wachtwoord niet. | You log in on AH's site. Gather does not see your password. |
| factPhone | De koppeling blijft op deze telefoon. Niets ervan gaat naar Gather of naar je huishouden. | The link stays on this phone. None of it goes to Gather or your household. |
| notAh | Dit is geen functie van Albert Heijn. Het kan zonder waarschuwing ophouden te werken. | This is not an Albert Heijn feature. It can stop working without warning. |
| login | Inloggen bij AH | Log in to AH |
| loginTrouble | Lukt inloggen niet? | Can't log in? |
| pasteTitle | Inloggen via je computer | Log in on your computer |
| pasteStep1 | Stuur de inloglink naar je computer en open hem in Chrome. Open DevTools (⌥⌘I, of F12) en zet in Network "Preserve log" aan. | Send the login link to your computer and open it in Chrome. Open DevTools (⌥⌘I, or F12) and turn on "Preserve log" in Network. |
| pasteStep2 | Log in. Kopieer het adres dat begint met appie://login-exit?code=: uit de Console ("Failed to launch …"), of uit de Location-header van de laatste redirect in Network. | Log in. Copy the address that starts with appie://login-exit?code=: from the Console ("Failed to launch …"), or from the Location header of the last redirect in Network. |
| pasteStep3 | Plak het hieronder en tik binnen een minuut op Koppel. | Paste it below and tap Link within a minute. |
| pasteField | Link | Link |
| pasteInvalid | Deze link is niet van AH of is verlopen. Log opnieuw in. | This link is not from AH or has expired. Log in again. |
| pasteSubmit | Koppel | Link |
| reviewSummary | {count} items naar Mijn lijst · {products} met product · {texts} als tekst | {count} items to My list · {products} with a product · {texts} as text |
| asText | Als tekst | As text |
| pickProduct | Kies product | Choose product |
| pushSubmit | Zet {count} op Mijn lijst | Put {count} on My list |
| pushFoot | Geen functie van Albert Heijn; kan ophouden te werken. Afgevinkte items gaan niet mee. | Not an Albert Heijn feature; it can stop working. Checked items are not sent. |
| pushing | Bezig met sturen… | Sending… |
| pushingPart | Bezig met sturen… {done} van {count} | Sending… {done} of {count} |
| doneTitle | {count} items staan op Mijn lijst | {count} items are on My list |
| doneBody | Scan in de winkel je Bonuskaart; de handscanner laadt Mijn lijst. | In the store, scan your Bonus card; the hand scanner loads My list. |
| doneKept | Wat er al op Mijn lijst stond, is gebleven. | What was already on My list is still there. |
| openApp | Open de AH-app | Open the AH app |
| failTitle | AH nam de lijst niet aan. | AH did not accept the list. |
| failBody | Dit is geen functie van Albert Heijn, en AH heeft iets veranderd of is even niet bereikbaar. Je lijst in Gather is niet veranderd. | This is not an Albert Heijn feature, and AH changed something or cannot be reached right now. Your list in Gather has not changed. |
| partial | {done} van {count} staan op Mijn lijst. | {done} of {count} are on My list. |
| fallbackTitle | Zo krijg je hem toch op Mijn lijst | Get it on My list anyway |
| openProducts | Open {count} producten in de AH-app | Open {count} products in the AH app |
| openProductsSub | Via een AH-link, zonder inloggen in Gather | Through an AH link, without logging in to Gather |
| openPart | Open deel {part} van {parts} | Open part {part} of {parts} |
| copyText | Kopieer {count} items als tekst | Copy {count} items as text |
| copied | {count} items gekopieerd | {count} items copied |
| retryTitle | Of probeer het nog eens | Or try again |
| relogin | Opnieuw inloggen bij AH | Log in to AH again |
| reloginSub | AH vroeg om opnieuw in te loggen | AH asked you to log in again |
| unlinkedTitle | Koppel eerst je AH-account | Link your AH account first |
| unlinkedBody | Dan gaan alle {count} items in één keer naar Mijn lijst, ook die zonder product. | Then all {count} items go to My list at once, including those without a product. |
| withoutLink | Of zonder koppeling | Or without linking |
| pickerTitle | AH-producten | AH products |
| pickerCount | {shown} van {total} | {shown} of {total} |
| sendAsText | Als tekst sturen | Send as text |
| sendAsTextSub | "{name}" komt als tekst op Mijn lijst | "{name}" goes on My list as text |
| choose | Kies dit product | Choose this product |
| pickerFoot | Prijzen en Bonus zijn van nu en kunnen in je winkel anders zijn. Je keuze geldt voor {name} in heel {group}. | Prices and Bonus are current and may differ in your store. Your choice applies to {name} across {group}. |
| bonus | Bonus | Bonus |
| noResults | Geen AH-product voor "{query}" | No AH product for "{query}" |
| noResultsSub | Controleer de spelling of zoek op een kortere naam. | Check the spelling or search for a shorter name. |
| offlineSub | Zoeken kan weer als je online bent. Tot dan gaat {name} als tekst mee. | Search works again when you are online. Until then {name} is sent as text. |
| itemProduct | AH-product | AH product |
| itemProductNone | Nog niet gekozen | Not chosen yet |
| itemProductBy | {title} · {unitSize} · gekozen door {name} | {title} · {unitSize} · chosen by {name} |
| itemProductFoot | Naar AH stuurt {quantity} × {title}. Gewicht of volume wordt 1 × het product. | To AH sends {quantity} × {title}. A weight or volume becomes 1 × the product. |
| unlinkProduct | Niet meer koppelen | Stop linking |
| unlink | Ontkoppelen | Unlink |
| unlinkTitle | AH-account ontkoppelen? | Unlink AH account? |
| unlinkBody | Gather vergeet je AH-login op deze telefoon. Mijn lijst in de AH-app en je gekozen producten blijven. | Gather forgets your AH login on this phone. My list in the AH app and your chosen products stay. |
| nothing | Niets om te sturen | Nothing to send |
| nothingSub | Alle items zijn afgevinkt. Voeg iets toe of zet een item terug. | Every item is checked. Add something or put an item back. |

Reused: `common.cancel`, `common.done` (Klaar), `common.close`, `tryAgain`
(Opnieuw proberen), `common.offline` (Geen verbinding), the settings strings.

VoiceOver: the pill reads `pushLabel`; a review row reads `{name}, {quantity}
keer, {product or Als tekst}`; the picker's radios are a radio group.

## Bindings and build notes

- Sheets: `NativeSheet` with pushed pages; menus: `@expo/ui` `MenuView`;
  confirm: `confirmDestructive` (`src/feedback/`); haptics per the vocabulary.
- `expo-web-browser` `openAuthSessionAsync` and `expo-secure-store` are
  already dependencies (`apps/mobile/package.json`, SDK 58). **No new native
  module.**
- AH client in `apps/mobile/src/features/ah/` (device-only): auth, refresh,
  search, shopping-list PATCH, the A-link builder. Pure parts (quantity
  mapping, batching, link building, URL parsing) in `@gather/core` with tests.
- Headers per the verdict (§2): app User-Agent, `x-client-name`,
  `x-application`, `x-fraud-detection-installation-id`. Never log them.
- Convex: `taskLists.setRetailer`, `groceryRetailerProducts.get/set/remove`
  for the active Group; the review reads the Group's rows for the list's names
  in one query.
- Reference clients (read, do not copy: AGPL/GPL): gwillem/appie-go,
  Daafip/ha-ah.

## Open runtime questions

- Whether `openAuthSessionAsync` with callback `appie` returns the code on a
  phone that has the AH app installed (the AH app owns `appie://`). Device test
  at the start of APP-1092; 4b is the fallback either way.
- Hands checks for Eric (do not block the build): does an `add-multiple` link
  land on Mijn lijst or in the basket; does the handscanner in his store show
  Mijn lijst after the Bonuskaart scan.
- Whether `memberName` is available from an AH endpoint; without it, 11 reads
  `Gekoppeld` and 5 omits the name. Built without it (APP-1185).

## As built (APP-1185)

- iOS only, like the first slice: Android shows no Winkel row, no Naar AH and
  no AH product. Decided in APP-1191: no paste-only Android version while
  Android is paused. When it comes back, 4b, the A-link and copy as text need
  no `appie://` callback.
- VoiceOver on Ontkoppelen says what it unlinks: `unlinkLabel`,
  "AH-account ontkoppelen" / "Unlink AH account" (APP-1191).
- At the accessibility text sizes the Winkel row puts the store under its
  title, and the paste page (4b) opens at its top (APP-1191).
- A grocery list without a Winkel keeps Naar AH in its ⋯ menu and opens the
  same review sheet. Its items have no `AH-product` row of their own.
- A picker state the study does not have: AH answers, but not with products.
  Copy `searchFailed` and `searchFailedSub`, with `Opnieuw proberen`.
- Thumbs are the app's 46 pt `thumb` token.
- Not linked: the not-an-AH-feature line is at the bottom of screen 9 too.
- At the accessibility text sizes the button and its footnote end the scrolling
  page instead of staying pinned: pinned they left the items no room.
- Done and Not linked open at a height in points, so on an iPhone SE they take
  more of the screen and nothing is hidden behind the buttons.

## Keep or empty (APP-1190)

Asked for by Eric on 4 December 2026. The review (5) gets a group **Al op Mijn
lijst** above the aisles, with two radios: `Bestaande items houden` (the default,
every time the sheet opens) and `Mijn lijst eerst leegmaken`. Hidden offline and
when there is nothing to send. The exact copy is in the message files
(`tasks.grocery.ah.existing*`, `empty*`, `done*`).

- **Keep** does what it did: nothing is read and nothing is removed.
- **Empty**, on the primary: read Mijn lijst (`Mijn lijst bekijken…`), then the
  native alert with the count, ticked lines included. Cancel changes nothing.
  Confirm removes exactly the lines that were counted (`Mijn lijst
  leegmaken…`), reads the list again to see that they are gone, and only then
  sends. An empty Mijn lijst is not asked about.
- **The clear fails** (also when AH says yes but a line is still there, or sends
  a list Gather cannot read): nothing is sent. Screen 8 says `Mijn lijst
  leegmaken is niet gelukt`, with the same fallbacks, Retry and, after a 401 or
  403, the new login. Some lines can be gone, so it points at the AH app. Retry
  reads and asks again.
- **After a clear, or after part of a push went, the choice is gone** until the
  sheet closes: emptying again would remove what Gather just sent.

Protocol, from reading ha-ah (confirmed there against the live API) and
appie-go: `GET /mobile-services/shoppinglist/v2/items` answers `{ items: [{
description, productId?, quantity, strikedthrough, … }] }`. There is no delete;
the same `PATCH` as the push removes a line when its `quantity` is `0`. It must
be sent in the write shape (`originCode: 'PRD'`, `strikeThrough`). Not yet seen
by Gather on a real AH account.
