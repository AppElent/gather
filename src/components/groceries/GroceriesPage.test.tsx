import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup, TEST_GROUP } from '../app/testing'
import { GroceriesItemPage } from './GroceriesNestedPages'
import { GroceriesPage } from './GroceriesPage'
import { GroceriesSettingsPage } from './GroceriesSettingsPage'
import { CATCH_UP_MS, NOT_LIVE_GRACE_MS } from './NotLiveNotice'
import { RecentPanel } from './RecentPanel'

const state = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  fail: new Set<string>(),
  navigated: [] as { to: string; search?: Record<string, string> }[],
  blocker: null as null | { shouldBlockFn: () => boolean },
  blocked: false,
  connection: { isWebSocketConnected: true, hasEverConnected: true },
}))

vi.mock('../../../convex/_generated/api', () => {
  const module = (name: string) =>
    new Proxy({}, { get: (_, key) => `${name}:${String(key)}` })
  return { api: new Proxy({}, { get: (_, key) => module(String(key)) }) }
})

vi.mock('convex/react', () => ({
  useQuery: (name: string, args: unknown) => {
    if (args === 'skip') return undefined
    const answer = state.queries[name]
    return typeof answer === 'function' ? answer(args) : answer
  },
  useMutation: (name: string) => async (args: Record<string, unknown>) => {
    state.calls.push([name, args])
    if (state.fail.has(name)) throw new Error('nope')
    return 'new-id'
  },
  useAction: () => async () => ({ status: 'unavailable' }),
  useConvexConnectionState: () => state.connection,
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async (to: (typeof state.navigated)[number]) => {
    state.navigated.push(to)
  },
  useBlocker: (options: { shouldBlockFn: () => boolean }) => {
    state.blocker = options
    return state.blocked
      ? { status: 'blocked', proceed: () => {}, reset: () => {} }
      : { status: 'idle' }
  },
  Link: ({
    children,
    to,
    search,
    ...rest
  }: {
    children: ReactNode
    to: string
    search?: Record<string, string>
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to} {...rest}>
      {children}
    </a>
  ),
}))

const list = (id: string, name: string, order: number) => ({
  _id: id,
  name,
  order,
  grocery: true,
  writable: true,
  provider: 'local',
  aisleOrder: null,
  checkedClearedAt: null,
  suggestionsOff: false,
})
const task = (id: string, title: string, more: object = {}) => ({
  _id: id,
  _creationTime: Date.UTC(2026, 9, 1, 12),
  listId: 'l1',
  title,
  done: false,
  createdBy: 'u1',
  ...more,
})

const MILK = task('t1', 'Melk', { quantity: 2, unit: 'pak', category: 'dairy' })
const SOAP = task('t2', 'Zeep', { category: 'household' })
const DONE = task('t3', 'Brood', { done: true, doneAt: 5, category: 'bakery' })

beforeEach(() => {
  window.localStorage.clear()
  state.calls = []
  state.fail = new Set()
  state.navigated = []
  state.blocked = false
  state.blocker = null
  state.connection = { isWebSocketConnected: true, hasEverConnected: true }
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  state.queries = {
    'taskLists:list': [list('l2', 'Markt', 2), list('l1', 'Supermarkt', 1)],
    'tasks:openCounts': [{ listId: 'l1', open: 2 }],
    'tasks:listByList': ({ listId }: { listId: string }) =>
      listId === 'l1' ? [SOAP, MILK, DONE] : [],
    'tasks:listOf': ({ taskId }: { taskId: string }) =>
      ['t1', 't2', 't3'].includes(taskId) ? 'l1' : null,
    'tasks:groceryHabits': {
      habits: [
        {
          key: 'melk',
          title: 'Melk',
          count: 9,
          lastAt: 1,
          intervalDays: 7,
          quantity: 1,
          unit: 'pak',
          category: 'dairy',
        },
      ],
      suggestions: [],
    },
    'tasks:recentGroceries': [
      { _id: 't3', title: 'Brood', doneAt: Date.now(), category: 'bakery' },
      { _id: 't9', title: 'melk', doneAt: Date.now(), category: 'dairy' },
    ],
    'groceryStaples:list': { staples: [], list: null },
    'groups:members': [{ userId: 'u1', name: 'Anna', role: 'admin' }],
    'groceryLines:aisles': undefined,
  }
})

