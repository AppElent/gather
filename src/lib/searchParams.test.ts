import { expect, test } from 'vitest'
import { parseSearch, stringifySearch } from './searchParams'

test.each(['12345e67', '00000001', '1e999999', '12345678', '3fa9c01e', '9e-1'])(
  'an address with %s is not rewritten',
  (code) => {
    const search: Record<string, unknown> = parseSearch(`?code=${code}`)
    expect(String(search.code)).toBe(code)
    expect(stringifySearch(search)).toBe(`?code=${code}`)
  },
)

test('numbers, booleans and objects still arrive as themselves', () => {
  const search = { page: 2, all: true, filter: { a: 1 }, id: '12' }
  expect(parseSearch(stringifySearch(search))).toEqual(search)
})
