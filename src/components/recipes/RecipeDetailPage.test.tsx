import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ConvexError } from 'convex/values'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { RecipeDetailPage } from './RecipeDetailPage'

/**
 * Deleting a recipe asks first.
 *
 * The button used to delete on click, so a stray tap took somebody's recipe
 * with it. It now asks in the app's own dialog, and a refusal is shown there
 * rather than swallowed.
 */

const removeResult = vi.hoisted(() => ({ error: null as unknown }))
const calls = vi.hoisted(() => ({ value: [] as Array<[string, unknown]> }))
const navigated = vi.hoisted(() => ({ value: [] as unknown[] }))

const BASE = {
  _id: 'rec_1',
  title: 'Stamppot',
  canEdit: true,
  ingredients: ['Potatoes'],
  steps: ['Mash'],
  tags: [] as string[],
  imageUrl: null as string | null,
  sharedGroups: [],
}
const shown = vi.hoisted(() => ({ recipe: {} as Record<string, unknown> }))

vi.mock('convex/react', () => ({
  useQuery: (name: string) => (name === 'recipes:get' ? shown.recipe : undefined),
  useMutation: (name: string) => async (args: unknown) => {
    calls.value.push([name, args])
    if (name === 'recipes:remove' && removeResult.error) throw removeResult.error
  },
  useAction: () => async () => undefined,
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    recipes: {
      get: 'recipes:get',
      remove: 'recipes:remove',
      aiConfigured: 'recipes:aiConfigured',
      setNutrition: 'recipes:setNutrition',
    },
    recipeNutrition: { estimateNutrition: 'recipeNutrition:estimate' },
  },
}))

// Sharing has its own queries and its own tests.
vi.mock('./RecipeSharingPanel', () => ({
  RecipeSharingPanel: () => <p>sharing panel</p>,
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => async (link: unknown) => {
    navigated.value.push(link)
  },
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => {
    const { params: _params, ...anchor } = rest as Record<string, unknown>
    return (
      <a href={to} {...anchor}>
        {children}
      </a>
    )
  },
}))

beforeEach(() => {
  shown.recipe = { ...BASE }
  removeResult.error = null
  calls.value = []
  navigated.value = []
})

function openDelete() {
  renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
  fireEvent.click(screen.getByRole('button', { name: 'Actions for Stamppot' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
  return screen.getByRole('dialog')
}

const removed = () => calls.value.filter(([name]) => name === 'recipes:remove')

describe('deleting a recipe', () => {
  test('asks first, naming the recipe, and deletes nothing yet', () => {
    const dialog = openDelete()

    expect(dialog.textContent).toContain('Stamppot')
    expect(removed()).toEqual([])
  })

  test('cancelling keeps the recipe', () => {
    openDelete()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(removed()).toEqual([])
  })

  test('confirming deletes it and goes back to Recipes', async () => {
    const dialog = openDelete()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(removed()).toEqual([['recipes:remove', { id: 'rec_1' }]])
    expect(navigated.value).toEqual([
      expect.objectContaining({ to: '/recipes' }),
    ])
  })

  test('a refusal stays on the dialog, in words', async () => {
    removeResult.error = new ConvexError('Recipe not found')
    const dialog = openDelete()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Recipe not found',
    )
    expect(navigated.value).toEqual([])
  })
})

describe('reading a recipe (APP-1258)', () => {
  test('cooking comes first: facts, ingredients, steps, nutrition, then about', () => {
    shown.recipe = {
      ...BASE,
      prepMinutes: 90,
      servings: 4,
      tags: ['winter'],
      description: 'Grandma made it on Sundays.',
      addedByName: 'Sanne',
      sourceUrl: 'https://www.smulweb.nl/stamppot',
      nutrition: { calories: 320 },
    }
    const { container } = renderInGroup(<RecipeDetailPage recipeId="rec_1" />)

    expect(screen.getByTestId('recipe-facts').textContent).toBe(
      '1 h 30 min4 servingswinter',
    )
    const text = container.textContent ?? ''
    const order = [
      '1 h 30 min',
      'Potatoes',
      'Mash',
      '320 kcal per serving',
      'About this recipe',
      'Grandma made it on Sundays.',
      'smulweb.nl',
    ].map((part) => text.indexOf(part))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  test('move or share opens the sharing panel in a dialog', () => {
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    expect(screen.queryByText('sharing panel')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Stamppot' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move or share…' }))

    const dialog = screen.getByRole('dialog', { name: 'Move or share' })
    expect(within(dialog).getByText('sharing panel')).toBeInTheDocument()
  })

  test('a recipe shared in to read offers no menu and no Edit', () => {
    shown.recipe = { ...BASE, canEdit: false }
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)

    expect(screen.queryByRole('button', { name: 'Actions for Stamppot' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull()
  })
})
