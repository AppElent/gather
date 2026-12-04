import { RETAILER_CARD_NAMES } from '@gather/core/retailer-card-names'
import { expect, test } from 'vitest'
import { RETAILER_CATALOG } from '../convex/lib/seed/retailerCatalog'

/**
 * The card names (APP-1194) are keyed by Catalog `seedKey`: a key that is
 * not one would never be looked up, so a renamed or removed Catalog entry
 * fails here instead of silently losing its name on the watch.
 */
test('every card name belongs to a Catalog entry', () => {
  const catalogKeys = new Set(RETAILER_CATALOG.map((entry) => entry.seedKey))
  for (const key of Object.keys(RETAILER_CARD_NAMES)) {
    expect(catalogKeys.has(key), key).toBe(true)
  }
})
