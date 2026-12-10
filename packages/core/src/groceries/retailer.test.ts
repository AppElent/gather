import { expect, test } from 'vitest'
import { retailerForListName } from './retailer'

test.each([
  ['AH', 'albert-heijn'],
  [' Albert Heijn ', 'albert-heijn'],
  ['albert heijn Oost', 'albert-heijn'],
  ['Albert Heijntje', null],
  ['AH markt', null],
  ['Jumbo', null],
  ['', null],
])('a new list called %j is for %s', (name, retailer) => {
  expect(retailerForListName(name)).toBe(retailer)
})
