import { movePin } from '@gather/core/pins'
import { expect, test } from 'vitest'
import { reorderWebPins, webPins } from './webPins'

test('web navigation and reordering skip phone-only slots', () => {
  const pins = ['tasks', 'emergencyKit', 'recipes']
  const visible = webPins(pins).map((m) => m.id)
  expect(visible).toEqual(['tasks', 'recipes'])
  expect(reorderWebPins(pins, movePin(visible, 'recipes', 'up'))).toEqual([
    'recipes',
    'emergencyKit',
    'tasks',
  ])
})

test('a Module whose web page only points at the phone stays out of navigation (APP-1262)', () => {
  const pins = ['recurring-costs', 'tasks', 'savings-goals']
  expect(webPins(pins).map((m) => m.id)).toEqual(['tasks'])
  expect(reorderWebPins(pins, ['tasks'])).toEqual(pins)
})
