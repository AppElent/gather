// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Id } from '../../convex/api'
import { mount, settle } from '../../testing/dom'
import {
  KitBatchScreen,
  KitDatesScreen,
  KitEditorScreen,
  KitItemScreen,
  KitScreen,
  KitSettingsScreen,
} from './index'
import type { Overview } from './kit-page'

const state = vi.hoisted(() => ({
  overview: undefined as Overview | Error | undefined,
  connected: true,
  account: 'member',
  group: 'group',
  locale: 'en' as 'en' | 'nl',
  params: {} as Record<string, string>,
  save: vi.fn(),
  drafts: new Map<string, string>(),
  push: vi.fn(),
  leave: vi.fn(),
  ask: vi.fn(),
  header: vi.fn(),
  platform: 'ios',
  announce: vi.fn(),
  scroll: [] as { keyboard?: boolean; overflow?: boolean }[],
  prevented: undefined as undefined | ((event: { repeat: () => void }) => void),
}))
vi.mock('expo-secure-store', () => ({
  getItem: (key: string) => state.drafts.get(key),
  setItem: (key: string, value: string) => state.drafts.set(key, value),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: state.account }) }))
vi.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: unknown }) => {
      state.header(options)
      return null
    },
  },
  useRouter: () => ({
    push: state.push,
    dismissTo: state.leave,
    back: state.leave,
  }),
  useLocalSearchParams: () => state.params,
  usePreventRemove: (prevent: boolean, callback: typeof state.prevented) => {
    state.prevented = prevent ? callback : undefined
    return () => {}
  },
  useFocusEffect: (callback: () => void) => callback(),
}))
vi.mock('react-native', () => ({
  Platform: { get OS() { return state.platform } },
  AccessibilityInfo: { announceForAccessibility: state.announce },
  ScrollView: ({
    automaticallyAdjustKeyboardInsets,
    scrollToOverflowEnabled,
    children,
  }: {
    automaticallyAdjustKeyboardInsets?: boolean
    scrollToOverflowEnabled?: boolean
    children: ReactNode
  }) => {
    state.scroll.push({
      keyboard: automaticallyAdjustKeyboardInsets,
      overflow: scrollToOverflowEnabled,
    })
    return <div>{children}</div>
  },
  View: 'div',
  Text: 'span',
  Keyboard: { dismiss: () => {} },
  Switch: ({
    value,
    onValueChange,
  }: {
    value: boolean
    onValueChange: (v: boolean) => void
  }) => (
    <button type="button" onClick={() => onValueChange(!value)}>
      toggle
    </button>
  ),
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
vi.mock('convex/react', () => ({
  useConvexConnectionState: () => ({ isWebSocketConnected: state.connected }),
  useMutation: () => state.save,
}))
vi.mock('../../convex/api', () => ({ api: { emergencyKit: {} } }))
vi.mock('../../convex/queries', () => ({
  useLiveQueries: () => ({ 0: state.overview }),
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({
    group: {
      _id: state.group,
      slug: 'home',
      name: 'Home',
      timeZone: 'Europe/Amsterdam',
    },
  }),
}))
vi.mock('../../modules/baby/clock', () => ({
  useMinuteClock: () => Date.parse('2026-12-11T23:30:00Z'),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  const { nl } = await import('../../i18n/messages/nl')
  const { fmt } = await import('@gather/core/i18n')
  return {
    fmt,
    useI18n: () => ({ locale: state.locale, t: { en, nl }[state.locale] }),
  }
})
vi.mock('../../theme/tokens', () => ({
  TYPE: {},
  SPACE: {},
  RADIUS: {},
  useTokens: () => ({}),
}))
vi.mock('../../theme/icons', () => ({
  UI_ICONS: { ChevronsUpDown: () => null },
}))
vi.mock('../../components/LoadingSkeleton', () => ({
  LoadingSkeleton: () => null,
}))
vi.mock('../../components/DateTimeField', () => ({
  DateTimeWheel: ({ onChange }: { onChange: (date: Date) => void }) => (
    <button type="button" onClick={() => onChange(new Date(2027, 9, 20))}>
      select day
    </button>
  ),
}))
vi.mock('../../ui/module-header-buttons', () => ({
  ModuleHeaderButtons: () => null,
}))
vi.mock('../../ui/module-tile', () => ({ moduleTile: () => null }))
vi.mock('../../ui/section-label', () => ({ SectionLabel: 'span' }))
vi.mock('../../ui/wash-header', () => ({ WashHeader: () => null }))
vi.mock('../../ui/header-icon-button', () => ({ HeaderIconButton: () => null }))
vi.mock('../../ui/field', () => ({
  Field: ({
    label,
    value,
    onChangeText,
  }: {
    label: string
    value: string
    onChangeText: (s: string) => void
  }) => (
    <input
      aria-label={label}
      value={value}
      onInput={(e) => onChangeText(e.currentTarget.value)}
      readOnly
    />
  ),
}))
vi.mock('../../ui/button', () => ({
  Button: ({
    label,
    onPress,
    disabled,
  }: {
    label: string
    onPress: () => void
    disabled: boolean
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}))
vi.mock('../../ui/inset-list', () => {
  function Row({
    title,
    subtitle,
    label,
    onPress,
    trailing,
  }: {
    trailing?: ReactNode
    title?: string
    label?: string
    subtitle?: string
    onPress?: () => void
  }) {
    return (
      <>
        <button type="button" onClick={onPress}>
          {title}
          {label}
          {subtitle}
        </button>
        {trailing}
      </>
    )
  }
  return { InsetList: 'div', InsetRow: Row, InsetAddRow: Row }
})
vi.mock('@expo/ui/community/menu', () => ({
  MenuView: ({
    actions,
    onPressAction,
    children,
  }: {
    actions: { id: string; title: string }[]
    onPressAction: (event: { nativeEvent: { event: string } }) => void
    children: ReactNode
  }) => (
    <>
      {children}
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => onPressAction({ nativeEvent: { event: a.id } })}
        >
          {a.title}
        </button>
      ))}
    </>
  ),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: {
    selectionChanged: () => {},
    actionFailed: () => {},
    itemSaved: () => {},
  },
}))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: vi.fn(),
}))
vi.mock('../notifications/use-push-permission', () => ({
  usePushPermission: () => ({ permission: 'denied', ask: state.ask }),
}))

