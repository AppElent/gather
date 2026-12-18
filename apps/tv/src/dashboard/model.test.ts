import { en, nl } from '@gather/core/messages'
import { describe, expect, test } from 'vitest'
import { chosenGroup } from '../group/chooseGroup'
import {
  agendaRows,
  currentEventId,
  daySubtitle,
  dayTitle,
  eventsLeftToday,
  groceryAmount,
  groupClock,
  mealsView,
  shortWeekday,
  type TvEvent,
  taskMeta,
} from './model'

// Monday 23 November 2026, as in the design.
const TODAY = '2026-11-23'
const TOMORROW = '2026-11-24'
const at = (h: number, m = 0) => h * 60 + m

const events: TvEvent[] = [
  { id: 'swim', date: TODAY, title: 'Zwemles', allDay: false, startMinutes: at(15, 30), endMinutes: at(16, 30), who: ['Noor'] },
  { id: 'dinner', date: TODAY, title: 'Eten', allDay: false, startMinutes: at(18), endMinutes: at(19), who: [] },
  { id: 'football', date: TODAY, title: 'Voetbaltraining', allDay: false, startMinutes: at(19, 30), endMinutes: at(21), who: ['Sam'] },
  { id: 'gran', date: TOMORROW, title: 'Oma jarig', allDay: true, who: [] },
  { id: 'dentist', date: TOMORROW, title: 'Tandarts', allDay: false, startMinutes: at(8, 15), endMinutes: at(9), who: ['Noor', 'Sam'] },
]

describe('agenda', () => {
  test('highlights the event on now', () => {
    expect(currentEventId(events, TODAY, at(15, 45))).toBe('swim')
  })

  test('else the next one today, as the design shows at 17:42', () => {
    expect(currentEventId(events, TODAY, at(17, 42))).toBe('dinner')
  })

  test('and nothing once today is over, even with events tomorrow', () => {
    expect(currentEventId(events, TODAY, at(22))).toBeNull()
  })

  test('a heading per day, then its events', () => {
    const rows = agendaRows(events, TODAY, at(17, 42), nl.tv.dashboard)
    expect(rows.map((row) => (row.kind === 'head' ? row.label : `${row.time} ${row.title}`))).toEqual([
      'Vandaag',
      '15:30 Zwemles',
      '18:00 Eten',
      '19:30 Voetbaltraining',
      'Morgen',
      'hele dag Oma jarig',
      '08:15 Tandarts',
    ])
    expect(rows.find((row) => row.kind === 'event' && row.current)?.key).toBe('dinner')
    expect(rows.at(-1)).toMatchObject({ who: 'Noor, Sam' })
  })

  test('no rows for a clear calendar', () => {
    expect(agendaRows([], TODAY, at(9), en.tv.dashboard)).toEqual([])
  })

  test('the subtitle counts what has not started yet', () => {
    expect(eventsLeftToday(events, TODAY, at(17, 42))).toBe(2)
    expect(daySubtitle('Familie Jansen', 2, 'nl', nl.tv.dashboard)).toBe(
      'Familie Jansen · nog 2 afspraken vandaag',
    )
    expect(daySubtitle('Familie Jansen', 1, 'en', en.tv.dashboard)).toBe('Familie Jansen · 1 more today')
    expect(daySubtitle('Familie Jansen', 0, 'nl', nl.tv.dashboard)).toBe(
      'Familie Jansen · niets meer vandaag',
    )
  })
})

describe('dates', () => {
  test('the day as a title, in either language', () => {
    expect(dayTitle(TODAY, 'nl')).toBe('Maandag 23 november')
    expect(dayTitle(TODAY, 'en')).toBe('Monday 23 November')
  })

  test('a short weekday', () => {
    expect(shortWeekday(TOMORROW, 'nl')).toBe('Di')
    expect(shortWeekday(TOMORROW, 'en')).toBe('Tue')
  })

  test('the Group’s day and clock, in its own zone', () => {
    // 23:30 UTC is already the next day in Amsterdam.
    const moment = new Date(Date.UTC(2026, 10, 23, 23, 30))
    expect(groupClock('Europe/Amsterdam', moment)).toEqual({
      today: '2026-11-24',
      minutes: 30,
      label: '00:30',
    })
    expect(groupClock('America/New_York', moment)).toMatchObject({ today: TODAY, label: '18:30' })
  })
})

