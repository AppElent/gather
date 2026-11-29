import { readFileSync } from 'node:fs'
import { GROCERY_AISLES, GROCERY_UNITS } from '@gather/core/groceries'
import { en, nl } from '@gather/core/messages'
import { describe, expect, test } from 'vitest'

/**
 * The watch names aisles and units in Swift (`targets/watch/Core/GroceryWords.swift`,
 * APP-655), because the grocery answer sends them as ids. Its copy must say
 * what the phone and the web say.
 */
const swift = readFileSync(
  new URL('../../../targets/watch/Core/GroceryWords.swift', import.meta.url),
  'utf8',
)

function watchWords(language: 'en' | 'nl') {
  const start = swift.indexOf(`public static let ${language} = GroceryWords(`)
  expect(start).toBeGreaterThan(-1)
  const block = swift.slice(start, swift.indexOf('\n    ])', swift.indexOf('units: [', start)))
  const [aislePart, unitPart] = block.split('units: [')
  const aisles = Object.fromEntries(
    [...aislePart.matchAll(/"([a-z_]+)": "([^"]*)"/g)].map((m) => [m[1], m[2]]),
  )
  const units = Object.fromEntries(
    [...unitPart.matchAll(/"([a-z]+)": \("([^"]*)", "([^"]*)"\)/g)].map((m) => [
      m[1],
      { one: m[2], other: m[3] },
    ]),
  )
  return { aisles, units }
}

describe('the watch grocery words', () => {
  for (const [language, messages] of [
    ['en', en],
    ['nl', nl],
  ] as const) {
    test(`match the ${language} catalogue for every aisle and unit`, () => {
      const words = watchWords(language)
      expect(Object.keys(words.aisles).sort()).toEqual([...GROCERY_AISLES].sort())
      expect(Object.keys(words.units).sort()).toEqual([...GROCERY_UNITS].sort())
      expect(words.aisles).toEqual(messages.tasks.grocery.aisles)
      expect(words.units).toEqual(messages.tasks.grocery.units)
    })
  }
})
