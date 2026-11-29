import { describe, expect, test } from 'vitest'

import {
  agendaRows,
  type CalendarEventInput,
  eventDays,
  eventLastDay,
  expandCalendarEvent,
  marksForDate,
  normalizeCalendarEvent,
  spanPosition,
  timesOnDate,
  validateCalendarFields,
  weekBars,
} from '../calendar'
import { addDays } from '../civilDate'
import {
  type EventRepeat,
  isOccurrence,
  normalizeEventRepeat,
  occurrenceDates,
  presetRepeat,
  repeatPreset,
  splitRepeat,
  validateEventRepeat,
} from '../eventRepeat'

const never = { never: true } as const
const rule = (r: Partial<EventRepeat> & Pick<EventRepeat, 'unit'>) =>
  ({ every: 1, ends: never, ...r }) as EventRepeat

describe('occurrenceDates', () => {
  test('daily, every N', () => {
    expect(
      occurrenceDates(rule({ unit: 'day', every: 3 }), '2026-01-01', '2026-01-01', '2026-01-12'),
    ).toEqual(['2026-01-01', '2026-01-04', '2026-01-07', '2026-01-10'])
    // A window that starts mid-series keeps the series' own rhythm.
    expect(
      occurrenceDates(rule({ unit: 'day', every: 3 }), '2026-01-01', '2026-01-05', '2026-01-12'),
    ).toEqual(['2026-01-07', '2026-01-10'])
  })

  test('weekly on chosen days, every other week', () => {
    // 2026-11-02 is a Monday.
    expect(
      occurrenceDates(
        rule({ unit: 'week', every: 2, weekdays: [2, 4] }),
        '2026-11-02',
        '2026-11-01',
        '2026-11-30',
      ),
    ).toEqual(['2026-11-03', '2026-11-05', '2026-11-17', '2026-11-19'])
  })

  test('only dates the rule names: a Tuesday rule starting on a Monday', () => {
    expect(
      occurrenceDates(rule({ unit: 'week', weekdays: [2] }), '2026-11-02', '2026-11-01', '2026-11-12'),
    ).toEqual(['2026-11-03', '2026-11-10'])
  })

  test('monthly on the 31st skips the months without one', () => {
    expect(
      occurrenceDates(rule({ unit: 'month' }), '2026-01-31', '2026-01-01', '2026-08-01'),
    ).toEqual(['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31'])
  })

  test('monthly on the last day lands on every month end, leap years too', () => {
    expect(
      occurrenceDates(
        rule({ unit: 'month', monthRule: { last: true } }),
        '2027-12-31',
        '2028-01-01',
        '2028-04-01',
      ),
    ).toEqual(['2028-01-31', '2028-02-29', '2028-03-31'])
    expect(
      occurrenceDates(
        rule({ unit: 'month', monthRule: { last: true } }),
        '2026-01-31',
        '2026-02-01',
        '2026-03-01',
      ),
    ).toEqual(['2026-02-28'])
  })

  test('monthly on the 2nd Tuesday and the last Friday', () => {
    expect(
      occurrenceDates(
        rule({ unit: 'month', monthRule: { nth: 2, weekday: 2 } }),
        '2026-01-01',
        '2026-01-01',
        '2026-04-01',
      ),
    ).toEqual(['2026-01-13', '2026-02-10', '2026-03-10'])
    expect(
      occurrenceDates(
        rule({ unit: 'month', monthRule: { nth: -1, weekday: 5 } }),
        '2026-01-01',
        '2026-01-01',
        '2026-04-01',
      ),
    ).toEqual(['2026-01-30', '2026-02-27', '2026-03-27'])
  })

  test('monthly day N whatever the length of the month, every start weekday', () => {
    for (const day of [28, 29, 30, 31])
      for (let shift = 0; shift < 7; shift++) {
        const start = addDays(`2026-01-${day}`, 0)
        const dates = occurrenceDates(
          rule({ unit: 'month', monthRule: { day } }),
          start,
          addDays('2026-01-01', shift),
          '2027-01-01',
        )
        for (const date of dates) expect(Number(date.slice(8))).toBe(day)
        expect(dates.length).toBe(
          { 28: 12, 29: 11, 30: 11, 31: 7 }[day as 28 | 29 | 30 | 31],
        )
      }
  })

  test('yearly on 29 February repeats in leap years only', () => {
    expect(
      occurrenceDates(rule({ unit: 'year' }), '2024-02-29', '2024-01-01', '2033-01-01'),
    ).toEqual(['2024-02-29', '2028-02-29', '2032-02-29'])
  })

  test('yearly every 2', () => {
    expect(
      occurrenceDates(rule({ unit: 'year', every: 2 }), '2026-05-01', '2026-01-01', '2031-01-01'),
    ).toEqual(['2026-05-01', '2028-05-01', '2030-05-01'])
  })

  test('ends on a date, inclusive', () => {
    expect(
      occurrenceDates(
        rule({ unit: 'day', ends: { until: '2026-01-03' } }),
        '2026-01-01',
        '2026-01-01',
        '2026-02-01',
      ),
    ).toEqual(['2026-01-01', '2026-01-02', '2026-01-03'])
  })

  test('ends after N, counted from the start even in a later window', () => {
    const repeat = rule({ unit: 'week', weekdays: [1], ends: { count: 3 } })
    expect(occurrenceDates(repeat, '2026-11-02', '2026-11-01', '2027-01-01')).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
    ])
    expect(occurrenceDates(repeat, '2026-11-02', '2026-11-10', '2027-01-01')).toEqual([
      '2026-11-16',
    ])
  })

  test('nothing for a broken rule', () => {
    expect(
      occurrenceDates(rule({ unit: 'week', weekdays: [] }), '2026-01-01', '2026-01-01', '2026-02-01'),
    ).toEqual([])
  })
})

