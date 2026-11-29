import { describe, expect, test } from 'vitest'
import {
  clockToMinutes,
  defaultStart,
  emptyEvent,
  isChanged,
  moveDate,
  moveStart,
  savedFields,
  withPreset,
} from './eventForm'

const timed = (startMinutes: number | null, endMinutes: number | null) => ({
  ...emptyEvent('2026-11-24', 'c1'),
  allDay: false,
  startMinutes,
  endMinutes,
})

test('a new event is all day and unchanged', () => {
  const event = emptyEvent('2026-11-24', 'c1')
  expect(event.allDay).toBe(true)
  expect(isChanged(event, emptyEvent('2026-11-24', 'c1'))).toBe(false)
  expect(isChanged({ ...event, title: 'x' }, event)).toBe(true)
})

test('the default start is the next hour today, nine on another day', () => {
  expect(defaultStart('2026-11-24', '2026-11-24', 13)).toBe(14 * 60)
  expect(defaultStart('2026-11-24', '2026-11-24', 23)).toBe(23 * 60)
  expect(defaultStart('2026-11-25', '2026-11-24', 13)).toBe(9 * 60)
})

test('a new start keeps the length, within the day', () => {
  expect(moveStart(timed(600, 690), 720)).toEqual({
    startMinutes: 720,
    endMinutes: 810,
  })
  expect(moveStart(timed(600, 690), 1410).endMinutes).toBe(1439)
  expect(moveStart(timed(null, null), 600).endMinutes).toBe(660)
  expect(moveStart(timed(600, 690), null)).toEqual({
    startMinutes: null,
    endMinutes: 690,
  })
})

describe('savedFields', () => {
  test('trims, and clears the times of an all-day event', () => {
    expect(
      savedFields({
        ...timed(600, 660),
        allDay: true,
        title: ' Doctor ',
        location: '  ',
        notes: ' bring ',
      }),
    ).toMatchObject({
      title: 'Doctor',
      startMinutes: null,
      endMinutes: null,
      location: null,
      notes: 'bring',
    })
  })
})

test('reads a time field', () => {
  expect(clockToMinutes('08:30')).toBe(510)
  expect(clockToMinutes('')).toBeNull()
})

describe('Starts, Ends and Repeat (APP-330, 331)', () => {
  test('a new first day keeps the length and a preset follows it', () => {
    const values = {
      ...emptyEvent('2026-11-24', 'c1'),
      endDate: '2026-11-26',
      repeat: withPreset('week', null, '2026-11-24'),
    }
    expect(moveDate(values, '2026-11-26')).toEqual({
      date: '2026-11-26',
      endDate: '2026-11-28',
      repeat: { unit: 'week', every: 1, weekdays: [4], ends: { never: true } },
    })
  })

  test('a custom rule stays the Member’s own', () => {
    const custom = {
      unit: 'week' as const,
      every: 2,
      weekdays: [1, 3],
      ends: { never: true as const },
    }
    expect(
      moveDate({ ...emptyEvent('2026-11-24', 'c1'), repeat: custom }, '2026-12-01')
        .repeat,
    ).toBe(custom)
    expect(withPreset('custom', custom, '2026-11-24')).toBe(custom)
    expect(withPreset('never', custom, '2026-11-24')).toBeNull()
  })

  test('one day is saved without an end date', () => {
    const one = emptyEvent('2026-11-24', 'c1')
    expect(savedFields(one).endDate).toBeNull()
    expect(savedFields({ ...one, endDate: '2026-11-25' }).endDate).toBe(
      '2026-11-25',
    )
  })
})
