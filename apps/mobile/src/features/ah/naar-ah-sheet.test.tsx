// @vitest-environment jsdom
/**
 * The Naar AH sheet (APP-1092, APP-1185) against a mocked AH, page by page:
 * not linked, the login and its pasted link, the review with the Group's
 * products, the picker behind a row, a push in batches, done, and a refusal
 * with AH's own link and the rest as text. Everything draws as plain elements
 * (`ah-stubs.tsx`).
 */
import { type GroceryAisle, groceryKey } from '@gather/core/groceries'
import type { AhRequest, AhResponse } from '@gather/core/grocery-ah'
import { act } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { nl } from '../../i18n/messages/nl'
import { mount, settle, until } from '../../testing/dom'
import {
  disabled,
  find,
  handed,
  phone,
  press,
  resetPhone,
  searchAnswer,
} from './ah-stubs'

const words = en.tasks.grocery.ah
const state = vi.hoisted(() => ({
  stored: null as null | Record<string, unknown>,
  auth: { type: 'success', url: 'appie://login-exit?code=c-1' } as {
    type: string
    url?: string
  },
  answer: (_request: AhRequest): AhResponse => ({ status: 200, body: {} }),
  requests: [] as AhRequest[],
  authOpened: [] as string[],
  authPending: null as null | Promise<{ type: string; url?: string }>,
  reports: [] as unknown[][],
  online: true,
  products: [] as Record<string, unknown>[] | undefined,
  writes: [] as unknown[][],
  lastPush: [] as unknown[][],
  asked: [] as { message?: string; onConfirm: () => void }[],
}))

vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1' }) }))
vi.mock('react-native', async () => (await import('./ah-stubs')).reactNativeStub())
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('../../components/NativeSheet', async () =>
  (await import('./ah-stubs')).nativeSheetStub(),
)
vi.mock('../../components/SearchField', async () =>
  (await import('./ah-stubs')).searchFieldStub(),
)
vi.mock('../../ui/button', async () => (await import('./ah-stubs')).buttonStub())
vi.mock('../../ui/field', async () => (await import('./ah-stubs')).fieldStub())
vi.mock('../../ui/inset-list', async () =>
  (await import('./ah-stubs')).insetListStub(),
)
vi.mock('../../ui/module-tile', async () =>
  (await import('./ah-stubs')).tileStub(),
)
vi.mock('../../ui/undo-toast', async () =>
  (await import('./ah-stubs')).toastStub(),
)
vi.mock('../../theme/tokens', async () =>
  (await import('./ah-stubs')).tokensStub(),
)
vi.mock('../../theme/icons', async () => (await import('./ah-stubs')).iconsStub())
vi.mock('../../feedback/haptics', async () =>
  (await import('./ah-stubs')).hapticsStub(),
)
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: (ask: { message?: string; onConfirm: () => void }) =>
    state.asked.push(ask),
}))
vi.mock('../../i18n', async () => (await import('./ah-stubs')).i18nStub())
vi.mock('../../group/GroupProvider', async () =>
  (await import('./ah-stubs')).groupStub(),
)
vi.mock('../../convex/api', () => ({
  api: { groceryRetailerProducts: { get: 'get', set: 'set', remove: 'remove' } },
}))
vi.mock('../../convex/queries', () => ({
  useQuery: (_name: string, args: unknown) =>
    args === 'skip' ? undefined : state.products,
}))
vi.mock('convex/react', () => ({
  useConvexConnectionState: () => ({ isWebSocketConnected: state.online }),
  useMutation: (name: string) => async (args: unknown) => {
    state.writes.push([name, args])
  },
}))
vi.mock('./ah-last-push', () => ({
  writeAhLastPush: (...args: unknown[]) => state.lastPush.push(args),
}))
vi.mock('../../observability/native-presentation', () => ({
  openAuthSessionAsync: async (url: string, redirect: string) => {
    state.authOpened.push(`${url} → ${redirect}`)
    return state.authPending ?? state.auth
  },
}))
vi.mock('../../observability/report', () => ({
  reportAhLogin: (...args: unknown[]) => state.reports.push(args),
}))
vi.mock('./ah-session-store', () => ({
  loadAhSession: async (userId: string) =>
    state.stored?.userId === userId ? state.stored : null,
  saveAhSession: async (session: Record<string, unknown>) => {
    state.stored = session
  },
  ahInstallationId: async () => 'install-1',
}))
vi.mock('./ah-transport', () => ({
  ahHosts: () => ({ api: 'https://mock.test', login: 'https://mock.test' }),
  fetchAh: async (request: AhRequest) => {
    state.requests.push(request)
    return state.answer(request)
  },
}))

