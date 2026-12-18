/** Opening the planner on a day brings it into view below the header (APP-1871). */
import { expect, test } from 'vitest'

import { revealOffset } from './scroll-to-view'

// An iPhone 17 Pro Max: the content rests 168 pt down, the tab bar covers 83.
const screen = { viewport: 956, header: 168, footer: 83 }

test('a day already in view at rest does not scroll', () => {
  expect(revealOffset({ ...screen, top: 268, bottom: 356 })).toBeNull()
  expect(revealOffset({ ...screen, top: 617, bottom: 705 })).toBeNull()
})

test('a day below the fold scrolls just far enough to clear the tab bar', () => {
  // Friday: 67 pt past rest, so the week and its buttons stay in view.
  expect(revealOffset({ ...screen, top: 684, bottom: 772 })).toBe(-101)
  // Sunday: its bottom lands on the tab bar's top edge, 873 pt down.
  expect(revealOffset({ ...screen, top: 951, bottom: 1098 })).toBe(225)
})

test('a day taller than the room keeps its top below the header', () => {
  expect(revealOffset({ ...screen, top: 951, bottom: 2400 })).toBe(783)
})

test('with no inset (Android) the content rests at offset 0', () => {
  expect(
    revealOffset({ viewport: 800, header: 0, footer: 100, top: 650, bottom: 750 }),
  ).toBe(50)
})
