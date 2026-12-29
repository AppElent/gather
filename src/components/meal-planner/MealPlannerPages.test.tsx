import { addDays, mondayStart, todayIn } from '@gather/core/civil-date'
import { resolveMealPreferences } from '@gather/core/meal-preferences'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup, TEST_GROUP } from '../app/testing'
import { MealPlannerNotices } from './MealPlannerNotices'
import { MealPlannerPage } from './MealPlannerPage'
import { MealPreferencesPage } from './MealPreferencesPage'
import { RecordPage } from './RecordPage'

const state = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  answers: {} as Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  fail: new Set<string>(),
  navigated: [] as { to: string; search?: Record<string, string> }[],
}))

vi.mock('../../../convex/_generated/api', () => {
  const module = (name: string) =>
    new Proxy({}, { get: (_, key) => `${name}:${String(key)}` })
  return { api: new Proxy({}, { get: (_, key) => module(String(key)) }) }
})

vi.mock('convex/react', () => {
  const call = (name: string) => {
    const run = async (args: Record<string, unknown>) => {
      state.calls.push([name, args])
      if (state.fail.has(name)) throw new Error('nope')
      return state.answers[name] ?? null
    }
    return Object.assign(run, { withOptimisticUpdate: () => run })
  }
  return {
    useQuery: (name: string, args: unknown) =>
      args === 'skip' ? undefined : state.queries[name],
    useQueries: () => ({}),
    useMutation: call,
    useAction: call,
    useConvexConnectionState: () => ({ isWebSocketConnected: true }),
  }
})

vi.mock('@tanstack/react-router', () => {
  const navigate = async (to: (typeof state.navigated)[number]) => {
    state.navigated.push(to)
  }
  return {
    useNavigate: () => navigate,
    Link: ({
      children,
      to,
      search,
      params: _params,
      resetScroll: _resetScroll,
      ...rest
    }: {
      children: ReactNode
      to: string
      search?: Record<string, string>
      params?: unknown
      resetScroll?: boolean
    }) => (
      <a {...rest} href={`${to}?${new URLSearchParams(search)}`}>
        {children}
      </a>
    ),
  }
})

const MONDAY = mondayStart(todayIn(TEST_GROUP.timeZone))
const day = (index: number) => addDays(MONDAY, index)
const meal = (
  id: string,
  date: string,
  title: string,
  more: { recipeId?: string } & Record<string, unknown> = {},
) => ({
  _id: id,
  date,
  slot: 'dinner',
  title,
  // As the week query sends it: the dish the meal holds (APP-2021).
  dish: more.recipeId ? `recipe:${more.recipeId}` : 'none',
  ...more,
})
const draft = (id: string, date: string, title: string) => ({
  _id: id,
  date,
  slot: 'dinner',
  title,
  reason: 'Highly rated',
  source: 'ai',
  wishes: [],
})
const members = [
  { userId: 'u1', name: 'Eva' },
  { userId: 'u2', name: 'Sam' },
]
const week = (meals: object[]) => ({
  meals,
  members,
  events: [],
  preferences: resolveMealPreferences(null, members),
  groceryListId: null,
})

const calls = (name: string) =>
  state.calls.filter(([each]) => each === name).map(([, args]) => args)
const show = (page: ReactNode) =>
  renderInGroup(<MealPlannerNotices>{page}</MealPlannerNotices>)
const row = (date: string) =>
  within(screen.getByTestId(`day-${date}`))
    .getByText('Dinner')
    .closest('li') as HTMLElement

function drag(from: HTMLElement, to: HTMLElement) {
  const dataTransfer = { setData() {}, effectAllowed: '', dropEffect: '' }
  fireEvent.dragStart(from, { dataTransfer })
  fireEvent.dragOver(to, { dataTransfer })
  fireEvent.drop(to, { dataTransfer })
}

