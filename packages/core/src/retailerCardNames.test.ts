import { describe, expect, test } from 'vitest'

import { RETAILER_CARD_NAMES, retailerCardName } from './retailerCardNames'

describe('retailerCardName', () => {
  test("answers a Catalog retailer's programme name", () => {
    expect(retailerCardName('albert-heijn')).toBe('Bonuskaart')
    expect(retailerCardName('ikea')).toBe('IKEA Family')
    expect(retailerCardName('intersport')).toBe('Intersport CLUB')
    expect(retailerCardName('pets-place')).toBe('Pets Place Premium')
    expect(retailerCardName('takko')).toBe('Takko Friends')
    expect(retailerCardName('levis')).toBe('Red Tab')
    expect(retailerCardName('kiko-milano')).toBe('KIKO ME')
    expect(retailerCardName('scapino')).toBe("Scapino Extra's")
    expect(retailerCardName('praxis')).toBe('Praxis Plus')
    expect(retailerCardName('intratuin')).toBe('Intratuin Extra')
    expect(retailerCardName('vanharen')).toBe('PLUS-kaart')
    expect(retailerCardName('kruidvat')).toBe('Jouw Extra Voordeelkaart')
    expect(retailerCardName('life-and-garden')).toBe('Groeipas')
  })

  test('answers null for a retailer without one, a custom store or a dangling key', () => {
    // Ziengs is in the Catalog, with no programme name worth showing.
    expect(retailerCardName('ziengs')).toBeNull()
    expect(retailerCardName(null)).toBeNull()
    expect(retailerCardName(undefined)).toBeNull()
    expect(retailerCardName('')).toBeNull()
    expect(retailerCardName('gone-store')).toBeNull()
    expect(retailerCardName('toString')).toBeNull()
  })

  test('every name is printed text, not empty', () => {
    for (const [key, name] of Object.entries(RETAILER_CARD_NAMES)) {
      expect(name.trim(), key).toBe(name)
      expect(name, key).not.toBe('')
    }
  })
})
