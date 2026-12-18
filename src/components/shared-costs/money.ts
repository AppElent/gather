import { formatMoney, type PotCategory } from '@gather/core/finance'

/** Every Group counts in euros; there is no setting and no conversion. */
export const CURRENCY = 'EUR'

/** "+€ 12,00", "−€ 3,50", "€ 0,00": what someone is owed (+) or owes (−). */
export function signedMoney(cents: number, locale: string): string {
  const amount = formatMoney(Math.abs(cents), CURRENCY, locale)
  return cents > 0 ? `+${amount}` : cents < 0 ? `−${amount}` : amount
}

/** The lucide glyph of each category, the phone's `POT_CATEGORY_ICONS`. */
export const POT_CATEGORY_ICON: Record<PotCategory, string> = {
  food: 'Utensils',
  groceries: 'ShoppingCart',
  transport: 'Car',
  stay: 'House',
  outings: 'Star',
  other: 'LayoutGrid',
}
