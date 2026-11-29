// @vitest-environment jsdom
/**
 * The receipt card on an expense (APP-326): a saved receipt is drawn from its
 * private address with the caller's token and read by its expense, never by a
 * file id the phone does not have; a fresh upload is read by its file id; a
 * receipt taken off offers nothing to read.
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
vi.mock('../../components/NativeSheet', () => ({ NativeSheet: () => null }))
vi.mock('./potUi', () => ({ CheckRow: () => null }))
vi.mock('./ui', async () => {
  const React = await import('react')
  const box = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children)
  return {
    useMoneyTokens: () => ({}),
    Card: box,
    Notice: box,
    PrimaryButton: () => null,
  }
})
vi.mock('./useFinances', () => ({
  useFinances: () => ({
    groupSlug: 'jansen',
    format: { money: String, date: String },
    text: { pots: en.finances.pots },
  }),
}))

const expenseId = 'exp-1' as Id<'potExpenses'>
const saved = { url: 'https://site/pots/receipt?id=exp-1', version: 7 }

function card(value: string | null | undefined) {
  return (
    <PotReceipt
      expenseId={expenseId}
      saved={saved}
      value={value}
      onChange={() => {}}
      onBusyChange={() => {}}
      onUse={() => {}}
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
