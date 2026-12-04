/**
 * How the phone talks to AH (Naar AH, APP-1092): straight from the device, so
 * the Member's AH login never passes Gather's servers. Nothing here logs: a
 * request carries the token in its headers and the code or refresh token in
 * its body.
 */
import { AH_HOSTS, type AhHosts, type AhTransport } from '@gather/core/grocery-ah'

/** Long enough for a slow store connection, short enough to offer the copy. */
const TIMEOUT_MS = 20_000

/**
 * The real AH, or in development only a mock that stands in for both its
 * login page and its API (`EXPO_PUBLIC_AH_MOCK_URL`), so a simulator can walk
 * the whole flow without an AH account.
 */
export function ahHosts(): AhHosts {
  const mock = __DEV__ ? process.env.EXPO_PUBLIC_AH_MOCK_URL : undefined
  return mock ? { api: mock, login: mock } : AH_HOSTS
}

export const fetchAh: AhTransport = async (request) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
    })
    const raw = await response.text().catch(() => '')
    let body: unknown = null
    try {
      body = raw ? JSON.parse(raw) : null
    } catch {
      // The WAF's HTML page, or an empty 204: no body to read.
    }
    return { status: response.status, body }
  } catch {
    return { status: 'offline' }
  } finally {
    clearTimeout(timer)
  }
}
