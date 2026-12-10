/**
 * The store a grocery list is for (Naar AH, APP-1185): a list with one gets
 * that store's button. `taskLists.retailer` in Convex holds the same literal.
 */
export type GroceryRetailer = 'albert-heijn'

export function isGroceryRetailer(value: unknown): value is GroceryRetailer {
  return value === 'albert-heijn'
}

/** The store a new list's name already says, or null ("AH", "Albert Heijn Oost"). */
export function retailerForListName(name: string): GroceryRetailer | null {
  const clean = name.trim().toLowerCase()
  return clean === 'ah' ||
    clean === 'albert heijn' ||
    clean.startsWith('albert heijn ')
    ? 'albert-heijn'
    : null
}
