/**
 * The share sheet's hold (APP-456): it ends when iOS answers, and also on the
 * app's next touch, since a share whose follow-up dialog is cancelled never
 * answers.
 */
import { Share } from 'react-native'
import { beforeEach, expect, it, vi } from 'vitest'

import { shareSheet, whilePresented } from './presented'
import {
  DISMISS_SETTLE_MS,
  releaseTouchHolds,
  resetShakeToReportForTests,
  startShakeToReport,
} from './shake-to-report'

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Share: { share: vi.fn() },
}))

const sentry = {
  enableFeedbackOnShake: vi.fn(),
  disableFeedbackOnShake: vi.fn(),
}

function listening() {
  vi.advanceTimersByTime(DISMISS_SETTLE_MS)
  const on = sentry.enableFeedbackOnShake.mock.invocationCallOrder.at(-1) ?? 0
  const off = sentry.disableFeedbackOnShake.mock.invocationCallOrder.at(-1) ?? 0
  return on > off
}

beforeEach(() => {
  vi.useFakeTimers()
  resetShakeToReportForTests()
  sentry.enableFeedbackOnShake.mockClear()
  sentry.disableFeedbackOnShake.mockClear()
  startShakeToReport(sentry)
})

it('holds while the share sheet is open and resumes when it answers', async () => {
  let answer: (value: { action: string; activityType: string | undefined }) => void = () => {}
  vi.mocked(Share.share).mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const shared = shareSheet({ message: 'hi' })
  expect(listening()).toBe(false)
  answer({ action: 'dismissedAction', activityType: undefined })
  await shared
  expect(listening()).toBe(true)
})

it('resumes on the next touch when the share never answers', () => {
  vi.mocked(Share.share).mockReturnValue(new Promise(() => {}))
  void shareSheet({ message: 'hi' })
  expect(listening()).toBe(false)
  releaseTouchHolds()
  expect(listening()).toBe(true)
})

it('whilePresented releases when its presentation fails', async () => {
  await expect(
    whilePresented(() => Promise.reject(new Error('no'))),
  ).rejects.toThrow('no')
  expect(listening()).toBe(true)
})
