import { describe, expect, test, vi } from 'vitest'
import {
  type AhRequest,
  type AhResponse,
  type AhSession,
  ahAuthorizeUrl,
  ahBatches,
  ahCopyText,
  ahHeaders,
  ahListPatchRequest,
  ahShoppingItem,
  exchangeAhCode,
  parseAhCallback,
  pushToAh,
  readAhToken,
} from './ah'
import type { GroceryUnitWords } from './amount'
import { GROCERY_UNITS } from './parse'

const NOW = 1_800_000_000_000
const DAY = 24 * 60 * 60 * 1000
const SESSION: AhSession = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: NOW + 5 * DAY,
}
const UNITS = Object.fromEntries(
  GROCERY_UNITS.map((unit) => [unit, { one: unit, other: unit }]),
) as GroceryUnitWords

describe('login', () => {
  test('the authorize page is the AH app own, ending on its redirect', () => {
    const url = new URL(ahAuthorizeUrl())
    expect(url.origin).toBe('https://login.ah.nl')
    expect(url.pathname).toBe('/secure/oauth/authorize')
    expect(url.searchParams.get('client_id')).toBe('appie')
    expect(url.searchParams.get('redirect_uri')).toBe('appie://login-exit')
    expect(url.searchParams.get('response_type')).toBe('code')
  })

  test.each([
    ['appie://login-exit?code=abc-123', 'abc-123'],
    ['  appie://login-exit?code=abc&state=x  ', 'abc'],
    ['appie://login-exit/?code=abc', 'abc'],
    ['APPIE://login-exit?code=abc#frag', 'abc'],
  ])('reads the code from %s', (input, code) => {
    expect(parseAhCallback(input)).toBe(code)
  })

  test.each([
    'https://evil.example/?code=abc',
    'appie://login-exitx?code=abc',
    'appie://login-exit',
    'appie://login-exit?error=denied',
    'appie://login-exit?code=',
    'appie://login-exit?code=a%20b',
    'gather://login-exit?code=abc',
    '',
  ])('refuses %s', (input) => {
    expect(parseAhCallback(input)).toBeNull()
  })

  test('the code is exchanged with the client id, and the answer read', async () => {
    const seen: AhRequest[] = []
    const session = await exchangeAhCode(
      'the-code',
      'install-1',
      async (request) => {
        seen.push(request)
        return {
          status: 200,
          body: { access_token: 'a', refresh_token: 'r', expires_in: 604798 },
        }
      },
      NOW,
    )
    expect(seen[0]?.url).toBe('https://api.ah.nl/mobile-auth/v1/auth/token')
    expect(seen[0]?.method).toBe('POST')
    expect(JSON.parse(seen[0]?.body ?? '')).toEqual({
      clientId: 'appie',
      code: 'the-code',
    })
    expect(session).toEqual({
      kind: 'ok',
      session: {
        accessToken: 'a',
        refreshToken: 'r',
        expiresAt: NOW + 604798 * 1000,
      },
    })
  })

  test('a code that is no session says how AH answered', async () => {
    await expect(
      exchangeAhCode('x', 'i', async () => ({ status: 400, body: {} }), NOW),
    ).resolves.toEqual({ kind: 'refused', status: 400 })
    await expect(
      exchangeAhCode('x', 'i', async () => ({ status: 'offline' }), NOW),
    ).resolves.toEqual({ kind: 'offline' })
    await expect(
      exchangeAhCode('x', 'i', async () => ({ status: 200, body: '<html>' }), NOW),
    ).resolves.toEqual({ kind: 'unreadable', status: 200 })
  })
})

describe('readAhToken', () => {
  test('keeps the old refresh token when AH sends none', () => {
    expect(
      readAhToken({ access_token: 'a', expires_in: 10 }, NOW, 'old'),
    ).toEqual({ accessToken: 'a', refreshToken: 'old', expiresAt: NOW + 10_000 })
  })
  test.each([null, 'x', {}, { access_token: '' }, { access_token: 'a' }])(
    'refuses %j',
    (body) => {
      expect(readAhToken(body, NOW)).toBeNull()
    },
  )
})

