// @vitest-environment jsdom
/**
 * The receipt card on an expense (APP-326): a saved receipt is drawn from its
 * private address with the caller's token and read by its expense, never by a
 * file id the phone does not have; a fresh upload is read by its file id; a
 * receipt taken off offers nothing to read. What it read opens as ticked
 * suggestions, the category among them, which "Change" can swap (APP-1254).
 *
 * The card is real; React Native, Convex, PhotoField and the finance UI kit
 * are replaced by plain DOM.
 */
import { en } from '@gather/core/messages'
import { act, type ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import type { Id } from '../../convex/api'
import { mount, settle } from '../../testing/dom'
import { PotReceipt } from './PotReceipt'

const state = vi.hoisted(() => ({
  photo: null as null | Record<string, unknown>,
  read: vi.fn(),
  pickCategory: null as null | ((id: string) => void),
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, accessibilityLabel, onPress, testID }: Props) =>
      h(
        tag,
        {
          'aria-label': accessibilityLabel as string | undefined,
          'data-testid': testID as string | undefined,
          onClick: onPress as (() => void) | undefined,
        },
        children,
      )
  return {
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({ TYPE: {}, RADIUS: {} }))
vi.mock('convex/react', () => ({
  useMutation: () => vi.fn(),
  useAction: () => state.read,
}))
vi.mock('../../convex/api', () => ({
  api: { pots: { generateUploadUrl: 'upload', readReceipt: 'read' } },
}))
vi.mock('../../convex/ClerkConvexAuth', () => ({
  useConvexToken: () => 'token-1',
}))
vi.mock('../../i18n', async () => {
  const i18n = await import('@gather/core/i18n')
  return { fmt: i18n.fmt }
})
vi.mock('../../components/PhotoField', () => ({
  PhotoField: (props: Record<string, unknown>) => {
    state.photo = props
    return null
  },
}))
vi.mock('@expo/ui/community/menu', async () => {
  const React = await import('react')
  return {
    MenuView: ({
      children,
      onPressAction,
    }: {
      children?: ReactNode
      onPressAction: (event: { nativeEvent: { event: string } }) => void
    }) => {
      state.pickCategory = (id) => onPressAction({ nativeEvent: { event: id } })
      return React.createElement('div', null, children)
    },
  }
})
vi.mock('../../feedback/haptics', () => ({
  haptics: new Proxy({}, { get: () => () => {} }),
}))
vi.mock('../../components/NativeSheet', async () => {
  const React = await import('react')
  return {
    NativeSheet: ({
      children,
      footer,
    }: {
      children?: ReactNode
      footer?: ReactNode
    }) =>
      React.createElement('section', { 'data-testid': 'sheet' }, children, footer),
  }
})
vi.mock('./potUi', async () => {
  const React = await import('react')
  const h = React.createElement
  return {
    CheckRow: ({
      label,
      sub,
      checked,
      trailing,
    }: {
      label: string
      sub?: string
      checked: boolean
      trailing?: ReactNode
    }) =>
      h(
        'div',
        { 'data-row': sub, 'data-checked': String(checked) },
        h('span', null, label),
        trailing,
      ),
  }
})
vi.mock('./ui', async () => {
  const React = await import('react')
  const box = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children)
  return {
    useMoneyTokens: () => ({}),
    Card: box,
    Notice: box,
    PrimaryButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
      React.createElement('button', { onClick: onPress }, label),
  }
})
vi.mock('./useFinances', () => ({
  useFinances: () => ({
    groupSlug: 'jansen',
    text: { pots: en.finances.pots },
    format: { money: (cents: number) => `€ ${cents / 100}`, date: String },
  }),
}))

const expenseId = 'exp-1' as Id<'potExpenses'>
const saved = { url: 'https://site/pots/receipt?id=exp-1', version: 7 }

function card(
  value: string | null | undefined,
  onUse: (...args: unknown[]) => void = () => {},
) {
  return (
    <PotReceipt
      expenseId={expenseId}
      saved={saved}
      value={value}
      onChange={() => {}}
      onBusyChange={() => {}}
      onUse={onUse}
    />
  )
}

function readButton() {
  return document.querySelector<HTMLButtonElement>(
    '[data-testid="pot-receipt-read"]',
  )
}

beforeEach(() => {
  document.body.innerHTML = ''
  state.photo = null
  state.pickCategory = null
  state.read.mockReset().mockResolvedValue({ status: 'unreadable' })
})

test('a saved receipt is asked for with the token, and cached by expense and version', () => {
  mount(card(undefined))
  expect(state.photo?.photoUrl).toBe(saved.url)
  expect(state.photo?.photoRequest).toEqual({
    headers: { Authorization: 'Bearer token-1' },
    cacheKey: 'pot-receipt:exp-1:7',
  })
})

test('a saved receipt is read by its expense', async () => {
  mount(card(undefined))
  await act(async () => readButton()?.click())
  await settle()
  expect(state.read).toHaveBeenCalledWith({ groupSlug: 'jansen', expenseId })
})

test('a fresh upload is read by its file id', async () => {
  mount(card('storage-2'))
  await act(async () => readButton()?.click())
  await settle()
  expect(state.read).toHaveBeenCalledWith({
    groupSlug: 'jansen',
    storageId: 'storage-2',
  })
})

test('a receipt taken off offers nothing to read', () => {
  mount(card(null))
  expect(readButton()).toBeNull()
})

test('the category is a ticked suggestion that Change can swap before it is used', async () => {
  state.read.mockResolvedValue({
    status: 'read',
    used: 1,
    limit: 20,
    amountCents: 12640,
    shop: 'Albert Heijn Den Burg',
    category: 'groceries',
  })
  const onUse = vi.fn()
  mount(card(undefined, onUse))
  await act(async () => readButton()?.click())
  await settle()
  const words = en.finances.pots
  const row = () =>
    document.querySelector(`[data-row="${words.receipt.category}"]`)
  // Listed last, ticked, with the category's name.
  const rows = [...document.querySelectorAll('[data-row]')]
  expect(rows.map((r) => r.getAttribute('data-row'))).toEqual([
    words.receipt.amount,
    words.receipt.shop,
    words.receipt.category,
  ])
  expect(row()?.textContent).toContain(words.categories.groceries)
  expect(row()?.getAttribute('data-checked')).toBe('true')
  expect(
    document
      .querySelector('[data-testid="pot-receipt-category-change"]')
      ?.getAttribute('aria-label'),
  ).toBe(words.receipt.changeCategory)

  await act(async () => state.pickCategory?.('food'))
  expect(row()?.textContent).toContain(words.categories.food)

  const use = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === words.receipt.useThese,
  )
  await act(async () => use?.click())
  expect(onUse).toHaveBeenCalledOnce()
  const [reading, ticked] = onUse.mock.calls[0] as [
    { category: string },
    Set<string>,
  ]
  expect(reading.category).toBe('food')
  expect([...ticked]).toEqual(['amount', 'shop', 'category'])
})
