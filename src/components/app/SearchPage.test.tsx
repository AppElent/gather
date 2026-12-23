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
    expect(Object.keys(page).sort()).toEqual(['module', 'q', 'when', 'who'])
    expect(page).toEqual({
      q: undefined,
      module: undefined,
      who: undefined,
      when: 'week',
    })
    expect(validateSearchPage({ module: 'groceries' }).module).toBe('groceries')
  })
})
