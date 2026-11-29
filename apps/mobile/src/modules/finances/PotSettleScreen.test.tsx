// @vitest-environment jsdom
/**
 * The Settle up screen (APP-325) against a three-person pot: it draws the
 * transfers the server proposes, offers Pay only on your own transfer to
 * someone with a link and opens that link, records "Mark paid" and undoes it
 * from the toast, and shows each person's link.
 *
 * The screen and its rows are real; React Native, navigation, Convex and the
 * finance UI kit are replaced by plain DOM.
 */
import { en } from '@gather/core/messages'
import { act, type ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { PotSettleScreen } from './PotSettleScreen'

const finances = en.finances

const state = vi.hoisted(() => ({
  pot: null as unknown,
  settle: vi.fn(),
  undo: vi.fn(),
  setLink: vi.fn(),
  openURL: vi.fn(),
  toasts: [] as { message: string; undo?: { onPress: () => void } }[],
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, accessibilityLabel, onPress }: Props) =>
      h(
        tag,
        {
          'aria-label': accessibilityLabel as string | undefined,
          onClick: onPress as (() => void) | undefined,
        },
        children,
      )
  return {
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    Switch: () => null,
    Linking: { openURL: state.openURL },
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({ TYPE: {}, TABULAR: {} }))
vi.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
vi.mock('convex/react', () => ({
  useMutation: (ref: string) =>
    ref === 'settle'
      ? state.settle
      : ref === 'undoSettlement'
        ? state.undo
        : state.setLink,
}))
vi.mock('../../convex/api', () => ({
  api: {
    pots: {
      get: 'get',
      settle: 'settle',
      undoSettlement: 'undoSettlement',
      setPaymentLink: 'setPaymentLink',
    },
  },
}))
vi.mock('../../convex/queries', () => ({ useQuery: () => state.pot }))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { timeZone: 'Europe/Amsterdam' } }),
}))
vi.mock('../../i18n', async () => {
  const i18n = await import('@gather/core/i18n')
  return { fmt: i18n.fmt, plural: i18n.plural, useI18n: () => ({ locale: 'en' }) }
})
vi.mock('../../feedback/haptics', () => ({
  haptics: { itemCompleted: vi.fn(), selectionChanged: vi.fn() },
}))
vi.mock('../../observability/native-presentation', () => ({
  showAlert: vi.fn(),
}))
vi.mock('../../components/LoadingSkeleton', () => ({
  LoadingSkeleton: () => null,
}))
vi.mock('../../components/NativeSheet', async () => {
  const React = await import('react')
  return {
    NativeSheet: ({ title, children }: { title: string; children: ReactNode }) =>
      React.createElement('section', { 'aria-label': title }, children),
  }
})
vi.mock('../../ui/sheet-drafts', () => ({ useSheetResume: () => () => false }))
vi.mock('../../ui/undo-toast', () => ({
  useUndoToast: () => ({
    show: (toast: (typeof state.toasts)[number]) => state.toasts.push(toast),
    toast: null,
  }),
}))
vi.mock('./ui', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const box = ({ children }: Props) => h('div', null, children)
  return {
    useMoneyTokens: () => ({}),
    Card: box,
    ScreenScroll: box,
    Section: ({ title }: Props) => h('h2', null, title as string),
    Notice: ({ children }: Props) => h('p', null, children),
    Figure: ({ caption, amount, sub }: Props) =>
      h('div', null, `${caption} ${amount} ${sub}`),
    Field: () => null,
    Row: ({ label, sub, value, onPress }: Props) =>
      h(
        'button',
        { onClick: onPress as () => void },
        [label, sub, value].filter(Boolean).join(' · '),
      ),
  }
})
vi.mock('./useFinances', () => ({
  useFinances: () => ({
    groupSlug: 'jansen',
    format: {
      money: (cents: number) => `€${(cents / 100).toFixed(2)}`,
      date: (day: string) => day,
      time: () => '14:31',
    },
    text: { pots: finances.pots, actions: { save: 'Save' } },
  }),
}))
vi.mock('./useFinanceWrite', () => ({
  useFinanceWrite: () => ({
    attempt: (write: () => Promise<unknown>, then?: (v: unknown) => void) =>
      write().then((value) => then?.(value)),
    failure: null,
  }),
}))

const participants = [
  {
    _id: 'anne',
    name: 'Anne',
    userId: 'u-anne',
    guest: false,
    paymentLink: 'https://tikkie.me/pay/Anne/4F2A',
    linkEverywhere: true,
  },
  {
    _id: 'bram',
    name: 'Bram',
    userId: 'u-bram',
    guest: false,
    paymentLink: null,
    linkEverywhere: false,
  },
  {
    _id: 'noor',
    name: 'Noor',
    userId: null,
    guest: true,
    paymentLink: null,
    linkEverywhere: false,
  },
]