beforeEach(() => {
  state.calls = []
  state.fail = new Set()
  state.navigated = []
  state.answers = {
    'mealPlan:move': { kind: 'move' },
    'mealPlan:remove': { previousId: 'm1', dish: 'none', date: day(0), slot: 'dinner', title: 'Pasta' },
    'mealPlanDrafts:accept': 'planned',
    'mealPlanDrafts:acceptAll': { skipped: 0 },
    'mealPlanDrafts:regenerate': { status: 'ai' },
  }
  window.matchMedia = ((media: string) => ({
    matches: true,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  state.queries = {
    'mealPlan:week': week([
      meal('m1', day(0), 'Pasta'),
      meal('m2', day(2), 'Tacos'),
    ]),
    'mealPlanDrafts:list': [],
    'groceryStaples:list': { staples: [] },
    'aiUsage:today': { used: 0, left: 30, limit: 30 },
  }
})

describe('the week', () => {
  test('seven day cards, what is planned and the summary', () => {
    show(<MealPlannerPage search={{}} />)
    expect(screen.getAllByTestId(/^day-/)).toHaveLength(7)
    // Dinners only, over the days with dinner on (APP-1260).
    expect(screen.getByTestId('wash-summary').textContent).toBe(
      '2 of 7 dinners planned · 2 people',
    )
    expect(within(row(day(0))).getByRole('link', { name: /Pasta/ })).toBeTruthy()
    expect(
      within(row(day(1))).getByRole('button', { name: /choose something/i }),
    ).toBeTruthy()
  })

  test('dragging moves a meal to another day, and swaps on a planned one', async () => {
    show(<MealPlannerPage search={{}} />)
    drag(row(day(0)), row(day(4)))
    await screen.findByText(/Pasta moved to/)
    state.answers['mealPlan:move'] = { kind: 'swap' }
    drag(row(day(0)), row(day(2)))
    await screen.findByText('Pasta swapped with Tacos.')
    expect(calls('mealPlan:move')).toEqual([
      expect.objectContaining({ id: 'm1', date: day(4), slot: 'dinner' }),
      expect.objectContaining({ id: 'm1', date: day(2), slot: 'dinner' }),
    ])
  })

  test('a meal dropped where it is, writes nothing', () => {
    show(<MealPlannerPage search={{}} />)
    drag(row(day(0)), row(day(0)))
    expect(calls('mealPlan:move')).toEqual([])
  })

  test('next week offers its open evenings to Plan my week, on just those days', () => {
    state.queries['mealPlan:week'] = week([
      meal('n1', day(7), 'Pasta'),
      meal('n2', day(9), 'Tacos'),
    ])
    show(<MealPlannerPage search={{ week: day(7) }} />)
    const bar = screen.getByTestId('open-evenings')
    expect(bar.textContent).toContain('5 evenings open')
    fireEvent.click(within(bar).getByRole('button', { name: /Plan the open evenings/ }))
    // Monday and Wednesday are planned; the other five fill.
    expect(screen.getByRole('button', { name: 'Make a plan for 5 days' })).toBeTruthy()
  })

  test('Plan these with no meal chosen plans nothing, and choosing one brings the days back (APP-2236)', () => {
    state.queries['mealPlan:week'] = week([
      meal('n1', day(7), 'Pasta'),
      meal('n2', day(9), 'Tacos'),
    ])
    show(<MealPlannerPage search={{ week: day(7) }} />)
    fireEvent.click(
      within(screen.getByTestId('open-evenings')).getByRole('button', {
        name: /Plan the open evenings/,
      }),
    )
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: /^Dinner/ }))
    const cta = dialog.getByRole('button', { name: 'Choose a meal to plan' })
    expect((cta as HTMLButtonElement).disabled).toBe(true)
    // Every day shows skipped and none can be set.
    const days = dialog.getAllByRole('button', { name: /day, / })
    expect(days).toHaveLength(7)
    for (const cell of days) {
      expect(cell.getAttribute('aria-label')).toMatch(/will be skipped$/)
      expect((cell as HTMLButtonElement).disabled).toBe(true)
    }
    fireEvent.click(dialog.getByRole('button', { name: /^Dinner/ }))
    expect(dialog.getByRole('button', { name: 'Make a plan for 5 days' })).toBeTruthy()
  })

  test('below lg, open evenings in a row fold into one card and a day unfolds', () => {
    window.matchMedia = ((media: string) => ({
      matches: false,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    state.queries['mealPlan:week'] = week([meal('n1', day(7), 'Pasta')])
    show(<MealPlannerPage search={{ week: day(7) }} />)
    const folded = screen.getByTestId('open-evenings')
    expect(folded.textContent).toContain('6 evenings open')
    expect(screen.getAllByTestId(/^day-/)).toHaveLength(1)
    fireEvent.click(within(folded).getAllByRole('button', { name: /^Show / })[1])
    // Wednesday unfolds; Tuesday is a lone open day, Thursday to Sunday stay folded.
    expect(screen.getAllByTestId(/^day-/)).toHaveLength(3)
    expect(screen.getByTestId('open-evenings').textContent).toContain('4 evenings open')
  })

  test('every dinner planned: the header says Week planned', () => {
    state.queries['mealPlan:week'] = week(
      [0, 1, 2, 3, 4, 5, 6].map((index) => meal(`w${index}`, day(index), `Meal ${index}`)),
    )
    show(<MealPlannerPage search={{}} />)
    expect(screen.getByTestId('wash-summary').textContent).toContain('Week planned')
    expect(screen.getByTestId('done-check')).toBeTruthy()
    expect(screen.queryByTestId('open-evenings')).toBeNull()
  })

  test('a refused move says so', async () => {
    state.fail.add('mealPlan:move')
    show(<MealPlannerPage search={{}} />)
    drag(row(day(0)), row(day(4)))
    expect(await screen.findByText('That did not work. Please try again.')).toBeTruthy()
  })
})

describe('the proposal', () => {
  beforeEach(() => {
    state.queries['mealPlanDrafts:list'] = [
      draft('d1', day(1), 'Curry'),
      draft('d2', day(3), 'Soup'),
      draft('taken', day(0), 'Chilli'),
    ]
  })

  test('the bar counts open slots only, and accepts or discards them all', async () => {
    show(<MealPlannerPage search={{}} />)
    const bar = within(screen.getByTestId('proposal-bar'))
    expect(bar.getByText('Proposal for 2 evenings')).toBeTruthy()
    fireEvent.click(bar.getByRole('button', { name: 'Accept all' }))
    await screen.findByText('Everything is in the week menu')
    fireEvent.click(bar.getByRole('button', { name: 'Discard' }))
    await screen.findByText('Proposal discarded. Nothing changed.')
    expect(calls('mealPlanDrafts:acceptAll')).toEqual([
      { groupSlug: TEST_GROUP.slug, weekStart: MONDAY },
    ])
    expect(calls('mealPlanDrafts:discard')).toHaveLength(1)
  })

  test('one proposal is accepted or asked again', async () => {
    show(<MealPlannerPage search={{ draft: 'd1' }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Another proposal for/ }))
    await waitFor(() =>
      expect(calls('mealPlanDrafts:regenerate')).toEqual([
        { groupSlug: TEST_GROUP.slug, id: 'd1', locale: 'en' },
      ]),
    )
    fireEvent.click(screen.getByRole('button', { name: /^Accept Curry for/ }))
    expect(calls('mealPlanDrafts:accept')).toEqual([
      { groupSlug: TEST_GROUP.slug, id: 'd1' },
    ])
  })

  test('over the cap another proposal opens the plan dialog', async () => {
    state.answers['mealPlanDrafts:regenerate'] = { status: 'limit' }
    state.queries['aiUsage:today'] = { used: 30, left: 0, limit: 30 }
    show(<MealPlannerPage search={{ draft: 'd1' }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Another proposal for/ }))
    expect(
      await screen.findByText('Your smart actions for today are used up'),
    ).toBeTruthy()
  })

  test('the panel follows its slot when the proposal is replaced', async () => {
    const page = <MealPlannerPage search={{ draft: 'd1' }} />
    const { rerender } = show(page)
    state.queries['mealPlanDrafts:list'] = [draft('d9', day(1), 'Stew')]
    rerender(
      <MealPlannerNotices>
        <MealPlannerPage search={{ draft: 'd1' }} />
      </MealPlannerNotices>,
    )
    await waitFor(() =>
      expect(state.navigated.at(-1)).toMatchObject({
        search: { draft: 'd9' },
        replace: true,
      }),
    )
  })
})

describe('Something else on a proposal', () => {
  // A new element each time, or React would not render it again.
  const follow = async (page: () => ReactNode) => {
    state.queries['mealPlanDrafts:list'] = [draft('d1', day(1), 'Curry')]
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
    }
    state.answers['mealIdeas:choose'] = { id: 'm9', previous: null }
    const { rerender } = show(page())
    fireEvent.click(
      screen.getByRole('button', { name: /^Choose something else for/ }),
    )
    const choose = await screen.findByRole('button', { name: /^Choose Soup/ })
    choose.focus()
    fireEvent.click(choose)
    await screen.findByRole('button', { name: 'Undo' })
    // The meal arrives in the week while the dialog is open.
    state.queries['mealPlan:week'] = week([meal('m9', day(1), 'Soup')])
    rerender(<MealPlannerNotices>{page()}</MealPlannerNotices>)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()
    expect(
      screen.getByRole('dialog').contains(document.activeElement),
    ).toBe(true)
    expect(state.navigated).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(state.navigated).toHaveLength(1))
    return state.navigated[0]
  }

  test('the panel follows to the meal only once the dialog closes', async () => {
    expect(
      await follow(() => <MealPlannerPage search={{ draft: 'd1' }} />),
    ).toMatchObject({ search: { meal: 'm9' } })
  })

  test('so does the page below the breakpoint, keeping Undo', async () => {
    expect(
      await follow(() => <RecordPage kind="draft" id="d1" week={undefined} />),
    ).toMatchObject({ params: { mealId: 'm9' } })
  })
})

