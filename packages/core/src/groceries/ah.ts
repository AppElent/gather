/**
 * Naar AH (APP-1092): a grocery list onto "Mijn lijst" in the Albert Heijn
 * app, through AH's own, unofficial, app API and the Member's own AH login
 * (`designs/groceries/naar-ah_final.md`, the APP-1086 verdict §2).
 *
 * Pure: what the phone sends and how it reads the answers. The phone owns the
 * transport and the login (`apps/mobile/src/features/ah/`); the token never
 * leaves the phone. Protocol facts come from reading gwillem/appie-go and
 * Daafip/ha-ah; no code was taken from them (AGPL/GPL).
 *
 * This is not an AH feature. When AH changes something, the constants below
 * are where a fix starts.
 */

import { formatGroceryAmount, type GroceryUnitWords } from './amount'
import type { GroceryUnit } from './parse'

export const AH_API_BASE = 'https://api.ah.nl'
export const AH_LOGIN_BASE = 'https://login.ah.nl'
/** The AH app's own client id and redirect: the login only knows those. */
export const AH_CLIENT_ID = 'appie'
export const AH_REDIRECT_URI = 'appie://login-exit'
/** ha-ah writes 25 at a time; AH documents no limit. */
export const AH_BATCH_SIZE = 25
/** The AH app the requests present themselves as. */
const AH_APP_VERSION = '9.28'
const AH_USER_AGENT = `Appie/${AH_APP_VERSION} (iPhone17,3; iPhone; CPU OS 26_1 like Mac OS X)`

/** Where a run talks to AH: the real hosts, or a mock in development. */
export interface AhHosts {
  api: string
  login: string
}

export const AH_HOSTS: AhHosts = { api: AH_API_BASE, login: AH_LOGIN_BASE }

/** What the phone keeps of an AH login, in the Keychain only. */
export interface AhSession {
  accessToken: string
  refreshToken: string
  /** Epoch ms when the access token stops working. */
  expiresAt: number
}

/** The page the Member logs in on; it ends on `appie://login-exit?code=…`. */
export function ahAuthorizeUrl(hosts: AhHosts = AH_HOSTS): string {
  const query = new URLSearchParams({
    client_id: AH_CLIENT_ID,
    redirect_uri: AH_REDIRECT_URI,
    response_type: 'code',
  })
  return `${hosts.login}/secure/oauth/authorize?${query.toString()}`
}

/**
 * The login code from where AH's login ended, or null: the browser session's
 * result, or the address the Member pasted. Only the AH app's own redirect is
 * accepted, so another link cannot be passed off as a login.
 */
export function parseAhCallback(input: string): string | null {
  const text = input.trim()
  if (!text.toLowerCase().startsWith(AH_REDIRECT_URI)) return null
  const rest = text.slice(AH_REDIRECT_URI.length).replace(/^\//, '')
  if (!rest.startsWith('?')) return null
  const code = new URLSearchParams(rest.slice(1).split('#')[0]).get('code')
  return code && /^[\w.~-]+$/.test(code) ? code : null
}

/** One request, as the phone's transport sends it. */
export interface AhRequest {
  method: 'GET' | 'POST' | 'PATCH'
  url: string
  headers: Record<string, string>
  body?: string
}

/** The headers the AH app sends. Never logged: they carry the token. */
export function ahHeaders(
  installationId: string,
  accessToken?: string,
): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': AH_USER_AGENT,
    'x-application': 'AHWEBSHOP',
    'x-client-name': 'appie-ios',
    'x-client-version': AH_APP_VERSION,
    'x-fraud-detection-installation-id': installationId,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  }
}

export function ahCodeRequest(
  code: string,
  installationId: string,
  hosts: AhHosts = AH_HOSTS,
): AhRequest {
  return {
    method: 'POST',
    url: `${hosts.api}/mobile-auth/v1/auth/token`,
    headers: ahHeaders(installationId),
    body: JSON.stringify({ clientId: AH_CLIENT_ID, code }),
  }
}

export function ahRefreshRequest(
  refreshToken: string,
  installationId: string,
  hosts: AhHosts = AH_HOSTS,
): AhRequest {
  return {
    method: 'POST',
    url: `${hosts.api}/mobile-auth/v1/auth/token/refresh`,
    headers: ahHeaders(installationId),
    body: JSON.stringify({ clientId: AH_CLIENT_ID, refreshToken }),
  }
}

