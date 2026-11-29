/**
 * Fetching a subscribed calendar's feed (APP-332).
 *
 * The link is somebody else's server, chosen by a Member, so the fetch is
 * fenced: https only (a `webcal://` link is the same address over https), no
 * private, local or link-local address on the link or on any redirect
 * (`isUrlSafeToFetch`), at most `MAX_FEED_BYTES`, and `FEED_TIMEOUT_MS` for the
 * whole of it. A failure is one of `CalendarFeedError`, never the server's own
 * words, so nothing from the feed or its link reaches a log or a client.
 */
import type { CalendarFeedError } from '@gather/core/calendar'
import { isUrlSafeToFetch } from './safeFetch'

/** The most a feed may be; a school or club feed is a few hundred kB. */
export const MAX_FEED_BYTES = 5 * 1024 * 1024
export const FEED_TIMEOUT_MS = 15_000
const MAX_REDIRECTS = 5
/** Longer than any feed link we have seen, short enough to keep rows small. */
export const MAX_FEED_URL_LENGTH = 2048

const USER_AGENT =
  'Mozilla/5.0 (compatible; GatherCalendar/1.0; +https://github.com/AppElent/gather)'

/**
 * The https link to fetch for what a Member pasted, or null when it is not
 * one Gather fetches: not https or webcal, credentials in it, or a private or
 * local address.
 */
export function feedUrl(input: string): string | null {
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > MAX_FEED_URL_LENGTH) return null
  const https = /^webcals?:\/\//i.test(trimmed)
    ? trimmed.replace(/^webcals?:\/\//i, 'https://')
    : trimmed
  let parsed: URL
  try {
    parsed = new URL(https)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  if (!isFetchable(parsed.toString())) return null
  parsed.hash = ''
  return parsed.toString()
}

/** https, and an address on the public internet. */
function isFetchable(url: string): boolean {
  if (!isUrlSafeToFetch(url)) return false
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:') return false
  const host = parsed.hostname.toLowerCase()
  // A trailing dot names the same host (`localhost.`) and would slip past the
  // name checks; no feed needs one.
  if (host.endsWith('.')) return false
  // Names that only mean something inside a network.
  if (!host.includes('.') && !host.includes(':')) return false
  if (/\.(local|internal|lan|home|arpa)$/.test(host)) return false
  return true
}

/**
 * What a Member sees of a link: its host and the end of its path, as
 * `calendar.google.com/…/basic.ics`. The query (where a token often is) and
 * the middle of the path (where Google's is) are never shown.
 */
export function feedHint(url: string): string {
  try {
    const parsed = new URL(url)
    const segments = parsed.pathname.split('/').filter(Boolean)
    const last = segments[segments.length - 1] ?? ''
    // A long last segment with no file extension is likely the token itself
    // (iCloud's `/published/2/<token>`): only the host is shown then.
    const tail =
      last.length <= 16
        ? last
        : /\.[a-z0-9]{2,5}$/i.test(last)
          ? `….${last.split('.').pop()}`
          : ''
    return tail ? `${parsed.hostname}/…/${tail}` : parsed.hostname
  } catch {
    return ''
  }
}

export type FeedResult =
  | { ok: true; text: string; etag?: string; lastModified?: string }
  | { ok: true; notModified: true }
  | { ok: false; error: CalendarFeedError }

/**
 * Fetch a feed, following redirects only to links that pass the same fence.
 * With `etag` or `lastModified`, an unchanged feed answers `notModified`.
 */
export async function fetchFeed(
  url: string,
  conditional: { etag?: string; lastModified?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<FeedResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS)
  try {
    let current = url
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isFetchable(current)) return { ok: false, error: 'unreachable' }
      const response = await fetchImpl(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1',
          ...(conditional.etag ? { 'If-None-Match': conditional.etag } : {}),
          ...(conditional.lastModified
            ? { 'If-Modified-Since': conditional.lastModified }
            : {}),
        },
      })
      if (response.status === 304) return { ok: true, notModified: true }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) return { ok: false, error: 'unreachable' }
        current = new URL(location, current).toString()
        continue
      }
      if (!response.ok) return { ok: false, error: 'unreachable' }
      const declared = Number(response.headers.get('content-length'))
      if (Number.isFinite(declared) && declared > MAX_FEED_BYTES)
        return { ok: false, error: 'too-large' }
      const text = await readCapped(response, MAX_FEED_BYTES)
      if (text === null) return { ok: false, error: 'too-large' }
      return {
        ok: true,
        text,
        etag: response.headers.get('etag') ?? undefined,
        lastModified: response.headers.get('last-modified') ?? undefined,
      }
    }
    return { ok: false, error: 'unreachable' }
  } catch {
    return { ok: false, error: 'unreachable' }
  } finally {
    clearTimeout(timer)
  }
}

/** The body as text, or null once it passes `max` bytes. */
async function readCapped(response: Response, max: number): Promise<string | null> {
  if (!response.body) {
    const text = await response.text()
    return new TextEncoder().encode(text).length > max ? null : text
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}