test('another week keeps the page and closes its dialog', () => {
  const { rerender } = show(<MealPlannerPage search={{}} />)
  const next = screen.getByRole('link', { name: 'Next week' })
  next.focus()
  fireEvent.click(screen.getByRole('button', { name: 'Plan my week' }))
  next.focus()
  rerender(
    <MealPlannerNotices>
      <MealPlannerPage search={{ week: addDays(MONDAY, 7) }} />
    </MealPlannerNotices>,
  )
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('link', { name: 'Next week' })).toBe(next)
})

describe('the meal panel', () => {
  test('eaters, servings, a move and the note are saved', async () => {
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'More servings' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sam' }))
    const note = screen.getByRole('textbox', { name: 'Note' })
    fireEvent.change(note, { target: { value: ' Make extra ' } })
    fireEvent.blur(note)
    expect(calls('mealPlan:update')).toEqual([
      expect.objectContaining({ id: 'm1', servings: 3 }),
      expect.objectContaining({ id: 'm1', eaterIds: ['u1'] }),
      expect.objectContaining({ id: 'm1', note: 'Make extra' }),
    ])
    fireEvent.click(screen.getByRole('button', { name: /^Swaps with Tacos/ }))
    await waitFor(() =>
      expect(calls('mealPlan:move')).toEqual([
        expect.objectContaining({ id: 'm1', date: day(2) }),
      ]),
    )
  })

  test('a note typed and left by closing is still saved', () => {
    const { unmount } = show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Late' },
    })
    unmount()
    expect(calls('mealPlan:update')).toEqual([
      expect.objectContaining({ note: 'Late' }),
    ])
  })

  test('removing offers Undo', async () => {
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(calls('mealPlan:restore')).toEqual([
      expect.objectContaining({ title: 'Pasta', date: day(0) }),
    ])
  })

  const groceries = [
    { taskId: 't1', listId: 'l1', title: 'Spaghetti', quantity: 300, unit: 'g', change: { kind: 'remove' } },
    {
      taskId: 't2',
      listId: 'l1',
      title: 'Kikkererwten',
      quantity: 4,
      unit: 'blik',
      change: { kind: 'less', to: { quantity: 2, unit: 'blik' } },
    },
  ]

  test("removing asks which of the dinner's groceries go, and takes off only those (APP-2021)", async () => {
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealGroceries:takeOff'] = { removed: 0, reduced: 1, skipped: 0, taken: [] }
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    expect(within(dialog).getByText('Comes off')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Spaghetti/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 1' }))
    await waitFor(() =>
      expect(calls('mealGroceries:takeOff')).toEqual([
        expect.objectContaining({
          mealId: 'm1',
          dish: 'none',
          items: [{ taskId: 't2', listId: 'l1', from: { quantity: 4, unit: 'blik' }, change: { kind: 'less', to: { quantity: 2, unit: 'blik' } } }],
        }),
      ]),
    )
    expect(await screen.findByText('Grocery list updated.')).toBeTruthy()
  })

  test('Keep all leaves the list as it is', async () => {
    state.queries['mealGroceries:offer'] = groceries
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep all' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls('mealGroceries:takeOff')).toEqual([])
  })

  test("a swapped dinner offers the old dish's groceries once the dialog closes", async () => {
    state.queries['mealPlan:week'] = week([meal('m1', day(0), 'Pasta', { recipeId: 'r0' })])
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
    }
    state.answers['mealIdeas:choose'] = {
      id: 'm1',
      previous: { title: 'Pasta', recipeId: 'r0' },
    }
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
    await screen.findByRole('button', { name: 'Undo' })
    expect(screen.queryByRole('dialog', { name: /groceries/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
  })

  test("removing a meal on its own page asks about its groceries on the week it goes back to", async () => {
    state.queries['mealGroceries:offer'] = groceries
    let removed!: (value: unknown) => void
    state.answers['mealPlan:remove'] = new Promise((resolve) => {
      removed = resolve
    })
    const { rerender } = show(<RecordPage kind="meal" id="m1" week={undefined} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    await waitFor(() => expect(state.navigated).toHaveLength(1))
    // The route goes back to the week before the removal is done.
    rerender(
      <MealPlannerNotices>
        <MealPlannerPage search={{}} />
      </MealPlannerNotices>,
    )
    removed({ previousId: 'm1', date: day(0), slot: 'dinner', title: 'Pasta', dish: 'none' })
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
  })

  test('picking the dish the meal already holds offers no groceries', async () => {
    state.queries['mealPlan:week'] = week([meal('m1', day(0), 'Pasta', { recipeId: 'r0' })])
    state.queries['mealPlan:candidates'] = {
      recipes: [{ _id: 'r0', title: 'Pasta', ingredients: [], tags: [] }],
      mealEntries: [],
    }
    state.queries['mealGroceries:offer'] = groceries
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Choose yourself' }))
    const pick = await screen.findByRole('dialog', { name: /^Dinner/ })
    fireEvent.click(within(pick).getByRole('button', { name: /^Pasta/ }))
    await waitFor(() => expect(calls('mealIdeas:choose')).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('dialog', { name: /groceries/ })).toBeNull()
  })

  test('a swap that raced another member offers the dish the server says it replaced (APP-2023)', async () => {
    state.queries['mealPlan:week'] = week([meal('m1', day(0), 'Pasta', { recipeId: 'r0' })])
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealGroceries:takeOff'] = { removed: 1, reduced: 0, skipped: 0, taken: [] }
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
    }
    // Someone made it curry meanwhile: that is what this Choose replaced.
    state.answers['mealIdeas:choose'] = { id: 'm1', previous: { title: 'Curry', recipeId: 'r5' } }
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
    await screen.findByRole('button', { name: 'Undo' })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const dialog = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    expect(within(dialog).getByText(/Curry/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 2' }))
    await waitFor(() =>
      expect(calls('mealGroceries:takeOff')).toEqual([
        expect.objectContaining({ mealId: 'm1', dish: 'recipe:r5' }),
      ]),
    )
  })

  test('a second Choose over a proposal that raced a member offers the dish it replaced (APP-2023)', async () => {
    state.queries['mealPlanDrafts:list'] = [draft('d1', day(1), 'Stew')]
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [
        { recipeId: 'r1', title: 'Soup', reason: 'Quick' },
        { recipeId: 'r7', title: 'Tacos', reason: 'Fun' },
      ],
    }
    state.answers['mealIdeas:choose'] = { id: 'm9', previous: null }
    show(<MealPlannerPage search={{ draft: 'd1' }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Choose something else for/ }))
    fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
    await screen.findByRole('button', { name: 'Undo' })
    // A member made the soup curry: the next Choose replaced the curry.
    state.answers['mealIdeas:choose'] = { id: 'm9', previous: { title: 'Curry', recipeId: 'r5' } }
    fireEvent.click(screen.getByRole('button', { name: /^Choose Tacos/ }))
    await waitFor(() => expect(calls('mealIdeas:choose')).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    const dialog = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    expect(within(dialog).getByText(/Curry/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 2' }))
    await waitFor(() =>
      expect(calls('mealGroceries:takeOff')).toEqual([
        expect.objectContaining({ mealId: 'm9', dish: 'recipe:r5' }),
      ]),
    )
  })

  test.each([
    ['offers a member’s dish it replaced', { title: 'Curry', recipeId: 'r5' }, true],
    ['offers nothing for the dish Kies left', { title: 'Soup', recipeId: 'r1' }, false],
  ])('Pick after Choose yourself over a proposal %s (APP-2023)', async (_name, previous, offers) => {
    state.queries['mealPlanDrafts:list'] = [draft('d1', day(1), 'Stew')]
    state.queries['mealGroceries:offer'] = groceries
    state.queries['mealPlan:candidates'] = {
      recipes: [{ _id: 'r7', title: 'Tacos', ingredients: [], tags: [] }],
      mealEntries: [],
    }
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
    }
    state.answers['mealIdeas:idea'] = { status: 'limit' }
    state.answers['mealIdeas:choose'] = { id: 'm9', previous: null }
    show(<MealPlannerPage search={{ draft: 'd1' }} />)
    fireEvent.click(screen.getByRole('button', { name: /^Choose something else for/ }))
    const swap = await screen.findByRole('dialog')
    fireEvent.click(await within(swap).findByRole('button', { name: /^Choose Soup/ }))
    await within(swap).findByRole('button', { name: 'Undo' })
    fireEvent.click(within(swap).getByRole('button', { name: /New idea/ }))
    const idea = await screen.findByRole('dialog', { name: 'New idea' })
    fireEvent.click(await within(idea).findByRole('button', { name: 'Choose yourself' }))
    const pick = await screen.findByRole('dialog', { name: /^Dinner/ })
    state.answers['mealIdeas:choose'] = { id: 'm9', previous }
    fireEvent.click(within(pick).getByRole('button', { name: /^Tacos/ }))
    await waitFor(() => expect(calls('mealIdeas:choose')).toHaveLength(2))
    expect(calls('mealIdeas:choose')[1]).toEqual(expect.objectContaining({ replaceId: 'm9' }))
    if (offers) {
      const offer = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
      expect(within(offer).getByText(/Curry/)).toBeTruthy()
    } else {
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(screen.queryByRole('dialog', { name: /groceries\?/ })).toBeNull()
    }
  })

  test("Undo after taking a removed dinner's groceries off brings both back in one write (APP-2023)", async () => {
    const taken = [{ kind: 'reduced', taskId: 't2', after: { quantity: 2, unit: 'blik' }, before: { quantity: 4, unit: 'blik' } }]
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealGroceries:takeOff'] = { removed: 0, reduced: 1, skipped: 0, taken }
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    // The meal's own Undo is gone once the groceries are on their way.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 2' }))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    await screen.findByText('Grocery list updated.')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(calls('mealPlan:restore')).toEqual([expect.objectContaining({ groceries: taken })]))
    expect(calls('mealGroceries:putBack')).toEqual([])
  })

  test('closing a swap while its Choose is on the way still offers the old groceries, once', async () => {
    state.queries['mealPlan:week'] = week([meal('m1', day(0), 'Pasta', { recipeId: 'r0' })])
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
    }
    let chosen!: (value: unknown) => void
    state.answers['mealIdeas:choose'] = new Promise((resolve) => {
      chosen = resolve
    })
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: /groceries/ })).toBeNull()
    chosen({ id: 'm1', previous: { title: 'Pasta', recipeId: 'r0' } })
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    expect(screen.getAllByRole('dialog', { name: /groceries/ })).toHaveLength(1)
  })

  describe('a swap offers the old groceries once, whatever the order (APP-2021)', () => {
    const idea = { title: 'Ramen', ingredients: [], steps: [], prepMinutes: 20, servings: 2 }
    beforeEach(() => {
      state.queries['mealPlan:week'] = week([meal('m1', day(0), 'Pasta', { recipeId: 'r0' })])
      state.queries['mealGroceries:offer'] = groceries
      state.answers['mealIdeas:swap'] = {
        status: 'ai',
        left: 29,
        alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
      }
      state.answers['mealIdeas:choose'] = { id: 'm1', previous: { title: 'Pasta', recipeId: 'r0' } }
      state.answers['mealIdeas:idea'] = { status: 'ai', left: 28, idea }
    })
    const offers = () => screen.queryAllByRole('dialog', { name: /groceries\?/ })

    test('saving an idea without planning it, after a Choose, still offers', async () => {
      state.answers['mealIdeas:saveIdea'] = { recipeId: 'r9', mealId: null }
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
      await screen.findByRole('button', { name: 'Undo' })
      fireEvent.click(screen.getByRole('button', { name: /New idea/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Save only' }))
      await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    })

    test('closing while Save and put on the day is on its way offers once', async () => {
      let saved!: (value: unknown) => void
      state.answers['mealIdeas:saveIdea'] = new Promise((resolve) => {
        saved = resolve
      })
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      fireEvent.click(await screen.findByRole('button', { name: /New idea/ }))
      fireEvent.click(await screen.findByRole('button', { name: /^Save and put on/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(offers()).toHaveLength(0)
      saved({ recipeId: 'r9', mealId: 'm1', previous: { title: 'Pasta', recipeId: 'r0' } })
      await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(offers()).toHaveLength(1)
    })

    test('an Undo the server refuses leaves the other dish in place, so it still offers', async () => {
      state.answers['mealIdeas:unchoose'] = false
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(calls('mealIdeas:unchoose')).toHaveLength(1))
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    })

    test('Pick after Choose yourself offers what its own write replaced (APP-2023)', async () => {
      state.answers['mealIdeas:idea'] = { status: 'limit' }
      state.queries['mealPlan:candidates'] = {
        recipes: [{ _id: 'r7', title: 'Tacos', ingredients: [], tags: [] }],
        mealEntries: [],
      }
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      const swap = await screen.findByRole('dialog')
      fireEvent.click(await within(swap).findByRole('button', { name: /^Choose Soup/ }))
      await within(swap).findByRole('button', { name: 'Undo' })
      fireEvent.click(within(swap).getByRole('button', { name: /New idea/ }))
      const idea = await screen.findByRole('dialog', { name: 'New idea' })
      fireEvent.click(await within(idea).findByRole('button', { name: 'Choose yourself' }))
      const pick = await screen.findByRole('dialog', { name: /^Dinner/ })
      expect(offers()).toHaveLength(0)
      // A member made the soup curry meanwhile: Pick's write replaced the curry.
      state.answers['mealIdeas:choose'] = { id: 'm1', previous: { title: 'Curry', recipeId: 'r5' } }
      fireEvent.click(within(pick).getByRole('button', { name: /^Tacos/ }))
      const offer = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
      expect(within(offer).getByText(/Curry/)).toBeTruthy()
      expect(offers()).toHaveLength(1)
    })

    test('Pick after Choose yourself, left without a pick, offers the dish before Kies (APP-2023)', async () => {
      state.answers['mealIdeas:idea'] = { status: 'limit' }
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      const swap = await screen.findByRole('dialog')
      fireEvent.click(await within(swap).findByRole('button', { name: /^Choose Soup/ }))
      await within(swap).findByRole('button', { name: 'Undo' })
      fireEvent.click(within(swap).getByRole('button', { name: /New idea/ }))
      const idea = await screen.findByRole('dialog', { name: 'New idea' })
      fireEvent.click(await within(idea).findByRole('button', { name: 'Choose yourself' }))
      const pick = await screen.findByRole('dialog', { name: /^Dinner/ })
      fireEvent.click(within(pick).getByRole('button', { name: 'Close' }))
      const offer = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
      expect(within(offer).getByText(/Pasta/)).toBeTruthy()
      // Its Undo still undoes the swap, groceries and all.
      const taken = [{ kind: 'reduced', taskId: 't2', after: { quantity: 2 }, before: { quantity: 4 } }]
      state.answers['mealGroceries:takeOff'] = { removed: 0, reduced: 1, skipped: 0, taken }
      state.answers['mealIdeas:unchoose'] = true
      fireEvent.click(within(offer).getByRole('button', { name: 'Remove 2' }))
      await screen.findByText('Grocery list updated.')
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
      await waitFor(() =>
        expect(calls('mealIdeas:unchoose')).toEqual([
          expect.objectContaining({ id: 'm1', previous: { title: 'Pasta', recipeId: 'r0' }, groceries: taken }),
        ]),
      )
      expect(calls('mealGroceries:putBack')).toEqual([])
    })

    test('closing while Choose yourself waits opens no Pick, and still offers', async () => {
      let chosen!: (value: unknown) => void
      state.answers['mealIdeas:choose'] = new Promise((resolve) => {
        chosen = resolve
      })
      state.answers['mealIdeas:idea'] = { status: 'limit' }
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      const swap = await screen.findByRole('dialog')
      fireEvent.click(await within(swap).findByRole('button', { name: /^Choose Soup/ }))
      fireEvent.click(within(swap).getByRole('button', { name: /New idea/ }))
      const idea = await screen.findByRole('dialog', { name: 'New idea' })
      fireEvent.click(await within(idea).findByRole('button', { name: 'Choose yourself' }))
      fireEvent.click(within(idea).getByRole('button', { name: 'Close' }))
      chosen({ id: 'm1', previous: { title: 'Pasta', recipeId: 'r0' } })
      await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
    })

    test('an Undo that worked offers nothing', async () => {
      state.answers['mealIdeas:unchoose'] = true
      show(<MealPlannerPage search={{ meal: 'm1' }} />)
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
      fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(() => expect(calls('mealIdeas:unchoose')).toHaveLength(1))
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(offers()).toHaveLength(0)
    })
  })

  test('a removal done while another dialog is open asks only once that dialog closes', async () => {
    state.queries['mealGroceries:offer'] = groceries
    let removed!: (value: unknown) => void
    state.answers['mealPlan:remove'] = new Promise((resolve) => {
      removed = resolve
    })
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    fireEvent.click(screen.getByRole('button', { name: /Plan my week/ }))
    const plan = await screen.findByRole('dialog')
    removed({ previousId: 'm1', date: day(0), slot: 'dinner', title: 'Pasta', dish: 'none' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('dialog', { name: /groceries\?/ })).toBeNull()
    fireEvent.click(within(plan).getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
  })

  test('a prompt still loading when another dialog opens waits beneath it', async () => {
    // The removal is done, but its groceries have not loaded yet.
    state.queries['mealGroceries:offer'] = undefined
    const { rerender } = show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    await waitFor(() => expect(calls('mealPlan:remove')).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    fireEvent.click(screen.getByRole('button', { name: /Plan my week/ }))
    const plan = await screen.findByRole('dialog')
    state.queries['mealGroceries:offer'] = groceries
    rerender(
      <MealPlannerNotices>
        <MealPlannerPage search={{ meal: 'm1' }} />
      </MealPlannerNotices>,
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(within(plan).getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
  })

  test('the prompt asks about the dish the server took off, not the one the page showed', async () => {
    state.queries['mealGroceries:offer'] = groceries
    // Someone swapped it meanwhile: the removal took off their dish.
    state.answers['mealPlan:remove'] = { previousId: 'm1', dish: 'recipe:r7', date: day(0), slot: 'dinner', title: 'Curry' }
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    const dialog = await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 2' }))
    await waitFor(() =>
      expect(calls('mealGroceries:takeOff')).toEqual([expect.objectContaining({ dish: 'recipe:r7' })]),
    )
  })

  test('a removal done on its own page waits for a dialog opened on the week', async () => {
    state.queries['mealGroceries:offer'] = groceries
    let removed!: (value: unknown) => void
    state.answers['mealPlan:remove'] = new Promise((resolve) => {
      removed = resolve
    })
    const { rerender } = show(<RecordPage kind="meal" id="m1" week={undefined} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove from week menu' }))
    rerender(
      <MealPlannerNotices>
        <MealPlannerPage search={{}} />
      </MealPlannerNotices>,
    )
    fireEvent.click(screen.getByRole('button', { name: /Plan my week/ }))
    const plan = await screen.findByRole('dialog')
    removed({ previousId: 'm1', dish: 'none', date: day(0), slot: 'dinner', title: 'Pasta' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(within(plan).getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
  })

  test('a swap closed before its Choose lands waits for a second swap opened meanwhile', async () => {
    state.queries['mealPlan:week'] = week([meal('m1', day(0), 'Pasta', { recipeId: 'r0' })])
    state.queries['mealGroceries:offer'] = groceries
    state.answers['mealIdeas:swap'] = {
      status: 'ai',
      left: 29,
      alternatives: [{ recipeId: 'r1', title: 'Soup', reason: 'Quick' }],
    }
    let chosen!: (value: unknown) => void
    state.answers['mealIdeas:choose'] = new Promise((resolve) => {
      chosen = resolve
    })
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Choose Soup/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Something else' }))
    const second = await screen.findByRole('dialog')
    chosen({ id: 'm1', previous: { title: 'Pasta', recipeId: 'r0' } })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(within(second).getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Also remove 2 groceries?' })
  })

  test('Escape closes the panel', () => {
    show(<MealPlannerPage search={{ meal: 'm1' }} />)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(state.navigated.at(-1)).toMatchObject({ search: {} })
  })

  test('an unknown meal says Not found, also on its own page', () => {
    show(<RecordPage kind="meal" id="nope" week={undefined} />)
    expect(screen.getByText('Not found')).toBeTruthy()
  })
})

test('Plan my week asks for the days chosen', async () => {
  // Next week, so no day is past.
  const next = addDays(MONDAY, 7)
  state.queries['mealPlan:week'] = week([])
  state.answers['mealPlanDrafts:propose'] = { status: 'ai', count: 6 }
  show(<MealPlannerPage search={{ week: next }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Plan my week' }))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: /^Monday/ }))
  fireEvent.click(dialog.getByRole('button', { name: 'Make a plan for 6 days' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(calls('mealPlanDrafts:propose')).toEqual([
    expect.objectContaining({
      weekStart: next,
      dates: [1, 2, 3, 4, 5, 6].map((index) => addDays(next, index)),
      slots: ['dinner'],
    }),
  ])
})

test('a preference saves at once', () => {
  state.queries['mealPreferences:get'] = {
    ...resolveMealPreferences(null, members),
    members,
  }
  show(<MealPreferencesPage />)
  fireEvent.click(screen.getByRole('button', { name: 'Vegetarian' }))
  expect(calls('mealPreferences:setDiet')).toEqual([
    { groupSlug: TEST_GROUP.slug, diet: 'vegetarian', on: true },
  ])
})

test('the preferences are the Meal planner settings page', () => {
  state.queries['mealPreferences:get'] = {
    ...resolveMealPreferences(null, members),
    members,
  }
  show(<MealPreferencesPage />)
  expect(
    screen.getByRole('heading', { level: 1, name: 'Meal planner settings' }),
  ).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Back to Meal planner' })).toBeTruthy()
})