/**
 * A token answer as a session, or null when it is not one. AH rotates the
 * refresh token; when an answer leaves it out, the old one stays.
 */
export function readAhToken(
  body: unknown,
  now: number,
  previousRefreshToken?: string,
): AhSession | null {
  if (!body || typeof body !== 'object') return null
  const value = body as Record<string, unknown>
  const access = value.access_token
  const refresh = value.refresh_token ?? previousRefreshToken
  const expiresIn = value.expires_in
  if (typeof access !== 'string' || !access) return null
  if (typeof refresh !== 'string' || !refresh) return null
  const seconds =
    typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0
      ? expiresIn
      : 0
  return {
    accessToken: access,
    refreshToken: refresh,
    expiresAt: now + seconds * 1000,
  }
}

/** A day before it runs out, the token is refreshed before a push. */
export const AH_REFRESH_MARGIN_MS = 24 * 60 * 60 * 1000

export function ahNeedsRefresh(session: AhSession, now: number): boolean {
  return session.expiresAt - now < AH_REFRESH_MARGIN_MS
}

/** A Gather grocery item, as much of it as Naar AH reads. */
export interface AhListItem {
  title: string
  quantity?: number
  unit?: GroceryUnit
}

/** One line on Mijn lijst, in the write shape (free text: no `productId`). */
export interface AhShoppingItem {
  description: string
  quantity: number
  type: 'SHOPPABLE'
  originCode: 'PRD'
  strikeThrough: false
}

/** Units AH counts: two "pak" is quantity 2. A weight or volume is not. */
const COUNTED_UNITS: ReadonlySet<GroceryUnit | undefined> = new Set([
  undefined,
  'stuks',
  'pak',
  'fles',
  'pot',
  'zak',
  'tros',
  'bos',
  'blik',
] as (GroceryUnit | undefined)[])

/**
 * The item as AH takes it (the design's Push rules). A count goes in as AH's
 * quantity, rounded up to whole ones; a weight, volume or spoon goes in as one,
 * with the amount kept in the text ("500 g gehakt"), so nothing typed is lost.
 * AH merges by text: pushing the list again sets the same quantities.
 */
export function ahShoppingItem(item: AhListItem): AhShoppingItem {
  const title = item.title.trim()
  const counted = COUNTED_UNITS.has(item.unit)
  const quantity = counted ? Math.max(1, Math.ceil(item.quantity ?? 1)) : 1
  const description = counted
    ? title
    : `${formatAmountNumber(item.quantity ?? 1)} ${item.unit} ${title}`
  return {
    description,
    quantity,
    type: 'SHOPPABLE',
    originCode: 'PRD',
    strikeThrough: false,
  }
}

/** "1.5", never "1.5000000001", in the same digits in any language. */
function formatAmountNumber(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}

/** In order, `size` at a time; the last one may be shorter. */
export function ahBatches<T>(items: readonly T[], size = AH_BATCH_SIZE): T[][] {
  const batches: T[][] = []
  for (let start = 0; start < items.length; start += size)
    batches.push(items.slice(start, start + size))
  return batches
}

export function ahListPatchRequest(
  items: readonly AhShoppingItem[],
  accessToken: string,
  installationId: string,
  hosts: AhHosts = AH_HOSTS,
): AhRequest {
  return {
    method: 'PATCH',
    url: `${hosts.api}/mobile-services/shoppinglist/v2/items`,
    headers: ahHeaders(installationId, accessToken),
    body: JSON.stringify({ items }),
  }
}

/**
 * The list as text for the share sheet, when AH would not take it: one line
 * per item, amount first ("2 pak melk"), in the order given.
 */
export function ahCopyText(
  items: readonly AhListItem[],
  locale: string,
  units: GroceryUnitWords,
): string {
  return items
    .map((item) => {
      const amount = formatGroceryAmount(item.quantity, item.unit, locale, units)
      return amount ? `${amount} ${item.title.trim()}` : item.title.trim()
    })
    .join('\n')
}

// ---------- The push ----------

/** What the transport answered: a status, or no answer at all. */
export type AhResponse = { status: number; body: unknown } | { status: 'offline' }

export type AhTransport = (request: AhRequest) => Promise<AhResponse>

export type AhPushResult =
  | { kind: 'done'; sent: number }
  /** AH refused the login, after one refresh: log in again. */
  | { kind: 'login'; sent: number; rest: AhListItem[] }
  /** Anything else: the WAF, a 5xx, no connection. */
  | { kind: 'failed'; sent: number; rest: AhListItem[] }

