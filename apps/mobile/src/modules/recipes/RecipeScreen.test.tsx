// @vitest-environment jsdom
/**
 * The recipe source link opens in the in-app browser and alerts when the
 * browser cannot open it (APP-846). The page reads in cooking order, with
 * what the recipe is about last (APP-1258). Cooking from the page (APP-1257):
 * the servings stepper scales without writing, check-offs and timers survive
 * a reopen, a timer schedules its notification, and groceries start at the
 * chosen servings.
 */
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { RecipeScreen } from './RecipeScreen'

type Props = Record<string, unknown> & { children?: ReactNode }

const SOURCE_URL = 'https://www.bbcgoodfood.com/recipes/pasta'

const RECIPE = {
  _id: 'recipe-1',
  title: 'Pasta',
  tags: [],
  ingredients: ['Pasta'],
  steps: ['Boil'],
  canEdit: true,
  sourceUrl: SOURCE_URL,
  description: 'Quick and filling.',
  addedByName: 'Sanne',
}

const state = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'nl',
  recipeId: 'recipe-1',
  openBrowser: vi.fn(),
  alert: vi.fn(),
  recipe: {} as Record<string, unknown>,
  prefs: new Map<string, string>(),
  mutations: [] as string[],
  ask: vi.fn(),
  schedule: vi.fn(),
  cancel: vi.fn(),
  announce: vi.fn(),
  permission: 'granted' as string,
  sheet: null as Record<string, unknown> | null,
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  const box = ({ children, testID }: Props) =>
    h('div', { 'data-testid': testID as string | undefined }, children)
  return {
    View: box,
    Text: box,
    ScrollView: box,
    Pressable: ({ children, ...props }: Props) =>
      h(
        'button',
        {
          'data-testid': props.testID as string,
          'aria-label': props.accessibilityLabel as string,
          role: props.accessibilityRole as string,
          'aria-checked': (
            props.accessibilityState as { checked?: boolean } | undefined
          )?.checked,
          onClick: props.onPress as () => void,
        },
        typeof children === 'function'
          ? (children as (s: { pressed: boolean }) => ReactNode)({
              pressed: false,
            })
          : children,
      ),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
    Platform: { OS: 'ios' },
    AccessibilityInfo: { announceForAccessibility: state.announce },
    Linking: { openSettings: async () => {} },
  }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