describe('rules', () => {
  test('validate', () => {
    expect(validateEventRepeat(rule({ unit: 'day', every: 0 }), '2026-01-01')).toBe('invalidRepeat')
    expect(validateEventRepeat(rule({ unit: 'day', every: 100 }), '2026-01-01')).toBe('invalidRepeat')
    expect(
      validateEventRepeat(rule({ unit: 'day', ends: { until: '2025-12-31' } }), '2026-01-01'),
    ).toBe('repeatUntilBeforeStart')
    expect(validateEventRepeat(rule({ unit: 'day', ends: { count: 0 } }), '2026-01-01')).toBe('invalidRepeat')
    expect(
      validateEventRepeat(
        rule({ unit: 'month', monthRule: { nth: 5 as never, weekday: 1 } }),
        '2026-01-01',
      ),
    ).toBe('invalidRepeat')
    expect(validateEventRepeat(rule({ unit: 'month', monthRule: { day: 31 } }), '2026-01-01')).toBeNull()
  })

  test('normalize drops what the unit does not use', () => {
    expect(
      normalizeEventRepeat(
        { unit: 'day', every: 2, weekdays: [3], monthRule: { last: true }, ends: never },
        '2026-01-01',
      ),
    ).toEqual({ unit: 'day', every: 2, ends: never })
    expect(
      normalizeEventRepeat(rule({ unit: 'week', weekdays: [5, 1, 5] }), '2026-01-01')?.weekdays,
    ).toEqual([1, 5])
  })

  test('presets', () => {
    // 2026-11-04 is a Wednesday.
    expect(presetRepeat('week', '2026-11-04')).toEqual(rule({ unit: 'week', weekdays: [3] }))
    expect(repeatPreset(presetRepeat('week', '2026-11-04'), '2026-11-04')).toBe('week')
    expect(repeatPreset(rule({ unit: 'week', weekdays: [1, 3] }), '2026-11-04')).toBe('custom')
    expect(repeatPreset(rule({ unit: 'day', every: 2 }), '2026-11-04')).toBe('custom')
    expect(repeatPreset(null, '2026-11-04')).toBe('never')
  })

  test('isOccurrence', () => {
    expect(isOccurrence(rule({ unit: 'week', weekdays: [2] }), '2026-11-03', '2026-11-10')).toBe(true)
    expect(isOccurrence(rule({ unit: 'week', weekdays: [2] }), '2026-11-03', '2026-11-11')).toBe(false)
  })

  test('split shares a count out, and ends the old series the day before', () => {
    const repeat = rule({ unit: 'day', ends: { count: 10 } })
    const { before, after } = splitRepeat(repeat, '2026-01-01', '2026-01-04')
    expect(before.ends).toEqual({ until: '2026-01-03' })
    expect(after.ends).toEqual({ count: 7 })
    const changed = rule({ unit: 'week', weekdays: [1] })
    expect(splitRepeat(repeat, '2026-01-01', '2026-01-04', changed).after).toBe(changed)
  })
})

