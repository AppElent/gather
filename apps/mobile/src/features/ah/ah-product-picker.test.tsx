// @vitest-environment jsdom
/**
 * The AH product picker (APP-1185) against a mocked AH: the top five with
 * price and Bonus, loading, nothing found, offline, a refusal, plain text,
 * and Stop linking from the item's own screen.
 */
import type { AhRequest, AhResponse } from '@gather/core/grocery-ah'
import { act } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { mount, settle, until } from '../../testing/dom'
import {
  disabled,
  find,
  phone,
  press,
  resetPhone,
  searchAnswer,
  type as typeIn,
} from './ah-stubs'

const words = en.tasks.grocery.ah
const state = vi.hoisted(() => ({
  online: true,
  answer: (_request: AhRequest): AhResponse | Promise<AhResponse> => ({
    status: 200,
    body: {},
  }),
  searches: [] as string[],
  writes: [] as [string, Record<string, unknown>][],
  refuse: false,
}))

vi.mock('react-native', async () => (await import('./ah-stubs')).reactNativeStub())
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('../../components/NativeSheet', async () =>
  (await import('./ah-stubs')).nativeSheetStub(),
)
vi.mock('../../components/SearchField', async () =>
  (await import('./ah-stubs')).searchFieldStub(),
)
vi.mock('../../ui/button', async () => (await import('./ah-stubs')).buttonStub())
vi.mock('../../ui/inset-list', async () =>
  (await import('./ah-stubs')).insetListStub(),
)
vi.mock('../../theme/tokens', async () =>
  (await import('./ah-stubs')).tokensStub(),
)
vi.mock('../../theme/icons', async () => (await import('./ah-stubs')).iconsStub())
vi.mock('../../feedback/haptics', async () =>
  (await import('./ah-stubs')).hapticsStub(),
)
vi.mock('../../i18n', async () => (await import('./ah-stubs')).i18nStub())
vi.mock('../../group/GroupProvider', async () =>
  (await import('./ah-stubs')).groupStub(),
)
vi.mock('../../convex/api', () => ({
  api: { groceryRetailerProducts: { get: 'get', set: 'set', remove: 'remove' } },
}))
vi.mock('../../convex/queries', () => ({ useQuery: () => undefined }))
vi.mock('convex/react', () => ({
  useConvexConnectionState: () => ({ isWebSocketConnected: state.online }),
  useMutation: (name: string) => async (args: Record<string, unknown>) => {
    if (state.refuse) throw new Error('no')
    state.writes.push([name, args])
  },
}))
vi.mock('./ah-session-store', () => ({ ahInstallationId: async () => 'install' }))
vi.mock('./ah-transport', () => ({
  ahHosts: () => ({ api: 'https://mock.test', login: 'https://mock.test' }),
  fetchAh: async (request: AhRequest) => {
    if (request.url.endsWith('/anonymous'))
      return { status: 200, body: { access_token: 'anon' } }
    state.searches.push(new URL(request.url).searchParams.get('query') ?? '')
    return state.answer(request)
  },
}))

import { AhProductPicker, AhProductSheet } from './ah-product-picker'

const MELK = searchAnswer(
  [
    {
      webshopId: 11,
      title: 'AH Halfvolle melk',
      salesUnitSize: '1 l',
      price: 1.09,
      isBonus: true,
    },
    { webshopId: 12, title: 'AH Volle melk', salesUnitSize: '1 l', price: 1.19 },
    ...[13, 14, 15, 16].map((webshopId) => ({
      webshopId,
      title: `Melk en nog iets ${webshopId}`,
      salesUnitSize: '',
    })),
  ],
  30,
)
const CHOSEN = {
  name: 'melk',
  productId: 12,
  title: 'AH Volle melk',
  unitSize: '1 l',
  chosenBy: 'Sanne',
}
const done = vi.fn()
const open = (current: typeof CHOSEN | null = null) =>
  mount(
    <AhProductPicker item={{ title: 'melk' }} current={current} onDone={done} />,
  )
type View = ReturnType<typeof mount>
const selected = (view: View) =>
  [...view.container.querySelectorAll<HTMLElement>('[aria-selected="true"]')].map(
    (row) => row.dataset.testid,
  )

beforeEach(() => {
  resetPhone()
  done.mockClear()
  state.online = true
  state.answer = () => MELK
  state.searches = []
  state.writes = []
  state.refuse = false
})

