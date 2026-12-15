import { expect, test } from 'vitest'
import { energyImportPrice, readSupplierRates, readSuppliers } from '../energy'

const quote = { provider_charge: 0.02, energy_tax: 0.11085, spot_coefficient: 1 }
test('Zonneplan published amounts include VAT once at all-in prices', () => {
  const rates = readSupplierRates(quote)?.rates
  expect(rates).toEqual({
    markup: 0.01653,
    tax: 0.09161,
    publishedMarkup: 0.02,
    publishedTax: 0.11085,
  })
  if (!rates) throw Error()
  expect(
    energyImportPrice(0.21433, {
      importMarkupEurPerKwh: rates.markup,
      energyTaxEurPerKwh: rates.tax,
      vatPercent: 21,
    }),
  ).toBeCloseTo(0.21433 * 1.21 + 0.02 + 0.11085, 4)
})
test('unusable answers never provide defaults', () => {
  for (const data of [
    null,
    {},
    [],
    { ...quote, provider_charge: '0.02' },
    { ...quote, energy_tax: NaN },
    { ...quote, spot_coefficient: null },
  ])
    expect(readSupplierRates(data)).toBeNull()
  expect(readSupplierRates({ ...quote, spot_coefficient: 1.08 })).toEqual({
    coefficient: 1.08,
  })
  expect(readSuppliers({ providers: [{ name: 'bad', id: '../' }] })).toBeNull()
  expect(
    readSuppliers({
      providers: [
        { name: 'Frank Energie', id: 'frank-slim', product: 'Slim terugleveren' },
        { name: 'Frank Energie', id: 'frank' },
      ],
    })?.map((x) => x.name),
  ).toEqual(['Frank Energie', 'Frank Energie · Slim terugleveren'])
})
