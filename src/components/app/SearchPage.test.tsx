import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { validateSearchPage } from '../../routes/_app/search'
import { SearchPage, type SearchPageSearch } from './SearchPage'
import { renderInGroup } from './testing'

/** `/search`: the Group's search with the phone's filters (APP-1262). */

const convex = vi.hoisted(() => ({
  search: [] as unknown[] | undefined,
  asked: [] as Record<string, unknown>[],
}))

vi.mock('convex/react', () => ({
  useQuery: (name: string, args: unknown) => {
    if (args === 'skip') return undefined
    if (name === 'search:group') {
      convex.asked.push(args as Record<string, unknown>)
      return convex.search
    }
    if (name === 'groups:members')
      return [{ userId: 'u_nora', name: 'Nora Vermeer' }]
    if (name === 'taskLists:list') return []
    return undefined
  },
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    search: { group: 'search:group' },
    groups: { members: 'groups:members' },
    taskLists: { list: 'taskLists:list' },
  },
}))


const navigate = vi.fn()
const router = vi.hoisted(() => ({ latestLocation: { pathname: '/search' } }))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => router,
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}))

const row = (id: string, title: string, extra = {}) => ({
  id,
  type: 'recipe',
  title,
  tags: [],
  excerpt: '',
  creationTime: 0,
  ...extra,
})

beforeEach(() => {
  vi.useFakeTimers()
  convex.search = [row('r1', 'Pea soup'), row('n1', 'Soup ideas', { type: 'note' })]
  convex.asked = []
  navigate.mockClear()
  router.latestLocation.pathname = '/search'
})
afterEach(() => vi.useRealTimers())

function show(search: SearchPageSearch) {
  renderInGroup(<SearchPage search={search} />)
  act(() => vi.advanceTimersByTime(200))
}

