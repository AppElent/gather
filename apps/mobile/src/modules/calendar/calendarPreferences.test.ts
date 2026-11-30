/**
 * `setPreferences`' optimistic update shows a chosen view in
 * `calendar.preferences` at once and leaves the rest alone (APP-1033).
 */
import { expect, test } from 'vitest'
import { showChosenView } from './calendarPreferences'

const preferences = {
  view: 'week' as const,
  hiddenCalendarIds: ['calendar_1'],
  peopleFilter: null,
  overlays: { meals: true, tasks: false },
}

function storeWith(current: unknown) {
  const writes: { args: unknown; value: unknown }[] = []
  return {
    writes,
    store: {
      getQuery: () => current,
      setQuery: (_query: unknown, args: unknown, value: unknown) => {
        writes.push({ args, value })
      },
    } as never,
  }
}

test('a chosen view replaces only the view', () => {
  const { store, writes } = storeWith(preferences)
  showChosenView(store, { groupSlug: 'home', view: 'agenda' })
  expect(writes).toEqual([
    { args: { groupSlug: 'home' }, value: { ...preferences, view: 'agenda' } },
  ])
})

test('a save without a view, or before preferences loaded, writes nothing', () => {
  const loaded = storeWith(preferences)
  showChosenView(loaded.store, { groupSlug: 'home', overlays: { meals: false } })
  expect(loaded.writes).toEqual([])
  const loading = storeWith(undefined)
  showChosenView(loading.store, { groupSlug: 'home', view: 'month' })
  expect(loading.writes).toEqual([])
})
