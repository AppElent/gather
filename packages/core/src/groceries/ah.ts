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
import { groceryKeyWords } from './normalise'
import { type GroceryUnit, parseGroceryLine } from './parse'

export const AH_API_BASE = 'https://api.ah.nl'
export const AH_LOGIN_BASE = 'https://login.ah.nl'
/** Opens the AH app on products to add, without a Gather login (route A). */
export const AH_ADD_MULTIPLE_URL = 'https://www.ah.nl/mijnlijst/add-multiple'
/** The AH app's own page of Mijn lijst: what "Open the AH app" opens. */
export const AH_LIST_URL = 'https://www.ah.nl/mijnlijst'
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
  /** The AH product the Group chose for this name (`webshopId`), if any. */
  productId?: number
}

/**
 * One line on Mijn lijst, in the write shape. Without a `productId` it is free
 * text, and AH shows the description as typed.
 */
export interface AhShoppingItem {
  productId?: number
  description: string
  quantity: number
  type: 'SHOPPABLE'
  originCode: 'PRD'
  strikeThrough: boolean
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
 * How many of it AH is asked for: a count rounded up to whole ones, and one
 * for a weight, volume or spoon.
 */
export function ahQuantity(item: AhListItem): number {
  if (!COUNTED_UNITS.has(item.unit)) return 1
  return Math.max(1, Math.ceil(item.quantity ?? 1))
}

/**
 * The item as AH takes it (the design's Push rules). An item with a product is
 * its title and that product. One sent as text keeps a weight, volume or spoon
 * in the text ("500 g gehakt"), so nothing typed is lost. AH merges by text:
 * pushing the list again sets the same quantities.
 */
export function ahShoppingItem(item: AhListItem): AhShoppingItem {
  const title = item.title.trim()
  const asTyped = item.productId !== undefined || COUNTED_UNITS.has(item.unit)
  return {
    ...(item.productId !== undefined ? { productId: item.productId } : {}),
    description: asTyped
      ? title
      : `${formatAmountNumber(item.quantity ?? 1)} ${item.unit} ${title}`,
    quantity: ahQuantity(item),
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

/**
 * Route A: the links that put the items with a product on Mijn lijst through
 * the AH app itself, `AH_BATCH_SIZE` products per link, because AH silently
 * drops what comes after. Two items with the same product are one line with
 * both amounts. Items without a product are left out: a link takes no text.
 */
export function ahProductLinks(items: readonly AhListItem[]): string[] {
  const quantities = new Map<number, number>()
  for (const item of items) {
    if (item.productId === undefined) continue
    quantities.set(
      item.productId,
      (quantities.get(item.productId) ?? 0) + ahQuantity(item),
    )
  }
  return ahBatches([...quantities]).map(
    (part) =>
      `${AH_ADD_MULTIPLE_URL}?${part.map(([id, count]) => `p=${id}:${count}`).join('&')}`,
  )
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

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : null
const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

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

/** What every call with the Member's own AH login needs. */
export interface AhCallOptions {
  session: AhSession
  installationId: string
  transport: AhTransport
  now: () => number
  /** Called with every new session, so a rotated refresh token is kept. */
  onSession: (session: AhSession) => Promise<void> | void
  hosts?: AhHosts
}

export interface AhPushOptions extends AhCallOptions {
  items: readonly AhListItem[]
  /** Items on Mijn lijst so far, after each batch. */
  onProgress?: (sent: number) => void
}

const isAuthFailure = (response: AhResponse) =>
  response.status === 401 || response.status === 403

const isOk = (response: AhResponse) =>
  typeof response.status === 'number' &&
  response.status >= 200 &&
  response.status < 300

/** An answer AH gave, or why there is none: a new login, or anything else. */
type AhAnswer = { kind: 'ok'; body: unknown } | { kind: 'login' | 'failed' }

/**
 * Calls AH with the Member's token. It is refreshed before the first call when
 * it is close to running out, and once on the first 401 or 403; a refusal
 * after that asks for a new login. The session is never deleted here.
 */
function ahCaller(
  options: AhCallOptions,
): (build: (accessToken: string) => AhRequest) => Promise<AhAnswer> {
  const { installationId, transport, now, onSession } = options
  const hosts = options.hosts ?? AH_HOSTS
  let session = options.session
  let started = false
  // The early refresh and the one after a refused call are separate: an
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

  return async (build) => {
    if (!started && ahNeedsRefresh(session, now())) {
      const answer = await refresh()
      // A token that has run out cannot call; one that is only close still can.
      if (answer !== 'ok' && session.expiresAt <= now()) return { kind: answer }
    }
    started = true
    let response = await transport(build(session.accessToken))
    if (isAuthFailure(response) && !retried) {
      retried = true
      const answer = await refresh()
      if (answer !== 'ok') return { kind: answer }
      response = await transport(build(session.accessToken))
    }
    if (isAuthFailure(response)) return { kind: 'login' }
    if (response.status === 'offline' || !isOk(response))
      return { kind: 'failed' }
    return { kind: 'ok', body: response.body }
  }
}

/**
 * Every item onto Mijn lijst, `AH_BATCH_SIZE` at a time, stopping at the first
 * batch AH does not take.
 */
export async function pushToAh(options: AhPushOptions): Promise<AhPushResult> {
  const { items, installationId, hosts, onProgress } = options
  const call = ahCaller(options)
  let sent = 0
  for (const batch of ahBatches(items)) {
    const body = batch.map(ahShoppingItem)
    const answer = await call((token) =>
      ahListPatchRequest(body, token, installationId, hosts),
    )
    if (answer.kind !== 'ok')
      return { kind: answer.kind, sent, rest: items.slice(sent) }
    sent += batch.length
    onProgress?.(sent)
  }
  return { kind: 'done', sent }
}

// ---------- What is already on Mijn lijst ----------

/** A line that is on Mijn lijst now, as much of it as removing it needs. */
export interface AhListEntry {
  /** Empty when AH sends a product without one. */
  description: string
  productId?: number
  /** Ticked off in the AH app. */
  checked: boolean
}

export function ahListRequest(
  accessToken: string,
  installationId: string,
  hosts: AhHosts = AH_HOSTS,
): AhRequest {
  return {
    method: 'GET',
    url: `${hosts.api}/mobile-services/shoppinglist/v2/items`,
    headers: ahHeaders(installationId, accessToken),
  }
}

/**
 * Everything on Mijn lijst, or null when the answer is not a list or holds a
 * line that cannot be named back to AH. The count the Member confirms comes
 * from this, so a line is never skipped in silence.
 */
export function readAhList(body: unknown): AhListEntry[] | null {
  const lines = record(body)?.items
  if (!Array.isArray(lines)) return null
  const entries: AhListEntry[] = []
  for (const each of lines) {
    const line = record(each)
    const description =
      typeof line?.description === 'string' ? line.description : ''
    const productId = positive(line?.productId) ? line.productId : undefined
    if (!description && productId === undefined) return null
    entries.push({
      description,
      ...(productId !== undefined ? { productId } : {}),
      // AH reads it as `strikedthrough` and writes it as `strikeThrough`.
      checked: line?.strikedthrough === true,
    })
  }
  return entries
}

export type AhListResult =
  | { kind: 'ok'; entries: AhListEntry[] }
  | { kind: 'login' | 'failed' }

const fetchAhList = async (
  call: ReturnType<typeof ahCaller>,
  { installationId, hosts }: AhCallOptions,
): Promise<AhListResult> => {
  const answer = await call((token) =>
    ahListRequest(token, installationId, hosts),
  )
  if (answer.kind !== 'ok') return answer
  const entries = readAhList(answer.body)
  return entries ? { kind: 'ok', entries } : { kind: 'failed' }
}

/** What is on Mijn lijst now. */
export const loadAhList = (options: AhCallOptions): Promise<AhListResult> =>
  fetchAhList(ahCaller(options), options)

export interface AhClearOptions extends AhCallOptions {
  /** The lines the Member agreed to lose: only these are removed. */
  entries: readonly AhListEntry[]
}

/** Not `done`: some of the lines may be gone already. */
export type AhClearResult = { kind: 'done' | 'login' | 'failed' }

const entryKey = (entry: AhListEntry) =>
  `${entry.productId ?? ''}|${entry.description}`

/**
 * Takes lines off Mijn lijst. AH has no delete: the write it merges by text
 * and product removes a line when its quantity is 0. AH does not promise that,
 * so the list is read again, and a line that is still there is a failure.
 */
export async function clearAhList(
  options: AhClearOptions,
): Promise<AhClearResult> {
  const { entries, installationId, hosts } = options
  const call = ahCaller(options)
  if (entries.length === 0) return { kind: 'done' }
  for (const batch of ahBatches(entries)) {
    const lines = batch.map(
      ({ description, productId, checked }): AhShoppingItem => ({
        ...(productId !== undefined ? { productId } : {}),
        description,
        quantity: 0,
        type: 'SHOPPABLE',
        originCode: 'PRD',
        strikeThrough: checked,
      }),
    )
    const answer = await call((token) =>
      ahListPatchRequest(lines, token, installationId, hosts),
    )
    if (answer.kind !== 'ok') return { kind: answer.kind }
  }
  const after = await fetchAhList(call, options)
  if (after.kind !== 'ok') return { kind: after.kind }
  const asked = new Set(entries.map(entryKey))
  return after.entries.some((entry) => asked.has(entryKey(entry)))
    ? { kind: 'failed' }
    : { kind: 'done' }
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

// ---------- Product search ----------

/** How many hits AH is asked for, and how many the picker shows. */
export const AH_SEARCH_SIZE = 30
export const AH_PICKER_SIZE = 5

/** An AH product as the picker shows it. Price and Bonus are never stored. */
export interface AhProduct {
  productId: number
  title: string
  /** AH's `salesUnitSize` ("1 l", "500 g"); empty when AH sends none. */
  unitSize: string
  /** What it costs now, in cents, or null when AH sends no price. */
  priceCents: number | null
  bonus: boolean
  imageUrl: string | null
}

/** A token without an account: searching works on a phone that is not linked. */
export function ahAnonymousRequest(
  installationId: string,
  hosts: AhHosts = AH_HOSTS,
): AhRequest {
  return {
    method: 'POST',
    url: `${hosts.api}/mobile-auth/v1/auth/token/anonymous`,
    headers: ahHeaders(installationId),
    body: JSON.stringify({ clientId: AH_CLIENT_ID }),
  }
}

export function ahSearchRequest(
  query: string,
  accessToken: string,
  installationId: string,
  hosts: AhHosts = AH_HOSTS,
): AhRequest {
  const params = new URLSearchParams({
    query: query.trim(),
    sortOn: 'RELEVANCE',
    page: '0',
    size: String(AH_SEARCH_SIZE),
  })
  return {
    method: 'GET',
    url: `${hosts.api}/mobile-services/product/search/v2?${params.toString()}`,
    headers: ahHeaders(installationId, accessToken),
  }
}

/** Wide enough for the picker's thumb on a 3x screen. */
const THUMB_PIXELS = 132

/** The smallest image that is sharp in the thumb, over https only. */
function readImageUrl(images: unknown): string | null {
  if (!Array.isArray(images)) return null
  const usable = images
    .map(record)
    .filter(
      (image) =>
        typeof image?.url === 'string' && image.url.startsWith('https://'),
    )
    .map((image) => ({
      url: image?.url as string,
      width: positive(image?.width) ? image.width : 0,
    }))
    .sort((a, b) => a.width - b.width)
  const sharp = usable.find((image) => image.width >= THUMB_PIXELS)
  return (sharp ?? usable.at(-1))?.url ?? null
}

/**
 * The products in a search answer, in AH's order, or null when the answer is
 * not one: AH changing its shape is a failure, not "nothing found". A product
 * without an id or a title is skipped.
 */
export function readAhProducts(
  body: unknown,
): { products: AhProduct[]; total: number } | null {
  const answer = record(body)
  if (!answer || !Array.isArray(answer.products)) return null
  const products: AhProduct[] = []
  for (const entry of answer.products) {
    const product = record(entry)
    if (!product || !positive(product.webshopId)) continue
    const title = typeof product.title === 'string' ? product.title.trim() : ''
    if (!title) continue
    const price = positive(product.currentPrice)
      ? product.currentPrice
      : product.priceBeforeBonus
    products.push({
      productId: product.webshopId,
      title,
      unitSize:
        typeof product.salesUnitSize === 'string'
          ? product.salesUnitSize.trim()
          : '',
      priceCents: positive(price) ? Math.round(price * 100) : null,
      bonus: product.isBonus === true,
      imageUrl: readImageUrl(product.images),
    })
  }
  const total = record(answer.page)?.totalElements
  return {
    products,
    total: positive(total) ? Math.max(total, products.length) : products.length,
  }
}

/** Weights in grams and volumes in millilitres, so "1 kg" matches "1000 g". */
const BASE_UNITS: Partial<Record<GroceryUnit, [string, number]>> = {
  g: ['g', 1],
  kg: ['g', 1000],
  ml: ['ml', 1],
  cl: ['ml', 10],
  dl: ['ml', 100],
  l: ['ml', 1000],
}

/**
 * How well a pack fits the item's own amount: 2 for the same weight or volume,
 * 1 for the same sort of unit, 0 otherwise or when the item names none.
 */
function sizeMatch(
  unitSize: string,
  item: Pick<AhListItem, 'quantity' | 'unit'>,
): number {
  const wanted = item.unit && BASE_UNITS[item.unit]
  if (!wanted) return 0
  const size = parseGroceryLine(`${unitSize} x`)
  const found = size.unit && BASE_UNITS[size.unit]
  if (!found || found[0] !== wanted[0]) return 0
  const same =
    (size.quantity ?? 1) * found[1] === (item.quantity ?? 1) * wanted[1]
  return same ? 2 : 1
}

/**
 * AH's hits, best first: the most words of the query in the title, then the
 * pack that fits the item's amount, then the title with the fewest other
 * words, then AH's own order.
 */
export function rankAhProducts(
  products: readonly AhProduct[],
  query: string,
  item: Pick<AhListItem, 'quantity' | 'unit'> = {},
): AhProduct[] {
  const asked = new Set(groceryKeyWords(query))
  return products
    .map((product, index) => {
      const words = groceryKeyWords(product.title)
      const matched = [...asked].filter((word) => words.includes(word)).length
      return {
        product,
        index,
        matched,
        size: sizeMatch(product.unitSize, item),
        extra: words.length - matched,
      }
    })
    .sort(
      (a, b) =>
        b.matched - a.matched ||
        b.size - a.size ||
        a.extra - b.extra ||
        a.index - b.index,
    )
    .map((entry) => entry.product)
}

export type AhSearchResult =
  /** The best `AH_PICKER_SIZE`, and how many AH has in all. */
  | { kind: 'ok'; products: AhProduct[]; total: number }
  | { kind: 'offline' }
  /** AH answered, but not with products. */
  | { kind: 'failed' }

/** Where the anonymous token lives between searches: memory, never storage. */
export interface AhSearchToken {
  current: string | null
}

export interface AhSearchOptions {
  query: string
  /** The item's amount, to put the pack that fits it first. */
  item?: Pick<AhListItem, 'quantity' | 'unit'>
  token: AhSearchToken
  installationId: string
  transport: AhTransport
  hosts?: AhHosts
}

/**
 * The products for a name, with an anonymous token: made when there is none,
 * and made once more when AH refuses the one it has.
 */
export async function searchAhProducts(
  options: AhSearchOptions,
): Promise<AhSearchResult> {
  const { query, item, token, installationId, transport } = options
  const hosts = options.hosts ?? AH_HOSTS
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!token.current) {
      const answer = await transport(ahAnonymousRequest(installationId, hosts))
      if (answer.status === 'offline') return { kind: 'offline' }
      const access = isOk(answer) ? record(answer.body)?.access_token : null
      if (typeof access !== 'string' || !access) return { kind: 'failed' }
      token.current = access
    }
    const response = await transport(
      ahSearchRequest(query, token.current, installationId, hosts),
    )
    if (response.status === 'offline') return { kind: 'offline' }
    if (isAuthFailure(response)) {
      token.current = null
      continue
    }
    const found = isOk(response) ? readAhProducts(response.body) : null
    if (!found) return { kind: 'failed' }
    return {
      kind: 'ok',
      products: rankAhProducts(found.products, query, item).slice(
        0,
        AH_PICKER_SIZE,
      ),
      total: found.total,
    }
  }
  return { kind: 'failed' }
}
