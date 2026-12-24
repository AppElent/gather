// @vitest-environment jsdom
/**
 * Shopping mode's "All done" (APP-1255, APP-2128): checking the last open row
 * ends the trip, also when that row is an item added without signal and still
 * waiting to sync, whose check goes into the outbox after its add.
 *
 * The screen and `useCompleteTask` are real; React Native, navigation, the
 * store and the outbox are replaced. A check turns the row checked in the
 * test's rows, as the outbox overlay does on the phone.
 */
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../../testing/dom'

type Row = Record<string, unknown> & { id: string; done: boolean }

const state = vi.hoisted(() => ({
  tasks: [] as Row[],
  toggled: [] as { id: string; done: boolean }[],
  unchecked: [] as string[][],
  // The outbox: the add of the waiting row, and what answered rows became.
  changes: [{ id: 'k1' }] as { id: string }[],
  settled: new Map<string, string>(),
  rerender: () => {},
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID, accessibilityLabel, onPress, disabled }: Props) =>
      h(
        tag,
        {
          'data-testid': testID as string | undefined,
          'aria-label': accessibilityLabel as string | undefined,
          onClick: disabled ? undefined : (onPress as (() => void) | undefined),
        },
        typeof children === 'function' ? null : children,
      )
  return {
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    ScrollView: dom('div'),
    AppState: { addEventListener: () => ({ remove: () => {} }) },
    Platform: { OS: 'ios' },
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useIsFocused: () => true,
  useRouter: () => ({ back: () => {}, canGoBack: () => true, replace: () => {} }),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  return {
    useI18n: () => ({ t: en, locale: 'en' }),
    fmt: (text: string) => text,
    plural: () => '',
  }
})
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: { card: 12 },
  SIZE: { rowMin: 52 },
  SPACE: [0, 4, 8, 12, 16],
  TABULAR: {},
  TYPE: {},
  useTokens: () => ({}),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: new Proxy({}, { get: () => () => {} }),
}))
vi.mock('../../observability/native-presentation', () => ({ showAlert: () => {} }))
vi.mock('../../shell/tabBarVisibility', () => ({ useHideTabBarWhile: () => {} }))
vi.mock('../../ui/use-keep-awake-while', () => ({ useKeepAwakeWhile: () => {} }))
vi.mock('../../ui/done-state', () => ({
  DoneCheck: () => null,
  useDoneMoment: () => false,
}))
vi.mock('../../ui/inset-list', async () => {
  const React = await import('react')
  return {
    InsetList: ({ children }: { children: ReactNode }) =>
      React.createElement('div', null, children),
    useInsetSeparator: () => ({}),
  }
})
vi.mock('../../features/grocery-offline/sync/grocery-offline-context', () => ({
  useGroceryOffline: () => ({
    connected: false,
    offline: true,
    changes: state.changes,
    settled: state.settled,
  }),
}))
vi.mock('../../features/grocery-offline/sync/grocery-offline-notice', () => ({
  GroceryOfflineNotice: () => null,
}))
vi.mock('./GroceryFields', () => ({ useGroceryAmountText: () => () => '' }))
vi.mock('./writeFailed', () => ({ useWriteFailed: () => () => {} }))
vi.mock('./store', () => {
  const setDone = (ids: string[], done: boolean) => {
    state.tasks = state.tasks.map((task) =>
      ids.includes(task.id) ? { ...task, done } : task,
    )
    state.rerender()
  }
  return {
    useTaskList: () => ({
      list: { id: 'groceries', name: 'Groceries', sync: 'synced', writable: true },
      tasks: state.tasks,
      today: '2026-12-24',
    }),
    useTaskActions: () => ({
      toggleTask: async (task: Row) => {
        state.toggled.push({ id: task.id, done: task.done })
        setDone([task.id], !task.done)
        return null
      },
      setDoneInList: async (_listId: string, done: boolean, ids: string[]) => {
        state.unchecked.push(ids)
        setDone(ids, done)
        return ids
      },
      latestCompletion: async () => null,
      undoCompletion: async () => {},
      clearChecked: async () => {},
    }),
    onOccurrenceCompleted: () => () => {},
  }
})

const { ShoppingScreen } = await import('./ShoppingScreen')

const item = (id: string, extra: Record<string, unknown> = {}): Row => ({
  id,
  listId: 'groceries',
  title: id,
  done: false,
  labels: [],
  ...extra,
})
// An item added without signal: drawn as waiting, with its outbox row id.
const waitingAdd = item('offline:k1', {
  title: 'brood',
  pending: true,
  waitingToSync: true,
})

function render() {
  const view = mount(<ShoppingScreen listId="groceries" />)
  state.rerender = () => view.rerender(<ShoppingScreen listId="groceries" />)
  return view
}
const press = (testId: string) =>
  act(() => {
    document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.click()
  })
const allDone = () => document.querySelector('[data-testid="shopping-all-done"]')

beforeEach(() => {
  state.tasks = [item('melk'), waitingAdd]
  state.toggled = []
  state.unchecked = []
  state.changes = [{ id: 'k1' }]
  state.settled = new Map()
})
afterEach(() => {
  document.body.innerHTML = ''
})

test('checking the last open row shows All done', async () => {
  state.tasks = [item('melk'), item('kaas')]
  render()
  press('shopping-row-melk')
  expect(allDone()).toBeNull()
  press('shopping-row-kaas')
  expect(allDone()).not.toBeNull()
})

test('a waiting add can be checked off, so the trip still reaches All done', async () => {
  render()
  press('shopping-row-melk')
  expect(allDone()).toBeNull()
  press('shopping-row-offline:k1')
  expect(state.toggled).toEqual([
    { id: 'melk', done: false },
    { id: 'offline:k1', done: false },
  ])
  expect(allDone()).not.toBeNull()
})

test('Undo takes the check of a waiting add back, and the trip is open again', async () => {
  render()
  press('shopping-row-melk')
  press('shopping-row-offline:k1')
  expect(allDone()).not.toBeNull()
  press('shopping-undo-button')
  expect(state.unchecked).toEqual([['offline:k1']])
  expect(allDone()).toBeNull()
})

/** Melk and the waiting add checked off: the pill names the add's row. */
function checkBoth() {
  render()
  press('shopping-row-melk')
  press('shopping-row-offline:k1')
  expect(document.querySelector('[data-testid="shopping-undo-button"]')).not.toBeNull()
}
const pill = () => document.querySelector('[data-testid="shopping-undo-button"]')

test('once the add synced, unchecking the item it became takes the pill away (APP-2128)', async () => {
  checkBoth()
  // Synced: the row is now the item it became, still checked.
  act(() => {
    state.changes = []
    state.settled = new Map([['offline:k1', 'brood']])
    state.tasks = [item('melk', { done: true }), item('brood', { title: 'brood', done: true })]
    state.rerender()
  })
  expect(pill()).not.toBeNull()
  press('shopping-row-brood')
  expect(pill()).toBeNull()
})

test('a refused add takes its pill away: there is nothing to undo', async () => {
  checkBoth()
  act(() => {
    state.changes = []
    state.tasks = [item('melk', { done: true })]
    state.rerender()
  })
  expect(pill()).toBeNull()
})
