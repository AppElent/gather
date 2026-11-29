import { describe, expect, test } from 'vitest'
import { en, nl } from './messages'
import {
  isNoteTooLong,
  NOTE_KEEP_DAYS,
  NOTE_MAX_CHARS,
  noteDaysLeft,
} from './notes'
import { noteRefusal, noteRefusalSentence } from './refusals'

test('title and body count together', () => {
  const body = 'a'.repeat(NOTE_MAX_CHARS - 1)
  expect(isNoteTooLong({ title: 'a', body })).toBe(false)
  expect(isNoteTooLong({ title: 'ab', body })).toBe(true)
})

describe('the refusal', () => {
  test.each([
    ['en', en],
    ['nl', nl],
  ] as const)('reads in %s, and names the limit', (locale, messages) => {
    expect(
      noteRefusalSentence(
        { data: noteRefusal('too-long') },
        messages.notes.refusals,
      ),
    ).toContain(NOTE_MAX_CHARS.toLocaleString(locale))
  })

  test('is nothing for another error', () => {
    expect(noteRefusalSentence(new Error('x'), en.notes.refusals)).toBe(null)
  })
})

describe('days left in Recently deleted (APP-346)', () => {
  const day = 24 * 60 * 60 * 1000
  const deletedAt = Date.UTC(2026, 10, 1, 12)

  test('a note deleted now has the whole 30 days', () => {
    expect(noteDaysLeft(deletedAt, deletedAt)).toBe(NOTE_KEEP_DAYS)
    expect(noteDaysLeft(deletedAt, deletedAt + 1)).toBe(30)
  })

  test('counts down a day at a time', () => {
    expect(noteDaysLeft(deletedAt, deletedAt + 18 * day)).toBe(12)
    expect(noteDaysLeft(deletedAt, deletedAt + 28 * day)).toBe(2)
  })

  test('never says 0 while the purge has not run', () => {
    expect(noteDaysLeft(deletedAt, deletedAt + 30 * day)).toBe(1)
    expect(noteDaysLeft(deletedAt, deletedAt + 31 * day)).toBe(1)
  })
})