const callsOf = (name: string) =>
  state.calls.filter(([called]) => called === name).map(([, args]) => args)

describe('the list', () => {
  test('groups open items by aisle in the walking order, with a Checked section', () => {
    renderInGroup(<GroceriesPage />)
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent)
    expect(headings.indexOf('Dairy and eggs')).toBeLessThan(
      headings.indexOf('Household'),
    )
    expect(screen.getByText('2 items on Supermarkt')).toBeTruthy()
    expect(screen.getByText('(1)')).toBeTruthy()
  })

  test('a repeating item checked off waits off the list for its next date (APP-520)', () => {
    const repeat = { mode: 'afterDone', every: 1, unit: 'week' }
    state.queries['tasks:listByList'] = () => [
      SOAP,
      MILK,
      task('t4', 'Koffie', { repeat, dueDate: '2999-01-01', everChecked: true }),
      task('t5', 'Thee', { repeat, dueDate: '2020-01-01', everChecked: true }),
    ]
    renderInGroup(<GroceriesPage />)
    expect(screen.getByText('3 items on Supermarkt')).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: 'Check Koffie' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Check Thee' })).toBeTruthy()
  })

  test('checks an item, and says so when that fails', async () => {
    state.fail.add('tasks:toggleDone')
    renderInGroup(<GroceriesPage />)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Check Melk' }))
    expect(callsOf('tasks:toggleDone')[0]).toMatchObject({ taskId: 't1' })
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  test('a row opens the panel through the URL, keeping the list and the tab', () => {
    renderInGroup(<GroceriesPage selectedListId="l1" tab="stock" />)
    fireEvent.click(screen.getByRole('button', { name: /^Melk, 2/ }))
    expect(state.navigated[0]).toMatchObject({
      to: '/groceries',
      search: { list: 'l1', item: 't1', tab: 'stock' },
    })
  })

  test('the switcher changes the list in the URL', () => {
    renderInGroup(<GroceriesPage />)
    fireEvent.click(screen.getByRole('button', { name: 'List: Supermarkt, switch' }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^Markt/ }))
    expect(state.navigated[0].search).toEqual({ list: 'l2' })
  })

  test('offers From a recipe once, whether the list has items or not (APP-1262)', () => {
    const { unmount } = renderInGroup(<GroceriesPage />)
    expect(screen.getAllByRole('button', { name: 'From a recipe' })).toHaveLength(1)
    unmount()

    state.queries['tasks:listByList'] = () => []
    renderInGroup(<GroceriesPage />)
    expect(screen.getAllByRole('button', { name: 'From a recipe' })).toHaveLength(1)
  })

  test('a Group without a grocery list is offered one', () => {
    state.queries['taskLists:list'] = []
    renderInGroup(<GroceriesPage />)
    expect(screen.getByText('No grocery list yet')).toBeTruthy()
  })
})