describe('meals', () => {
  test('tonight large, then six days with the gaps named', () => {
    const view = mealsView(
      [
        { date: TODAY, title: 'Pasta pesto met kip', prepMinutes: 30 },
        { date: TOMORROW, title: 'Stamppot' },
      ],
      TODAY,
      'nl',
      nl.tv.dashboard,
    )
    expect(view.tonight).toEqual({ title: 'Pasta pesto met kip', sub: '30 min', planned: true })
    expect(view.week).toHaveLength(6)
    expect(view.week[0]).toMatchObject({ day: 'Di', meal: 'Stamppot', planned: true })
    expect(view.week[5]).toMatchObject({ day: 'Zo', meal: 'Nog niets', planned: false })
  })

  test('nothing planned tonight says where to plan it', () => {
    expect(mealsView([], TODAY, 'en', en.tv.dashboard).tonight).toEqual({
      title: 'Nothing planned yet',
      sub: 'Plan it on your phone',
      planned: false,
    })
  })
})

describe('groceries and tasks', () => {
  test('an amount trails the name, one piece shows none', () => {
    const units = nl.tasks.grocery.units
    expect(groceryAmount({ quantity: 500, unit: 'g' }, 'nl', units)).toBe('500 g')
    expect(groceryAmount({ quantity: 2 }, 'nl', units)).toBe('2')
    expect(groceryAmount({}, 'nl', units)).toBe('')
  })

  test('a late task says how late, else whose, else today', () => {
    const words = nl.tv.dashboard
    expect(taskMeta({ dueDate: '2026-11-21' }, TODAY, at(9), 'nl', words)).toEqual({
      text: '2 dagen te laat',
      late: true,
    })
    expect(taskMeta({ dueDate: TODAY, assignee: 'Sam' }, TODAY, at(23, 59), 'nl', words)).toEqual({
      text: 'Sam',
      late: false,
    })
    expect(taskMeta({ dueDate: TODAY }, TODAY, at(9), 'en', en.tv.dashboard).text).toBe('today')
  })

  test('a timed task shows its time and is late once the clock is past its minute', () => {
    const words = nl.tv.dashboard
    const task = { dueDate: TODAY, dueTime: '14:30' }
    expect(taskMeta(task, TODAY, at(14, 30), 'nl', words)).toEqual({ text: '14:30', late: false })
    expect(taskMeta(task, TODAY, at(14, 31), 'nl', words)).toEqual({ text: '14:30', late: true })
    expect(taskMeta({ ...task, assignee: 'Sam' }, TODAY, at(9), 'nl', words)).toEqual({
      text: 'Sam · 14:30',
      late: false,
    })
    // From the next day it says how many days, as an all-day task does.
    expect(taskMeta({ dueDate: '2026-11-22', dueTime: '14:30' }, TODAY, at(9), 'nl', words)).toEqual({
      text: '1 dag te laat',
      late: true,
    })
  })
})

describe('which Group the TV shows', () => {
  const home = { slug: 'jansen' }
  const club = { slug: 'club' }

  test('the one chosen on this TV', () => {
    expect(chosenGroup([home, club], 'club')).toBe(club)
  })

  test('the only one, without asking', () => {
    expect(chosenGroup([home], null)).toBe(home)
    // A choice for a Group the person left falls back to the only one left.
    expect(chosenGroup([home], 'club')).toBe(home)
  })

  test('the picker asks when there are several and no standing choice', () => {
    expect(chosenGroup([home, club], null)).toBeNull()
    expect(chosenGroup([home, club], 'gone')).toBeNull()
    expect(chosenGroup([], null)).toBeNull()
  })
})
