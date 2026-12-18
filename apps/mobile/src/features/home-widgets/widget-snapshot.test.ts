/** The iPhone widgets' snapshot: links and what only the phone knows (APP-1256). */
import { expect, test } from 'vitest'

import { widgetGroupLink } from '../../shell/widgetLink'
import { homeSnapshot, type WidgetAnswer } from './widget-snapshot'

const answer: WidgetAnswer = {
  version: 1,
  days: [
    {
      date: '2026-12-18',
      events: [
        { id: 'ev1', occurrenceDate: null, title: 'Zwemles', allDay: false, startMinutes: 930, endMinutes: 990, color: 'home' },
        // One day of a repeating series.
        { id: 'ev2', occurrenceDate: '2026-12-18', title: 'Ochtendloop', allDay: false, startMinutes: 420, endMinutes: 450, color: 'money' },
      ],
      tasks: [{ id: 'tk1' as never, title: 'Kliko', overdue: true }],
      taskCount: 3,
      overdueCount: 1,
      dinner: { title: 'Pasta pesto', recipeId: 'rc1' as never },
    },
    {
      date: '2026-12-19',
      events: [],
      tasks: [],
      taskCount: 0,
      overdueCount: 0,
      dinner: { title: 'Restjes', recipeId: null },
    },
  ],
  groceries: { name: 'Albert Heijn', open: 7, items: ['Melk'] },
}

const input = {
  answer,
  group: { slug: 'jansen', name: 'Familie Jansen', timeZone: 'Europe/Amsterdam' },
  groupCount: 1,
  locale: 'nl' as const,
  scheme: 'gather-dev',
  fetchedAt: 1_766_000_000_000,
}

test('every tap is a widget link the app opens in the Group', () => {
  const snapshot = homeSnapshot(input)
  const [today, tomorrow] = snapshot.days
  const links = [
    today?.events[0]?.link,
    today?.events[1]?.link,
    today?.tasks[0]?.link,
    today?.dinnerLink,
    today?.calendarLink,
    tomorrow?.dinnerLink,
    snapshot.groceries?.link,
  ]
  expect(links).toEqual([
    'gather-dev://widget/g/jansen/calendar/ev1',
    'gather-dev://widget/g/jansen/calendar/ev2/2026-12-18',
    'gather-dev://widget/g/jansen/tasks/task/tk1',
    'gather-dev://widget/g/jansen/recipes/rc1',
    'gather-dev://widget/g/jansen/calendar/day/2026-12-18',
    // A meal without a recipe opens the planner's day.
    'gather-dev://widget/g/jansen/meal-planner/2026-12-19',
    'gather-dev://widget/g/jansen/groceries',
  ])
  for (const link of links) expect(widgetGroupLink(link ?? '')?.groupSlug).toBe('jansen')
})

test('carries no ids beyond its links, and names the Group only with two or more', () => {
  const one = homeSnapshot(input)
  expect(one.group).toEqual({ name: 'Familie Jansen', showName: false })
  expect(one.days[0]?.events[0]).not.toHaveProperty('id')
  expect(one.days[0]?.dinner).toEqual({ title: 'Pasta pesto' })
  expect(homeSnapshot({ ...input, groupCount: 2 }).group.showName).toBe(true)
  expect(one).toMatchObject({ version: 1, locale: 'nl', fetchedAt: input.fetchedAt, timeZone: 'Europe/Amsterdam' })
})

test('a Group with no zone counts its day in the phone’s, as useGroupToday does', () => {
  const snapshot = homeSnapshot({ ...input, group: { slug: 'jansen', name: 'Familie Jansen' } })
  expect(snapshot.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
})