describe('requests', () => {
  test('headers present the AH app and carry the token only when given', () => {
    const anonymous = ahHeaders('install-1')
    expect(anonymous['x-application']).toBe('AHWEBSHOP')
    expect(anonymous['x-fraud-detection-installation-id']).toBe('install-1')
    expect(anonymous['User-Agent']).toMatch(/^Appie\//)
    expect(anonymous.Authorization).toBeUndefined()
    expect(ahHeaders('i', 'tok').Authorization).toBe('Bearer tok')
  })

  test('the list write is a PATCH of free-text items', () => {
    const request = ahListPatchRequest(
      [ahShoppingItem({ title: 'melk' })],
      'tok',
      'install-1',
    )
    expect(request.method).toBe('PATCH')
    expect(request.url).toBe(
      'https://api.ah.nl/mobile-services/shoppinglist/v2/items',
    )
    expect(JSON.parse(request.body ?? '')).toEqual({
      items: [
        {
          description: 'melk',
          quantity: 1,
          type: 'SHOPPABLE',
          originCode: 'PRD',
          strikeThrough: false,
        },
      ],
    })
  })
})

describe('ahShoppingItem', () => {
  test.each([
    [{ title: 'melk' }, 'melk', 1],
    [{ title: ' eieren ', quantity: 6 }, 'eieren', 6],
    [{ title: 'melk', quantity: 2, unit: 'pak' as const }, 'melk', 2],
    [{ title: 'bananen', quantity: 1.5, unit: 'tros' as const }, 'bananen', 2],
    [{ title: 'gehakt', quantity: 500, unit: 'g' as const }, '500 g gehakt', 1],
    [{ title: 'room', quantity: 0.333, unit: 'l' as const }, '0.333 l room', 1],
    [{ title: 'zout', unit: 'snuf' as const }, '1 snuf zout', 1],
  ])('%j → %s × %d', (item, description, quantity) => {
    const out = ahShoppingItem(item)
    expect(out.description).toBe(description)
    expect(out.quantity).toBe(quantity)
    expect(out).not.toHaveProperty('productId')
  })
})

describe('ahBatches', () => {
  test('25 at a time, in order', () => {
    const items = Array.from({ length: 53 }, (_, index) => index)
    const batches = ahBatches(items)
    expect(batches.map((batch) => batch.length)).toEqual([25, 25, 3])
    expect(batches.flat()).toEqual(items)
    expect(ahBatches([])).toEqual([])
  })
})

describe('ahCopyText', () => {
  test('one line per item, amount first', () => {
    expect(
      ahCopyText(
        [
          { title: 'melk', quantity: 2, unit: 'pak' },
          { title: 'brood' },
          { title: 'gehakt', quantity: 500, unit: 'g' },
        ],
        'nl',
        UNITS,
      ),
    ).toBe('2 pak melk\nbrood\n500 g gehakt')
  })
})

/** A mock AH: answers per request, in turn, and records what was asked. */
function mockAh(answers: Array<AhResponse | ((r: AhRequest) => AhResponse)>) {
  const seen: AhRequest[] = []
  const transport = vi.fn(async (request: AhRequest) => {
    seen.push(request)
    const next = answers.shift()
    if (!next) throw new Error(`unexpected ${request.method} ${request.url}`)
    return typeof next === 'function' ? next(request) : next
  })
  return { transport, seen }
}

const items = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ title: `item ${index}` }))
const ok: AhResponse = { status: 200, body: {} }
const tokenAnswer: AhResponse = {
  status: 200,
  body: { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 604800 },
}