const base = {
  id: 'e1',
  calendarId: 'c1',
  title: 'Swim',
  date: '2026-11-03',
  allDay: false,
  startMinutes: 1020,
  endMinutes: 1080,
}

describe('expandCalendarEvent', () => {
  const weekly: CalendarEventInput = {
    ...base,
    repeat: rule({ unit: 'week', weekdays: [2] }),
  }

  test('a single event is itself, in the window only', () => {
    expect(expandCalendarEvent(base, [], '2026-11-01', '2026-12-01')).toEqual([
      { ...base, eventId: 'e1' },
    ])
    expect(expandCalendarEvent(base, [], '2026-12-01', '2027-01-01')).toEqual([])
  })

  test('occurrences carry their own id and the date they fell on', () => {
    const list = expandCalendarEvent(weekly, [], '2026-11-01', '2026-11-18')
    expect(list.map((o) => [o.id, o.date, o.occurrenceDate])).toEqual([
      ['e1:2026-11-03', '2026-11-03', '2026-11-03'],
      ['e1:2026-11-10', '2026-11-10', '2026-11-10'],
      ['e1:2026-11-17', '2026-11-17', '2026-11-17'],
    ])
    expect(list.every((o) => o.eventId === 'e1')).toBe(true)
  })

  test('a cancelled occurrence leaves the rest of the series', () => {
    const list = expandCalendarEvent(
      weekly,
      [{ occurrenceDate: '2026-11-10', cancelled: true }],
      '2026-11-01',
      '2026-11-18',
    )
    expect(list.map((o) => o.date)).toEqual(['2026-11-03', '2026-11-17'])
  })

  test('an edited occurrence takes its own fields, and can move', () => {
    const list = expandCalendarEvent(
      weekly,
      [
        {
          occurrenceDate: '2026-11-10',
          override: { title: 'Swim gala', date: '2026-11-12', allDay: true },
        },
      ],
      '2026-11-01',
      '2026-11-18',
    )
    expect(list[1]).toMatchObject({
      id: 'e1:2026-11-10',
      occurrenceDate: '2026-11-10',
      date: '2026-11-12',
      title: 'Swim gala',
      allDay: true,
      startMinutes: undefined,
    })
  })

  test('an occurrence moved into the window from outside it shows', () => {
    const list = expandCalendarEvent(
      weekly,
      [{ occurrenceDate: '2026-12-29', override: { date: '2026-11-20' } }],
      '2026-11-18',
      '2026-11-23',
    )
    expect(list.map((o) => o.id)).toEqual(['e1:2026-12-29'])
  })

  test('a repeating multi-day event runs into the window from before it', () => {
    const weekend = {
      ...base,
      allDay: true,
      date: '2026-11-06',
      endDate: '2026-11-08',
      repeat: rule({ unit: 'week', weekdays: [5] }),
    }
    const list = expandCalendarEvent(weekend, [], '2026-11-08', '2026-11-09')
    expect(list.map((o) => [o.date, o.endDate])).toEqual([['2026-11-06', '2026-11-08']])
  })
})

