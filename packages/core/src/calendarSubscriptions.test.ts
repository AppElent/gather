import { expect, test } from 'vitest'
import {
  previewLine,
  subscribeErrorText,
  subscriptionStatusLine,
  syncedAt,
} from './calendarSubscriptions'
import { en as core } from './messages'

const words = core.calendar.subscriptions
const when = {
  locale: 'en-GB',
  timeZone: 'Europe/Amsterdam',
  now: Date.UTC(2026, 11, 3, 15, 0),
}

test('a refresh today shows its time, an older one its day too', () => {
  expect(syncedAt(Date.UTC(2026, 11, 3, 13, 2), when)).toBe('14:02')
  expect(syncedAt(Date.UTC(2026, 11, 2, 8, 0), when)).toBe('2 Dec, 09:00')
})

test('a failed refresh says when the last good one was, as a failure', () => {
  expect(
    subscriptionStatusLine(
      words,
      {
        eventCount: 3,
        feedHint: 'x',
        lastSyncedAt: Date.UTC(2026, 11, 3, 8, 0),
        lastError: 'unreachable',
      },
      when,
    ),
  ).toEqual({ text: 'Couldn’t update · last 09:00', failed: true })
  expect(
    subscriptionStatusLine(
      words,
      { eventCount: 3, feedHint: 'x', lastSyncedAt: Date.UTC(2026, 11, 3, 13, 2) },
      when,
    ),
  ).toEqual({ text: 'Updated 14:02', failed: false })
})

test('a checked link says how many events it holds and when', () => {
  expect(
    previewLine(
      words,
      { eventCount: 32, firstDate: '2026-12-21', lastDate: '2027-07-18' },
      'en-GB',
    ),
  ).toBe('32 events, 21 Dec 2026 to 18 Jul 2027')
  expect(
    previewLine(
      words,
      { eventCount: 4, firstDate: '2027-02-20', lastDate: '2027-07-18' },
      'en-GB',
    ),
  ).toBe('4 events, 20 Feb to 18 Jul')
  expect(previewLine(words, { eventCount: 0 }, 'en-GB')).toBe(words.foundNone)
})

test('a refused link reads as why', () => {
  expect(
    subscribeErrorText(core.calendar.errors, 'feed-invalid-url', 'fallback'),
  ).toBe(core.calendar.errors.feedInvalidUrl)
  expect(subscribeErrorText(core.calendar.errors, null, 'fallback')).toBe(
    'fallback',
  )
})
