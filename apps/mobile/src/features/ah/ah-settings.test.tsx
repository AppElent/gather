// @vitest-environment jsdom
/**
 * Naar AH outside its sheet (APP-1185): the Store setting and the Member's AH
 * account in Groceries' settings, the store New list fills in from the name,
 * the AH product on an item's card, and the list's action row.
 */
import type { AhRequest, AhResponse } from '@gather/core/grocery-ah'
import { act, createElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import type { TaskList } from '../../modules/tasks/types'
import { mount, until } from '../../testing/dom'
import { find, phone, press, resetPhone, type as typeIn } from './ah-stubs'

const words = en.tasks.grocery.ah
const state = vi.hoisted(() => ({
  stored: null as null | Record<string, unknown>,
  confirm: null as null | (() => void),
  retailer: null as 'albert-heijn' | null,
  provider: 'local',
  set: [] as unknown[][],
  created: [] as Record<string, unknown>[],
  pushed: [] as unknown[],
  refuse: false,
  /** More of the Group's lists, by kind, beside the AH list. */
  otherLists: [] as { _id: string; name: string; kind: string }[],
  listsLoading: false,
}))

vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1' }) }))
vi.mock('react-native', async () => ({
  ...(await import('./ah-stubs')).reactNativeStub(),
  TextInput: (await import('./ah-stubs')).fieldStub().Field,
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }))
vi.mock('expo-router', () => ({
  useRouter: () => ({ push: (href: unknown) => state.pushed.push(href) }),
  useIsFocused: () => true,
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('expo-router/react-navigation', async () => {
  const { createContext } = await import('react')
  return { HeaderHeightContext: createContext<number | undefined>(undefined) }
})
vi.mock('@expo/ui/community/menu', () => ({
  MenuView: ({
    actions,
    onPressAction,
    children,
  }: {
    actions: { id: string; state: string }[]
    onPressAction: (event: { nativeEvent: { event: string } }) => void
    children: ReactNode
  }) =>
    createElement(
      'div',
      null,
      children,
      actions.map((action) =>
        createElement('button', {
          type: 'button',
          key: action.id,
          'data-testid': `menu-${action.id}`,
          'data-state': action.state,
          onClick: () => onPressAction({ nativeEvent: { event: action.id } }),
        }),
      ),
    ),
}))
vi.mock('../../components/NativeSheet', async () => {
  const { NativeSheet } = (await import('./ah-stubs')).nativeSheetStub()
  return {
    NativeSheet: (
      props: Parameters<typeof NativeSheet>[0] & {
        confirm?: { testID: string; onPress: () => void }
      },
    ) =>
      createElement(
        'div',
        null,
        createElement(NativeSheet, props),
        props.confirm
          ? createElement('button', {
              type: 'button',
              'data-testid': props.confirm.testID,
              onClick: props.confirm.onPress,
            })
          : null,
      ),
  }
})
vi.mock('../../ui/button', async () => (await import('./ah-stubs')).buttonStub())
vi.mock('../../ui/field', async () => (await import('./ah-stubs')).fieldStub())
vi.mock('../../ui/inset-list', async () =>
  (await import('./ah-stubs')).insetListStub(),
)
vi.mock('../../ui/module-tile', async () =>
  (await import('./ah-stubs')).tileStub(),
)
vi.mock('../../ui/settings-page', () => ({
  SettingsPage: ({ children }: { children: ReactNode }) => children,
  SettingsNote: ({ children }: { children: ReactNode }) => children,
  SettingsSwitchRow: () => null,
  SettingsGroup: (props: {
    title: string
    footer: string
    children: ReactNode
  }) =>
    createElement(
      'fieldset',
      null,
      props.title,
      props.children,
      createElement('small', null, props.footer),
    ),
}))
vi.mock('../../ui/completed-section', () => ({ CompletedSection: () => null }))
vi.mock('../../theme/tokens', async () =>
  (await import('./ah-stubs')).tokensStub(),
)
vi.mock('../../theme/icons', async () => (await import('./ah-stubs')).iconsStub())
vi.mock('../../feedback/haptics', async () =>
  (await import('./ah-stubs')).hapticsStub(),
)
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: (options: { onConfirm: () => void }) => {
    state.confirm = options.onConfirm
  },
}))
vi.mock('../../i18n', async () => (await import('./ah-stubs')).i18nStub())
vi.mock('../../group/GroupProvider', async () =>
  (await import('./ah-stubs')).groupStub(),
)
vi.mock('../../prefs/localPreference', () => ({
  PREFERENCE_KEYS: {},
  lastGroceryListKey: () => 'last',
  readPreference: () => null,
}))
vi.mock('../../observability/native-presentation', () => ({
  openAuthSessionAsync: async () => ({
    type: 'success',
    url: 'appie://login-exit?code=c-1',
  }),
}))
vi.mock('../../observability/report', () => ({ reportAhLogin: () => {} }))
vi.mock('./ah-products', () => ({
  ahProductLine: (product: { title: string; unitSize: string }) =>
    `${product.title} · ${product.unitSize}`,
}))
vi.mock('./ah-session-store', () => ({
  loadAhSession: async () => state.stored,
  saveAhSession: async (session: Record<string, unknown>) => {
    state.stored = session
  },
  clearAhSession: async () => {
    state.stored = null
  },
  ahInstallationId: async () => 'install-1',
}))
vi.mock('./ah-transport', () => ({
  ahHosts: () => ({ api: 'https://mock.test', login: 'https://mock.test' }),
  fetchAh: async (_request: AhRequest): Promise<AhResponse> => ({
    status: 200,
    body: { access_token: 'a', refresh_token: 'r', expires_in: 604800 },
  }),
}))
vi.mock('../../ui/sheet-drafts', () => ({
  useSheetDraft: () => ({
    kept: null,
    track: () => {},
    gone: () => false,
    failed: () => {},
  }),
}))
vi.mock('../../modules/tasks/icons', () => ({
  TASK_LIST_GLYPHS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../modules/tasks/listFace', () => ({
  ColorSwatches: () => null,
  IconChoices: () => null,
}))
vi.mock('../../modules/moduleDestination', () => ({
  moduleHref: (path: string) => path,
}))
vi.mock('../../modules/tasks/GrocerySuggestions', () => ({
  SuggestionStrip: () => null,
}))
vi.mock('../../modules/tasks/GroceryWaitingSection', () => ({
  GroceryWaitingSection: () => null,
}))
vi.mock('../../modules/tasks/store', () => ({
  useTaskLists: () => state.listsLoading ? undefined : [
    {
      _id: 'list-1',
      name: 'AH',
      provider: state.provider,
      grocery: true,
      writable: true,
      order: 0,
      suggestionsOff: false,
      retailer: state.retailer,
    },
    ...state.otherLists,
  ],
  useTaskActions: () => ({
    setRetailer: async (...args: unknown[]) => {
      state.set.push(args)
      if (state.refuse) throw new Error('no')
    },
    createList: async (list: Record<string, unknown>) => {
      state.created.push(list)
      return 'new-list'
    },
  }),
}))

import { GroceriesSettingsScreen } from '../../modules/kitchen/GroceriesSettingsScreen'
import { GroceryListBody } from '../../modules/tasks/GroceryListBody'
import { NewListSheet } from '../../modules/tasks/NewListSheet'
import { AhItemRow } from './ah-item-row'

const SESSION = {
  userId: 'user_1',
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: Date.now() + 86_400_000,
  linkedAt: new Date(2026, 11, 4, 12).getTime(),
}

beforeEach(() => {
  resetPhone()
  state.stored = null
  state.confirm = null
  state.retailer = null
  state.provider = 'local'
  state.set = []
  state.created = []
  state.pushed = []
  state.refuse = false
  state.otherLists = []
  state.listsLoading = false
})

describe('Groceries settings', () => {
  const open = () =>
    mount(<GroceriesSettingsScreen door="all" listId="list-1" />)

  test('the list’s store is picked from the row, and shows before it is saved', async () => {
    const view = open()
    expect(find(view, 'groceries-settings-store')?.textContent).toBe('StoreNone')
    expect(view.container.textContent).not.toContain(words.account)
    expect(view.container.textContent).not.toContain(words.storeFooter)
    press(view, 'menu-none')
    expect(state.set).toEqual([])
    press(view, 'menu-albert-heijn')
    expect(state.set).toEqual([['list-1', 'albert-heijn']])
    expect(find(view, 'groceries-settings-store')?.textContent).toBe(
      'StoreAlbert Heijn',
    )
    await until(
      () => find(view, 'groceries-settings-store')?.textContent === 'StoreNone',
    )
    view.unmount()
  })

  test('the largest text: the store goes under its title, not beside it', () => {
    state.retailer = 'albert-heijn'
    phone.fontScale = 3
    const view = open()
    const row = find(view, 'groceries-settings-store')
    expect(row?.querySelector('b')?.textContent).toBe('Store')
    expect(row?.querySelector('i')?.textContent).toBe('Albert Heijn')
    expect(row?.textContent).toBe('StoreAlbert Heijn')
    view.unmount()
  })

  test('None takes the store off', () => {
    state.retailer = 'albert-heijn'
    const view = open()
    expect(view.container.textContent).toContain(words.storeFooter)
    press(view, 'menu-none')
    expect(state.set).toEqual([['list-1', null]])
    view.unmount()
  })

  test('a linked list has no store', () => {
    state.provider = 'todoist'
    const view = open()
    expect(find(view, 'groceries-settings-store')).toBeNull()
    view.unmount()
  })

  test('links the AH account, says since when, and unlinks after asking', async () => {
    state.retailer = 'albert-heijn'
    const view = open()
    await until(() => find(view, 'ah-account-link') !== null)
    expect(view.container.textContent).toContain(
      'Nobody else in Thuis sees your AH account.',
    )
    press(view, 'ah-account-link')
    // The login page left scrolled down to its last button.
    const scroll = (id: string) =>
      find(view, id)?.parentElement?.parentElement as HTMLElement
    scroll('ah-login-trouble').scrollTop = 400
    press(view, 'ah-login-trouble')
    expect(scroll('ah-paste-field').scrollTop).toBe(0)
    press(view, 'sheet-close')
    expect(find(view, 'ah-paste-field')).toBeNull()

    press(view, 'ah-account-link')
    press(view, 'ah-login')
    await until(() => find(view, 'ah-account-linked') !== null)
    expect(find(view, 'sheet')).toBeNull()
    expect(state.stored).toMatchObject({ userId: 'user_1', accessToken: 'a' })

    expect(find(view, 'ah-account-unlink')?.getAttribute('aria-label')).toBe(
      words.unlinkLabel,
    )
    press(view, 'ah-account-unlink')
    expect(state.stored).not.toBeNull()
    act(() => state.confirm?.())
    expect(state.stored).toBeNull()
    expect(find(view, 'ah-account-link')).not.toBeNull()
    view.unmount()
  })

  test('a linked phone, in Dutch', async () => {
    phone.locale = 'nl'
    state.retailer = 'albert-heijn'
    state.stored = SESSION
    const view = open()
    await until(() => find(view, 'ah-account-linked') !== null)
    expect(find(view, 'ah-account-linked')?.textContent).toBe(
      'GekoppeldOp deze telefoon sinds 4 december',
    )
    view.unmount()
  })
})

describe('New list', () => {
  const open = () =>
    mount(
      <NewListSheet
        initialKind="groceries"
        onClose={() => {}}
        onCreated={() => {}}
      />,
    )
  const create = async (view: ReturnType<typeof open>) => {
    press(view, 'new-list-create')
    await until(() => state.created.length === 1)
    return state.created[0]
  }

  test.each(['AH', 'Albert Heijn'])('"%s" is for Albert Heijn', async (name) => {
    const view = open()
    expect(find(view, 'new-list-store')?.textContent).toBe('StoreNone')
    typeIn(view, 'new-list-name', name)
    expect(find(view, 'new-list-store')?.textContent).toBe('StoreAlbert Heijn')
    expect(await create(view)).toMatchObject({ name, retailer: 'albert-heijn' })
    view.unmount()
  })

  test('the Member’s own choice holds, whatever the name', async () => {
    const view = open()
    typeIn(view, 'new-list-name', 'AH')
    press(view, 'menu-none')
    typeIn(view, 'new-list-name', 'Albert Heijn')
    expect(find(view, 'new-list-store')?.textContent).toBe('StoreNone')
    expect(await create(view)).not.toHaveProperty('retailer')
    view.unmount()
  })

  test('only a grocery list has a store', async () => {
    const view = open()
    typeIn(view, 'new-list-name', 'AH')
    press(view, 'new-list-kind-plain')
    expect(find(view, 'new-list-store')).toBeNull()
    expect(await create(view)).not.toHaveProperty('retailer')
    view.unmount()
  })
})

describe('the item’s AH product', () => {
  const product = {
    name: 'melk',
    productId: 11,
    title: 'AH Halfvolle melk',
    unitSize: '1 l',
    chosenBy: 'Sanne' as string | null,
  }
  test.each([
    ['who chose it', product, 'AH Halfvolle melk · 1 l · chosen by Sanne'],
    ['an account that is gone', { ...product, chosenBy: null }, 'AH Halfvolle melk · 1 l'],
    ['nothing chosen', null, words.itemProductNone],
  ])('%s', (_name, chosen, meta) => {
    const pressed = vi.fn()
    const view = mount(<AhItemRow product={chosen} loaded onPress={pressed} />)
    const row = find(view, 'detail-ah-product')
    expect(row?.textContent).toBe(`AH product${meta}`)
    expect(row?.getAttribute('aria-label')).toBe(`AH product, ${meta}`)
    press(view, 'detail-ah-product')
    expect(pressed).toHaveBeenCalledOnce()
    view.unmount()
  })
})

describe('the list’s action row', () => {
  const list = {
    id: 'list-1',
    writable: true,
    aisleOrder: null,
    checkedClearedAt: null,
  } as TaskList
  const open = (more: Partial<Parameters<typeof GroceryListBody>[0]> = {}) =>
    mount(
      <GroceryListBody
        list={list}
        tasks={[]}
        today="2026-12-10"
        row={() => null}
        empty={null}
        lingering={new Set()}
        onUndoable={() => {}}
        onOpen={() => {}}
        onItemAction={() => {}}
        {...more}
      />,
    )
  const pills = (view: ReturnType<typeof open>) =>
    ['grocery-shop', 'grocery-naar-ah', 'grocery-in-stock', 'grocery-recent'].filter(
      (id) => find(view, id),
    )

  test('without a store: as it was', () => {
    const view = open({ lastPush: { at: Date.now(), count: 2 } })
    expect(pills(view)).toEqual([
      'grocery-shop',
      'grocery-in-stock',
      'grocery-recent',
    ])
    expect(find(view, 'grocery-last-push')).toBeNull()
    view.unmount()
  })

  test('for Albert Heijn: Naar AH in Recent’s place, and the last push', () => {
    const onNaarAh = vi.fn()
    const view = open({ onNaarAh })
    expect(pills(view)).toEqual([
      'grocery-shop',
      'grocery-naar-ah',
      'grocery-in-stock',
    ])
    expect(find(view, 'grocery-last-push')).toBeNull()
    expect(find(view, 'grocery-naar-ah')?.getAttribute('aria-label')).toBe(
      words.pushLabel,
    )
    press(view, 'grocery-naar-ah')
    expect(onNaarAh).toHaveBeenCalledOnce()
    view.unmount()

    phone.locale = 'nl'
    const after = open({
      onNaarAh,
      lastPush: { at: new Date().setHours(0, 0, 0, 0), count: 12 },
    })
    expect(find(after, 'grocery-last-push')?.textContent).toMatch(
      /^Op Mijn lijst gezet · vandaag 0?0:00 · 12 items$/,
    )
    after.unmount()
  })

  test('on a small phone Shop is down to its word, so three pills fit', () => {
    const icon = (more?: Parameters<typeof open>[0]) => {
      const view = open(more)
      const cart = find(view, 'grocery-shop')?.querySelector('[data-icon]')
      view.unmount()
      return cart != null
    }
    expect(icon({ onNaarAh: () => {} })).toBe(true)
    phone.width = 375
    expect(icon({ onNaarAh: () => {} })).toBe(false)
    expect(icon()).toBe(true)
  })
})

describe('New chores list (APP-2234)', () => {
  const open = () =>
    mount(
      <NewListSheet
        initialKind="chores"
        onClose={() => {}}
        onCreated={() => {}}
      />,
    )
  const switchOn = (view: ReturnType<typeof open>) =>
    find(view, 'new-list-starters')?.getAttribute('aria-checked')
  const create = async (view: ReturnType<typeof open>) => {
    press(view, 'new-list-create')
    await until(() => state.created.length === 1)
    return state.created[0] as { starterSections: unknown[] }
  }

  test('the Group’s first chores list starts with the sample chores', async () => {
    const view = open()
    expect(switchOn(view)).toBe('true')
    expect(find(view, 'new-list-outcome')?.textContent).toBe(
      en.tasks.kinds.chores.startsWith,
    )
    expect((await create(view)).starterSections).toHaveLength(3)
    view.unmount()
  })

  test('a second one, Garden, starts empty and says so', async () => {
    state.otherLists = [{ _id: 'house', name: 'House', kind: 'chores' }]
    const view = open()
    typeIn(view, 'new-list-name', 'Garden')
    expect(switchOn(view)).toBe('false')
    expect(find(view, 'new-list-outcome')?.textContent).toBe(
      'Garden starts empty.',
    )
    expect(await create(view)).toMatchObject({
      name: 'Garden',
      kind: 'chores',
      starterSections: [],
    })
    view.unmount()
  })

  test('the sample chores stay a choice for a second list', async () => {
    state.otherLists = [{ _id: 'house', name: 'House', kind: 'chores' }]
    const view = open()
    press(view, 'new-list-starters')
    expect(switchOn(view)).toBe('true')
    expect((await create(view)).starterSections).toHaveLength(3)
    view.unmount()
  })

  test('lists not loaded yet give no sample chores until asked', async () => {
    state.listsLoading = true
    const view = open()
    expect(switchOn(view)).toBe('false')
    expect((await create(view)).starterSections).toEqual([])
    view.unmount()
  })

  test('tapping the chosen type again keeps the switch as set', () => {
    const view = open()
    press(view, 'new-list-starters')
    expect(switchOn(view)).toBe('false')
    press(view, 'new-list-kind-chores')
    expect(switchOn(view)).toBe('false')
    press(view, 'new-list-kind-packing')
    expect(switchOn(view)).toBe('true')
    view.unmount()
  })

  test('a plain list offers no sample items', () => {
    const view = open()
    press(view, 'new-list-kind-plain')
    expect(find(view, 'new-list-starters')).toBeNull()
    view.unmount()
  })
})
