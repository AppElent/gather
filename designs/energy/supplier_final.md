# Energy supplier and price display (APP-1443)

Eric approved [round 1](supplier_round1.html) for phone and web. The
[final study](supplier_final.html) keeps decisions 1A and 2A. Prices offers
three bases in a menu pill at the right of the chart header, where Usage
puts kWh / €. Today and Tomorrow keep their own control.

[Light](supplier_round1/light.png) and [dark](supplier_round1/dark.png)
show the original round, including the discarded alternative. This extends
[Energy §§3, 4 and 6](README.md). Keep direction A, numbers in ink and the
Home fill on the primary action. Examples use Thuis on 11 December 2026.

## Contract

1. Open Contract → Dynamisch → Leverancier. Opening the sheet loads the
   alphabetical list with an index. Show loading rows below **Andere
   leverancier**, which works immediately. Annuleer leaves the draft alone.
   Search filters as you type. “fr” shows Frank Energie and Frank Energie ·
   Slim terugleveren as separate products with their own rates. Mark the
   current selection. On web use a combobox, arrow keys and Enter. Keep the
   manual option visible and show the source and earlier contracts alongside.
2. Picking Zonneplan fills the editable name, purchase fee and energy tax.
   Show the supplier, date and published VAT-inclusive figures next to the
   explanation of the VAT-exclusive fields. Keep the draft unsaved. On a
   small screen with larger text, wrap the note and move amounts and units
   below labels. A manual change to 0,01800 shows “aangepast”, the original
   “Zonneplan: 0,01653” and **Terugzetten** to restore it.
3. **Andere leverancier** opens manual name and amount entry. Explain that
   the person divides VAT-inclusive amounts by 1.21. If the list fails,
   show “De lijst is nu niet te bereiken”, explain that epexprijzen.nl
   did not respond and offer **Opnieuw proberen** alongside manual entry.
   Explain unexpected data and allow typing. For a multiplier other than
   one, keep only the name and leave both amounts empty. TinQE DynamischSlim
   shows “Typ de bedragen van TinQE zelf” and explains the 1.08 multiplier.
4. Only **Bewaar** writes. Disable it during “Bewaren…” and confirm with
   “Contract bewaard.” Saved contracts keep their copied rates when the
   supplier list changes.

### Switching or renewing

For a running Vattenfall contract, picking Zonneplan shows “Overgestapt
naar Zonneplan?” before saving. **Nieuw contract vanaf een datum** carries
the selection and rates into a new draft. The date starts at today and can
be changed to the switch date. After saving, Vattenfall appears under
Eerdere contracten. **Nee, dit contract aanpassen** warns that editing in
place also changes earlier months since the contract began.

For a 1 January rate change, start a new contract from 1 January and pick
the same supplier again. Show the previous tax alongside the new one.
The 2027 rate in the study is illustrative.

## Prices

Use an iOS UIMenu, Android dropdown or web radio menu. Check the current
basis. On web Enter opens, arrows navigate and Escape closes. Remember the
selection on this device or browser for Prices alone. Watch, cheapest-hours
notifications and costs keep all-in prices.

| Study key | Dutch / English menu label | Included parts | Zonneplan at 18:00 per kWh |
| --- | --- | --- | --- |
| `basis.allIn` (default) | Alles erin / All in | Market, purchase fee and energy tax, with VAT | €0.390 |
| `basis.exVat` | Zonder btw / Excl. VAT | Market, purchase fee and energy tax | €0.322 |
| `basis.bare` | Zonder btw en energiebelasting / Excl. VAT and energy tax | Market and purchase fee | €0.231 |

Use “Wat zit er in de prijs?” / “What does the price include?” for the
menu. The last pill shortens to “Zonder belasting” / “Excl. taxes”. Spell
out the basis in the heading. Update the current price, caption, chart and
scale, facts, sentence, cheapest block and footnote together. Keep the full
breakdown visible and strike through excluded parts.

- **Tibber** supplies one total. Show it or divide it by 1.21 for Excl. VAT.
  Explain why there is no breakdown. Disable the third choice with “Tibber
  geeft de energiebelasting niet los” / “Tibber does not give the energy tax
  separately”.
- **Fixed or absent contract** shows the market price excluding VAT and
  energy tax with no pill. Explain fixed rates or direct the person without
  a contract to Contract.

## Price source

Keep EnergyZero, ENTSO-E and Tibber. Replace “Meer leveranciers: volgen
later” with a Leverancier / Supplier section linking to Contract. Show
Zonneplan and the dynamic contract explanation, “Kies je leverancier” /
“Choose your supplier” when absent, or “Tibber geeft je contractprijs zelf”
/ “Tibber gives your contract price itself” for Tibber.

## Bindings and verification

- Pair phone files in `apps/mobile/src/features/energy/` with web files in
  `src/components/energy/` for Contract, Prices and Price source. Use
  `components/energy-price-cards.tsx` and `energyPriceCards.tsx` for the
  chart. The study's `T.nl` and `T.en` hold the paired copy, including
  `pick`, `searchPh`, `other`, `filledFrom`, `notSaved`, `newContract`,
  `menuTitle`, `menuSub`, `basisShort`, `basisSuffix`, `notCounted` and
  `foot`. Bind through `packages/core/src/messages/{nl,en}/energy.ts`.
  Some callouts appear only in Dutch in the study.
- The epexprijzen.nl provider list supplies electricity contract defaults.
  For `spot_coefficient = 1`, divide `provider_charge` (€0.02) and
  `energy_tax` (€0.11085) by 1.21 and round to five decimals. Check
  €0.01653 and €0.09161 against the study's €0.21433 market example.
  Use existing `energyContracts` fields `supplierName`,
  `importMarkupEurPerKwh`, `energyTaxEurPerKwh` and `validFrom`.
  No schema change. Keep the shared price response compatible with installed
  clients. Apply the display choice locally.
- Compare the running phone and web screens with the study in light and
  dark, Dutch and English, including large text, keyboard navigation,
  manual fallback, editing, date changes and the three price examples.
  These runtime checks belong to the build.
- The design approval covers the three bases and menu pill. Whether to
  request permission from the owner of epexprijzen.nl before a store
  release remains unanswered.
