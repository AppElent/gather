import { describe, expect, test } from 'vitest'
import {
  clockMinutes,
  groceriesLine,
  setupDone,
  showsSetup,
  splitAtNow,
  splitDayEvents,
  tonightMeta,
} from './homeDay'
import { en, nl } from './messages'

const OPEN = { invite: false, dinner: false, calendar: false }
const DONE = { invite: true, dinner: true, calendar: true }

describe('showsSetup', () => {
  const base = { createdDay: '2026-12-01', steps: OPEN, dismissed: false }

  test('shows for the first 14 days, from the day the Group was made', () => {
    expect(showsSetup({ ...base, today: '2026-12-01' })).toBe(true)
    expect(showsSetup({ ...base, today: '2026-12-14' })).toBe(true)
    expect(showsSetup({ ...base, today: '2026-12-15' })).toBe(false)
  })

  test('goes once every step is done, or this Member hid it', () => {
    expect(showsSetup({ ...base, today: '2026-12-02', steps: DONE })).toBe(
      false,
    )
    expect(
      showsSetup({ ...base, today: '2026-12-02', dismissed: true }),
    ).toBe(false)
  })

  test('counts the steps that are done', () => {
    expect(setupDone(OPEN)).toBe(0)
    expect(setupDone({ ...OPEN, calendar: true })).toBe(1)
    expect(setupDone(DONE)).toBe(3)
  })
})

describe('groceriesLine', () => {
  const words = en.shell.today.groceries

  test('nothing open is no line at all', () => {
    expect(groceriesLine([], words, 'en')).toBeNull()
    expect(
      groceriesLine([{ id: 'a', name: 'Shop', open: 0 }], words, 'en'),
    ).toBeNull()
  })

  test('one list with items names it and opens it', () => {
    expect(
      groceriesLine(
        [
          { id: 'a', name: 'Weekly shop', open: 1 },
          { id: 'b', name: 'Market', open: 0 },
        ],
        words,
        'en',
      ),
    ).toEqual({ title: '1 grocery item', detail: 'on Weekly shop', listId: 'a' })
  })

  test('several lists add up and open Groceries itself', () => {
    expect(
      groceriesLine(
        [
          { id: 'a', name: 'Weekly shop', open: 7 },
          { id: 'b', name: 'Market', open: 5 },
        ],
        nl.shell.today.groceries,
        'nl',
      ),
    ).toEqual({ title: '12 boodschappen', detail: 'op 2 lijsten', listId: null })
  })
})

describe('tonightMeta', () => {
  const meta = (
    eaters: string[],
    members: number,
    prepMinutes: number | null = 45,
    locale: 'en' | 'nl' = 'en',
  ) => {
    const messages = locale === 'en' ? en : nl
    return tonightMeta(
      { title: 'Soup', prepMinutes, eaters, members },
      messages.shell.today.tonight,
      messages.mealPlanner,
      locale,
    )
  }

  test('names who eats along, after how long it takes', () => {
    expect(meta(['Eric', 'Sanne'], 4)).toBe('45 min · Eric and Sanne eat')
    expect(meta(['Eric', 'Sanne', 'Mila'], 4, 45, 'nl')).toBe(
      '45 min · Eric, Sanne en Mila eten mee',
    )
    expect(meta(['Mila'], 4, null)).toBe('Mila eats')
  })

  test('everyone eating says so; nobody eating says that', () => {
    expect(meta(['Eric', 'Sanne'], 2)).toBe('45 min · everyone eats')
    expect(meta([], 2, null)).toBe('Nobody eating')
  })

  test('a Group of one leaves who eats out', () => {
    expect(meta(['Eric'], 1)).toBe('45 min')
    expect(meta(['Eric'], 1, null)).toBe('')
  })
})

describe('the rail', () => {
  test('reads a clock time as minutes after midnight', () => {
    expect(clockMinutes('00:00')).toBe(0)
    expect(clockMinutes('09:30')).toBe(570)
    expect(clockMinutes('23:59')).toBe(1439)
  })

  test('puts all-day and untimed events above the axis, in the order given', () => {
    const { allDay, timed } = splitDayEvents([
      { id: 'a', title: 'Bins', allDay: true },
      { id: 'b', title: 'Dentist', allDay: false, startMinutes: 570 },
      { id: 'c', title: 'Odd', allDay: false },
    ])
    expect(allDay.map((event) => event.id)).toEqual(['a', 'c'])
    expect(timed.map((event) => event.id)).toEqual(['b'])
  })
})

describe('splitAtNow', () => {
  test('sorts earliest first; the current minute has happened', () => {
    const at = (minutes: number) => ({ minutes })
    const { past, upcoming } = splitAtNow([at(900), at(480), at(855), at(720)], 855)
    expect(past).toEqual([at(480), at(720), at(855)])
    expect(upcoming).toEqual([at(900)])
  })
})
