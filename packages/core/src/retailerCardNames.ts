/**
 * Card names: what a retailer's loyalty programme calls its card or pass,
 * keyed by the Catalog entry's `seedKey` (APP-1194). The watch's loyalty-card
 * widget shows it under the store's name: "Bonuskaart · tik voor de code".
 *
 * A static map, like the logos (`retailerLogos.ts`), not a Catalog column: a
 * card keeps its own copy of its Catalog row and nothing reads that row again
 * (ADR-0043), so a card finds its name through its `catalogKey`, as it finds
 * its logo. A retailer missing here has no programme name worth showing (a
 * plain "klantenkaart") or one the Catalog's sources do not settle; its card
 * shows "Tik voor de code" alone.
 *
 * Names are as the programme prints them, never translated. Each comes from
 * the Catalog entry's aliases or its `// Source:` / `// Programme:` note in
 * `convex/lib/seed/retailerCatalog.ts`.
 */
export const RETAILER_CARD_NAMES: Readonly<Record<string, string>> = {
  'albert-heijn': 'Bonuskaart',
  jumbo: "Jumbo Extra's",
  lidl: 'Lidl Plus',
  plus: 'PLUSpunten',
  vomar: 'Klant is Koning',
  ekoplaza: 'Voordeelpas',
  kruidvat: 'Jouw Extra Voordeelkaart',
  odin: 'Ledenpas',
  'gall-en-gall': 'Mijn Gall & Gall',
  makro: 'Makro-pas',
  hanos: 'Wereldpas',
  'holland-and-barrett': 'Voordeelkaart',
  vitaminstore: 'VitaminClub',
  douglas: 'Beauty Card',
  rituals: 'My Rituals',
  'kiko-milano': 'KIKO ME',
  gamma: 'Voordeelpas',
  praxis: 'Praxis Plus',
  karwei: 'Club Karwei',
  hubo: 'Hubo Club',
  bouwmaat: 'Bouwmaat pas',
  intratuin: 'Intratuin Extra',
  'life-and-garden': 'Groeipas',
  ikea: 'IKEA Family',
  action: 'Mijn Action',
  xenos: 'Xtra Xenos',
  'c-en-a': 'C&A for you',
  'h-en-m': 'H&M Member',
  hunkemoller: 'Hunkemöller Member',
  shoeby: 'Style Club',
  only: 'CLUB ONLY',
  mango: 'Mango Style Club',
  sacha: 'Sacha CLUB',
  manfield: 'My Manfield',
  vanharen: 'PLUS-kaart',
  scapino: "Scapino Extra's",
  ecco: 'ECCO CLUB',
  lucardi: 'Lucardi Member',
  'we-fashion': 'WE IS ME',
  takko: 'Takko Friends',
  levis: 'Red Tab',
  'peek-cloppenburg': 'P&C INSIDER',
  hollister: 'House Rewards',
  mediamarkt: 'myMediaMarkt',
  primera: 'PrimeraPas',
  paagman: 'Paagman Privilege',
  intersport: 'Intersport CLUB',
  bever: 'Bever Card',
  adidas: 'adiClub',
  lego: 'LEGO Insiders',
  'pets-place': 'Pets Place Premium',
  hema: 'meer HEMA',
  shell: 'Shell GO+',
  esso: 'Esso Extras',
  'circle-k': 'Reward Club',
  bp: 'FreeBees',
  avia: 'ViaAVIA',
}

/**
 * The card's name for a card's `catalogKey`, or null: a custom store, a
 * dangling `catalogKey` (ADR-0024) and a retailer without a known programme
 * name all have none.
 */
export function retailerCardName(
  catalogKey: string | null | undefined,
): string | null {
  if (!catalogKey) return null
  // `hasOwnProperty`, not `Object.hasOwn`: Convex compiles this for ES2021.
  return Object.prototype.hasOwnProperty.call(RETAILER_CARD_NAMES, catalogKey)
    ? RETAILER_CARD_NAMES[catalogKey]
    : null
}
