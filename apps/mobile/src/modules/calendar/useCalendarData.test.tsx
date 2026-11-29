// @vitest-environment jsdom
/**
 * The overlay keeps the months it has read while the agenda still shows them
 * (APP-343): moving on reads three new months, and the earlier meals stay.
 */
import { createElement } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { mount } from '../../testing/dom'
import { type CalendarConnectedData, useCalendarData } from './useCalendarData'

const { loaded, answers } = vi.hoisted(() => ({
  loaded: new Set<string>(),
  answers: new Map<string, unknown>(),
}))

vi.mock('../../convex/api', () => ({
  api: {
    calendar: {
      listCalendars: 'listCalendars',
      preferences: 'preferences',
      overlay: 'overlay',
    },
    groups: { members: 'members' },
  },
}))
vi.mock('../../convex/queries', () => ({
  usePaginatedQuery: () => ({ results: [] }),
  useQuery: (name: string, args: 'skip' | { from: string }) => {
    if (name === 'preferences')
      return { overlays: { meals: true, tasks: false } }
    if (name !== 'overlay' || args === 'skip') return undefined
    if (!loaded.has(args.from)) return undefined
    // Convex hands back the same answer until it changes.
    const answer = answers.get(args.from) ?? {
      meals: [{ id: `m-${args.from}`, date: args.from, title: 'Pizza' }],
      tasks: [],
    }
    answers.set(args.from, answer)
    return answer
  },
}))

let view: ReturnType<typeof mount> | null = null
afterEach(() => {
  view?.unmount()
  view = null
  loaded.clear()
  answers.clear()
})

test('keeps the meals of months it read after the active date moves on', () => {
  const seen: { data?: CalendarConnectedData } = {}
  const Probe = ({ date }: { date: string }) => {
    seen.data = useCalendarData('home', date)
    return null
  }
  for (const month of ['2026-10-01', '2026-11-01', '2026-12-01'])
    loaded.add(month)
  view = mount(createElement(Probe, { date: '2026-11-15' }))
  expect([...(seen.data?.overlay?.keys() ?? [])]).toEqual([
    '2026-10-01',
    '2026-11-01',
    '2026-12-01',
  ])
  // Two months on: January and February are still loading.
  view.rerender(createElement(Probe, { date: '2027-01-15' }))
  expect([...(seen.data?.overlay?.keys() ?? [])]).toEqual([
    '2026-10-01',
    '2026-11-01',
    '2026-12-01',
  ])
})

test('a task that moved into a live month shows only there', () => {
  const seen: { data?: CalendarConnectedData } = {}
  const Probe = ({ date }: { date: string }) => {
    seen.data = useCalendarData('home', date)
    return null
  }
  for (const month of ['2026-10-01', '2026-11-01', '2026-12-01'])
    loaded.add(month)
  view = mount(createElement(Probe, { date: '2026-11-15' }))
  // The October meal's id now answers in February, a live month.
  loaded.add('2027-02-01')
  answers.set('2027-02-01', {
    meals: [{ id: 'm-2026-10-01', date: '2027-02-01', title: 'Pizza' }],
    tasks: [],
  })
  view.rerender(createElement(Probe, { date: '2027-01-15' }))
  expect([...(seen.data?.overlay?.keys() ?? [])].sort()).toEqual([
    '2026-11-01',
    '2026-12-01',
    '2027-02-01',
  ])
})

test('a moved task that is then deleted does not come back on its old day', () => {
  const seen: { data?: CalendarConnectedData } = {}
  const Probe = ({ date }: { date: string }) => {
    seen.data = useCalendarData('home', date)
    return null
  }
  for (const month of ['2026-10-01', '2026-11-01', '2026-12-01'])
    loaded.add(month)
  view = mount(createElement(Probe, { date: '2026-11-15' }))
  loaded.add('2027-02-01')
  answers.set('2027-02-01', {
    meals: [{ id: 'm-2026-10-01', date: '2027-02-01', title: 'Pizza' }],
    tasks: [],
  })
  view.rerender(createElement(Probe, { date: '2027-01-15' }))
  // Deleted: February answers again, without it.
  answers.set('2027-02-01', { meals: [], tasks: [] })
  view.rerender(createElement(Probe, { date: '2027-01-16' }))
  expect([...(seen.data?.overlay?.keys() ?? [])].sort()).toEqual([
    '2026-11-01',
    '2026-12-01',
  ])
})
