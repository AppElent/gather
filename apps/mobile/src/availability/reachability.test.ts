import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../convex/url', () => ({ CONVEX_URL: 'https://example.convex.cloud' }))

import { backendUnreachable } from './reachability'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('a request that fails without an answer is known to be offline', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Network request failed'))))
  expect(await backendUnreachable(4000)).toBe(true)
})

test('any answer, an error status too, is not offline', async () => {
  const fetch = vi.fn(async () => new Response('', { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  expect(await backendUnreachable(4000)).toBe(false)
  expect(fetch).toHaveBeenCalledWith(
    'https://example.convex.cloud/version',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
})

test('no answer before the timeout is not known to be offline', async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new Error('aborted')))
          }),
      ),
    )
    const answer = backendUnreachable(4000)
    await vi.advanceTimersByTimeAsync(4000)
    expect(await answer).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
