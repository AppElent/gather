import { describe, expect, test } from 'vitest'
import {
  effectiveReminder,
  eventReminderTitle,
  isEventReminderSetting,
  reminderChoiceLabel,
  reminderChoices,
  reminderMoment,
} from './eventReminders'
import { en, nl } from './messages'

const words = en.notifications.eventReminders

describe('effectiveReminder', () => {
  test('a timed event takes the default, 15 minutes where none is set', () => {
    expect(effectiveReminder({ allDay: false }, undefined, undefined)).toBe(15)
    expect(effectiveReminder({ allDay: false }, undefined, 30)).toBe(30)
    expect(effectiveReminder({ allDay: false }, undefined, 'off')).toBeNull()
  })
  test('an all-day event has none unless set on it', () => {
    expect(effectiveReminder({ allDay: true }, undefined, 30)).toBeNull()
    expect(effectiveReminder({ allDay: true }, 0, 30)).toBe(0)
  })
  test('the event’s own choice wins, off included', () => {
    expect(effectiveReminder({ allDay: false }, 5, 30)).toBe(5)
    expect(effectiveReminder({ allDay: false }, 'off', 30)).toBeNull()
  })
})

describe('reminderMoment', () => {
  test('counts back from the start in the Group’s zone', () => {
    expect(
      reminderMoment(
        { date: '2026-11-21', allDay: false, startMinutes: 570 },
        15,
        'Europe/Amsterdam',
      ),
    ).toBe(Date.parse('2026-11-21T08:15:00Z'))
  })
  test('an all-day event counts back from 08:00', () => {
    expect(
      reminderMoment({ date: '2026-11-21', allDay: true }, 1440, 'UTC'),
    ).toBe(Date.parse('2026-11-20T08:00:00Z'))
  })
})

test('a setting is minutes from 0 to a week, or off', () => {
  for (const ok of ['off', 0, 15, 10_080]) expect(isEventReminderSetting(ok)).toBe(true)
  for (const bad of [-1, 1.5, 10_081, 'on', null])
    expect(isEventReminderSetting(bad)).toBe(false)
})

test('the choices keep a custom one and put None first', () => {
  expect(reminderChoices(false, undefined)).toEqual([
    'off',
    0,
    5,
    15,
    30,
    60,
    1440,
  ])
  expect(reminderChoices(true, 120)).toEqual(['off', 0, 120, 1440])
})

test('labels', () => {
  const choices = words.choices
  expect(reminderChoiceLabel(15, false, choices)).toBe('15 min before')
  expect(reminderChoiceLabel(60, false, choices)).toBe('1 hour before')
  expect(reminderChoiceLabel(1440, false, choices)).toBe('1 day before')
  expect(reminderChoiceLabel(0, false, choices)).toBe('At time of event')
  expect(reminderChoiceLabel('off', false, choices)).toBe('None')
  expect(reminderChoiceLabel(0, true, choices)).toBe('At 08:00 on the day')
  expect(reminderChoiceLabel(15, false, nl.notifications.eventReminders.choices)).toBe(
    '15 min vooraf',
  )
})

test('push titles', () => {
  expect(eventReminderTitle('Swim', 15, false, words.push)).toBe(
    'Swim · in 15 min',
  )
  expect(eventReminderTitle('Swim', 60, false, words.push)).toBe(
    'Swim · in 1 h',
  )
  expect(eventReminderTitle('Swim', 0, false, words.push)).toBe('Swim · now')
  // All day: at 08:00 on the day, or whole days before it.
  expect(eventReminderTitle('Birthday', 0, true, words.push)).toBe(
    'Birthday · now',
  )
  expect(eventReminderTitle('Birthday', 1440, true, words.push)).not.toBe(
    'Birthday · now',
  )
  expect(eventReminderTitle('Birthday', 1440, true, words.push)).toBe(
    eventReminderTitle('Birthday', 1440, false, words.push),
  )
})
