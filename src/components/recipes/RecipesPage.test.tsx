import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { RecipesPage } from './RecipesPage'

/**
 * The recipe list narrows what it already loaded: a title search and any
 * number of tag chips, together, without asking the server again.
 */

const loaded = vi.hoisted(() => ({ value: undefined as unknown }))
const queried = vi.hoisted(() => ({ value: [] as unknown[] }))

const RECIPES = [
  { _id: 'r1', title: 'Stamppot', tags: ['winter'], imageUrl: null },
  { _id: 'r2', title: 'Pea soup', tags: ['winter', 'soup'], imageUrl: null },
  { _id: 'r3', title: 'Gazpacho', tags: ['soup'], imageUrl: null },
]

vi.mock('convex/react', () => ({
  useQuery: (_name: string, args: unknown) => {
    queried.value.push(args)
    return loaded.value
  },
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: { recipes: { list: 'recipes:list' } },
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
    ...rest
  }: {
    children: React.ReactNode
    to: string
    params?: { recipeId?: string }
  }) => (
    <a href={params?.recipeId ? `/recipes/${params.recipeId}` : to} {...rest}>
      {children}
    </a>
  ),
}))

beforeEach(() => {
  loaded.value = RECIPES
  queried.value = []
  window.localStorage.clear()
})

/** The title on each recipe card, in the order the list shows them. */
const shownTitles = () =>
  screen
    .queryAllByRole('link')
    .filter((link) => link.getAttribute('href')?.startsWith('/recipes/r'))
    .map((link) => link.textContent)

const search = () => screen.getByRole('searchbox', { name: 'Search recipes' })
const tagPicker = () => screen.getByRole('group', { name: 'Filter by tag' })
const pickTag = (name: string) =>
  fireEvent.click(within(tagPicker()).getByRole('button', { name }))
const pickedTags = () =>
  within(tagPicker())
    .getAllByRole('button')
    .filter((chip) => chip.getAttribute('aria-pressed') === 'true')
    .map((chip) => chip.textContent)
const clearTags = () =>
  within(tagPicker()).queryByRole('button', { name: 'Clear' })