const groupId = 'group' as Id<'groups'>
const itemId = 'water' as Id<'kitItems'>
const batchId = 'first' as Id<'kitBatches'>
const listId = 'list' as Id<'taskLists'>
const base = { _creationTime: 1, groupId, revision: 1 }
function water(): Overview {
  const batch = {
    ...base,
    itemId,
    quantityMilli: 6000,
    dateKind: 'bestBefore' as const,
  }
  return {
    items: [
      { ...base, _id: itemId, name: 'Water', unit: 'l', targetMilli: 12000 },
    ],
    batches: [
      { ...batch, _id: batchId, place: 'Hall', labelDay: '2026-12-18' },
      {
        ...batch,
        _id: 'second' as Id<'kitBatches'>,
        place: 'Garage',
        labelDay: '2027-04-04',
      },
    ],
    lists: [{ _id: listId, name: 'Weekly shop' }],
    timeZone: 'Europe/Amsterdam',
    leadDays: 7,
    reminders: false,
  }
}
let data: Overview
let view: ReturnType<typeof mount>
beforeEach(() => {
  state.save.mockReset().mockResolvedValue({ itemId })
  state.platform = 'ios'
  state.header.mockClear()
  state.announce.mockClear()
  state.scroll = []
  state.leave.mockClear()
  state.drafts.clear()
  state.locale = 'en'
  state.connected = true
  state.account = 'member'
  state.group = 'group'
  state.overview = data = water()
  state.params = { kind: 'take', itemId, batchId }
})
afterEach(() => view?.unmount())
function button(text: string) {
  const found = Array.from(document.querySelectorAll('button')).find(
    (b) => b.textContent === text,
  )
  if (!found) throw new Error(`Missing button ${text}`)
  return found
}
function tap(text: string) {
  act(() => button(text).click())
}
function input() {
  return document.querySelector('input') as HTMLInputElement
}
function type(value: string) {
  act(() => {
    input().value = value
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const text = () => document.body.textContent

test('only the pages with fields follow the keyboard, and without the clamp that slides a short page under the header (APP-1872)', () => {
  const last = () => state.scroll.at(-1)
  view = mount(<KitScreen />)
  expect(last()).toEqual({ keyboard: false, overflow: false })
  for (const page of [<KitItemScreen key="i" />, <KitBatchScreen key="b" />, <KitDatesScreen key="d" />]) {
    view.rerender(page)
    expect(last()).toEqual({ keyboard: false, overflow: false })
  }
  view.rerender(<KitEditorScreen />)
  expect(last()).toEqual({ keyboard: true, overflow: true })
  state.params = {}
  view.rerender(<KitSettingsScreen />)
  expect(last()).toEqual({ keyboard: true, overflow: true })
})

test('taking water opens the item with a shortfall; listing is explicit and leaves the same balance', async () => {
  view = mount(<KitEditorScreen />)
  type('2')
  tap('Move out of kit')
  await settle()
  expect(state.save).toHaveBeenCalledWith({
    expectedGroupId: groupId,
    groupSlug: 'home',
    requestId: expect.any(String),
    command: {
      kind: 'take',
      deviceZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      batchId,
      revision: 1,
      quantityMilli: 2000,
    },
  })
  expect(state.leave).toHaveBeenCalledWith({
    pathname: '/all/emergency-kit/item',
    params: { itemId },
  })
  data.batches[0].quantityMilli = 4000
  data.items[0].shortageId = 'short'
  data.items[0].revision = 2
  state.params = { itemId }
  view.rerender(<KitItemScreen />)
  expect(text()).toContain('10 l')
  expect(text()).toContain('Missing 2 l')
  tap('Add to Groceries')
  expect(state.save).toHaveBeenCalledTimes(1)
  state.params = { itemId, kind: 'list' }
  view.rerender(<KitEditorScreen />)
  expect(button('Add to list').disabled).toBe(true)
  tap('Weekly shop')
  tap('Add to list')
  await settle()
  expect(state.save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      command: {
        kind: 'list',
        itemId,
        listId,
        shortageId: 'short',
        revision: 2,
      },
    }),
  )
  data.items[0].listedShortageId = 'short'
  view.rerender(<KitItemScreen />)
  expect(text()).toContain('Missing 2 l')
  expect(text()).not.toContain('Add to Groceries')
  state.params = { itemId, kind: 'add' }
  view.rerender(<KitEditorScreen />)
  type('2,000')
  tap('Best before')
  expect(button('Save').disabled).toBe(true)
  tap('select day')
  tap('Save')
  await settle()
  expect(state.save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      command: {
        kind: 'add',
        itemId,
        quantityMilli: 2000,
        dateKind: 'bestBefore',
        labelDay: '2027-10-20',
      },
    }),
  )
})
test('unconfirmed write retries with the old UUID and command across restart even after the live quantity changes', async () => {
  state.save.mockRejectedValueOnce(new Error('lost'))
  view = mount(<KitEditorScreen />)
  type('2')
  tap('Move out of kit')
  await settle()
  expect(text()).toContain('Save failed')
  view.unmount()
  data.batches[0].quantityMilli = 4000
  data.batches[0].revision = 2
  view = mount(<KitEditorScreen />)
  tap('Try again')
  await settle()
  expect(state.save).toHaveBeenCalledTimes(2)
  expect(state.save.mock.calls[0]).toEqual(state.save.mock.calls[1])
})
test('offline drafts stay local to the account, group and batch', () => {
  state.connected = false
  view = mount(<KitEditorScreen />)
  type('1.5')
  expect(button('Move out of kit').disabled).toBe(true)
  view.unmount()
  state.account = 'other'
  view = mount(<KitEditorScreen />)
  expect(input().value).toBe('')
  state.account = 'member'
  state.group = 'other'
  view.rerender(<KitEditorScreen />)
  expect(input().value).toBe('')
  state.group = 'group'
  state.params.batchId = 'second'
  view.rerender(<KitEditorScreen />)
  expect(input().value).toBe('')
  state.params.batchId = batchId
  view.rerender(<KitEditorScreen />)
  expect(input().value).toBe('1.5')
  expect(state.save).not.toHaveBeenCalled()
})
test('another member taking 1 L requires review and a second action before using their revision', async () => {
  view = mount(<KitEditorScreen />)
  type('2')
  data.batches[0].revision = 2
  data.batches[0].quantityMilli = 5000
  view.rerender(<KitEditorScreen />)
  expect(text()).toContain('5 l')
  expect(state.announce).toHaveBeenCalledWith(expect.stringContaining('5 l'))
  expect(input().value).toBe('2')
  expect(button('Move out of kit').disabled).toBe(true)
  tap('Review and edit')
  expect(state.save).not.toHaveBeenCalled()
  tap('Move out of kit')
  await settle()
  expect(state.save).toHaveBeenCalledWith(
    expect.objectContaining({
      command: {
        kind: 'take',
        deviceZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        quantityMilli: 2000,
        revision: 2,
        batchId,
      },
    }),
  )
})
test('denied notifications keep the date list available and use the actual shared lead time', () => {
  state.params = {}
  view = mount(<KitSettingsScreen />)
  expect(text()).toContain('Notifications are off')
  type('366')
  expect(button('Save').disabled).toBe(true)
  type('0')
  expect(button('Save').disabled).toBe(false)
  tap('toggle')
  expect(state.ask).toHaveBeenCalledWith('settings')
  view.rerender(<KitScreen />)
  expect(text()).toContain('Review first')
  data.leadDays = 0
  view.rerender(<KitScreen />)
  expect(text()).toContain('Next review')
  view.rerender(<KitDatesScreen />)
  expect(text()).toContain('Hall')
})
test('the local day after the label allows only inspection and correction. Unknown dates and equipment stay separate', () => {
  state.locale = 'nl'
  data.batches[0].labelDay = '2026-12-11'
  data.batches[1].dateKind = 'unknown'
  data.batches[1].labelDay = undefined
  data.batches.push({
    ...data.batches[1],
    _id: 'equipment' as Id<'kitBatches'>,
    dateKind: 'none',
    place: 'Radio',
  })
  view = mount(<KitBatchScreen />)
  expect(text()).toContain('Datum voorbij')
  expect(text()).toContain('Partij wijzigen')
  expect(text()).not.toContain('Uit noodpakket halen')
  view.rerender(<KitDatesScreen />)
  expect(text()).toContain('Datum ontbreekt')
  expect(text()).toContain('Garage')
  expect(text()).not.toContain('Radio')
})

