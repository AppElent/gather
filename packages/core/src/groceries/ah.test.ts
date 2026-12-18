import { describe, expect, test, vi } from 'vitest'
import {
  type AhRequest,
  type AhResponse,
  type AhSearchToken,
  type AhSession,
  ahAuthorizeUrl,
  ahBatches,
  ahCopyText,
  ahHeaders,
  ahListPatchRequest,
  ahProductLinks,
  ahShoppingItem,
  clearAhList,
  exchangeAhCode,
  loadAhList,
  parseAhCallback,
  pushToAh,
  rankAhProducts,
  readAhList,
  readAhProducts,
  readAhToken,
  searchAhProducts,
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

describe('an item with a product', () => {
  test.each([
    [{ title: ' melk ', quantity: 2, unit: 'pak' as const }, 'melk', 2],
    [{ title: 'eieren', quantity: 1.2 }, 'eieren', 2],
    // A weight is one of the chosen pack, under the item's own name.
    [{ title: 'gehakt', quantity: 500, unit: 'g' as const }, 'gehakt', 1],
  ])('%j → %s × %d, with its product id', (item, description, quantity) => {
    expect(ahShoppingItem({ ...item, productId: 1525 })).toEqual({
      productId: 1525,
      description,
      quantity,
      type: 'SHOPPABLE',
      originCode: 'PRD',
      strikeThrough: false,
    })
  })
})

describe('ahProductLinks', () => {
  const withProducts = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      title: `item ${index}`,
      productId: index + 1,
    }))

  test('one link with every product and its quantity, text left out', () => {
    expect(
      ahProductLinks([
        { title: 'melk', quantity: 2, unit: 'pak', productId: 1525 },
        { title: 'luiers' },
        { title: 'gehakt', quantity: 500, unit: 'g', productId: 77 },
      ]),
    ).toEqual([
      'https://www.ah.nl/mijnlijst/add-multiple?p=1525:2&p=77:1',
    ])
  })

  test('25 products per link', () => {
    const links = ahProductLinks(withProducts(51))
    expect(links.map((link) => link.match(/p=/g)?.length)).toEqual([25, 25, 1])
    expect(links[1]).toMatch(/\?p=26:1&/)
  })

  test('two items with one product are one line with both amounts', () => {
    expect(
      ahProductLinks([
        { title: 'melk', quantity: 2, productId: 5 },
        { title: 'halfvolle melk', productId: 5 },
      ]),
    ).toEqual(['https://www.ah.nl/mijnlijst/add-multiple?p=5:3'])
  })

  test('no link without products', () => {
    expect(ahProductLinks([{ title: 'melk' }])).toEqual([])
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

/** AH's own read shape, which is not the shape it takes. */
const line = (description: string, over: Record<string, unknown> = {}) => ({
  listItemId: 0,
  strikedthrough: false,
  quantity: 1,
  description,
  type: 'SHOPPABLE',
  originCode: 'TXT',
  ...over,
})
const listAnswer = (...lines: unknown[]): AhResponse => ({
  status: 200,
  body: { id: 'list-1', items: lines },
})

describe('readAhList', () => {
  test('text, products and ticked lines', () => {
    expect(
      readAhList({
        items: [
          line('melk'),
          line('AH Kaas', { productId: 12, strikedthrough: true }),
          line('', { productId: 13 }),
        ],
      }),
    ).toEqual([
      { description: 'melk', checked: false },
      { description: 'AH Kaas', productId: 12, checked: true },
      { description: '', productId: 13, checked: false },
    ])
    expect(readAhList({ items: [] })).toEqual([])
  })

  test.each([
    null,
    '<html>',
    {},
    { items: {} },
    // A line AH could not be told to remove: the count would be a lie.
    { items: [line('melk'), line('')] },
    { items: [null] },
  ])('%j is no list', (body) => {
    expect(readAhList(body)).toBeNull()
  })
})

describe('loadAhList and clearAhList', () => {
  const options = (ah: ReturnType<typeof mockAh>, sessions: AhSession[] = []) => ({
    session: SESSION,
    installationId: 'install-1',
    transport: ah.transport,
    now: () => NOW,
    onSession: (next: AhSession) => {
      sessions.push(next)
    },
  })
  const entries = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      description: `old ${index}`,
      checked: false,
    }))
  const bodies = (ah: ReturnType<typeof mockAh>) =>
    ah.seen
      .filter((request) => request.method === 'PATCH')
      .map((request) => JSON.parse(request.body ?? '').items)

  test('reads the list with the login, and without a body', async () => {
    const ah = mockAh([listAnswer(line('melk'))])
    await expect(loadAhList(options(ah))).resolves.toEqual({
      kind: 'ok',
      entries: [{ description: 'melk', checked: false }],
    })
    expect(ah.seen[0]).toMatchObject({
      method: 'GET',
      url: 'https://api.ah.nl/mobile-services/shoppinglist/v2/items',
      headers: { Authorization: 'Bearer access-1' },
    })
    expect(ah.seen[0]?.body).toBeUndefined()
  })

  test('an answer that is not a list is a failure, not an empty list', async () => {
    const ah = mockAh([{ status: 200, body: '<html>' }])
    await expect(loadAhList(options(ah))).resolves.toEqual({ kind: 'failed' })
  })

  test('removes with quantity 0, in the write shape, and checks', async () => {
    const ah = mockAh([ok, listAnswer(line('added meanwhile'))])
    await expect(
      clearAhList({
        ...options(ah),
        entries: [
          { description: 'melk', checked: false },
          { description: 'AH Kaas', productId: 12, checked: true },
        ],
      }),
    ).resolves.toEqual({ kind: 'done' })
    expect(bodies(ah)).toEqual([
      [
        {
          description: 'melk',
          quantity: 0,
          type: 'SHOPPABLE',
          originCode: 'PRD',
          strikeThrough: false,
        },
        {
          productId: 12,
          description: 'AH Kaas',
          quantity: 0,
          type: 'SHOPPABLE',
          originCode: 'PRD',
          strikeThrough: true,
        },
      ],
    ])
  })

  test('in batches of 25, stopping at the first AH does not take', async () => {
    const ah = mockAh([ok, { status: 503, body: null }])
    await expect(
      clearAhList({ ...options(ah), entries: entries(60) }),
    ).resolves.toEqual({ kind: 'failed' })
    expect(bodies(ah).map((items) => items.length)).toEqual([25, 25])
  })

  test('AH says yes but a line is still there: not emptied', async () => {
    const ah = mockAh([ok, listAnswer(line('old 1'))])
    await expect(
      clearAhList({ ...options(ah), entries: entries(2) }),
    ).resolves.toEqual({ kind: 'failed' })
  })

  test('a 401 refreshes once and repeats the same removal', async () => {
    const sessions: AhSession[] = []
    const ah = mockAh([{ status: 401, body: {} }, tokenAnswer, ok, listAnswer()])
    await expect(
      clearAhList({ ...options(ah, sessions), entries: entries(2) }),
    ).resolves.toEqual({ kind: 'done' })
    expect(bodies(ah)[0]).toEqual(bodies(ah)[1])
    expect(ah.seen[2]?.headers.Authorization).toBe('Bearer access-2')
    expect(sessions).toHaveLength(1)
  })

  test('a 401 after the refresh asks for a new login', async () => {
    const refused: AhResponse = { status: 401, body: {} }
    await expect(
      clearAhList({
        ...options(mockAh([refused, tokenAnswer, refused])),
        entries: entries(1),
      }),
    ).resolves.toEqual({ kind: 'login' })
  })
})

