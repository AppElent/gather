import { expect, test } from 'vitest'
import { kitReviewDay, parseKitAmount } from './emergencyKit'

test('thousandths are exact in either locale, counts are whole and zero is representable', () => {
  expect(parseKitAmount('1,025', 'l')).toBe(1025)
  expect(parseKitAmount('0.001', 'kg')).toBe(1)
  expect(parseKitAmount('0', 'blik')).toBe(0)
  expect(parseKitAmount('1,5', 'stuks')).toBeNull()
  for (const value of ['', '-1', '1e3', '1.0001', '99999.001', '100000'])
    expect(parseKitAmount(value, 'l')).toBeNull()
})
test('review days cross leap and daylight saving boundaries as civil dates', () => {
  expect(kitReviewDay('2028-03-01', 1)).toBe('2028-02-29')
  expect(kitReviewDay('2027-04-04', 7)).toBe('2027-03-28')
  expect(kitReviewDay('2027-10-20', 7)).toBe('2027-10-13')
})