describe('AhProductPicker', () => {
  test('the best five with size, price and Bonus; the first one is picked', async () => {
    const view = open()
    expect(find(view, 'ah-picker-loading')).not.toBeNull()
    expect(disabled(view, 'ah-picker-choose')).toBe(true)
    await until(() => find(view, 'ah-product-11') !== null)
    expect(state.searches).toEqual(['melk'])
    expect(
      view.container.querySelectorAll('[data-testid^="ah-product-"]'),
    ).toHaveLength(5)
    expect(view.container.textContent).toContain('5 of 30')
    expect(find(view, 'ah-product-11')?.getAttribute('aria-label')).toBe(
      'AH Halfvolle melk, 1 l · €1.09, Bonus',
    )
    expect(selected(view)).toEqual(['ah-product-11'])
    expect(view.container.textContent).toContain(
      'Your choice applies to melk across Thuis.',
    )
    press(view, 'ah-product-12')
    expect(selected(view)).toEqual(['ah-product-12'])
    press(view, 'ah-picker-choose')
    await until(() => done.mock.calls.length === 1)
    expect(state.writes).toEqual([
      [
        'set',
        {
          groupSlug: 'thuis',
          retailer: 'albert-heijn',
          itemTitle: 'melk',
          productId: 12,
          title: 'AH Volle melk',
          unitSize: '1 l',
        },
      ],
    ])
    view.unmount()
  })

  test('opens on the Group’s choice, and choosing it again writes nothing', async () => {
    const view = open(CHOSEN)
    await until(() => find(view, 'ah-product-12') !== null)
    expect(selected(view)).toEqual(['ah-product-12'])
    press(view, 'ah-picker-choose')
    expect(done).toHaveBeenCalledOnce()
    expect(state.writes).toEqual([])
    view.unmount()
  })

  test('Send as text forgets the Group’s product', async () => {
    const view = open(CHOSEN)
    await until(() => find(view, 'ah-product-12') !== null)
    press(view, 'ah-picker-text')
    press(view, 'ah-picker-choose')
    await until(() => done.mock.calls.length === 1)
    expect(state.writes).toEqual([
      [
        'remove',
        { groupSlug: 'thuis', retailer: 'albert-heijn', itemTitle: 'melk' },
      ],
    ])
    view.unmount()
  })

  test('nothing found says for what, and Clear empties the field', async () => {
    state.answer = () => searchAnswer([])
    const view = open()
    await until(() => find(view, 'ah-picker-none') !== null)
    expect(find(view, 'ah-picker-none')?.textContent).toContain(
      'No AH product for "melk"',
    )
    press(view, 'ah-picker-clear')
    expect(find(view, 'ah-picker-search')?.dataset.value).toBe('')
    expect(find(view, 'ah-picker-none')).toBeNull()
    expect(disabled(view, 'ah-picker-choose')).toBe(true)
    state.answer = () => MELK
    typeIn(view, 'ah-picker-search', 'volle melk')
    expect(find(view, 'ah-picker-loading')).not.toBeNull()
    await until(() => find(view, 'ah-product-12') !== null)
    expect(state.searches).toEqual(['melk', 'volle melk'])
    view.unmount()
  })

  test('the text choice shows the words AH gets, weight included', async () => {
    const view = mount(
      <AhProductPicker
        item={{ title: 'gehakt', quantity: 500, unit: 'g' }}
        current={null}
        onDone={done}
      />,
    )
    await until(() => find(view, 'ah-product-11') !== null)
    expect(find(view, 'ah-picker-text')?.textContent).toContain(
      '"500 g gehakt" goes on My list as text',
    )
    view.unmount()
  })

  test('the largest text: the button ends the list instead of covering it', () => {
    const pinned = () => {
      const view = open()
      const inside = find(view, 'ah-picker')?.contains(
        find(view, 'ah-picker-choose'),
      )
      view.unmount()
      return !inside
    }
    expect(pinned()).toBe(true)
    phone.fontScale = 3
    expect(pinned()).toBe(false)
  })

  test('offline there is only text, and it is picked', async () => {
    state.online = false
    const view = open()
    expect(find(view, 'ah-picker-offline')?.textContent).toContain(
      'Until then melk is sent as text.',
    )
    expect(selected(view)).toEqual(['ah-picker-text'])
    expect(state.searches).toEqual([])
    press(view, 'ah-picker-choose')
    expect(done).toHaveBeenCalledOnce()
    expect(state.writes).toEqual([])
    view.unmount()
  })

  test('an answer Gather cannot read can be tried again', async () => {
    state.answer = () => ({ status: 500, body: null })
    const view = open()
    await until(() => find(view, 'ah-picker-failed') !== null)
    state.answer = () => MELK
    press(view, 'ah-picker-retry')
    expect(find(view, 'ah-picker-loading')).not.toBeNull()
    await until(() => find(view, 'ah-product-11') !== null)
    view.unmount()
  })

  test('an answer to older words is dropped', async () => {
    let answerFirst: (answer: AhResponse) => void = () => {}
    state.answer = () =>
      new Promise((resolve) => {
        answerFirst = resolve
      })
    const view = open()
    await until(() => state.searches.length === 1)
    typeIn(view, 'ah-picker-search', 'kaas')
    await act(async () => answerFirst(MELK))
    await settle()
    expect(find(view, 'ah-product-11')).toBeNull()
    expect(find(view, 'ah-picker-loading')).not.toBeNull()
    view.unmount()
  })

  test('a choice that does not save stays open and says so', async () => {
    const view = open()
    await until(() => find(view, 'ah-product-11') !== null)
    state.refuse = true
    press(view, 'ah-picker-choose')
    await until(
      () =>
        view.container.textContent?.includes(en.common.errors.didNotWork) ??
        false,
    )
    expect(done).not.toHaveBeenCalled()
    expect(disabled(view, 'ah-picker-choose')).toBe(false)
    view.unmount()
  })
})

test('the item’s own sheet can stop linking the product', async () => {
  phone.locale = 'nl'
  const view = mount(
    <AhProductSheet item={{ title: 'melk' }} current={CHOSEN} onClose={done} />,
  )
  expect(view.container.querySelector('h1')?.textContent).toBe('melk')
  expect(find(view, 'ah-picker-unlink')?.textContent).toBe('Niet meer koppelen')
  press(view, 'ah-picker-unlink')
  await until(() => done.mock.calls.length === 1)
  expect(state.writes[0]?.[0]).toBe('remove')
  view.unmount()

  const none = mount(
    <AhProductSheet item={{ title: 'melk' }} current={null} onClose={done} />,
  )
  expect(find(none, 'ah-picker-unlink')).toBeNull()
  expect(words.unlinkProduct).toBe('Stop linking')
  none.unmount()
})
