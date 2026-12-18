import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ConvexError } from 'convex/values'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { RecipeDetailPage } from './RecipeDetailPage'

/**
 * Deleting a recipe asks first.
 *
 * The button used to delete on click, so a stray tap took somebody's recipe
 * with it. It now asks in the app's own dialog, and a refusal is shown there
 * rather than swallowed.
 *
 * Cooking from the page (APP-1257): the stepper scales without writing,
 * check-offs survive a reload, a timer runs and holds the screen awake, and
 * groceries start at the chosen servings.
 */

const removeResult = vi.hoisted(() => ({ error: null as unknown }))
const calls = vi.hoisted(() => ({ value: [] as Array<[string, unknown]> }))
const navigated = vi.hoisted(() => ({ value: [] as unknown[] }))
const current = vi.hoisted(() => ({
  sheet: null as Record<string, unknown> | null,
}))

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
// So does the groceries dialog; here only where it starts matters.
vi.mock('../groceries/AddToGroceriesDialog', () => ({
  RecipeToGroceriesDialog: (props: Record<string, unknown>) => {
    current.sheet = props
    return null
  },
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
  current.sheet = null
  window.localStorage.clear()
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

const SHAKSHUKA = {
  ...BASE,
  title: 'Shakshuka',
  servings: 4,
  ingredients: ['2 tbsp olive oil', '400 g tomatoes', 'Parsley'],
  steps: ['Fry the onion for 10 min.', 'Simmer 10–15 minutes.', 'Serve.'],
}

describe('cooking from the recipe page', () => {
  beforeEach(() => {
    shown.recipe = SHAKSHUKA
  })
  afterEach(() => {
    vi.useRealTimers()
    Reflect.deleteProperty(navigator, 'wakeLock')
  })

  const more = () => screen.getByRole('button', { name: 'More servings' })
  const ingredient = (index: number) =>
    screen.getByTestId(`cook-ingredient-${index}`)

  test('the stepper scales the amounts and writes nothing', () => {
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    expect(screen.getByTestId('cook-servings-value').textContent).toBe(
      '4 servings',
    )
    for (let i = 0; i < 4; i++) fireEvent.click(more())
    expect(screen.getByTestId('cook-servings-value').textContent).toBe(
      '8 servings',
    )
    expect(ingredient(0).textContent).toBe('4 tbsp olive oil')
    expect(ingredient(1).textContent).toBe('800 g tomatoes')
    expect(ingredient(2).textContent).toBe('Parsley')
    expect(screen.getByText(/Recipe serves 4\./)).toBeTruthy()
    expect(calls.value).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(ingredient(1).textContent).toBe('400 g tomatoes')
  })

  test('a recipe without servings offers ½× · 1× · 2×', () => {
    shown.recipe = { ...SHAKSHUKA, servings: undefined }
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    expect(screen.queryByTestId('cook-servings')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Double the recipe' }))
    expect(ingredient(1).textContent).toBe('800 g tomatoes')
    fireEvent.click(screen.getByRole('button', { name: 'Add to groceries' }))
    expect(current.sheet).toMatchObject({ multiplier: 2 })
  })

  test('check-offs and servings survive a reload', () => {
    const first = renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    fireEvent.click(ingredient(1))
    fireEvent.click(screen.getByTestId('cook-step-2'))
    fireEvent.click(more())
    first.unmount()

    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    expect(ingredient(1).getAttribute('aria-checked')).toBe('true')
    expect(ingredient(0).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByTestId('cook-step-2').getAttribute('aria-checked')).toBe(
      'true',
    )
    expect(screen.getByTestId('cook-servings-value').textContent).toBe(
      '5 servings',
    )
  })

  test('opening the recipe again does not wipe what was kept', () => {
    const first = renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    fireEvent.click(ingredient(1))
    first.unmount()
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />).unmount()

    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    expect(ingredient(1).getAttribute('aria-checked')).toBe('true')
  })

  test('a timer counts down, holds the screen awake and lets go when done', async () => {
    const release = vi.fn(async () => {})
    const request = vi.fn(async () => ({ released: false, release }))
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request },
    })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)

    const chip = screen.getByRole('button', {
      name: 'Start timer for 10–15 minutes',
    })
    fireEvent.click(chip)
    expect(screen.getByTestId('cook-step-2').getAttribute('aria-checked')).toBe(
      'false',
    )
    expect(screen.getByTestId('cook-timer-dock').textContent).toContain('10:00')
    await waitFor(() => expect(request).toHaveBeenCalledWith('screen'))

    await act(async () => {
      vi.advanceTimersByTime(600_000)
    })
    expect(screen.getByTestId('cook-timer-dock').textContent).toContain(
      'Step 2 is done',
    )
    await waitFor(() => expect(release).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByTestId('cook-timer-dock')).toBeNull()
  })

  test('a timer runs where the browser has no wake lock', () => {
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Start timer for 10 min' }),
    )
    expect(screen.getByTestId('cook-timer-dock').textContent).toContain('Step 1')
    fireEvent.click(screen.getByTestId('cook-timer-stop-1'))
    expect(screen.queryByTestId('cook-timer-dock')).toBeNull()
  })

  describe('a timer that ends in a background tab', () => {
    const notifications: { title: string; options: NotificationOptions }[] = []
    const requestPermission = vi.fn()
    let visibility: DocumentVisibilityState = 'visible'
    function stubNotification(permission: NotificationPermission) {
      class FakeNotification {
        static permission = permission
        static requestPermission = requestPermission
        onclick: (() => void) | null = null
        constructor(title: string, options: NotificationOptions) {
          notifications.push({ title, options })
        }
        close() {}
      }
      Object.defineProperty(window, 'Notification', {
        configurable: true,
        value: FakeNotification,
      })
      return FakeNotification
    }
    function setVisibility(next: DocumentVisibilityState) {
      visibility = next
      document.dispatchEvent(new Event('visibilitychange'))
    }
    beforeEach(() => {
      notifications.length = 0
      requestPermission.mockReset()
      visibility = 'visible'
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => visibility,
      })
      document.title = 'Shakshuka · Gather'
    })
    afterEach(() => {
      Reflect.deleteProperty(window, 'Notification')
      Reflect.deleteProperty(document, 'visibilityState')
    })

    const startTenMinutes = () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Start timer for 10 min' }),
      )

    test('the dock asks once, and the browser only on "Turn on"', async () => {
      const api = stubNotification('default')
      requestPermission.mockImplementation(async () => {
        api.permission = 'granted'
        return 'granted'
      })
      renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
      startTenMinutes()
      expect(requestPermission).not.toHaveBeenCalled()
      expect(screen.getByTestId('cook-alerts-ask').textContent).toContain(
        'Get a notification when a timer ends in another tab?',
      )
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
      })
      expect(requestPermission).toHaveBeenCalledTimes(1)
      expect(screen.queryByTestId('cook-alerts-ask')).toBeNull()
      expect(screen.queryByTestId('cook-alerts-off')).toBeNull()
    })

    test('"Not now" is remembered, and the dock says the tab title will tell', () => {
      stubNotification('default')
      const first = renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
      startTenMinutes()
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
      expect(requestPermission).not.toHaveBeenCalled()
      expect(screen.getByTestId('cook-alerts-off').textContent).toContain(
        'title shows when a timer ends',
      )
      first.unmount()
      renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
      expect(screen.queryByTestId('cook-alerts-ask')).toBeNull()
      expect(screen.getByTestId('cook-alerts-off')).toBeTruthy()
      // The browser could still ask, so the cook can change their mind.
      fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
      expect(requestPermission).toHaveBeenCalledTimes(1)
    })

    test('it notifies and retitles the tab until the cook comes back', async () => {
      stubNotification('granted')
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
      startTenMinutes()
      expect(screen.queryByTestId('cook-alerts-ask')).toBeNull()
      act(() => setVisibility('hidden'))

      await act(async () => {
        vi.advanceTimersByTime(600_000)
      })
      await waitFor(() => expect(notifications).toHaveLength(1))
      expect(notifications[0]).toMatchObject({
        title: 'Timer done',
        options: { body: 'Step 1 of Shakshuka' },
      })
      expect(notifications[0].options.tag).toMatch(/^cook-timer:rec_1:1:\d+$/)
      expect(document.title).toBe('⏰ Step 1 is done')
      expect(screen.getByRole('status').textContent).toBe('Step 1 is done')

      act(() => setVisibility('visible'))
      expect(document.title).toBe('Shakshuka · Gather')
    })

    test('a timer that ends on screen neither notifies nor retitles', async () => {
      stubNotification('granted')
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
      startTenMinutes()
      await act(async () => {
        vi.advanceTimersByTime(600_000)
      })
      expect(screen.getByTestId('cook-timer-dock').textContent).toContain(
        'Step 1 is done',
      )
      expect(notifications).toHaveLength(0)
      expect(document.title).toBe('Shakshuka · Gather')
      expect(screen.getByRole('status').textContent).toBe('Step 1 is done')
      // Dismissing is not announced as news.
      fireEvent.click(screen.getByRole('button', { name: 'OK' }))
      expect(screen.getByRole('status').textContent).toBe('')
    })
  })

  test('Add to groceries starts at the chosen servings', () => {
    renderInGroup(<RecipeDetailPage recipeId="rec_1" />)
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('button', { name: 'Add to groceries' }))
    expect(current.sheet).toMatchObject({ startServings: 5 })
  })
})