describe('pushToAh', () => {
  const run = (
    count: number,
    ah: ReturnType<typeof mockAh>,
    session = SESSION,
  ) => {
    const sessions: AhSession[] = []
    const progress: number[] = []
    const result = pushToAh({
      items: items(count),
      session,
      installationId: 'install-1',
      transport: ah.transport,
      now: () => NOW,
      onSession: (next) => {
        sessions.push(next)
      },
      onProgress: (sent) => progress.push(sent),
    })
    return { result, sessions, progress }
  }

  test('sends every item in batches of 25', async () => {
    const ah = mockAh([ok, ok, ok])
    const { result, progress } = run(60, ah)
    await expect(result).resolves.toEqual({ kind: 'done', sent: 60 })
    expect(progress).toEqual([25, 50, 60])
    expect(ah.seen.map((r) => JSON.parse(r.body ?? '').items.length)).toEqual([
      25, 25, 10,
    ])
    expect(ah.seen[0]?.headers.Authorization).toBe('Bearer access-1')
  })

  test('refreshes once on a 401 and retries the same batch', async () => {
    const ah = mockAh([{ status: 401, body: {} }, tokenAnswer, ok])
    const { result, sessions } = run(3, ah)
    await expect(result).resolves.toEqual({ kind: 'done', sent: 3 })
    expect(ah.seen[1]?.url).toMatch(/\/auth\/token\/refresh$/)
    expect(JSON.parse(ah.seen[1]?.body ?? '')).toEqual({
      clientId: 'appie',
      refreshToken: 'refresh-1',
    })
    expect(ah.seen[2]?.headers.Authorization).toBe('Bearer access-2')
    expect(sessions).toEqual([
      { accessToken: 'access-2', refreshToken: 'refresh-2', expiresAt: NOW + 604800_000 },
    ])
  })

  test('a 401 after the refresh asks for a new login', async () => {
    const ah = mockAh([ok, { status: 403, body: {} }, tokenAnswer, { status: 401, body: {} }])
    const { result } = run(30, ah)
    const answer = await result
    expect(answer).toMatchObject({ kind: 'login', sent: 25 })
    expect(answer.kind !== 'done' && answer.rest).toHaveLength(5)
  })

  test('a refused refresh asks for a new login', async () => {
    const ah = mockAh([{ status: 401, body: {} }, { status: 400, body: {} }])
    await expect(run(2, ah).result).resolves.toMatchObject({
      kind: 'login',
      sent: 0,
    })
  })

  test('a 5xx stops at that batch and hands back the rest', async () => {
    const ah = mockAh([ok, { status: 503, body: 'down' }])
    const answer = await run(40, ah).result
    expect(answer).toMatchObject({ kind: 'failed', sent: 25 })
    expect(answer.kind !== 'done' && answer.rest.map((i) => i.title)).toEqual(
      items(40).slice(25).map((i) => i.title),
    )
    expect(ah.transport).toHaveBeenCalledTimes(2)
  })

  test('no connection fails without a refresh', async () => {
    const ah = mockAh([{ status: 'offline' }])
    await expect(run(1, ah).result).resolves.toMatchObject({
      kind: 'failed',
      sent: 0,
    })
  })

  test('a token close to running out is refreshed first', async () => {
    const ah = mockAh([tokenAnswer, ok])
    const soon = { ...SESSION, expiresAt: NOW + 60_000 }
    await expect(run(1, ah, soon).result).resolves.toEqual({
      kind: 'done',
      sent: 1,
    })
    expect(ah.seen[1]?.headers.Authorization).toBe('Bearer access-2')
  })

  test('a token that ran out and cannot be refreshed asks for a login', async () => {
    const ah = mockAh([{ status: 401, body: {} }])
    const gone = { ...SESSION, expiresAt: NOW - 1 }
    await expect(run(1, ah, gone).result).resolves.toMatchObject({
      kind: 'login',
      sent: 0,
    })
  })

  test('an early refresh still leaves the retry a 401 gets', async () => {
    const ah = mockAh([tokenAnswer, { status: 401, body: {} }, tokenAnswer, ok])
    const soon = { ...SESSION, expiresAt: NOW + 60_000 }
    await expect(run(1, ah, soon).result).resolves.toEqual({
      kind: 'done',
      sent: 1,
    })
    expect(ah.seen[2]?.url).toMatch(/\/auth\/token\/refresh$/)
  })

  test('an early refresh that fails still pushes with a working token', async () => {
    const ah = mockAh([{ status: 'offline' }, ok])
    const soon = { ...SESSION, expiresAt: NOW + 60_000 }
    await expect(run(1, ah, soon).result).resolves.toEqual({
      kind: 'done',
      sent: 1,
    })
  })
})
