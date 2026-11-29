import { expect, test } from 'vitest'
import { feedHint, feedUrl } from './calendarFeeds'

test('a trailing dot does not hide a local name', () => {
  expect(feedUrl('https://localhost./x.ics')).toBeNull()
  expect(feedUrl('https://foo.localhost./x.ics')).toBeNull()
  expect(feedUrl('https://instance-data.ec2.internal./x')).toBeNull()
  expect(feedUrl('webcal://calendar.example.com/x.ics')).toBe(
    'https://calendar.example.com/x.ics',
  )
})

test('the hint never shows a token that ends the path', () => {
  expect(
    feedHint('https://calendar.google.com/calendar/ical/a%40b/private-0123456789abcdef/basic.ics'),
  ).toBe('calendar.google.com/…/basic.ics')
  expect(
    feedHint('https://p01-caldav.icloud.com/published/2/MTIzNDU2Nzg5MDEyMzQ1Njc4OTAxMjM0'),
  ).toBe('p01-caldav.icloud.com')
  expect(feedHint('https://example.com/feeds/school-holidays-2026-2027.ics')).toBe(
    'example.com/…/…2027.ics',
  )
})
