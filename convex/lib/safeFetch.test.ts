import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Id } from '../_generated/dataModel'
import { isUrlSafeToFetch, safeFetch, storeRemoteImage } from './safeFetch'

describe('isUrlSafeToFetch', () => {
  test('allows a normal public https URL', () => {
    expect(isUrlSafeToFetch('https://example.com/recipe')).toBe(true)
  })

  test('blocks IPv4 loopback', () => {
    expect(isUrlSafeToFetch('http://127.0.0.1/x')).toBe(false)
  })

  test('blocks cloud metadata / link-local IPv4', () => {
    expect(isUrlSafeToFetch('http://169.254.169.254/latest/meta-data')).toBe(
      false,
    )
  })

  test('blocks RFC1918 private IPv4', () => {
    expect(isUrlSafeToFetch('http://192.168.1.1/')).toBe(false)
  })

  test('blocks non-http(s) schemes', () => {
    expect(isUrlSafeToFetch('ftp://example.com')).toBe(false)
  })

  test('blocks localhost', () => {
    expect(isUrlSafeToFetch('http://localhost:3000')).toBe(false)
  })

  test('blocks 10.0.0.0/8', () => {
    expect(isUrlSafeToFetch('http://10.1.2.3/')).toBe(false)
  })

  test('blocks 172.16.0.0/12', () => {
    expect(isUrlSafeToFetch('http://172.20.0.1/')).toBe(false)
  })

  test('blocks IPv6 loopback', () => {
    expect(isUrlSafeToFetch('http://[::1]/')).toBe(false)
  })

  test('blocks an unparseable URL', () => {
    expect(isUrlSafeToFetch('not a url')).toBe(false)
  })

  // The `fc`/`fd` private-range check applies only to IPv6 literals, never to
  // a hostname that merely starts with those letters.
  test('allows real hostnames that happen to start with fc/fd', () => {
    expect(isUrlSafeToFetch('https://fcbarcelona.com/news')).toBe(true)
    expect(isUrlSafeToFetch('https://fdic.gov/')).toBe(true)
  })

  // Node's URL parser normalizes IPv4-mapped IPv6 addresses (e.g.
  // ::ffff:127.0.0.1) to a hex form (::ffff:7f00:1), which a check written
  // for the dotted form would let through.
  test('blocks IPv4-mapped IPv6 loopback', () => {
    expect(isUrlSafeToFetch('http://[::ffff:127.0.0.1]/')).toBe(false)
  })

  // Carrier-grade NAT, benchmarking, IETF protocol, multicast and reserved
  // IPv4, and IPv6 multicast, unspecified, NAT64 and 6to4 (APP-332).
  test.each([
    'https://100.64.0.1/',
    'https://100.127.255.255/',
    'https://198.18.0.1/',
    'https://192.0.0.8/',
    'https://224.0.0.1/',
    'https://255.255.255.255/',
    'https://[ff02::1]/',
    'https://[::]/',
    'https://[64:ff9b::7f00:1]/',
    'https://[2002:7f00:1::]/',
  ])('blocks %s', (url) => {
    expect(isUrlSafeToFetch(url)).toBe(false)
  })

  test('allows public addresses next to the blocked ranges', () => {
    expect(isUrlSafeToFetch('https://100.128.0.1/')).toBe(true)
    expect(isUrlSafeToFetch('https://198.20.0.1/')).toBe(true)
    expect(isUrlSafeToFetch('https://223.255.255.1/')).toBe(true)
  })
})

describe('safeFetch', () => {
  test('returns the response directly when there is no redirect', async () => {
    const fetchImpl = vi.fn(async () => new Response('ok', { status: 200 }))
    const res = await safeFetch(
      'https://example.com/page',
      undefined,
      fetchImpl,
    )
    expect(res?.status).toBe(200)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test('follows a redirect to another safe target', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.example.com/img.jpg' },
        }),
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }))
    const res = await safeFetch(
      'https://example.com/page',
      undefined,
      fetchImpl,
    )
    expect(res?.status).toBe(200)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'https://cdn.example.com/img.jpg',
      expect.anything(),
    )
  })

  // The bug this guards against: the initial URL passes isUrlSafeToFetch,
  // but the site 30x's to a private/loopback target. Without re-validating
  // each hop, `fetch`'s default redirect-following would still reach it.
  test('refuses to follow a redirect into a private/loopback target', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data' },
      }),
    )
    const res = await safeFetch(
      'https://example.com/page',
      undefined,
      fetchImpl,
    )
    expect(res).toBeUndefined()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test('refuses to follow a relative redirect that resolves to localhost', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: '//localhost:1/internal' },
      }),
    )
    const res = await safeFetch(
      'https://example.com/page',
      undefined,
      fetchImpl,
    )
    expect(res).toBeUndefined()
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  test('gives up after too many redirects instead of looping forever', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://example.com/next' },
        }),
    )
    const res = await safeFetch(
      'https://example.com/page',
      undefined,
      fetchImpl,
    )
    expect(res).toBeUndefined()
    expect(fetchImpl.mock.calls.length).toBeGreaterThan(1)
    expect(fetchImpl.mock.calls.length).toBeLessThan(10)
  })

  test('returns undefined when a redirect has no Location header', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 302 }))
    const res = await safeFetch(
      'https://example.com/page',
      undefined,
      fetchImpl,
    )
    expect(res).toBeUndefined()
  })
})

describe('storeRemoteImage', () => {
  const stored = 'stored-id' as Id<'_storage'>
  const ctx = () => ({ storage: { store: vi.fn(async () => stored) } })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const respondWith = (response: Response) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response),
    )

  test('stores a picture', async () => {
    respondWith(
      new Response('jpeg', { headers: { 'content-type': 'image/jpeg' } }),
    )
    const target = ctx()

    expect(
      await storeRemoteImage(target as never, 'https://example.com/a.jpg'),
    ).toBe(stored)
    expect(target.storage.store).toHaveBeenCalledOnce()
  })

  test('refuses what is not a picture', async () => {
    respondWith(
      new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    )
    const target = ctx()

    expect(
      await storeRemoteImage(target as never, 'https://example.com/a.jpg'),
    ).toBeUndefined()
    expect(target.storage.store).not.toHaveBeenCalled()
  })

  test('refuses a picture too big to keep, whatever it declared', async () => {
    respondWith(
      new Response(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]), {
        headers: { 'content-type': 'image/jpeg', 'content-length': '10' },
      }),
    )
    const target = ctx()

    expect(
      await storeRemoteImage(target as never, 'https://example.com/a.jpg'),
    ).toBeUndefined()
    expect(target.storage.store).not.toHaveBeenCalled()
  })
})