describe('multi-day and overnight (APP-331)', () => {
  const holiday = normalizeCalendarEvent({
    ...base,
    id: 'h',
    title: 'Holiday',
    allDay: true,
    startMinutes: undefined,
    endMinutes: undefined,
    date: '2026-12-21',
    endDate: '2026-12-25',
  })
  const shift = normalizeCalendarEvent({
    ...base,
    id: 's',
    title: 'Night shift',
    date: '2026-11-05',
    endDate: '2026-11-06',
    startMinutes: 1320,
    endMinutes: 360,
  })

  test('a 5-day holiday is on every day, day N of 5', () => {
    expect(eventDays(holiday, '2026-12-01', '2027-01-01')).toHaveLength(5)
    expect(spanPosition(holiday, '2026-12-22')).toEqual({ day: 2, of: 5 })
    expect(spanPosition(shift, '2026-11-06')).toEqual({ day: 2, of: 2 })
    expect(spanPosition({ ...base }, base.date)).toBeNull()
  })

  test('a night shift shows on both days with that day’s times', () => {
    expect(eventDays(shift, '2026-11-01', '2026-12-01')).toEqual(['2026-11-05', '2026-11-06'])
    expect(timesOnDate(shift, '2026-11-05')).toEqual({ startMinutes: 1320, endMinutes: 1440 })
    expect(timesOnDate(shift, '2026-11-06')).toEqual({ startMinutes: 0, endMinutes: 360 })
  })

  test('ending at midnight stops the day before', () => {
    expect(eventLastDay({ ...shift, endMinutes: 0 })).toBe('2026-11-05')
  })

  test('agenda lists it on each day, and marks count it on each day', () => {
    const rows = agendaRows([holiday], '2026-12-20', '2026-12-27', '2026-12-20')
    expect(
      rows.filter((r) => r.kind === 'day' && r.events.length > 0).map((r) => (r.kind === 'day' ? r.date : '')),
    ).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'])
    expect(marksForDate('2026-12-23', [holiday], [])).toHaveLength(1)
  })

  test('the editor rules: end after start, overnight allowed', () => {
    const fields = {
      calendarId: 'c1',
      title: 'Shift',
      date: '2026-11-05',
      allDay: false,
      startMinutes: 1320,
      endMinutes: 360,
      assigneeIds: [],
    }
    expect(validateCalendarFields(fields).time).toBe('endBeforeStart')
    expect(validateCalendarFields({ ...fields, endDate: '2026-11-06' })).toEqual({})
    expect(validateCalendarFields({ ...fields, endDate: '2026-11-04' }).endDate).toBe('endBeforeStart')
    expect(
      validateCalendarFields({ ...fields, allDay: true, endDate: '2028-01-01' }).endDate,
    ).toBe('spanTooLong')
    expect(
      validateCalendarFields({ ...fields, endDate: '2026-11-06', repeat: rule({ unit: 'day', every: 0 }) })
        .repeat,
    ).toBe('invalidRepeat')
  })
})

describe('weekBars (APP-331)', () => {
  const week = [
    '2026-11-02',
    '2026-11-03',
    '2026-11-04',
    '2026-11-05',
    '2026-11-06',
    '2026-11-07',
    '2026-11-08',
  ]
  const event = (input: Partial<CalendarEventInput>) =>
    normalizeCalendarEvent({
      id: input.title ?? 'e',
      calendarId: 'c',
      title: 'e',
      date: '2026-11-02',
      allDay: true,
      ...input,
    })

  test('a span is one bar, cut off where it runs into the next week', () => {
    const [bar] = weekBars(week, [
      event({ title: 'Texel', date: '2026-11-06', endDate: '2026-11-10' }),
    ])
    expect(bar).toMatchObject({
      start: 4,
      length: 3,
      continuesBefore: false,
      continuesAfter: true,
    })
  })

  test('one coming in from last week starts cut off', () => {
    const [bar] = weekBars(week, [
      event({ title: 'Holiday', date: '2026-10-29', endDate: '2026-11-03' }),
    ])
    expect(bar).toMatchObject({ start: 0, length: 2, continuesBefore: true })
  })

  test('a night shift spans its two days; one-day events get no bar', () => {
    const bars = weekBars(week, [
      event({
        title: 'Night',
        date: '2026-11-05',
        endDate: '2026-11-06',
        allDay: false,
        startMinutes: 1320,
        endMinutes: 360,
      }),
      event({ title: 'Dentist', date: '2026-11-04' }),
    ])
    expect(bars.map((b) => [b.event.title, b.start, b.length])).toEqual([
      ['Night', 3, 2],
    ])
  })

  test('the earliest start takes the lane; cells outside the month are skipped', () => {
    const bars = weekBars(
      [null, null, ...week.slice(2)],
      [
        event({ title: 'Late', date: '2026-11-06', endDate: '2026-11-07' }),
        event({ title: 'Early', date: '2026-11-01', endDate: '2026-11-05' }),
      ],
    )
    expect(bars.map((b) => [b.event.title, b.start, b.continuesBefore])).toEqual([
      ['Early', 2, true],
    ])
  })
})