describe('not live (APP-1990)', () => {
  test('says so after a dropped connection, nudges a reconnect, and goes once back', () => {
    vi.useFakeTimers()
    try {
      const online = vi.fn()
      window.addEventListener('online', online)
      // Convex hands out the same result until the list changes.
      const items = [SOAP, MILK, DONE]
      state.queries['tasks:listByList'] = () => items
      const { rerender } = renderInGroup(<GroceriesPage />)
      expect(screen.queryByText('Not live')).toBeNull()

      state.connection = { isWebSocketConnected: false, hasEverConnected: true }
      rerender(<GroceriesPage />)
      // A blip says nothing.
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.queryByText('Not live')).toBeNull()
      act(() => vi.advanceTimersByTime(2500))
      expect(screen.getByText('Not live')).toBeTruthy()
      expect(screen.getByText(/catches up by itself/)).toBeTruthy()

      act(() => vi.advanceTimersByTime(5000))
      expect(online).toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Try now' }))
      expect(online.mock.calls.length).toBeGreaterThan(1)

      // Back online, the notice waits for the list to come in again.
      state.connection = { isWebSocketConnected: true, hasEverConnected: true }
      rerender(<GroceriesPage />)
      expect(screen.getByText('Not live')).toBeTruthy()
      act(() => vi.advanceTimersByTime(CATCH_UP_MS))
      expect(screen.queryByText('Not live')).toBeNull()
      window.removeEventListener('online', online)
    } finally {
      vi.useRealTimers()
    }
  })

  test('goes as soon as the list comes in again', () => {
    vi.useFakeTimers()
    try {
      const items = [SOAP, MILK, DONE]
      state.queries['tasks:listByList'] = () => items
      const { rerender } = renderInGroup(<GroceriesPage />)
      state.connection = { isWebSocketConnected: false, hasEverConnected: true }
      rerender(<GroceriesPage />)
      act(() => vi.advanceTimersByTime(NOT_LIVE_GRACE_MS))
      expect(screen.getByText('Not live')).toBeTruthy()
      state.connection = { isWebSocketConnected: true, hasEverConnected: true }
      rerender(<GroceriesPage />)
      expect(screen.getByText('Not live')).toBeTruthy()
      const caughtUp = [SOAP, DONE]
      state.queries['tasks:listByList'] = () => caughtUp
      rerender(<GroceriesPage />)
      expect(screen.queryByText('Not live')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  test('the first connection is no lost one', () => {
    vi.useFakeTimers()
    try {
      state.connection = { isWebSocketConnected: false, hasEverConnected: false }
      renderInGroup(<GroceriesPage />)
      act(() => vi.advanceTimersByTime(10_000))
      expect(screen.queryByText('Not live')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('adding', () => {
  const input = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Add item' })
  const type = (value: string) => {
    fireEvent.focus(input())
    fireEvent.change(input(), { target: { value } })
  }

  test('takes the amount off the line and clears the field at once', async () => {
    renderInGroup(<GroceriesPage />)
    type('3 pak yoghurt')
    expect(
      within(screen.getByTestId('grocery-recognised')).getByText('Yoghurt'),
    ).toBeTruthy()
    fireEvent.submit(input())
    expect(input().value).toBe('')
    await waitFor(() =>
      expect(callsOf('tasks:add')[0]).toMatchObject({
        listId: 'l1',
        title: 'Yoghurt',
        quantity: 3,
        unit: 'pak',
      }),
    )
  })

  test('reads a repeat as the task field does, on its own chip (APP-993)', async () => {
    renderInGroup(<GroceriesPage />)
    type('2 pak koffie elke 2 weken')
    const recognised = screen.getByTestId('grocery-recognised')
    expect(within(recognised).getByText('Koffie')).toBeTruthy()
    expect(within(recognised).getByTestId('grocery-repeat').textContent).toMatch(
      /^Every 2 weeks/,
    )
    fireEvent.submit(input())
    await waitFor(() => expect(callsOf('tasks:add')).toHaveLength(1))
    const added = callsOf('tasks:add')[0]!
    expect(added).toMatchObject({
      title: 'Koffie',
      quantity: 2,
      unit: 'pak',
      repeat: { mode: 'fixed', unit: 'week', every: 2 },
    })
    // On the list from today.
    expect(added.dueDate).toBe(added.today)
  })

  test('a repeat chip’s × leaves its words in the name', async () => {
    renderInGroup(<GroceriesPage />)
    type('thee elke week')
    fireEvent.click(screen.getByRole('button', { name: /^Remove Every week/ }))
    expect(screen.queryByTestId('grocery-repeat')).toBeNull()
    fireEvent.submit(input())
    await waitFor(() =>
      expect(callsOf('tasks:add')[0]).toMatchObject({ title: 'Thee elke week' }),
    )
    expect(callsOf('tasks:add')[0]!.repeat).toBeUndefined()
  })

  test('a failed add puts the line back', async () => {
    state.fail.add('tasks:add')
    renderInGroup(<GroceriesPage />)
    type('yoghurt')
    fireEvent.submit(input())
    await waitFor(() => expect(input().value).toBe('yoghurt'))
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  test('an aisle chosen here is saved on the new item', async () => {
    renderInGroup(<GroceriesPage />)
    type('yoghurt')
    fireEvent.click(screen.getByRole('button', { name: /^Aisle:/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Household' }))
    fireEvent.submit(input())
    await waitFor(() =>
      expect(callsOf('tasks:update')[0]).toMatchObject({
        taskId: 'new-id',
        category: 'household',
      }),
    )
  })

  test('a suggestion for an open item adds the typed amount to it', async () => {
    renderInGroup(<GroceriesPage />)
    type('3 pak mel')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.submit(input())
    await waitFor(() =>
      expect(callsOf('tasks:update')[0]).toMatchObject({
        taskId: 't1',
        quantity: 5,
        unit: 'pak',
      }),
    )
    expect(callsOf('tasks:add')).toEqual([])
  })

  test('a suggestion for a waiting repeating item brings it forward, no second copy (APP-1000)', async () => {
    const repeat = { mode: 'fixed', every: 1, unit: 'week' }
    state.queries['tasks:listByList'] = () => [
      SOAP,
      task('t1', 'Melk', {
        quantity: 2,
        unit: 'pak',
        repeat,
        dueDate: '2999-01-01',
        everChecked: true,
      }),
    ]
    renderInGroup(<GroceriesPage />)
    type('3 pak mel')
    const option = screen.getByRole('option', { name: /Melk/ })
    // Not on the list, so not said to be.
    expect(option.textContent).not.toMatch(/already on the list/)
    expect(option.textContent).toMatch(/\+3 packs/)
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.submit(input())
    await waitFor(() =>
      expect(callsOf('tasks:update')[0]).toMatchObject({
        taskId: 't1',
        quantity: 5,
        unit: 'pak',
      }),
    )
    expect(callsOf('tasks:bringForward')).toEqual([
      { taskId: 't1', groupSlug: TEST_GROUP.slug },
    ])
    // Forward before the amount is added.
    const order = state.calls.map(([name]) => name)
    expect(order.indexOf('tasks:bringForward')).toBeLessThan(
      order.indexOf('tasks:update'),
    )
    expect(callsOf('tasks:add')).toEqual([])
  })

  test('a suggestion for an item on the list does not move it', async () => {
    renderInGroup(<GroceriesPage />)
    type('mel')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.submit(input())
    await waitFor(() => expect(input().value).toBe(''))
    expect(callsOf('tasks:bringForward')).toEqual([])
    expect(callsOf('tasks:add')).toEqual([])
  })
})

describe('coming back later (APP-987)', () => {
  const MONTHLY = { mode: 'fixed', unit: 'month', every: 1, monthDay: 31 }
  const COFFEE = task('t4', 'Koffie', {
    repeat: MONTHLY,
    dueDate: '2999-01-31',
    everChecked: true,
    quantity: 2,
    unit: 'pak',
  })
  const waits = (rows: object[]) => {
    state.queries['tasks:listByList'] = () => rows
    state.queries['tasks:listOf'] = () => 'l1'
  }
  const expand = () =>
    fireEvent.click(screen.getByRole('button', { name: /^Coming back later/ }))

  test('waits collapsed under Checked, counted nowhere else', () => {
    waits([SOAP, MILK, DONE, COFFEE])
    renderInGroup(<GroceriesPage />)
    expect(screen.getByText('2 items on Supermarkt')).toBeTruthy()
    const section = screen.getByTestId('grocery-waiting')
    expect(within(section).getByText('(1)')).toBeTruthy()
    expect(screen.queryByText('Koffie')).toBeNull()
    expand()
    expect(screen.getByTestId('waiting-meta-t4').textContent).toMatch(
      /^Back on .*2999 · every month on day 31$/i,
    )
    expect(
      screen.getByText(/Repeating items wait here until their next time/),
    ).toBeTruthy()
  })

  test('is there with an otherwise empty list', () => {
    waits([COFFEE])
    renderInGroup(<GroceriesPage />)
    expect(screen.getByText('Supermarkt is empty')).toBeTruthy()
    expect(screen.getByTestId('grocery-waiting')).toBeTruthy()
  })

  test('the plus puts it on the list now; Undo waits as before, rule and all', async () => {
    waits([MILK, COFFEE])
    renderInGroup(<GroceriesPage />)
    expand()
    fireEvent.click(
      screen.getByRole('button', { name: 'Put Koffie on the list now' }),
    )
    await screen.findByText('Koffie is back on the list')
    expect(callsOf('tasks:bringForward')).toEqual([
      { taskId: 't4', groupSlug: 'jansen-household' },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(callsOf('tasks:update')).toEqual([
        expect.objectContaining({
          taskId: 't4',
          dueDate: '2999-01-31',
          repeat: MONTHLY,
        }),
      ]),
    )
    expect(callsOf('tasks:update')[0]).not.toHaveProperty('done')
  })

  test('Stop repeating checks it off without a rule; Undo reopens it waiting', async () => {
    waits([MILK, COFFEE])
    renderInGroup(<GroceriesPage />)
    expand()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Koffie' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop repeating' }))
    await screen.findByText('Koffie no longer repeats')
    expect(callsOf('tasks:update')).toEqual([
      {
        taskId: 't4',
        groupSlug: 'jansen-household',
        repeat: null,
        done: true,
        dueDate: null,
      },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(callsOf('tasks:update')[1]).toMatchObject({
        taskId: 't4',
        dueDate: '2999-01-31',
        repeat: MONTHLY,
        done: false,
      }),
    )
  })

  test('a list Gather may not write keeps Open only', () => {
    state.queries['taskLists:list'] = [
      { ...list('l1', 'Supermarkt', 1), writable: false },
    ]
    waits([MILK, COFFEE])
    renderInGroup(<GroceriesPage />)
    expand()
    expect(
      screen.queryByRole('button', { name: 'Put Koffie on the list now' }),
    ).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Koffie' }))
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual(['Open'])
  })

  test('its editor says when it comes back and who checked it, and stops it', async () => {
    waits([MILK, COFFEE])
    state.queries['tasks:completions'] = [
      { _id: 'c1', completedAt: Date.UTC(2026, 10, 7, 12), byName: 'Anna' },
    ]
    renderInGroup(<GroceriesPage selectedItemId="t4" />)
    const card = screen.getByTestId('grocery-item-waiting')
    expect(within(card).getByRole('heading').textContent).toMatch(/^Back on /)
    expect(card.textContent).toMatch(
      /Repeats every month on day 31\. Checked by Anna on Sat, November 7\.Put/,
    )
    fireEvent.click(within(card).getByRole('button', { name: 'Stop repeating' }))
    await screen.findByText('Koffie no longer repeats')
    expect(callsOf('tasks:update')[0]).toMatchObject({
      taskId: 't4',
      repeat: null,
      done: true,
      dueDate: null,
    })
  })

  test('an item never checked, or due, has no card', () => {
    waits([MILK, { ...COFFEE, everChecked: false }])
    renderInGroup(<GroceriesPage selectedItemId="t4" />)
    expect(screen.queryByTestId('grocery-item-waiting')).toBeNull()
  })
})

describe('the item editor', () => {
  const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name)

  test('saves only what changed', async () => {
    renderInGroup(<GroceriesPage selectedItemId="t1" />)
    expect(screen.getByText(/Added by Anna/)).toBeTruthy()
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' })
    expect(save.disabled).toBe(true)
    fireEvent.change(field('Note'), { target: { value: 'halfvol' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(() =>
      expect(callsOf('tasks:update')).toEqual([
        { taskId: 't1', groupSlug: 'jansen-household', notes: 'halfvol' },
      ]),
    )
  })

  test('another Member’s change lands beside a draft, not over it', () => {
    const page = <GroceriesPage selectedItemId="t1" />
    const { rerender } = renderInGroup(page)
    fireEvent.change(field('Note'), { target: { value: 'halfvol' } })
    state.queries['tasks:listByList'] = () => [{ ...MILK, title: 'Havermelk' }]
    rerender(<GroceriesPage selectedItemId="t1" />)
    expect(field('Note').value).toBe('halfvol')
    expect(field('Name').value).toBe('Havermelk')
  })

  test('leaving is blocked only while something is unsaved', () => {
    renderInGroup(<GroceriesPage selectedItemId="t1" />)
    expect(state.blocker?.shouldBlockFn()).toBe(false)
    fireEvent.change(field('Name'), { target: { value: 'Havermelk' } })
    expect(state.blocker?.shouldBlockFn()).toBe(true)
    fireEvent.change(field('Name'), { target: { value: 'Melk' } })
    expect(state.blocker?.shouldBlockFn()).toBe(false)
  })

  test('a blocked leave asks', () => {
    state.blocked = true
    renderInGroup(<GroceriesPage selectedItemId="t1" />)
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  test('an amount that is none cannot be saved', () => {
    renderInGroup(<GroceriesPage selectedItemId="t1" />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), {
      target: { value: 'veel' },
    })
    expect(screen.getByRole('alert').textContent).toContain('positive amount')
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled,
    ).toBe(true)
  })

  test('tells loading, an unknown address and a deleted item apart', () => {
    state.queries['tasks:listOf'] = undefined
    const { rerender } = renderInGroup(<GroceriesItemPage itemId="t1" />)
    expect(screen.getByRole('status').textContent).toBe('Loading…')
    state.queries['tasks:listOf'] = 'l1'
    rerender(<GroceriesItemPage itemId="t1" />)
    expect(field('Name').value).toBe('Melk')
    state.queries['tasks:listOf'] = null
    rerender(<GroceriesItemPage itemId="t1" />)
    expect(screen.getByRole('status').textContent).toContain('deleted')
  })

  test('an address that never existed is not called deleted', () => {
    renderInGroup(<GroceriesItemPage itemId="nope" />)
    expect(screen.getByRole('status').textContent).toBe('Item not found.')
  })
})

test('Recent puts an item back and marks what is already open', async () => {
  renderInGroup(
    <RecentPanel
      groupSlug="jansen-household"
      timeZone={undefined}
      listId={'l1' as never}
      openTitles={['Melk']}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Brood/ }))
  await waitFor(() =>
    expect(callsOf('tasks:putBack')[0]).toMatchObject({
      taskId: 't3',
      listId: 'l1',
    }),
  )
  expect(screen.queryByRole('button', { name: /melk/ })).toBeNull()
})

test('Recent left open moves its Today label on at the Group midnight (APP-1001)', () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  // 23:59 in Amsterdam on Friday 27 November.
  vi.setSystemTime(new Date('2026-11-27T22:59:00Z'))
  try {
    state.queries['tasks:recentGroceries'] = [
      { _id: 't3', title: 'Brood', doneAt: Date.now(), category: 'bakery' },
    ]
    renderInGroup(
      <RecentPanel
        groupSlug="jansen-household"
        timeZone="Europe/Amsterdam"
        listId={'l1' as never}
        openTitles={[]}
        mode="page"
      />,
    )
    expect(screen.getByText(/^Today · /)).toBeTruthy()
    act(() => vi.advanceTimersByTime(90_000))
    expect(screen.queryByText(/^Today · /)).toBeNull()
    expect(screen.getByText('Friday, November 27')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

describe('settings', () => {
  const suggestions = () => screen.getByRole('switch', { name: 'Maybe needed' })
  const saved = () => callsOf('taskLists:setSuggestions')

  test('the gear opens the settings of the list on screen', () => {
    renderInGroup(<GroceriesPage selectedListId="l2" />, { locale: 'nl' })
    expect(
      screen.getByRole('link', { name: 'Instellingen van Boodschappen' }),
    ).toHaveAttribute('href', '/groceries/settings?list=l2')
  })

  test('without a grocery list there is nothing to set, so no gear', () => {
    state.queries['taskLists:list'] = []
    renderInGroup(<GroceriesPage />)
    expect(screen.queryByRole('link', { name: 'Groceries settings' })).toBeNull()
  })

  test('the page is of the list the gear was pressed on', () => {
    renderInGroup(<GroceriesSettingsPage listId="l2" />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Groceries settings' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Markt' })).toBeTruthy()
    expect(
      screen.getByText('For Markt, shared with everyone in Jansen household.'),
    ).toBeTruthy()
  })

  test('the address without a list opens the list last used', () => {
    window.localStorage.setItem(`gather:last-grocery-list:${TEST_GROUP.slug}`, 'l2')
    renderInGroup(<GroceriesSettingsPage />)
    expect(screen.getByRole('heading', { level: 2, name: 'Markt' })).toBeTruthy()
  })

  test('suggestions switch at once, for the list, one write at a time', async () => {
    renderInGroup(<GroceriesSettingsPage listId="l2" />)
    expect(suggestions()).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(suggestions())
    expect(suggestions()).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(suggestions())
    expect(saved()).toEqual([
      { listId: 'l2', groupSlug: TEST_GROUP.slug, on: false },
    ])
    // Settled: it reads the list again, which this test leaves as it was.
    await waitFor(() =>
      expect(suggestions()).toHaveAttribute('aria-checked', 'true'),
    )
  })

  test('a refused switch goes back and says so', async () => {
    state.fail.add('taskLists:setSuggestions')
    renderInGroup(<GroceriesSettingsPage listId="l2" />)
    fireEvent.click(suggestions())
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(suggestions()).toHaveAttribute('aria-checked', 'true')
  })

  test('the aisle order opens its dialog and saves for the list', async () => {
    renderInGroup(<GroceriesSettingsPage listId="l2" />)
    fireEvent.click(screen.getByRole('button', { name: 'Aisle order' }))
    const dialog = screen.getByRole('dialog', { name: 'Aisle order' })
    fireEvent.click(
      within(dialog).getAllByRole('button', { name: /^Move .* down$/ })[0],
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(callsOf('taskLists:setAisleOrder')).toMatchObject([
      { listId: 'l2', groupSlug: TEST_GROUP.slug },
    ])
  })

  test('a linked list that cannot be written has no aisle order and a switch that stays put', () => {
    state.queries['taskLists:list'] = [
      { ...list('l3', 'Google', 1), provider: 'google', writable: false },
    ]
    renderInGroup(<GroceriesSettingsPage />)
    expect(screen.queryByRole('button', { name: 'Aisle order' })).toBeNull()
    expect(suggestions()).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(suggestions())
    expect(saved()).toEqual([])
  })

  test('without a list it leads back to make one', () => {
    state.queries['taskLists:list'] = []
    renderInGroup(<GroceriesSettingsPage />)
    expect(
      screen.getByRole('link', { name: 'New grocery list' }),
    ).toHaveAttribute('href', '/groceries')
  })
})