vi.mock('convex/react', () => ({
  useAction: () => vi.fn(),
  useMutation: (name: string) => {
    const call = (..._: unknown[]) => {
      state.mutations.push(name)
      return Promise.resolve()
    }
    return Object.assign(call, { withOptimisticUpdate: () => call })
  },
}))
vi.mock('expo-keep-awake', () => ({ useKeepAwake: () => {} }))
vi.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ recipeId: state.recipeId }),
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}))
vi.mock('../../components/LoadingSkeleton', () => ({
  LoadingSkeleton: () => null,
}))
vi.mock('../../convex/api', () => ({
  api: {
    recipes: {
      get: 'recipes:get',
      list: 'recipes:list',
      remove: 'recipes:remove',
      aiConfigured: 'recipes:aiConfigured',
      setNutrition: 'recipes:setNutrition',
      rate: 'recipes:rate',
    },
    recipeNutrition: { estimateNutrition: 'recipeNutrition:estimateNutrition' },
  },
}))
vi.mock('../../convex/queries', () => ({
  useQuery: (fn: string) => (fn === 'recipes:get' ? state.recipe : false),
}))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: vi.fn(),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: {
    actionFailed: vi.fn(),
    selectionChanged: vi.fn(),
    itemCompleted: vi.fn(),
  },
}))
vi.mock('../../i18n', async () => {
  const { fmt, plural } = await import('@gather/core/i18n')
  const { en } = await import('../../i18n/messages/en')
  const { nl } = await import('../../i18n/messages/nl')
  return {
    fmt,
    plural,
    useI18n: () => ({ t: { en, nl }[state.locale], locale: state.locale }),
  }
})
vi.mock('../../observability/native-presentation', () => ({
  openBrowserAsync: state.openBrowser,
  showAlert: state.alert,
}))
vi.mock('../../search/recentRecordsStore', () => ({
  useRecordRecent: () => {},
}))
vi.mock('../../theme/icons', () => {
  const icons = new Proxy({}, { get: () => () => null })
  return { MODULE_ICONS: icons, UI_ICONS: icons }
})
vi.mock('../../theme/tokens', () => {
  const any = new Proxy({}, { get: () => ({}) })
  return {
    RADIUS: any,
    SIZE: any,
    SPACE: new Proxy({}, { get: () => 0 }),
    TABULAR: {},
    TYPE: any,
    useTokens: () => ({ tintOf: () => ({}) }),
  }
})
vi.mock('../../prefs/localPreference', () => ({
  readPreference: (key: string) => state.prefs.get(key) ?? null,
  writePreference: (key: string, value: string) => state.prefs.set(key, value),
  clearPreference: (key: string) => state.prefs.delete(key),
}))
vi.mock('../../features/notifications/use-push-permission', () => ({
  usePushPermission: () => ({ ask: state.ask, permission: state.permission }),
}))
vi.mock('../../features/notifications/cook-timer', () => ({
  scheduleCookTimer: state.schedule,
  cancelCookTimer: state.cancel,
}))
vi.mock('../../ui/button', async () => {
  const React = await import('react')
  return {
    Button: (props: Props) =>
      React.createElement('button', {
        'data-testid': props.testID as string,
        onClick: props.onPress as () => void,
      }),
  }
})
vi.mock('../../ui/facts-strip', () => ({ FactsStrip: () => null }))
vi.mock('../../ui/initial-tile', () => ({ InitialTile: () => null }))
vi.mock('../../ui/inset-list', () => ({
  InsetList: ({ children }: Props) => children ?? null,
  useInsetSeparator: () => ({}),
}))
vi.mock('../../ui/photo-header', () => ({
  PhotoHeader: () => null,
  usePhotoTitle: () => ({
    shown: false,
    laidOut: false,
    onScroll: () => {},
    onTitleBottom: () => {},
  }),
}))
vi.mock('../../ui/screen-header', () => ({
  pendingScreenOptions: () => ({}),
  photoScreenOptions: () => ({}),
  washScreenOptions: () => ({}),
}))
vi.mock('../../ui/section-label', () => ({
  SectionLabel: ({ children }: Props) => (
    <span data-section-label="">{children}</span>
  ),
}))
vi.mock('../../ui/wash-header', () => ({ WashHeader: () => null }))
vi.mock('../kitchen/add-to-groceries/recipe-sheet', () => ({
  RecipeToGroceriesSheet: (props: Record<string, unknown>) => {
    state.sheet = props
    return null
  },
}))
vi.mock('../moduleDestination', () => ({ moduleHref: () => '/all/recipes' }))
vi.mock('./icons', () => ({
  RECIPE_UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('./NutritionFacts', () => ({ NutritionFacts: () => null }))
vi.mock('./StarRating', () => ({ StarRating: () => null }))
vi.mock('./useRecipes', () => ({ useRecipes: () => ({ groupSlug: 'home' }) }))

let view: ReturnType<typeof mount> | undefined
afterEach(() => view?.unmount())
beforeEach(() => {
  state.openBrowser.mockReset().mockResolvedValue({ type: 'opened' })
  state.alert.mockReset()
  state.recipe = RECIPE
  state.recipeId = 'recipe-1'
  state.locale = 'en'
  state.prefs.clear()
  state.mutations = []
  state.sheet = null
  state.ask.mockReset().mockResolvedValue(true)
  state.announce.mockReset()
  state.permission = 'granted'
  state.schedule.mockReset().mockResolvedValue('notification-1')
  state.cancel.mockReset()
})

function sourceLink() {
  view = mount(<RecipeScreen />)
  const link = view.container.querySelector<HTMLElement>(
    '[data-testid="recipe-source"]',
  )
  if (!link) throw new Error('no recipe source link')
  return link
}

describe.each([
  ['en', 'This page could not be opened. Try again.'],
  ['nl', 'Deze pagina kon niet worden geopend. Probeer het opnieuw.'],
] as const)('Recipe source link (%s)', (locale, failedMessage) => {
  beforeEach(() => {
    state.locale = locale
  })

  test('alerts when the browser cannot open and opens on retry', async () => {
    state.openBrowser.mockRejectedValueOnce(new Error('No browser'))
    const link = sourceLink()

    act(() => link.click())
    await settle()
    expect(state.openBrowser).toHaveBeenCalledWith(SOURCE_URL)
    expect(state.alert.mock.calls).toEqual([[failedMessage]])

    act(() => link.click())
    await settle()
    expect(state.openBrowser).toHaveBeenCalledTimes(2)
    expect(state.alert).toHaveBeenCalledTimes(1)
  })
})

describe('Recipe reading order (APP-1258)', () => {
  beforeEach(() => {
    state.locale = 'en'
  })

  test('ingredients, then steps, then what the recipe is about', () => {
    view = mount(<RecipeScreen />)
    const labels = [
      ...view.container.querySelectorAll('[data-section-label]'),
    ].map((label) => label.textContent)
    expect(labels).toEqual(['Ingredients', 'Steps', 'About this recipe'])

    const about = view.container.querySelector('[data-testid="recipe-about"]')
    expect(about?.textContent).toContain('Quick and filling.')
    expect(about?.textContent).toContain('Added by Sanne · bbcgoodfood.com')
  })
})

const SHAKSHUKA = {
  ...RECIPE,
  title: 'Shakshuka',
  servings: 4,
  ingredients: ['2 el olijfolie', '400 g tomaten', 'Peterselie'],
  steps: ['Bak de ui 10 min.', 'Laat 10–15 minuten inkoken.', 'Serveer.'],
}

function byTestId(id: string) {
  const element = view?.container.querySelector<HTMLElement>(
    `[data-testid="${id}"]`,
  )
  if (!element) throw new Error(`no ${id}`)
  return element
}

describe('Cooking from the recipe page', () => {
  beforeEach(() => {
    state.recipe = SHAKSHUKA
    state.locale = 'nl'
  })

  test('the stepper scales the amounts and writes nothing to the recipe', () => {
    view = mount(<RecipeScreen />)
    expect(byTestId('cook-servings-value').textContent).toBe('4 porties')
    act(() => byTestId('cook-servings-more').click())
    act(() => byTestId('cook-servings-more').click())
    act(() => byTestId('cook-servings-more').click())
    act(() => byTestId('cook-servings-more').click())
    expect(byTestId('cook-servings-value').textContent).toBe('8 porties')
    expect(byTestId('cook-ingredient-0').getAttribute('aria-label')).toBe(
      '4 el olijfolie',
    )
    expect(byTestId('cook-ingredient-1').getAttribute('aria-label')).toBe(
      '800 g tomaten',
    )
    expect(byTestId('cook-ingredient-2').getAttribute('aria-label')).toBe(
      'Peterselie',
    )
    expect(view?.container.textContent).toContain('Recept is voor 4.')
    expect(state.mutations).toEqual([])

    act(() => byTestId('cook-servings-reset').click())
    expect(byTestId('cook-servings-value').textContent).toBe('4 porties')
  })

  test('a recipe without servings offers the multiplier', () => {
    state.recipe = { ...SHAKSHUKA, servings: undefined }
    view = mount(<RecipeScreen />)
    expect(() => byTestId('cook-servings')).toThrow()
    act(() => byTestId('cook-multiplier-0.5').click())
    expect(byTestId('cook-ingredient-1').getAttribute('aria-label')).toBe(
      '200 g tomaten',
    )
    act(() => byTestId('recipe-add-to-groceries').click())
    expect(state.sheet).toMatchObject({ multiplier: 0.5 })
  })

  test('check-offs and the servings come back when the recipe reopens', () => {
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-ingredient-1').click())
    act(() => byTestId('cook-step-2').click())
    act(() => byTestId('cook-servings-fewer').click())
    view.unmount()

    view = mount(<RecipeScreen />)
    expect(byTestId('cook-ingredient-1').getAttribute('aria-checked')).toBe(
      'true',
    )
    expect(byTestId('cook-ingredient-0').getAttribute('aria-checked')).toBe(
      'false',
    )
    expect(byTestId('cook-step-2').getAttribute('aria-checked')).toBe('true')
    expect(byTestId('cook-servings-value').textContent).toBe('3 porties')

    act(() => byTestId('cook-step-2').click())
    expect(byTestId('cook-step-2').getAttribute('aria-checked')).toBe('false')
  })

  test('a link to another recipe on the same screen keeps both kept states apart', () => {
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-ingredient-1').click())

    state.recipeId = 'recipe-2'
    view.rerender(<RecipeScreen />)
    expect(byTestId('cook-ingredient-1').getAttribute('aria-checked')).toBe(
      'false',
    )

    state.recipeId = 'recipe-1'
    view.rerender(<RecipeScreen />)
    expect(byTestId('cook-ingredient-1').getAttribute('aria-checked')).toBe(
      'true',
    )
  })

  test('a duration starts a timer for its low end and schedules the notification', async () => {
    view = mount(<RecipeScreen />)
    const chip = byTestId('cook-timer-chip-2')
    expect(chip.getAttribute('aria-label')).toBe(
      'Start timer van 10–15 minuten',
    )
    act(() => chip.click())
    await settle()
    expect(state.ask).toHaveBeenCalledWith('timer')
    expect(state.schedule).toHaveBeenCalledTimes(1)
    const [{ seconds, title, body, groupSlug, recipeId }] =
      state.schedule.mock.calls[0]
    expect(Math.round(seconds)).toBe(600)
    expect({ title, body, groupSlug, recipeId }).toEqual({
      title: 'Timer klaar',
      body: 'Stap 2 van Shakshuka',
      groupSlug: 'home',
      recipeId: 'recipe-1',
    })
    expect(byTestId('cook-timer-dock').textContent).toContain('10:00')
    expect(byTestId('cook-step-2').getAttribute('aria-checked')).toBe('false')

    act(() => byTestId('cook-timer-stop-2').click())
    expect(state.cancel).toHaveBeenCalledWith('notification-1')
    expect(() => byTestId('cook-timer-dock')).toThrow()
  })

  test("a step's other duration replaces its timer and cancels the first notification", async () => {
    state.recipe = { ...SHAKSHUKA, steps: ['Bak 1 uur, dan nog 30 minuten.'] }
    state.schedule
      .mockResolvedValueOnce('notification-1')
      .mockResolvedValueOnce('notification-2')
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-chip-1').click())
    await settle()
    act(() => byTestId('cook-timer-chip-1-2').click())
    await settle()

    expect(state.cancel).toHaveBeenCalledWith('notification-1')
    expect(state.schedule).toHaveBeenCalledTimes(2)
    expect(Math.round(state.schedule.mock.calls[1][0].seconds)).toBe(1800)
  })

  test('the notification id is kept when the recipe closes while iOS asks', async () => {
    let answer: (allowed: boolean) => void = () => {}
    state.ask.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    )
    state.schedule.mockResolvedValueOnce('notification-1')
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-chip-2').click())
    view.unmount()
    view = undefined
    answer(true)
    await settle()

    const stored = JSON.parse(
      state.prefs.get('gather:recipes:cook:recipe-1') ?? '{}',
    )
    expect(stored.timers).toMatchObject([
      { step: 2, notificationId: 'notification-1' },
    ])
    // Opened again, Stop cancels it.
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-stop-2').click())
    expect(state.cancel).toHaveBeenCalledWith('notification-1')
  })

  test('Stop cancels the notification when the recipe reopened before iOS answered (APP-1848)', async () => {
    let answer: (allowed: boolean) => void = () => {}
    state.ask.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    )
    state.schedule.mockResolvedValueOnce('notification-1')
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-chip-2').click())
    view.unmount()
    // Opened again while iOS still asks: this screen reads no id.
    view = mount(<RecipeScreen />)
    answer(true)
    await settle()
    // A check-off writes this screen's state; the stored id stays.
    act(() => byTestId('cook-ingredient-0').click())
    const stored = JSON.parse(
      state.prefs.get('gather:recipes:cook:recipe-1') ?? '{}',
    )
    expect(stored.done).toEqual(['i0'])
    expect(stored.timers).toMatchObject([
      { step: 2, notificationId: 'notification-1' },
    ])

    act(() => byTestId('cook-timer-stop-2').click())
    expect(state.cancel).toHaveBeenCalledWith('notification-1')
  })

  test('Stop on a reopened recipe before iOS answers still cancels the notification', async () => {
    let answer: (allowed: boolean) => void = () => {}
    state.ask.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        answer = resolve
      }),
    )
    state.schedule.mockResolvedValueOnce('notification-1')
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-chip-2').click())
    view.unmount()
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-stop-2').click())
    answer(true)
    await settle()

    expect(state.cancel).toHaveBeenCalledWith('notification-1')
    expect(state.prefs.has('gather:recipes:cook:recipe-1')).toBe(false)
  })

  test('after "Not now" the dock says the timer ends only in the app', async () => {
    state.permission = 'undetermined'
    state.ask.mockResolvedValueOnce(false)
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-timer-chip-1').click())
    await settle()
    expect(state.schedule).not.toHaveBeenCalled()
    expect(byTestId('cook-timer-dock').textContent).toContain(
      'Meldingen staan uit',
    )
  })

  test('VoiceOver hears a timer end on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      view = mount(<RecipeScreen />)
      act(() => byTestId('cook-timer-chip-1').click())
      await act(async () => {
        vi.advanceTimersByTime(600_000)
      })
      expect(state.announce).toHaveBeenCalledWith('Stap 1 is klaar')
    } finally {
      vi.useRealTimers()
    }
  })

  test('Add to groceries starts at the chosen servings', () => {
    view = mount(<RecipeScreen />)
    act(() => byTestId('cook-servings-more').click())
    act(() => byTestId('recipe-add-to-groceries').click())
    expect(state.sheet).toMatchObject({ startServings: 5 })
  })
})
