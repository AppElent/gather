import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { PotPage } from './PotPage'
import { type Pot, PotSettleDialog } from './PotSettleDialog'
import { PotsPage } from './PotsPage'

const state = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  navigated: [] as unknown[],
  desktop: true,
  // When set, a mutation waits for it: a save still running.
  pending: null as Promise<void> | null,
}))

vi.mock('../../../convex/_generated/api', () => {
  const module = (name: string) =>
    new Proxy({}, { get: (_, key) => `${name}:${String(key)}` })
  return { api: new Proxy({}, { get: (_, key) => module(String(key)) }) }
})
vi.mock('convex/react', () => ({
  useQuery: (name: string) => state.queries[name],
  useMutation: (name: string) => async (args: Record<string, unknown>) => {
    state.calls.push([name, args])
    await state.pending
    return 'new-id'
  },
  useAction: (name: string) => async (args: Record<string, unknown>) => {
    state.calls.push([name, args])
    return { status: 'unreadable' }
  },
}))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async (to: unknown) => {
    state.navigated.push(to)
  },
  Link: ({
    children,
    to,
    ...rest
  }: {
    children: ReactNode
    to: string
    'aria-label'?: string
  }) => (
    <a href={to} aria-label={rest['aria-label']}>
      {children}
    </a>
  ),
}))

const split = (ids: string[]) => ({
  mode: 'equal',
  parts: ids.map((participantId) => ({ participantId, owedCents: 0 })),
})

const POT = {
  _id: 'pot1',
  name: 'Weekend Texel',
  status: 'open',
  closedAt: null,
  createdAt: 0,
  totalCents: 30000,
  spend: {
    categories: [
      { key: 'stay', cents: 24000 },
      { key: 'food', cents: 6000 },
    ],
    months: [],
  },
  myParticipantId: 'pb',
  participants: [
    {
      _id: 'pa',
      name: 'Anne',
      userId: 'a',
      guest: false,
      balanceCents: 15000,
      paymentLink: 'https://tikkie.me/pay/x',
      linkEverywhere: false,
    },
    {
      _id: 'pb',
      name: 'Bram',
      userId: 'b',
      guest: false,
      balanceCents: -15000,
      paymentLink: null,
      linkEverywhere: false,
    },
  ],
  transfers: [{ from: 'pb', to: 'pa', amountCents: 15000 }],
  settlements: [
    {
      _id: 's1',
      from: 'pb',
      to: 'pa',
      amountCents: 1000,
      createdAt: Date.UTC(2026, 10, 14, 13),
      byMe: true,
      by: 'Bram',
    },
  ],
  expenses: [
    {
      _id: 'e1',
      description: 'Huisje',
      amountCents: 24000,
      date: '2026-11-13',
      paidBy: 'pa',
      category: 'stay',
      split: split(['pa', 'pb']),
      recurringMonth: null,
      receipt: null,
    },
    {
      _id: 'e2',
      description: 'Diner',
      amountCents: 6000,
      date: '2026-11-14',
      paidBy: 'pa',
      category: 'food',
      split: split(['pa', 'pb']),
      recurringMonth: null,
      receipt: {
        url: '/pots/receipt?id=e2',
        signedUrl: 'https://site.test/pots/receipt?id=e2&k=k1&s=sig',
        version: 1,
      },
    },
  ],
}