export interface AhPushOptions {
  items: readonly AhListItem[]
  session: AhSession
  installationId: string
  transport: AhTransport
  now: () => number
  /** Called with every new session, so a rotated refresh token is kept. */
  onSession: (session: AhSession) => Promise<void> | void
  /** Items on Mijn lijst so far, after each batch. */
  onProgress?: (sent: number) => void
  hosts?: AhHosts
}

const isAuthFailure = (response: AhResponse) =>
  response.status === 401 || response.status === 403

const isOk = (response: AhResponse) =>
  typeof response.status === 'number' &&
  response.status >= 200 &&
  response.status < 300

/**
 * Every item onto Mijn lijst, `AH_BATCH_SIZE` at a time, stopping at the first
 * batch AH does not take. The token is refreshed before the push when it is
 * close to running out, and once on the first 401 or 403 of the push; a
 * refusal after that asks for a new login. The session is never deleted here.
 */
export async function pushToAh(options: AhPushOptions): Promise<AhPushResult> {
  const { items, installationId, transport, now, onSession, onProgress } =
    options
  const hosts = options.hosts ?? AH_HOSTS
  let session = options.session
  // The early refresh and the one after a refused batch are separate: an
  // early rotation does not use up the retry a 401 gets.
  let retried = false

  const refresh = async (): Promise<'ok' | 'login' | 'failed'> => {
    const response = await transport(
      ahRefreshRequest(session.refreshToken, installationId, hosts),
    )
    if (response.status === 'offline') return 'failed'
    if (response.status === 400 || isAuthFailure(response)) return 'login'
    if (!isOk(response)) return 'failed'
    const next = readAhToken(response.body, now(), session.refreshToken)
    if (!next) return 'failed'
    session = next
    await onSession(next)
    return 'ok'
  }

  if (ahNeedsRefresh(session, now())) {
    const answer = await refresh()
    // A token that has run out cannot push; one that is only close still can.
    if (answer !== 'ok' && session.expiresAt <= now()) {
      return { kind: answer, sent: 0, rest: [...items] }
    }
  }

  const batches = ahBatches(items)
  let sent = 0
  for (const batch of batches) {
    const body = batch.map(ahShoppingItem)
    let response = await transport(
      ahListPatchRequest(body, session.accessToken, installationId, hosts),
    )
    if (isAuthFailure(response) && !retried) {
      retried = true
      const answer = await refresh()
      if (answer !== 'ok')
        return { kind: answer, sent, rest: items.slice(sent) }
      response = await transport(
        ahListPatchRequest(body, session.accessToken, installationId, hosts),
      )
    }
    if (isAuthFailure(response))
      return { kind: 'login', sent, rest: items.slice(sent) }
    if (!isOk(response))
      return { kind: 'failed', sent, rest: items.slice(sent) }
    sent += batch.length
    onProgress?.(sent)
  }
  return { kind: 'done', sent }
}

/**
 * Where a login stopped, for the Member's message and for Sentry. Only this
 * stage and an HTTP status ever leave the phone: never the code, the token,
 * an address or a header.
 */
export type AhLoginStage =
  /** The browser closed without an answer: cancelled, or the AH app took it. */
  | 'dismissed'
  /** The browser came back, without a code Gather accepts. */
  | 'no-code'
  /** AH answered the code with something other than 2xx. */
  | 'refused'
  /** AH answered 2xx, but not with a token. */
  | 'unreadable'
  /** No answer from AH at all. */
  | 'offline'
  /** Something on the phone threw. */
  | 'threw'

export type AhCodeResult =
  | { kind: 'ok'; session: AhSession }
  | { kind: 'refused' | 'unreadable'; status: number }
  | { kind: 'offline' }

/** Exchanges the login code for a session, or says how AH answered. */
export async function exchangeAhCode(
  code: string,
  installationId: string,
  transport: AhTransport,
  now: number,
  hosts: AhHosts = AH_HOSTS,
): Promise<AhCodeResult> {
  const response = await transport(ahCodeRequest(code, installationId, hosts))
  if (response.status === 'offline') return { kind: 'offline' }
  if (!isOk(response)) return { kind: 'refused', status: response.status }
  const session = readAhToken(response.body, now)
  return session
    ? { kind: 'ok', session }
    : { kind: 'unreadable', status: response.status }
}