describe('SearchPage', () => {
  test('lists what the query finds, each row a link', () => {
    show({ q: 'soup' })
    expect(screen.getByRole('link', { name: 'Pea soup' })).toHaveAttribute(
      'href',
      '/recipes/$recipeId',
    )
    expect(screen.getByRole('status')).toHaveTextContent('2 results')
  })

  test('asks the server with the filters from the URL', () => {
    show({ q: 'soup', module: 'cheeses', who: 'u_nora', when: 'week' })
    expect(convex.asked.at(-1)).toMatchObject({
      query: 'soup',
      accepts: ['tasting'],
      kind: 'cheese',
      createdBy: 'u_nora',
      when: 'week',
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    })
  })

  test('a filter goes into the URL', () => {
    show({ q: 'soup' })
    fireEvent.change(screen.getByLabelText('Who'), {
      target: { value: 'u_nora' },
    })
    const { search } = navigate.mock.calls.at(-1)?.[0]
    expect(search({ q: 'soup' })).toEqual({ q: 'soup', who: 'u_nora' })
  })

  test('with filters and nothing found, offers to clear them', () => {
    convex.search = []
    show({ q: 'soup', when: 'today' })
    expect(screen.getByText('Nothing found with these filters.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    const { search } = navigate.mock.calls.at(-1)?.[0]
    expect(search({ q: 'soup', when: 'today' })).toEqual({
      q: 'soup',
      module: undefined,
      who: undefined,
      when: undefined,
      status: undefined,
    })
  })

  test('the field follows a new query in the URL', () => {
    const { rerender } = renderInGroup(<SearchPage search={{ q: 'soup' }} />)
    rerender(<SearchPage search={{ q: 'oats' }} />)
    expect(screen.getByRole('searchbox')).toHaveValue('oats')
  })

  test("the page's own URL write coming back keeps newer keys", () => {
    const { rerender } = renderInGroup(<SearchPage search={{ q: 'soup' }} />)
    const field = screen.getByRole('searchbox')
    fireEvent.change(field, { target: { value: 'soup pot' } })
    act(() => vi.advanceTimersByTime(300))
    const { search } = navigate.mock.calls.at(-1)?.[0]
    expect(search({ q: 'soup' })).toEqual({ q: 'soup pot' })

    // More is typed before the router answers with the written query.
    fireEvent.change(field, { target: { value: 'soup pots' } })
    rerender(<SearchPage search={{ q: 'soup pot' }} />)
    expect(field).toHaveValue('soup pots')
  })

  test('a result opened before the URL write is not pulled back', () => {
    renderInGroup(<SearchPage search={{ q: 'soup' }} />)
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'soup pot' },
    })
    // A result was opened; its page is still loading.
    router.latestLocation.pathname = '/recipes/r1'
    act(() => vi.advanceTimersByTime(300))
    expect(navigate).not.toHaveBeenCalled()
  })

  test("drops a Who that is not one of the Group's Members", () => {
    show({ q: 'soup', who: 'u_gone' })
    const { search } = navigate.mock.calls.at(-1)?.[0]
    expect(search({ q: 'soup', who: 'u_gone' })).toEqual({
      q: 'soup',
      who: undefined,
    })
  })

  test('says it is searching while the answer is on its way', () => {
    convex.search = undefined
    show({ q: 'soup' })
    expect(screen.getByRole('status')).toHaveTextContent('Searching…')
  })

  describe('Status (APP-2119)', () => {
    test('shows only with the Tasks Module', () => {
      show({ q: 'soup' })
      expect(screen.queryByLabelText('Status')).toBeNull()
    })

    test('asks the server with it, combined with Who and When', () => {
      show({ q: 'soup', module: 'tasks', status: 'open', who: 'u_nora', when: 'week' })
      expect(convex.asked.at(-1)).toMatchObject({
        accepts: ['task'],
        status: 'open',
        createdBy: 'u_nora',
        when: 'week',
      })
      expect(screen.getByLabelText('Status')).toHaveValue('open')
    })

    test('a Status goes into the URL', () => {
      show({ q: 'soup', module: 'tasks' })
      fireEvent.change(screen.getByLabelText('Status'), {
        target: { value: 'done' },
      })
      const { search } = navigate.mock.calls.at(-1)?.[0]
      expect(search({ q: 'soup', module: 'tasks' })).toEqual({
        q: 'soup',
        module: 'tasks',
        status: 'done',
      })
    })

    test('leaving Tasks drops the Status', () => {
      show({ q: 'soup', module: 'tasks', status: 'done' })
      fireEvent.change(screen.getByLabelText('Module'), {
        target: { value: 'notes' },
      })
      const { search } = navigate.mock.calls.at(-1)?.[0]
      expect(search({ q: 'soup', module: 'tasks', status: 'done' })).toEqual({
        q: 'soup',
        module: 'notes',
        status: undefined,
      })
    })

    test('reads in Dutch', () => {
      renderInGroup(<SearchPage search={{ q: 'soep', module: 'tasks' }} />, {
        locale: 'nl',
      })
      const status = screen.getByLabelText('Status')
      expect(
        Array.from(status.querySelectorAll('option')).map((o) => o.textContent),
      ).toEqual(['Alle', 'Open', 'Gedaan'])
    })
  })

  test('an edited search keeps the rows before it, faded and out of reach (APP-2119)', () => {
    const { rerender } = renderInGroup(<SearchPage search={{ q: 'soup' }} />)
    act(() => vi.advanceTimersByTime(200))
    expect(screen.getByRole('link', { name: 'Pea soup' })).toBeInTheDocument()

    convex.search = undefined
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'soup pot' },
    })
    act(() => vi.advanceTimersByTime(200))
    rerender(<SearchPage search={{ q: 'soup' }} />)
    const stale = document.querySelector('[data-stale]')
    expect(stale).not.toBeNull()
    expect(stale).toHaveAttribute('inert')
    expect(stale?.textContent).toContain('Pea soup')
    expect(screen.queryByText('Searching…', { selector: 'p[aria-hidden]' })).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Searching…')

    convex.search = [row('r2', 'Pot roast')]
    act(() => vi.advanceTimersByTime(200))
    rerender(<SearchPage search={{ q: 'soup pot' }} />)
    expect(document.querySelector('[data-stale]')).toBeNull()
    expect(screen.getByRole('link', { name: 'Pot roast' })).toBeInTheDocument()
  })

  test('below two letters, asks for more', () => {
    show({})
    expect(screen.getByText('Type at least two letters.')).toBeInTheDocument()
    expect(convex.asked).toEqual([])
  })
})

describe('validateSearchPage', () => {
  test('keeps only values the page understands', () => {
    // Every key comes back, so the router's merge cannot keep a raw value.
    const page = validateSearchPage({
      q: 123,
      module: 'nope',
      when: 'week',
      who: 3,
    })
    expect(Object.keys(page).sort()).toEqual([
      'module',
      'q',
      'status',
      'when',
      'who',
    ])
    expect(page).toEqual({
      q: undefined,
      module: undefined,
      who: undefined,
      when: 'week',
      status: undefined,
    })
    expect(validateSearchPage({ module: 'groceries' }).module).toBe('groceries')
  })

  test('keeps a Status only beside the Tasks Module (APP-2119)', () => {
    expect(validateSearchPage({ module: 'tasks', status: 'done' }).status).toBe(
      'done',
    )
    expect(
      validateSearchPage({ module: 'notes', status: 'done' }).status,
    ).toBeUndefined()
    expect(
      validateSearchPage({ module: 'tasks', status: 'later' }).status,
    ).toBeUndefined()
  })
})