beforeEach(() => {
  state.calls = []
  state.navigated = []
  state.desktop = true
  state.pending = null
  state.queries = { 'pots:get': POT, 'pots:history': [] }
  window.matchMedia = ((query: string) => ({
    matches: state.desktop,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
})

const show = (expenseId?: string) =>
  renderInGroup(
    <main>
      <PotPage potId="pot1" expenseId={expenseId} />
    </main>,
  )

test('the pot says what you owe, everyone’s balance and where it went', () => {
  show()
  expect(screen.getByText('You still owe')).toBeDefined()
  expect(screen.getByText('−€150.00')).toBeDefined()
  expect(screen.getByText('+€150.00')).toBeDefined()
  const where = screen.getByRole('region', { name: 'Where it went' })
  expect(within(where).getByText('Stay')).toBeDefined()
  expect(within(where).queryByText('By month')).toBeNull()
  expect(
    screen.getByRole('navigation', { name: /breadcrumb|trail/i }),
  ).toBeDefined()
})

test('a new expense saves its category and split', async () => {
  show('new')
  const panel = screen.getByRole('complementary')
  fireEvent.change(within(panel).getByLabelText('Amount'), {
    target: { value: '12,50' },
  })
  fireEvent.change(within(panel).getByLabelText('Description'), {
    target: { value: 'Ferry' },
  })
  fireEvent.click(within(panel).getByLabelText(/Transport/))
  fireEvent.click(within(panel).getByRole('button', { name: 'Save' }))
  await waitFor(() =>
    expect(state.calls).toContainEqual([
      'pots:addExpense',
      expect.objectContaining({
        potId: 'pot1',
        description: 'Ferry',
        amountCents: 1250,
        category: 'transport',
        paidBy: 'pb',
        split: {
          mode: 'equal',
          parts: [{ participantId: 'pa' }, { participantId: 'pb' }],
        },
      }),
    ]),
  )
  expect(state.navigated).toContainEqual({
    to: '/shared-costs/$potId',
    params: { potId: 'pot1' },
    search: {},
  })
})

test('closing a changed expense asks first', () => {
  show('e1')
  const panel = screen.getByRole('complementary')
  fireEvent.change(within(panel).getByLabelText('Description'), {
    target: { value: 'Cottage' },
  })
  fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('Discard changes?')).toBeDefined()
  expect(state.navigated).toEqual([])
})

test('deleting an expense asks for confirmation', async () => {
  show('e1')
  const panel = screen.getByRole('complementary')
  fireEvent.click(within(panel).getByRole('button', { name: 'Delete' }))
  const asked = screen.getByRole('dialog', { name: 'Delete ‘Huisje’?' })
  expect(within(asked).getByText('Delete ‘Huisje’?')).toBeDefined()
  expect(state.calls).toEqual([])
  fireEvent.click(within(asked).getByRole('button', { name: 'Delete' }))
  await waitFor(() =>
    expect(state.calls).toContainEqual([
      'pots:removeExpense',
      { groupSlug: 'jansen-household', expenseId: 'e1' },
    ]),
  )
})

test('settle up marks a transfer paid and undoes a settlement', async () => {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Settle up' }))
  const dialog = screen.getByRole('dialog', { name: 'Settle up' })
  expect(
    within(dialog).getByRole('link', { name: 'Pay Anne €150.00' }),
  ).toBeDefined()
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: 'Mark Bram to Anne €150.00 paid',
    }),
  )
  await waitFor(() =>
    expect(state.calls).toContainEqual([
      'pots:settle',
      {
        groupSlug: 'jansen-household',
        potId: 'pot1',
        from: 'pb',
        to: 'pa',
        amountCents: 15000,
      },
    ]),
  )
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Undo Bram to Anne €10.00' }),
  )
  await waitFor(() =>
    expect(state.calls).toContainEqual([
      'pots:undoSettlement',
      { groupSlug: 'jansen-household', settlementId: 's1' },
    ]),
  )
})

test('a saved receipt shows its photo, opening full size', () => {
  show('e2')
  const panel = screen.getByRole('complementary')
  const photo = within(panel).getByRole('img', { name: 'Photo of the receipt' })
  expect(photo.getAttribute('src')).toBe(
    'https://site.test/pots/receipt?id=e2&k=k1&s=sig',
  )
  const open = within(panel).getByRole('link', {
    name: /^Photo of the receipt\s*\(opens in a new tab\)$/,
  })
  expect(open.getAttribute('href')).toBe(photo.getAttribute('src'))
  expect(open.getAttribute('target')).toBe('_blank')
  expect(within(panel).queryByText(/on your phone/)).toBeNull()
})

test('a receipt without an address, or one that fails to load, says so', () => {
  const [, withReceipt] = POT.expenses
  state.queries['pots:get'] = {
    ...POT,
    expenses: [
      POT.expenses[0],
      { ...withReceipt, receipt: { ...withReceipt.receipt, signedUrl: null } },
    ],
  }
  const { unmount } = show('e2')
  expect(
    screen.getByText(
      'The receipt photo cannot be shown right now. Try again later.',
    ),
  ).toBeDefined()
  unmount()

  state.queries['pots:get'] = POT
  show('e2')
  fireEvent.error(screen.getByRole('img', { name: 'Photo of the receipt' }))
  expect(
    screen.getByText(
      'The receipt photo cannot be shown right now. Try again later.',
    ),
  ).toBeDefined()
})

const GUEST = {
  _id: 'pg',
  name: 'Gijs',
  userId: null,
  guest: true,
  balanceCents: 0,
  paymentLink: 'https://bunq.me/gijs',
  linkEverywhere: false,
}

function openSettleUp() {
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Settle up' }))
  return screen.getByRole('dialog', { name: 'Settle up' })
}

test('settle up sets your own payment link, for every pot when asked', async () => {
  const dialog = openSettleUp()
  // Anne is another Member: only she sets her link.
  expect(
    within(dialog).queryByRole('button', { name: /Payment link for Anne/ }),
  ).toBeNull()
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Add: Payment link for Bram' }),
  )
  const form = within(dialog).getByRole('form', {
    name: 'Payment link for Bram',
  })
  const field = within(form).getByLabelText('Link')
  fireEvent.change(field, { target: { value: 'http://tikkie.me/pay/b' } })
  expect(within(form).getByText('That is not an https link.')).toBeDefined()
  expect(within(form).getByRole('button', { name: 'Save' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )

  fireEvent.change(field, { target: { value: ' https://tikkie.me/pay/b ' } })
  fireEvent.click(within(form).getByLabelText('Also in other pots'))
  fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
  await waitFor(() =>
    expect(state.calls).toContainEqual([
      'pots:setPaymentLink',
      {
        groupSlug: 'jansen-household',
        participantId: 'pb',
        link: 'https://tikkie.me/pay/b',
        everywhere: true,
      },
    ]),
  )
  await waitFor(() => expect(within(dialog).queryByRole('form')).toBeNull())
  // Focus goes back to the row's button.
  await waitFor(() =>
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: 'Add: Payment link for Bram' }),
    ),
  )
})