const product = (
  productId: number,
  title: string,
  unitSize = '',
  over: Record<string, unknown> = {},
) => ({
  productId,
  title,
  unitSize,
  priceCents: null,
  bonus: false,
  imageUrl: null,
  ...over,
})

describe('readAhProducts', () => {
  test('reads id, title, size, price, Bonus and the smallest sharp image', () => {
    expect(
      readAhProducts({
        products: [
          {
            webshopId: 1525,
            title: ' AH Halfvolle melk ',
            salesUnitSize: '1 l',
            priceBeforeBonus: 1.29,
            currentPrice: 1.09,
            isBonus: true,
            images: [
              { url: 'https://static.ah.nl/800.jpg', width: 800 },
              { url: 'https://static.ah.nl/48.jpg', width: 48 },
              { url: 'https://static.ah.nl/200.jpg', width: 200 },
            ],
          },
          { webshopId: 2, title: 'Fles', priceBeforeBonus: 2 },
        ],
        page: { totalElements: 30 },
      }),
    ).toEqual({
      products: [
        {
          productId: 1525,
          title: 'AH Halfvolle melk',
          unitSize: '1 l',
          priceCents: 109,
          bonus: true,
          imageUrl: 'https://static.ah.nl/200.jpg',
        },
        product(2, 'Fles', '', { priceCents: 200 }),
      ],
      total: 30,
    })
  })

  test('skips a product without an id or title, and an image not over https', () => {
    expect(
      readAhProducts({
        products: [
          null,
          { title: 'geen id' },
          { webshopId: 3, title: ' ' },
          {
            webshopId: 4,
            title: 'Brood',
            images: [{ url: 'http://static.ah.nl/200.jpg', width: 200 }],
          },
        ],
      }),
    ).toEqual({ products: [product(4, 'Brood')], total: 1 })
  })

  test.each([null, '<html>', {}, { products: {} }])(
    '%j is no search answer',
    (body) => {
      expect(readAhProducts(body)).toBeNull()
    },
  )
})