test('after disconnection Back preserves the pending request and a late reply cannot erase a newer edit', async () => {
  let resolve!: (value: unknown) => void
  state.save.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  view = mount(<KitEditorScreen />)
  type('2')
  tap('Move out of kit')
  state.connected = false
  view.rerender(<KitEditorScreen />)
  const repeat = vi.fn()
  act(() => state.prevented?.({ repeat }))
  expect(repeat).toHaveBeenCalledOnce()
  view.unmount()
  state.connected = true
  view = mount(<KitEditorScreen />)
  tap('Try again')
  await settle()
  expect(state.save.mock.calls[0]).toEqual(state.save.mock.calls[1])
  view.unmount()
  view = mount(<KitEditorScreen />)
  type('3')
  resolve({ itemId })
  await settle()
  expect(state.leave).toHaveBeenCalledOnce()
  view.unmount()
  view = mount(<KitEditorScreen />)
  expect(input().value).toBe('3')
})

test('correction never resurrects an emptied batch after a concurrent update', () => {
  state.params.kind = 'correct'
  view = mount(<KitEditorScreen />)
  type('4')
  data.batches[0].revision = 2
  data.batches[0].quantityMilli = 0
  view.rerender(<KitEditorScreen />)
  tap('Review and edit')
  expect(button('Save').disabled).toBe(true)
  expect(text()).toContain('no longer available')
  expect(state.save).not.toHaveBeenCalled()
})

test('a malformed stored edit cannot be overwritten by a fresh UUID', () => {
  view = mount(<KitEditorScreen />)
  type('4')
  view.unmount()
  const [key, original] = [...state.drafts.entries()][0]
  state.drafts.set(key, '{"sent":')
  view = mount(<KitEditorScreen />)
  expect(input()).toBeNull()
  expect(state.drafts.get(key)).toBe('{"sent":')
  state.drafts.set(key, original)
  tap('Try again')
  expect(input().value).toBe('4')
})

test.each(['android', 'ios'])('the %s toolbar leaves the checklist readable', (platform) => {
  state.platform = platform
  view = mount(<KitScreen />)
  expect(state.header).toHaveBeenCalledWith(
    expect.objectContaining({ headerTransparent: platform === 'ios' }),
  )
})