test('anyone may change or remove a guest’s link, never for every pot', async () => {
  state.queries['pots:get'] = {
    ...POT,
    participants: [...POT.participants, GUEST],
  }
  const dialog = openSettleUp()
  expect(within(dialog).getByText('bunq.me/gijs')).toBeDefined()
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Edit: Payment link for Gijs' }),
  )
  const form = within(dialog).getByRole('form', {
    name: 'Payment link for Gijs',
  })
  expect(within(form).queryByLabelText('Also in other pots')).toBeNull()
  fireEvent.click(within(form).getByRole('button', { name: 'Remove link' }))
  await waitFor(() =>
    expect(state.calls).toContainEqual([
      'pots:setPaymentLink',
      {
        groupSlug: 'jansen-household',
        participantId: 'pg',
        link: '',
        everywhere: false,
      },
    ]),
  )
})

test('keyboard focus stays put while a link form is open or saving', async () => {
  state.queries['pots:get'] = {
    ...POT,
    participants: [...POT.participants, GUEST],
  }
  let finish = () => {}
  state.pending = new Promise((resolve) => {
    finish = resolve
  })
  const dialog = openSettleUp()
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Edit: Payment link for Gijs' }),
  )
  // Another row's button stays in the tab order, but does nothing.
  const other = within(dialog).getByRole('button', {
    name: 'Add: Payment link for Bram',
  })
  expect(other).toHaveAttribute('aria-disabled', 'true')
  expect(other).not.toBeDisabled()
  fireEvent.click(other)
  expect(within(dialog).getAllByRole('form')).toHaveLength(1)

  const form = within(dialog).getByRole('form', {
    name: 'Payment link for Gijs',
  })
  const remove = within(form).getByRole('button', { name: 'Remove link' })
  remove.focus()
  fireEvent.click(remove)
  await waitFor(() => expect(remove).toHaveAttribute('aria-disabled', 'true'))
  expect(remove).not.toBeDisabled()
  expect(document.activeElement).toBe(remove)
  // A second click while it saves sends nothing more.
  fireEvent.click(remove)
  fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }))
  expect(state.calls.filter(([name]) => name === 'pots:setPaymentLink')).toHaveLength(1)
  expect(within(dialog).getByRole('form')).toBeDefined()

  finish()
  await waitFor(() => expect(within(dialog).queryByRole('form')).toBeNull())
})

test('a closed pot shows payment links but does not change them', () => {
  // The web opens Settle up only on an open pot; the form holds the rule too.
  const closed = {
    ...POT,
    status: 'closed',
    participants: [...POT.participants, GUEST],
  } as unknown as Pot
  renderInGroup(
    <PotSettleDialog pot={closed} groupSlug="jansen-household" onClose={() => {}} />,
  )
  const dialog = screen.getByRole('dialog', { name: 'Settle up' })
  expect(within(dialog).getByText('tikkie.me/pay/x')).toBeDefined()
  expect(
    within(dialog).queryByRole('button', { name: /Payment link for/ }),
  ).toBeNull()
})

test('an expense that is not in the pot says so', () => {
  show('gone')
  expect(screen.getByText('This expense is not in this pot.')).toBeDefined()
})

test('the pot list shows open pots first, with your balance', () => {
  state.queries['pots:list'] = [
    {
      _id: 'p2',
      name: 'Old trip',
      status: 'closed',
      participantCount: 2,
      expenseCount: 1,
      totalCents: 100,
      myBalanceCents: 0,
    },
    {
      _id: 'p1',
      name: 'Weekend Texel',
      status: 'open',
      participantCount: 3,
      expenseCount: 4,
      totalCents: 88640,
      myBalanceCents: -9520,
    },
  ]
  renderInGroup(
    <main>
      <PotsPage />
    </main>,
  )
  const open = screen.getByRole('list', { name: 'Open' })
  expect(within(open).getByText('Weekend Texel')).toBeDefined()
  expect(within(open).getByText('−€95.20')).toBeDefined()
  expect(within(open).getByText('3 people · 4 expenses')).toBeDefined()
  const closed = screen.getByRole('list', { name: 'Closed' })
  expect(within(closed).getByText('Old trip')).toBeDefined()
  expect(screen.getByText('1 open pot')).toBeDefined()
})