beforeEach(() => {
  state.settle.mockReset().mockResolvedValue('s1')
  state.undo.mockReset().mockResolvedValue(null)
  state.openURL.mockReset().mockResolvedValue(true)
  state.toasts = []
  state.pot = {
    _id: 'pot',
    name: 'Weekend Texel',
    status: 'open',
    myParticipantId: 'bram',
    participants,
    transfers: [
      { from: 'bram', to: 'anne', amountCents: 2340 },
      { from: 'noor', to: 'anne', amountCents: 1000 },
    ],
    settlements: [],
  }
})

function buttons(container: HTMLElement) {
  return [...container.querySelectorAll('button')]
}

test('lists the transfers and offers Pay only on your own', () => {
  const { container, unmount } = mount(<PotSettleScreen potId={'pot' as never} />)
  const text = container.textContent ?? ''
  expect(text).toContain('Left to settle €33.40 2 transfers and everyone is at zero')
  expect(text).toContain('Bram → Anne')
  expect(text).toContain('Anne has a payment link')
  expect(text).toContain('Noor → Anne')
  const pays = buttons(container).filter((b) => b.textContent === 'Pay')
  expect(pays).toHaveLength(1)
  expect(pays[0].getAttribute('aria-label')).toBe('Pay Anne €23.40')
  expect(
    buttons(container).filter((b) => b.textContent === 'Mark paid'),
  ).toHaveLength(2)
  // Payment links: Anne's shortened, nobody else has one.
  expect(text).toContain('Anne · tikkie.me/pay/Anne/4F2A')
  expect(text).toContain('Noor · No link · Add')
  unmount()
})

test('Pay opens the link; Gather moves no money', () => {
  const { container, unmount } = mount(<PotSettleScreen potId={'pot' as never} />)
  const pay = buttons(container).find((b) => b.textContent === 'Pay')
  act(() => pay?.click())
  expect(state.openURL).toHaveBeenCalledWith('https://tikkie.me/pay/Anne/4F2A')
  expect(state.settle).not.toHaveBeenCalled()
  unmount()
})

test('Mark paid records the transfer, and the toast undoes it', async () => {
  const { container, unmount } = mount(<PotSettleScreen potId={'pot' as never} />)
  const markPaid = buttons(container).find(
    (b) => b.getAttribute('aria-label') === 'Mark Noor to Anne €10.00 paid',
  )
  act(() => markPaid?.click())
  await settle()
  expect(state.settle).toHaveBeenCalledWith({
    groupSlug: 'jansen',
    potId: 'pot',
    from: 'noor',
    to: 'anne',
    amountCents: 1000,
  })
  expect(state.toasts[0].message).toBe('Noor → Anne €10.00 settled')
  act(() => {
    state.toasts[0].undo?.onPress()
  })
  await settle()
  expect(state.undo).toHaveBeenCalledWith({
    groupSlug: 'jansen',
    settlementId: 's1',
  })
  unmount()
})

test('a recorded settlement shows under Settled with its own undo', async () => {
  state.pot = {
    ...(state.pot as object),
    transfers: [],
    settlements: [
      {
        _id: 's1',
        from: 'bram',
        to: 'anne',
        amountCents: 2340,
        createdAt: Date.UTC(2026, 10, 29, 13, 31),
        byMe: true,
        by: 'Bram',
      },
    ],
  }
  const { container, unmount } = mount(<PotSettleScreen potId={'pot' as never} />)
  const text = container.textContent ?? ''
  expect(text).toContain('Everyone is at zero €0.00 Nobody owes anything.')
  expect(text).toContain('Settled')
  expect(text).toContain('2026-11-29 14:31 · by you')
  const undo = buttons(container).find((b) => b.textContent === 'Undo')
  act(() => undo?.click())
  await settle()
  expect(state.undo).toHaveBeenCalledWith({
    groupSlug: 'jansen',
    settlementId: 's1',
  })
  unmount()
})

test('a closed pot shows the transfers without buttons', () => {
  state.pot = { ...(state.pot as object), status: 'closed' }
  const { container, unmount } = mount(<PotSettleScreen potId={'pot' as never} />)
  expect(container.textContent).toContain(finances.pots.closedNotice)
  expect(
    buttons(container).filter((b) =>
      ['Pay', 'Mark paid'].includes(b.textContent ?? ''),
    ),
  ).toHaveLength(0)
  unmount()
})
