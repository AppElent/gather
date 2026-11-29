import { expect, test } from 'vitest'

import { seenLine } from './seen-line'

const words = {
  paired: 'Paired · seen at {time}',
  pairedOn: 'Paired · seen on {date}',
  pairedNotSeen: 'Paired · not seen yet',
}

const now = new Date(2026, 10, 29, 18, 0).getTime()

test('says the time today, the day before today, and nothing before the first call', () => {
  expect(seenLine(words, { lastSeenAt: new Date(2026, 10, 29, 17, 42).getTime() }, { now, locale: 'en-GB' })).toBe(
    'Paired · seen at 17:42',
  )
  expect(seenLine(words, { lastSeenAt: new Date(2026, 10, 27, 9, 0).getTime() }, { now, locale: 'en-GB' })).toBe(
    'Paired · seen on 27 Nov',
  )
  expect(seenLine(words, { lastSeenAt: null }, { now, locale: 'en-GB' })).toBe('Paired · not seen yet')
  expect(seenLine(words, null, { now, locale: 'en-GB' })).toBe('Paired · not seen yet')
})
