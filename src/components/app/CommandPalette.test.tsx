import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { LocaleProvider } from '../../lib/i18n'
import { CommandPalette } from './CommandPalette'
import { renderInGroup, TEST_GROUP } from './testing'
import { CurrentGroupContext } from './useCurrentGroup'

/**
 * ⌘K finds the Group's content, jumps to a page and starts adding something
 * (APP-1262), from one field that drives a listbox.
 */

const convex = vi.hoisted(() => ({
  search: [] as unknown[] | undefined,
  lists: [] as { provider: string }[],
  asked: [] as unknown[],
}))

vi.mock('convex/react', () => ({
  useQuery: (name: string, args: unknown) => {
    if (args === 'skip') return undefined
    if (name === 'search:group') {
      convex.asked.push(args)
      // Convex answers a new Group's query later; nothing until then.
      return (args as { groupSlug: string }).groupSlug === 'jansen-household'
        ? convex.search
        : undefined
    }
    if (name === 'users:myPins') return ['recipes', 'tasks']
    if (name === 'taskLists:list') return convex.lists
    return undefined
  },
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    search: { group: 'search:group' },
    users: { myPins: 'users:myPins' },
    taskLists: { list: 'taskLists:list' },
  },
}))

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
}))

const result = (id: string, title: string, extra = {}) => ({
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
  convex.search = [
    result('r1', 'Pea soup'),
    result('t1', 'Soup pot', {
      type: 'task',
      listName: 'Shopping',
      listKind: 'groceries',
    }),
  ]
  convex.lists = [{ provider: 'local' }]
  convex.asked = []
  navigate.mockClear()
})
afterEach(() => vi.useRealTimers())

function open() {
  renderInGroup(<CommandPalette open onOpenChange={() => {}} />)
  return screen.getByRole('combobox')
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } })
  act(() => vi.advanceTimersByTime(200))
}

describe('CommandPalette', () => {
  test('finds the Group content, with every type the web opens', () => {
    const field = open()
    type(field, 'soup')

    expect(convex.asked.at(-1)).toMatchObject({
      groupSlug: 'jansen-household',
      query: 'soup',
      accepts: expect.arrayContaining(['loyaltyCard', 'task']),
    })
    const results = screen.getByRole('group', { name: 'Results' })
    expect(results).toHaveTextContent('Pea soup')
    expect(results).toHaveTextContent('Grocery item · Shopping')
    expect(results).toHaveTextContent('See all results')
    // The count is what the search found, not the pages and actions below.
    expect(screen.getByRole('status')).toHaveTextContent('2 items')
  })

  test('asks nothing below two characters, and still jumps to pages', () => {
    const field = open()
    type(field, 's')
    expect(convex.asked).toEqual([])
    expect(screen.queryByRole('group', { name: 'Results' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Pages' })).toBeInTheDocument()
  })

  test('arrows move the active option and Enter opens it', () => {
    const field = open()
    type(field, 'soup')
    expect(field.getAttribute('aria-activedescendant')).toMatch(/result-recipe-r1/)

    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(field.getAttribute('aria-activedescendant')).toMatch(/result-task-t1/)
    fireEvent.keyDown(field, { key: 'Enter' })

    expect(navigate).toHaveBeenCalledWith({
      to: '/groceries/item/$itemId',
      params: { itemId: 't1' },
    })
  })

  test('leaves Enter and the arrows to an IME while it composes', () => {
    const field = open()
    type(field, 'soup')
    fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true })
    expect(field.getAttribute('aria-activedescendant')).toMatch(/result-recipe-r1/)
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    expect(navigate).not.toHaveBeenCalled()
  })

  test('See all results carries the query to /search', () => {
    const field = open()
    type(field, ' soup ')
    fireEvent.click(screen.getByRole('option', { name: /See all results/ }))
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ to: '/search', search: { q: 'soup' } }),
    )
  })

  test('Add lists the pinned Modules create actions that match', () => {
    const field = open()
    type(field, 'recipe')
    const add = screen.getByRole('group', { name: 'Add' })
    expect(add).toHaveTextContent('Recipes')
    expect(add).not.toHaveTextContent('Tasks')
  })

  test('says nothing was found, and that linked lists are left out', () => {
    convex.search = []
    convex.lists = [{ provider: 'todoist' }]
    const field = open()
    type(field, 'zzz')
    expect(screen.getByRole('status')).toHaveTextContent(
      'No results in this group.',
    )
    expect(screen.getAllByText('No results in this group.')).toHaveLength(2)
    expect(
      screen.getByText('Tasks on Todoist and Notion lists are not searched.'),
    ).toBeInTheDocument()
  })

  test('the highlight stays on its option when results arrive', () => {
    convex.search = undefined
    const { rerender } = renderInGroup(
      <CommandPalette open onOpenChange={() => {}} />,
    )
    const field = screen.getByRole('combobox')
    type(field, 're')
    // While searching: See all results, then the Recipes page.
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    const chosen = field.getAttribute('aria-activedescendant')
    expect(chosen).toMatch(/page-/)

    convex.search = [result('r1', 'Pea soup'), result('r2', 'Red curry')]
    rerender(<CommandPalette open onOpenChange={() => {}} />)
    expect(field.getAttribute('aria-activedescendant')).toBe(chosen)
  })

  test('an earlier query never answers for the one typed now', () => {
    const field = open()
    type(field, 'soup')
    fireEvent.change(field, { target: { value: 'milk' } })
    // Before the field settles, Enter has no soup result to open.
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(navigate).not.toHaveBeenCalledWith(
      expect.objectContaining({ to: '/recipes/$recipeId' }),
    )
    expect(screen.queryByText('Pea soup')).toBeNull()
  })

  test("another Group never shows the last Group's results", () => {
    const other = { ...TEST_GROUP, slug: 'other-house', name: 'Other house' }
    const inGroup = (group: typeof TEST_GROUP) => (
      <LocaleProvider initialLocale="en">
        <CurrentGroupContext
          value={{ current: group, groups: [group], setCurrentGroup: () => {} }}
        >
          <CommandPalette open onOpenChange={() => {}} />
        </CurrentGroupContext>
      </LocaleProvider>
    )
    const { rerender } = render(inGroup(TEST_GROUP))
    type(screen.getByRole('combobox'), 'soup')
    expect(screen.getByText('Pea soup')).toBeInTheDocument()

    rerender(inGroup(other))
    expect(screen.queryByText('Pea soup')).toBeNull()
  })

  test('outside a Group it only jumps', () => {
    renderInGroup(<CommandPalette open onOpenChange={() => {}} />, {
      group: null,
    })
    const field = screen.getByRole('combobox')
    expect(field).toHaveAttribute('placeholder', 'Jump to…')
    type(field, 'soup')
    expect(convex.asked).toEqual([])
  })
})