import { type NaarAhItem, NaarAhSheet } from './naar-ah-sheet'

const LINKED = {
  userId: 'user_1',
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: Date.now() + 7 * 86_400_000,
  linkedAt: Date.now(),
}
const TOKEN: AhResponse = {
  status: 200,
  body: { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 604800 },
}
const item = (
  title: string,
  aisle: GroceryAisle = 'other',
  more: Partial<NaarAhItem> = {},
): NaarAhItem => ({ id: title, title, aisle, ...more })
const items = (count: number) =>
  Array.from({ length: count }, (_, index) => item(`item ${index}`))
const product = (name: string, productId: number, title: string) => ({
  name: groceryKey(name),
  productId,
  title,
  unitSize: '1 l',
  chosenBy: 'Sanne',
})

const pushed = vi.fn()
const closed = vi.fn()
const sheet = (list: readonly NaarAhItem[]) => (
  <NaarAhSheet
    listId="list-1"
    items={list}
    onPushed={pushed}
    onClose={closed}
  />
)
const open = (list: readonly NaarAhItem[]) => mount(sheet(list))
type View = ReturnType<typeof mount>
/** From "not linked" to the explainer with AH's login. */
const toLogin = async (view: View) => {
  await until(() => find(view, 'ah-link') !== null)
  press(view, 'ah-link')
}
const patches = () =>
  state.requests.filter((request) => request.method === 'PATCH')

beforeEach(() => {
  resetPhone()
  pushed.mockClear()
  closed.mockClear()
  state.stored = null
  state.auth = { type: 'success', url: 'appie://login-exit?code=c-1' }
  state.answer = (request) =>
    request.url.endsWith('/auth/token') ? TOKEN : { status: 200, body: {} }
  state.requests = []
  state.authOpened = []
  state.authPending = null
  state.reports = []
  state.online = true
  state.products = []
  state.writes = []
  state.lastPush = []
  state.asked = []
})