describe('rankAhProducts', () => {
  const ids = (list: { productId: number }[]) => list.map((p) => p.productId)

  test('the title that says the most of the name comes first', () => {
    expect(
      ids(
        rankAhProducts(
          [
            product(1, 'AH Yoghurt'),
            product(2, 'Fage Total Griekse yoghurt 5%'),
            product(3, 'AH Griekse yoghurt'),
          ],
          'griekse yoghurt',
        ),
      ),
    ).toEqual([3, 2, 1])
  })

  test('then the pack that fits the amount, whatever unit AH writes', () => {
    expect(
      ids(
        rankAhProducts(
          [
            product(1, 'AH Rundergehakt', 'per stuk'),
            product(2, 'AH Rundergehakt', '300 g'),
            product(3, 'AH Rundergehakt', '0,5 kg'),
          ],
          'rundergehakt',
          { quantity: 500, unit: 'g' },
        ),
      ),
    ).toEqual([3, 2, 1])
  })

  test("otherwise AH's own order stays", () => {
    expect(
      ids(rankAhProducts([product(9, 'Melk'), product(2, 'Melk')], 'melk')),
    ).toEqual([9, 2])
  })
})

describe('searchAhProducts', () => {
  const anonymous: AhResponse = { status: 200, body: { access_token: 'anon-1' } }
  const found = (count: number): AhResponse => ({
    status: 200,
    body: {
      products: Array.from({ length: count }, (_, index) => ({
        webshopId: index + 1,
        title: 'Melk',
      })),
      page: { totalElements: 40 },
    },
  })
  const search = (
    ah: ReturnType<typeof mockAh>,
    token: AhSearchToken = { current: null },
  ) =>
    searchAhProducts({
      query: ' halfvolle melk ',
      token,
      installationId: 'install-1',
      transport: ah.transport,
    })

  test('searches with an anonymous token and gives the best five', async () => {
    const ah = mockAh([anonymous, found(30)])
    const token: AhSearchToken = { current: null }
    const result = await search(ah, token)
    expect(result).toMatchObject({ kind: 'ok', total: 40 })
    expect(result.kind === 'ok' && result.products).toHaveLength(5)
    expect(ah.seen[0]?.url).toBe(
      'https://api.ah.nl/mobile-auth/v1/auth/token/anonymous',
    )
    expect(JSON.parse(ah.seen[0]?.body ?? '')).toEqual({ clientId: 'appie' })
    const url = new URL(ah.seen[1]?.url ?? '')
    expect(url.pathname).toBe('/mobile-services/product/search/v2')
    expect(url.searchParams.get('query')).toBe('halfvolle melk')
    expect(url.searchParams.get('size')).toBe('30')
    expect(ah.seen[1]?.headers.Authorization).toBe('Bearer anon-1')
    expect(token.current).toBe('anon-1')
  })

  test('keeps the token for the next search', async () => {
    const ah = mockAh([found(1)])
    await search(ah, { current: 'anon-0' })
    expect(ah.seen[0]?.headers.Authorization).toBe('Bearer anon-0')
  })

  test('a refused token is made again, once', async () => {
    const refused: AhResponse = { status: 401, body: {} }
    await expect(
      search(mockAh([refused, anonymous, found(1)]), { current: 'old' }),
    ).resolves.toMatchObject({ kind: 'ok' })
    await expect(
      search(mockAh([refused, anonymous, refused]), { current: 'old' }),
    ).resolves.toEqual({ kind: 'failed' })
  })

  test('says offline apart from an answer it cannot read', async () => {
    await expect(search(mockAh([{ status: 'offline' }]))).resolves.toEqual({
      kind: 'offline',
    })
    await expect(
      search(mockAh([anonymous, { status: 'offline' }])),
    ).resolves.toEqual({ kind: 'offline' })
    await expect(
      search(mockAh([{ status: 503, body: null }])),
    ).resolves.toEqual({ kind: 'failed' })
    await expect(
      search(mockAh([anonymous, { status: 200, body: '<html>' }])),
    ).resolves.toEqual({ kind: 'failed' })
  })
})