describe('RecipesPage filtering', () => {
  test('shows the whole collection with no filter', () => {
    renderInGroup(<RecipesPage />)
    expect(shownTitles()).toEqual(['Stamppot', 'Pea soup', 'Gazpacho'])
  })

  test('the search narrows by title, case-insensitively, and clears', () => {
    renderInGroup(<RecipesPage />)
    fireEvent.change(search(), { target: { value: 'SOUP' } })
    expect(shownTitles()).toEqual(['Pea soup'])

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(search()).toHaveValue('')
    expect(shownTitles()).toEqual(['Stamppot', 'Pea soup', 'Gazpacho'])
  })

  test('the tag chips stand most used first, as on the phone', () => {
    loaded.value = [
      ...RECIPES,
      { _id: 'r4', title: 'Minestrone', tags: ['soup', 'AI'], imageUrl: null },
    ]
    renderInGroup(<RecipesPage />)
    const chips = within(tagPicker())
      .getAllByRole('button')
      .map((chip) => chip.textContent)
    expect(chips).toEqual(['soup', 'winter'])
    expect(pickedTags()).toEqual([])
    expect(clearTags()).not.toBeInTheDocument()
  })

  test('chips toggle on and off, and several keep recipes with them all', () => {
    renderInGroup(<RecipesPage />)
    pickTag('soup')
    expect(pickedTags()).toEqual(['soup'])
    expect(shownTitles()).toEqual(['Pea soup', 'Gazpacho'])
    expect(screen.getByTestId('wash-summary')).toHaveTextContent(
      '2 of 3 recipes · Jansen household',
    )

    pickTag('winter')
    expect(pickedTags()).toEqual(['soup', 'winter'])
    expect(shownTitles()).toEqual(['Pea soup'])

    pickTag('soup')
    expect(pickedTags()).toEqual(['winter'])
    expect(shownTitles()).toEqual(['Stamppot', 'Pea soup'])
  })

  test('Clear lets go of every chosen tag and keeps the search', () => {
    renderInGroup(<RecipesPage />)
    fireEvent.change(search(), { target: { value: 'p' } })
    pickTag('soup')
    pickTag('winter')
    fireEvent.click(clearTags() as HTMLElement)
    expect(pickedTags()).toEqual([])
    expect(document.activeElement).toHaveTextContent('soup')
    expect(clearTags()).not.toBeInTheDocument()
    expect(search()).toHaveValue('p')
    expect(shownTitles()).toEqual(['Stamppot', 'Pea soup', 'Gazpacho'])
  })

  test('tags no recipe carries together say so, and Clear filters undoes it', () => {
    loaded.value = [
      { _id: 'r1', title: 'Stamppot', tags: ['winter'], imageUrl: null },
      { _id: 'r3', title: 'Gazpacho', tags: ['summer'], imageUrl: null },
    ]
    renderInGroup(<RecipesPage />)
    pickTag('winter')
    pickTag('summer')
    expect(
      screen.getByRole('heading', { name: 'Nothing found' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('No recipe has all these tags.'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(pickedTags()).toEqual([])
    expect(shownTitles()).toEqual(['Stamppot', 'Gazpacho'])
  })

  test('search and tags compose, down to an empty result that clears', () => {
    renderInGroup(<RecipesPage />)
    pickTag('winter')
    fireEvent.change(search(), { target: { value: 'pea' } })
    expect(shownTitles()).toEqual(['Pea soup'])

    fireEvent.change(search(), { target: { value: 'gazpacho' } })
    expect(
      screen.getByRole('heading', { name: 'Nothing found' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('No recipe tagged "winter" matches "gazpacho".'),
    ).toBeInTheDocument()

    pickTag('soup')
    expect(
      screen.getByText('No recipe with all these tags matches "gazpacho".'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(search()).toHaveValue('')
    expect(pickedTags()).toEqual([])
    expect(shownTitles()).toEqual(['Stamppot', 'Pea soup', 'Gazpacho'])
  })

  test('cards still link to their recipe', () => {
    renderInGroup(<RecipesPage />)
    fireEvent.change(search(), { target: { value: 'gaz' } })
    expect(
      screen.getByRole('link', { name: /Gazpacho/ }),
    ).toHaveAttribute('href', '/recipes/r3')
  })

  test('filtering never changes the Group-scoped query', () => {
    renderInGroup(<RecipesPage />)
    fireEvent.change(search(), { target: { value: 'soup' } })
    pickTag('soup')
    expect(new Set(queried.value.map((args) => JSON.stringify(args)))).toEqual(
      new Set([JSON.stringify({ groupSlug: 'jansen-household' })]),
    )
  })

  test('a picked tag that leaves the collection is dropped, not revived', () => {
    const { rerender } = renderInGroup(<RecipesPage />)
    pickTag('soup')
    expect(shownTitles()).toEqual(['Pea soup', 'Gazpacho'])

    loaded.value = [RECIPES[0]]
    rerender(<RecipesPage />)
    expect(shownTitles()).toEqual(['Stamppot'])

    loaded.value = RECIPES
    rerender(<RecipesPage />)
    expect(pickedTags()).toEqual([])
    expect(shownTitles()).toEqual(['Stamppot', 'Pea soup', 'Gazpacho'])
  })

  test('without tags there is no tag picker', () => {
    loaded.value = [{ _id: 'r9', title: 'Pancakes', tags: [], imageUrl: null }]
    renderInGroup(<RecipesPage />)
    expect(search()).toBeInTheDocument()
    expect(
      screen.queryByRole('group', { name: 'Filter by tag' }),
    ).not.toBeInTheDocument()
  })

  test('loading and an empty collection show no filter controls', () => {
    loaded.value = undefined
    const { unmount } = renderInGroup(<RecipesPage />)
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    unmount()

    loaded.value = []
    renderInGroup(<RecipesPage />)
    expect(
      screen.getByRole('heading', { name: 'No recipes yet' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  test('the wash header counts the collection and its search button focuses the field', () => {
    renderInGroup(<RecipesPage />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Recipes' }),
    ).toBeInTheDocument()
    expect(screen.getByTestId('wash-summary')).toHaveTextContent(
      '3 recipes · Jansen household',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Search in Recipes' }))
    expect(document.activeElement).toBe(search())
  })

  test('a recipe without a photo shows its first letter (APP-1258)', () => {
    const { container } = renderInGroup(<RecipesPage />)
    const letters = [...container.querySelectorAll('[data-initial]')].map(
      (box) => box.getAttribute('data-initial'),
    )
    expect(letters).toEqual(expect.arrayContaining(['S', 'P', 'G']))
  })

  test('a row shows the cooking time, hours included', () => {
    loaded.value = [{ ...RECIPES[0], prepMinutes: 90 }, ...RECIPES.slice(1)]
    renderInGroup(<RecipesPage />)
    expect(screen.getByText(/1 h 30 min · winter/)).toBeInTheDocument()
  })

  test('the controls are translated', () => {
    renderInGroup(<RecipesPage />, { locale: 'nl' })
    fireEvent.click(screen.getByRole('button', { name: 'soup' }))
    expect(screen.getByRole('button', { name: 'Wis' })).toBeInTheDocument()
    expect(
      screen.getByRole('searchbox', { name: 'Recepten zoeken' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: 'Filteren op label' }),
    ).toBeInTheDocument()
  })
})
