import { act, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { CommandPalette } from './CommandPalette'
import { renderInGroup } from './testing'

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
      return convex.search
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
    expect(screen.getByRole('status')).toHaveTextContent('3 items')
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
    expect(screen.getByText('No results in this group.')).toBeInTheDocument()
    expect(
      screen.getByText('Tasks on Todoist and Notion lists are not searched.'),
    ).toBeInTheDocument()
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