describe('NaarAhSheet', () => {
  test('not linked: logs in through the appie callback, then confirms', async () => {
    const view = open(items(3))
    await toLogin(view)
    expect(view.container.textContent).toContain(words.notAh)
    press(view, 'ah-login')
    await until(() => find(view, 'ah-push') !== null)

    expect(state.authOpened[0]).toBe(
      'https://mock.test/secure/oauth/authorize?client_id=appie&redirect_uri=appie%3A%2F%2Flogin-exit&response_type=code → appie://login-exit',
    )
    expect(JSON.parse(state.requests[0]?.body ?? '')).toEqual({
      clientId: 'appie',
      code: 'c-1',
    })
    expect(state.stored).toMatchObject({
      userId: 'user_1',
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
    })
    expect(find(view, 'ah-push')?.textContent).toBe('Put 3 on My list')
    view.unmount()
  })

  test('a cancelled login stores nothing, and points at the paste route', async () => {
    state.auth = { type: 'cancel' }
    const view = open(items(1))
    await toLogin(view)
    press(view, 'ah-login')
    await settle()
    expect(state.stored).toBeNull()
    expect(find(view, 'ah-login')).not.toBeNull()
    expect(view.container.textContent).toContain(words.loginDismissed)
    expect(state.reports).toEqual([['dismissed']])
    view.unmount()
  })

  test.each([
    [
      'no code in the answer',
      { type: 'success', url: 'appie://login-exit?error=denied' },
      () => ({ status: 200, body: {} }) as AhResponse,
      [['no-code']],
      words.loginNoCode,
    ],
    [
      'AH refuses the code',
      undefined,
      () => ({ status: 400, body: { message: 'Incorrect request' } }) as AhResponse,
      [['refused', 400]],
      'AH refused the login code (error 400)',
    ],
    [
      'AH being down',
      undefined,
      () => ({ status: 503, body: null }) as AhResponse,
      [['refused', 503]],
      'AH cannot be reached right now (error 503)',
    ],
    [
      'AH answers without a token',
      undefined,
      () => ({ status: 200, body: null }) as AhResponse,
      [['unreadable', 200]],
      words.loginFailed,
    ],
    [
      'no connection',
      undefined,
      () => ({ status: 'offline' }) as AhResponse,
      [['offline', undefined]],
      words.loginOffline,
    ],
  ])('a login that stops at %s says so, and reports only the stage', async (
    _name,
    auth,
    answer,
    reports,
    message,
  ) => {
    if (auth) state.auth = auth
    state.answer = answer
    const view = open(items(1))
    await toLogin(view)
    press(view, 'ah-login')
    await until(() => state.reports.length > 0)
    await settle()
    expect(state.reports).toEqual(reports)
    expect(JSON.stringify(state.reports)).not.toContain('c-1')
    expect(view.container.textContent).toContain(message)
    expect(state.stored).toBeNull()
    view.unmount()
  })

  test('the pasted link logs in too', async () => {
    const view = open(items(1))
    await toLogin(view)
    press(view, 'ah-login-trouble')
    const input = find(view, 'ah-paste-field') as HTMLInputElement
    act(() => {
      input.value = 'https://example.com/?code=x'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(view.container.textContent).toContain(words.pasteInvalid)
    expect(disabled(view, 'ah-paste-submit')).toBe(true)
    act(() => {
      input.value = 'appie://login-exit?code=pasted'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    press(view, 'ah-paste-submit')
    await until(() => find(view, 'ah-push') !== null)
    expect(JSON.parse(state.requests[0]?.body ?? '').code).toBe('pasted')
    view.unmount()
  })

  test('the paste route shares the login link for a computer', async () => {
    const view = open(items(1))
    await toLogin(view)
    press(view, 'ah-login-trouble')
    expect(view.container.textContent).toContain(words.pasteStep1)
    press(view, 'ah-paste-share')
    expect(handed.shared).toEqual([
      'https://mock.test/secure/oauth/authorize?client_id=appie&redirect_uri=appie%3A%2F%2Flogin-exit&response_type=code',
    ])
    view.unmount()
  })

  test('an expired pasted code says so', async () => {
    state.answer = () => ({ status: 400, body: {} })
    const view = open(items(1))
    await toLogin(view)
    press(view, 'ah-login-trouble')
    const input = find(view, 'ah-paste-field') as HTMLInputElement
    act(() => {
      input.value = 'appie://login-exit?code=old'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    press(view, 'ah-paste-submit')
    await until(() => state.reports.length > 0)
    await settle()
    expect(state.reports).toEqual([['refused', 400]])
    expect(view.container.textContent).toContain(words.pasteInvalid)
    view.unmount()
  })

  test('linked: pushes every item in batches of 25, as text', async () => {
    state.stored = LINKED
    const view = open(items(30))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(find(view, 'ah-done')?.textContent).toBe('30 items are on My list')
    expect(patches().map((r) => JSON.parse(r.body ?? '').items.length)).toEqual([
      25, 5,
    ])
    expect(JSON.parse(patches()[0]?.body ?? '').items[0]).toEqual({
      description: 'item 0',
      quantity: 1,
      type: 'SHOPPABLE',
      originCode: 'PRD',
      strikeThrough: false,
    })
    view.unmount()
  })

  test('a 401 after a refresh asks for a new login and keeps the session', async () => {
    state.stored = LINKED
    state.answer = (request) =>
      request.url.endsWith('/refresh') ? TOKEN : { status: 401, body: {} }
    const view = open(items(2))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-failed') !== null)
    expect(find(view, 'ah-relogin')).not.toBeNull()
    // Refreshed once, so the rotated session is what stays.
    expect(state.stored).toMatchObject({ accessToken: 'access-2' })
    press(view, 'ah-relogin')
    expect(find(view, 'ah-login')).not.toBeNull()
    view.unmount()
  })

  test('a 5xx part way says how many went, and copies the rest as text', async () => {
    state.stored = LINKED
    let calls = 0
    state.answer = () => {
      calls += 1
      return calls === 1 ? { status: 200, body: {} } : { status: 503, body: null }
    }
    const view = open(items(27))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-failed') !== null)
    expect(find(view, 'ah-partial')?.textContent).toBe('25 of 27 are on My list.')
    expect(find(view, 'ah-relogin')).toBeNull()
    press(view, 'ah-copy')
    expect(handed.copied).toEqual(['item 25\nitem 26'])
    expect(find(view, 'toast')?.textContent).toBe('2 items copied')
    expect(state.stored).not.toBeNull()
    view.unmount()
  })

  test('Retry after a partial failure sends only what AH did not take', async () => {
    state.stored = LINKED
    let calls = 0
    state.answer = () => {
      calls += 1
      return calls === 2 ? { status: 503, body: null } : { status: 200, body: {} }
    }
    const view = open(items(27))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-retry') !== null)
    press(view, 'ah-retry')
    await until(() => find(view, 'ah-push') !== null)
    expect(find(view, 'ah-push')?.textContent).toBe('Put 2 on My list')
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    const sent = patches().map((r) =>
      JSON.parse(r.body ?? '').items.map((i: { description: string }) => i.description),
    )
    expect(sent.at(-1)).toEqual(['item 25', 'item 26'])
    expect(sent.flat().filter((d: string) => d === 'item 0')).toHaveLength(1)
    view.unmount()
  })

  test('Retry leaves out what was checked off after the failure', async () => {
    state.stored = LINKED
    state.answer = () => ({ status: 503, body: null })
    const view = open(items(2))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-retry') !== null)
    // Someone else checks off item 0 while the failure is on screen.
    view.rerender(sheet([item('item 1')]))
    press(view, 'ah-retry')
    await until(() => find(view, 'ah-push') !== null)
    state.answer = () => ({ status: 200, body: {} })
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    const last = JSON.parse(patches().at(-1)?.body ?? '')
    expect(last.items.map((i: { description: string }) => i.description)).toEqual([
      'item 1',
    ])
    view.unmount()
  })

  test('an answer that lands after the sheet closed writes and sends nothing', async () => {
    state.stored = LINKED
    let release: (response: AhResponse) => void = () => {}
    state.answer = (request) =>
      request.method === 'PATCH'
        ? (new Promise<AhResponse>((resolve) => {
            release = resolve
          }) as unknown as AhResponse)
        : TOKEN
    const view = open(items(30))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => patches().length === 1)
    // Closed mid-push, then Unlink or sign-out clears the Keychain.
    view.unmount()
    state.stored = null
    await act(async () => release({ status: 401, body: {} }))
    await settle()
    // No refresh, no second batch, and no session written back.
    expect(state.requests.filter((r) => r.url.endsWith('/refresh'))).toEqual([])
    expect(patches()).toHaveLength(1)
    expect(state.stored).toBeNull()
  })

  test('after a new login, only what AH did not take is sent', async () => {
    state.stored = LINKED
    let patched = 0
    state.answer = (request) => {
      if (request.url.endsWith('/auth/token')) return TOKEN
      if (request.url.endsWith('/refresh')) return { status: 401, body: {} }
      patched += 1
      return patched === 2 ? { status: 401, body: {} } : { status: 200, body: {} }
    }
    const view = open(items(27))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-relogin') !== null)
    press(view, 'ah-relogin')
    press(view, 'ah-login')
    await until(() => find(view, 'ah-push') !== null)
    expect(find(view, 'ah-push')?.textContent).toBe('Put 2 on My list')
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(JSON.parse(patches().at(-1)?.body ?? '').items).toHaveLength(2)
    view.unmount()
  })

  test('a browser login that ends after the sheet closed links nothing', async () => {
    let finish: (result: { type: string; url?: string }) => void = () => {}
    state.authPending = new Promise((resolve) => {
      finish = resolve
    })
    const view = open(items(1))
    await toLogin(view)
    press(view, 'ah-login')
    view.unmount()
    await act(async () =>
      finish({ type: 'success', url: 'appie://login-exit?code=late' }),
    )
    await settle()
    expect(state.requests).toEqual([])
    expect(state.stored).toBeNull()
  })

  test('nothing unchecked: nothing to send', async () => {
    state.stored = LINKED
    const view = open([])
    await until(() => find(view, 'ah-nothing') !== null)
    expect(disabled(view, 'ah-push')).toBe(true)
    view.unmount()
  })

  test('the review shows each item with its product or as text, by aisle', async () => {
    state.stored = LINKED
    state.products = [product('melk', 11, 'AH Halfvolle melk')]
    const view = open([
      item('appels', 'produce', { quantity: 6 }),
      item('melk', 'dairy', { quantity: 2, unit: 'pak' }),
      item('gehakt', 'meat_fish', { quantity: 500, unit: 'g' }),
    ])
    await until(() => find(view, 'ah-review') !== null)
    expect(find(view, 'ah-summary')?.textContent).toBe(
      '3 items to My list · 1 with a product · 2 as text',
    )
    expect(find(view, 'ah-item-melk')?.textContent).toContain(
      'AH Halfvolle melk · 1 l',
    )
    expect(find(view, 'ah-item-melk')?.getAttribute('aria-label')).toBe(
      'melk, quantity 2, AH Halfvolle melk · 1 l',
    )
    expect(find(view, 'ah-item-appels')?.textContent).toContain('As text · Choose product')
    expect(find(view, 'ah-item-appels')?.textContent).toContain('6×')
    const text = view.container.textContent ?? ''
    expect(text.indexOf(en.tasks.grocery.aisles.produce)).toBeLessThan(
      text.indexOf(en.tasks.grocery.aisles.dairy),
    )

    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(JSON.parse(patches()[0]?.body ?? '').items).toMatchObject([
      { description: 'appels', quantity: 6 },
      { description: 'melk', quantity: 2, productId: 11 },
      { description: '500 g gehakt', quantity: 1 },
    ])
    view.unmount()
  })

  test('until the products are known, nothing goes', async () => {
    state.stored = LINKED
    state.products = undefined
    const view = open(items(2))
    await until(() => find(view, 'ah-push') !== null)
    expect(disabled(view, 'ah-push')).toBe(true)
    expect(find(view, 'ah-summary')).toBeNull()
    view.unmount()
  })

  test('a row opens the picker in the same sheet, and the choice is the Group’s', async () => {
    state.stored = LINKED
    state.answer = (request) =>
      request.url.endsWith('/anonymous')
        ? { status: 200, body: { access_token: 'anon' } }
        : searchAnswer([
            { webshopId: 11, title: 'AH Halfvolle melk', salesUnitSize: '1 l' },
          ])
    const view = open([item('melk', 'dairy')])
    await until(() => find(view, 'ah-item-melk') !== null)
    press(view, 'ah-item-melk')
    expect(view.container.querySelector('h1')?.textContent).toBe('melk')
    await until(() => find(view, 'ah-product-11') !== null)
    press(view, 'ah-picker-choose')
    await until(() => find(view, 'ah-review') !== null)
    expect(state.writes).toEqual([
      [
        'set',
        {
          groupSlug: 'thuis',
          retailer: 'albert-heijn',
          itemTitle: 'melk',
          productId: 11,
          title: 'AH Halfvolle melk',
          unitSize: '1 l',
        },
      ],
    ])
    press(view, 'ah-item-melk')
    press(view, 'ah-back')
    expect(find(view, 'ah-review')).not.toBeNull()
    view.unmount()
  })

  test('while it sends, Cancel is off and the button counts the batches', async () => {
    state.stored = LINKED
    const releases: ((answer: AhResponse) => void)[] = []
    state.answer = () =>
      new Promise<AhResponse>((resolve) => {
        releases.push(resolve)
      }) as unknown as AhResponse
    const view = open(items(30))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => releases.length === 1)
    expect(find(view, 'ah-push')?.textContent).toBe('Sending… 0 of 30')
    expect(disabled(view, 'ah-push')).toBe(true)
    expect(disabled(view, 'sheet-close')).toBe(true)
    await act(async () => releases[0]?.({ status: 200, body: {} }))
    await until(() => releases.length === 2)
    expect(find(view, 'ah-push')?.textContent).toBe('Sending… 25 of 30')
    await act(async () => releases[1]?.({ status: 200, body: {} }))
    await until(() => find(view, 'ah-done') !== null)
    view.unmount()
  })

  test('done: a smaller sheet, the AH app, and this phone’s last push', async () => {
    state.stored = LINKED
    const view = open(items(3))
    await until(() => find(view, 'ah-push') !== null)
    const height = () => Number(find(view, 'sheet')?.dataset.height)
    expect(height()).toBe(0.92)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(height()).toBeLessThan(0.6)
    expect(view.container.textContent).toContain(words.doneBody)
    expect(state.lastPush).toEqual([
      ['list-1', { at: expect.any(Number), count: 3 }],
    ])
    expect(pushed).toHaveBeenCalledWith({ at: expect.any(Number), count: 3 })
    press(view, 'ah-open-app')
    expect(handed.opened).toEqual(['https://www.ah.nl/mijnlijst'])
    press(view, 'ah-done-close')
    expect(closed).toHaveBeenCalledOnce()
    view.unmount()
  })

  test('refused: AH’s own link for the products, text for the rest', async () => {
    state.stored = LINKED
    state.products = [
      product('melk', 11, 'AH Halfvolle melk'),
      product('kaas', 12, 'AH Jong belegen'),
    ]
    state.answer = () => ({ status: 503, body: null })
    const view = open([
      item('melk', 'dairy', { quantity: 2 }),
      item('kaas', 'dairy'),
      item('appels', 'produce', { quantity: 6 }),
    ])
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-failed') !== null)
    expect(view.container.textContent).toContain(words.failBody)
    expect(find(view, 'ah-partial')).toBeNull()
    expect(find(view, 'ah-open-1')?.textContent).toContain(
      'Open 2 products in the AH app',
    )
    press(view, 'ah-open-1')
    expect(handed.opened).toEqual([
      'https://www.ah.nl/mijnlijst/add-multiple?p=11:2&p=12:1',
    ])
    expect(find(view, 'ah-copy')?.textContent).toContain('Copy 1 item as text')
    press(view, 'ah-copy')
    expect(handed.copied).toEqual(['6 appels'])
    expect(state.lastPush).toEqual([])
    view.unmount()
  })

  test('more than 25 products: one link per part', async () => {
    state.stored = LINKED
    state.products = Array.from({ length: 26 }, (_, index) =>
      product(`item ${index}`, 100 + index, `Product ${index}`),
    )
    state.answer = () => ({ status: 503, body: null })
    const view = open(items(26))
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-failed') !== null)
    expect(find(view, 'ah-open-1')?.textContent).toContain('Open part 1 of 2')
    expect(find(view, 'ah-open-2')?.textContent).toContain('Open part 2 of 2')
    press(view, 'ah-open-2')
    expect(handed.opened).toEqual([
      'https://www.ah.nl/mijnlijst/add-multiple?p=125:1',
    ])
    // Everything has a product, so the text is the whole list.
    expect(find(view, 'ah-copy')?.textContent).toContain('Copy 26 items as text')
    view.unmount()
  })

  test('not linked: the link and the text work without a login', async () => {
    state.products = [product('melk', 11, 'AH Halfvolle melk')]
    const view = open([item('melk', 'dairy'), item('appels', 'produce')])
    await until(() => find(view, 'ah-unlinked') !== null)
    expect(view.container.textContent).toContain(
      'Then all 2 items go to My list at once, including those without a product.',
    )
    expect(view.container.textContent).toContain(words.notAh)
    press(view, 'ah-open-1')
    press(view, 'ah-copy')
    expect(handed.opened).toEqual([
      'https://www.ah.nl/mijnlijst/add-multiple?p=11:1',
    ])
    expect(handed.copied).toEqual(['appels'])
    expect(state.requests).toEqual([])
    press(view, 'ah-link')
    press(view, 'ah-back')
    expect(find(view, 'ah-unlinked')).not.toBeNull()
    view.unmount()
  })

  test('offline: nothing can be sent, the text can still be copied', async () => {
    state.stored = LINKED
    state.online = false
    state.products = [product('melk', 11, 'AH Halfvolle melk')]
    const view = open([item('melk', 'dairy'), item('appels', 'produce')])
    await until(() => find(view, 'ah-push') !== null)
    expect(find(view, 'ah-push')?.textContent).toBe(words.offline)
    expect(disabled(view, 'ah-push')).toBe(true)
    expect(find(view, 'ah-open-1')).toBeNull()
    press(view, 'ah-copy')
    expect(handed.copied).toEqual(['melk\nappels'])
    view.unmount()
  })

  test('a small phone gives the short pages more of its screen', async () => {
    phone.height = 667
    const view = open(items(1))
    await until(() => find(view, 'ah-unlinked') !== null)
    const height = Number(find(view, 'sheet')?.dataset.height)
    expect(height * 667).toBeCloseTo(595)
    view.unmount()
  })

  test('the largest text: every page is tall, so nothing is cut off', async () => {
    phone.fontScale = 3
    const view = open(items(1))
    await until(() => find(view, 'ah-unlinked') !== null)
    expect(find(view, 'sheet')?.dataset.height).toBe('0.92')
    view.unmount()
  })

  test('the largest text: the button ends the list instead of covering it', async () => {
    state.stored = LINKED
    const pinned = async () => {
      const view = open(items(3))
      await until(() => find(view, 'ah-push') !== null)
      const inside = find(view, 'ah-review')?.contains(find(view, 'ah-push'))
      view.unmount()
      return !inside
    }
    expect(await pinned()).toBe(true)
    phone.fontScale = 3
    expect(await pinned()).toBe(false)
  })

  describe('what is already on My list', () => {
    /** A Mijn lijst that merges by text, as AH does. */
    const ahList = (
      lines: string[],
      refuse: (request: AhRequest, removing: boolean) => AhResponse | null = () =>
        null,
    ) => {
      const list = new Set(lines)
      state.stored = LINKED
      state.answer = (request) => {
        if (request.url.includes('/auth/')) return TOKEN
        const sent: { description: string; quantity: number }[] =
          request.method === 'PATCH' ? JSON.parse(request.body ?? '').items : []
        const refused = refuse(request, sent[0]?.quantity === 0)
        if (refused) return refused
        for (const each of sent)
          if (each.quantity === 0) list.delete(each.description)
          else list.add(each.description)
        return {
          status: 200,
          body: { items: [...list].map((description) => ({ description })) },
        }
      }
      return list
    }
    const old = (count: number) =>
      Array.from({ length: count }, (_, index) => `old ${index}`)
    const openEmptying = async (list: readonly NaarAhItem[]) => {
      const view = open(list)
      await until(() => find(view, 'ah-empty') !== null)
      press(view, 'ah-empty')
      press(view, 'ah-push')
      return view
    }
    const confirm = () => act(async () => state.asked.at(-1)?.onConfirm())

    test('stays by default: nothing is read, asked or removed', async () => {
      const list = ahList(old(2))
      const view = open(items(1))
      await until(() => find(view, 'ah-keep') !== null)
      expect(find(view, 'ah-keep')?.getAttribute('aria-selected')).toBe('true')
      press(view, 'ah-push')
      await until(() => find(view, 'ah-done') !== null)
      expect([...list]).toEqual(['old 0', 'old 1', 'item 0'])
      expect(state.requests.map((request) => request.method)).toEqual(['PATCH'])
      expect(state.asked).toEqual([])
      expect(view.container.textContent).toContain(words.doneKept)
      view.unmount()
    })

    test('empty: asks with the count, then removes, then sends', async () => {
      const list = ahList(old(30))
      const view = await openEmptying(items(2))
      await until(() => state.asked.length === 1)
      expect(state.asked[0]?.message).toContain('30 items on My list')
      // Only read so far, and Cancel leaves it there.
      expect(patches()).toEqual([])
      expect(find(view, 'ah-review')).not.toBeNull()
      act(() => state.asked[0]?.onConfirm())
      // A screen reader can still reach the choice; it no longer changes.
      press(view, 'ah-keep')
      await until(() => find(view, 'ah-done') !== null)
      expect([...list]).toEqual(['item 0', 'item 1'])
      expect(view.container.textContent).toContain(
        '30 items were removed from My list first.',
      )
      expect(view.container.textContent).not.toContain(words.doneKept)
      view.unmount()
    })

    test('empty, with nothing on it: sends without asking', async () => {
      ahList([])
      const view = await openEmptying(items(1))
      await until(() => find(view, 'ah-done') !== null)
      expect(state.asked).toEqual([])
      expect(view.container.textContent).not.toContain('removed')
      view.unmount()
    })

    test('the list cannot be read: nothing is removed or sent', async () => {
      ahList(old(2), () => ({ status: 503, body: null }))
      const view = await openEmptying(items(1))
      await until(() => find(view, 'ah-failed') !== null)
      expect(find(view, 'ah-failed')?.textContent).toBe(words.emptyFailTitle)
      expect(state.asked).toEqual([])
      expect(patches()).toEqual([])
      view.unmount()
    })

    test('the clear fails: nothing is sent, and Retry asks again', async () => {
      let down = true
      const list = ahList(old(30), (_request, removing) =>
        removing && down && patches().length === 2
          ? { status: 503, body: null }
          : null,
      )
      const view = await openEmptying(items(1))
      await until(() => state.asked.length === 1)
      await confirm()
      await until(() => find(view, 'ah-failed') !== null)
      expect(find(view, 'ah-failed')?.textContent).toBe(words.emptyFailTitle)
      expect(view.container.textContent).toContain(words.emptyFailBody)
      expect(list.has('item 0')).toBe(false)
      expect(find(view, 'ah-relogin')).toBeNull()

      down = false
      press(view, 'ah-retry')
      press(view, 'ah-push')
      await until(() => state.asked.length === 2)
      expect(state.asked[1]?.message).toContain('5 items on My list')
      await confirm()
      await until(() => find(view, 'ah-done') !== null)
      expect([...list]).toEqual(['item 0'])
      view.unmount()
    })

    test('a 401 while emptying refreshes once, and the push uses that', async () => {
      const list = ahList(old(1), (request, removing) =>
        removing && request.headers.Authorization === 'Bearer access-1'
          ? { status: 401, body: {} }
          : null,
      )
      const view = await openEmptying(items(1))
      await until(() => state.asked.length === 1)
      await confirm()
      await until(() => find(view, 'ah-done') !== null)
      expect([...list]).toEqual(['item 0'])
      expect(patches().at(-1)?.headers.Authorization).toBe('Bearer access-2')
      expect(
        state.requests.filter((r) => r.url.endsWith('/refresh')),
      ).toHaveLength(1)
      expect(state.stored).toMatchObject({ accessToken: 'access-2' })
      view.unmount()
    })

    test('a login AH refuses while emptying asks for a new one', async () => {
      const list = ahList(old(1), (_request, removing) =>
        removing ? { status: 401, body: {} } : null,
      )
      const view = await openEmptying(items(1))
      await until(() => state.asked.length === 1)
      await confirm()
      await until(() => find(view, 'ah-failed') !== null)
      expect(find(view, 'ah-failed')?.textContent).toBe(words.emptyFailTitle)
      expect(find(view, 'ah-relogin')).not.toBeNull()
      expect([...list]).toEqual(['old 0'])
      view.unmount()
    })

    test('emptied, then a push part way: Retry never empties what went', async () => {
      let sends = 0
      const list = ahList(old(1), (request, removing) =>
        request.method === 'PATCH' && !removing && ++sends === 2
          ? { status: 503, body: null }
          : null,
      )
      const view = await openEmptying(items(27))
      await until(() => state.asked.length === 1)
      await confirm()
      await until(() => find(view, 'ah-failed') !== null)
      expect(find(view, 'ah-failed')?.textContent).toBe(words.failTitle)
      expect(find(view, 'ah-partial')?.textContent).toBe(
        '25 of 27 are on My list.',
      )
      expect(find(view, 'ah-emptied')?.textContent).toBe(
        '1 item was removed from My list first.',
      )
      press(view, 'ah-retry')
      expect(find(view, 'ah-empty')).toBeNull()
      press(view, 'ah-push')
      await until(() => find(view, 'ah-done') !== null)
      expect(state.asked).toHaveLength(1)
      expect(list.size).toBe(27)
      view.unmount()
    })

    test('a yes after the sheet closed removes nothing', async () => {
      ahList(old(1))
      const view = await openEmptying(items(1))
      await until(() => state.asked.length === 1)
      view.unmount()
      await confirm()
      await settle()
      expect(patches()).toEqual([])
    })

    test('a list that lands after the sheet closed asks nothing', async () => {
      ahList(old(1))
      let release: (response: AhResponse) => void = () => {}
      state.answer = () =>
        new Promise<AhResponse>((resolve) => {
          release = resolve
        }) as unknown as AhResponse
      const view = await openEmptying(items(1))
      await until(() => state.requests.length === 1)
      expect(find(view, 'ah-push')?.textContent).toBe(words.reading)
      expect(disabled(view, 'sheet-close')).toBe(true)
      view.unmount()
      await act(async () =>
        release({ status: 200, body: { items: [{ description: 'old' }] } }),
      )
      await settle()
      expect(state.asked).toEqual([])
    })
  })

  test('in Dutch', async () => {
    phone.locale = 'nl'
    state.stored = LINKED
    const view = open(items(3))
    await until(() => find(view, 'ah-push') !== null)
    expect(view.container.querySelector('h1')?.textContent).toBe('Naar AH')
    expect(find(view, 'ah-push')?.textContent).toBe('Zet 3 op Mijn lijst')
    expect(find(view, 'ah-summary')?.textContent).toBe(
      '3 items naar Mijn lijst · 0 met product · 3 als tekst',
    )
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(view.container.textContent).toContain(nl.tasks.grocery.ah.doneBody)
    view.unmount()
  })
})
