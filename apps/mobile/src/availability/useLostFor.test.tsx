// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { OFFLINE_BANNER_DELAY_MS, useLostFor } from './useLostFor'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function Probe({ connected, seen }: { connected: boolean; seen: boolean[] }) {
  seen.push(useLostFor(connected))
  return null
}

test('a blip shorter than the delay never reads as lost (APP-2128)', async () => {
  const seen: boolean[] = []
  const view = mount(<Probe connected seen={seen} />)
  view.rerender(<Probe connected={false} seen={seen} />)
  await act(() => vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS - 100))
  view.rerender(<Probe connected seen={seen} />)
  await act(() => vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS))
  expect(seen).not.toContain(true)
})

test('lost once the delay passed, and not the moment it is back', async () => {
  const seen: boolean[] = []
  const view = mount(<Probe connected={false} seen={seen} />)
  await act(() => vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS))
  expect(seen.at(-1)).toBe(true)
  view.rerender(<Probe connected seen={seen} />)
  expect(seen.at(-1)).toBe(false)
})
