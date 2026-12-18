import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { PotPage } from './PotPage'
import { PotsPage } from './PotsPage'

const state = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  navigated: [] as unknown[],
  desktop: true,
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
      receipt: { url: '/pots/receipt?id=e2', version: 1 },
    },
  ],
}

beforeEach(() => {
  state.calls = []
  state.navigated = []
  state.desktop = true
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
