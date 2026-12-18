import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { renderInGroup, TEST_GROUP } from '../app/testing'
import { CurrentGroupContext } from '../app/useCurrentGroup'
import { SharedCostsPage } from './SharedCostsPage'

const state = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  fail: false,
  navigated: [] as unknown[],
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
    if (state.fail) throw new Error('nope')
    return 'p1'
  },
}))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async (to: unknown) => {
    state.navigated.push(to)
  },
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

const nora = { userId: 'n', name: 'Nora' }
const sam = { userId: 's', name: 'Sam' }
beforeEach(() => {
  state.calls = []
  state.fail = false
  state.navigated = []
  state.queries = {
    'groups:members': [nora, sam],
  }
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
})

const button = (name: string | RegExp, root = screen.getByRole('main')) =>
  within(root).getByRole('button', { name })

const show = (locale: 'en' | 'nl' = 'en') =>
  renderInGroup(
    <main>
      <SharedCostsPage />
    </main>,
    { locale },
  )

function pay(amount: string) {
  fireEvent.click(button('Add a payment'))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Amount'), {
    target: { value: amount },
  })
  fireEvent.click(button('Add', dialog))
}

test('stores nothing until it is saved, then keeps it as a closed pot and opens it', async () => {
  show()
  pay('0')
  expect(screen.getByText('That has to be more than nothing.')).toBeDefined()
  fireEvent.click(button('Cancel'))
  pay('10,00')
  expect(screen.getByText('Sam pays Nora')).toBeDefined()
  expect(state.calls).toEqual([])

  fireEvent.click(screen.getAllByRole('button', { name: 'Save this' })[0])
  const dialog = screen.getByRole('dialog')
  fireEvent.click(button('Save', dialog))
  expect(screen.getByText('Give it a name.')).toBeDefined()
  fireEvent.change(within(dialog).getByLabelText('What to call it'), {
    target: { value: ' Cake ' },
  })
  fireEvent.click(button('Save', dialog))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(state.calls).toEqual([
    [
      'pots:saveSplit',
      expect.objectContaining({
        groupSlug: 'jansen-household',
        name: 'Cake',
        totalCents: 1000,
        mode: 'equal',
        transfers: [{ from: sam, to: nora, amountCents: 500 }],
      }),
    ],
  ])
  expect(state.navigated).toEqual([
    { to: '/shared-costs/$potId', params: { potId: 'p1' } },
  ])
})

test('a refused save keeps the dialog open and says so', async () => {
  state.fail = true
  show()
  pay('10')
  fireEvent.click(screen.getAllByRole('button', { name: 'Save this' })[0])
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('What to call it'), {
    target: { value: 'Cake' },
  })
  fireEvent.click(button('Save', dialog))
  expect(await within(dialog).findByRole('alert')).toBeDefined()
})

test('custom starts from the equal split and has to add up', () => {
  show()
  pay('10')
  fireEvent.click(button('Custom'))
  const amount = screen.getByLabelText('Amount for Nora') as HTMLInputElement
  expect(amount.value).toBe('5')
  fireEvent.change(amount, { target: { value: '4' } })
  expect(
    screen.getAllByText('The amounts have to add up to what was paid.'),
  ).toHaveLength(2)
  for (const save of screen.getAllByRole('button', { name: 'Save this' }))
    expect((save as HTMLButtonElement).disabled).toBe(true)
})

test('euros are written the Dutch way in Dutch', () => {
  show('nl')
  fireEvent.click(button('Betaling toevoegen'))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Bedrag'), {
    target: { value: '10,50' },
  })
  fireEvent.click(button('Toevoegen', dialog))
  expect(screen.getAllByText(/€\s10,50/).length).toBeGreaterThan(0)
})

test('New split asks only about figures that would be lost', async () => {
  show()
  const what = screen.getByLabelText('What was it for') as HTMLInputElement
  fireEvent.change(what, { target: { value: 'Cake' } })
  pay('10')
  fireEvent.click(button('New split'))
  const asked = screen.getByRole('dialog')
  expect(within(asked).getByText('Replace what you have filled in?')).toBeDefined()
  fireEvent.click(button('Cancel', asked))
  expect(what.value).toBe('Cake')

  fireEvent.click(button('New split'))
  fireEvent.click(button('Replace', screen.getByRole('dialog')))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(what.value).toBe('')
  expect(screen.getByText('Nothing to divide yet')).toBeDefined()
  fireEvent.click(button('New split'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('somebody is always left to divide it between, and a payment can go', () => {
  show()
  pay('10')
  const group = screen.getByRole('group', { name: 'Split between' })
  fireEvent.click(button('Sam', group))
  expect(screen.getByText('Nothing to settle')).toBeDefined()
  fireEvent.click(button('Nora', group))
  expect(button('Nora', group).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button('Remove €10.00 from Nora'))
  expect(screen.getByText('Nothing to divide yet')).toBeDefined()
})

test('another Group starts with an empty calculator', () => {
  const page = (slug: string) => (
    <main>
      <CurrentGroupContext
        value={{
          current: { ...TEST_GROUP, slug },
          groups: [],
          setCurrentGroup: () => {},
        }}
      >
        <SharedCostsPage />
      </CurrentGroupContext>
    </main>
  )
  const { rerender } = renderInGroup(page('a'))
  pay('10')
  rerender(page('b'))
  expect(screen.getByText('Nothing to divide yet')).toBeDefined()
})
