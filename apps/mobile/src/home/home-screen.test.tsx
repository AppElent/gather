// @vitest-environment jsdom
/**
 * Home's day on the phone (APP-1253, APP-1840): the setup card, Tonight, the
 * Today rail and where the groceries line goes. The logic under them is in
 * `packages/core/src/homeDay.test.ts` and `convex/home.test.ts`; this renders
 * the screen with its real cards, rail and rows, from a stubbed `useToday`.
 */
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import Home from '../../app/(app)/(tabs)/home/index'
import { mount } from '../testing/dom'

type Props = Record<string, unknown> & { children?: ReactNode }

const state = vi.hoisted(() => ({
  push: vi.fn(),
  navigate: vi.fn(),
  hideSetup: vi.fn(),
  share: vi.fn(),
  inviteCode: 'ABC123' as string | undefined,
  today: {} as Record<string, unknown>,
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  const view = ({ children, testID, accessibilityLabel }: Props) =>
    h(
      'div',
      {
        'data-testid': testID as string,
        'aria-label': accessibilityLabel as string,
      },
      children,
    )
  return {
    ActivityIndicator: () => null,
    Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios },
    Pressable: ({ children, testID, accessibilityLabel, onPress }: Props) =>
      h(
        'button',
        {
          'data-testid': testID as string,
          'aria-label': accessibilityLabel as string,
          onClick: onPress as () => void,
        },
        typeof children === 'function'
          ? (children as (s: { pressed: boolean }) => ReactNode)({
              pressed: false,
            })
          : children,
      ),
    ScrollView: view,
    StyleSheet: {
      create: <T,>(styles: T) => styles,
      hairlineWidth: 1,
      flatten: (s: unknown) => s,
    },
    Text: ({ children, testID }: Props) =>
      h('span', { 'data-testid': testID as string }, children),
    View: view,
    useWindowDimensions: () => ({ fontScale: 1, width: 390, height: 844 }),
  }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('expo-router', () => ({
  router: { push: state.push, navigate: state.navigate },
  Stack: { Screen: () => null },
}))
vi.mock('convex/react', () => ({
  useMutation: () => {
    const mutate = (args: unknown) => state.hideSetup(args)
    mutate.withOptimisticUpdate = () => mutate
    return mutate
  },
}))
vi.mock('../convex/api', () => ({
  api: { home: { hideSetup: 'home:hideSetup', day: 'home:day' } },
}))
vi.mock('../availability/AvailabilityProvider', () => ({
  useAvailability: () => ({ serviceActionsEnabled: true }),
}))
vi.mock('../features/notifications/daily-push-offer-card', () => ({
  DailyPushOfferCard: () => null,
}))
vi.mock('../group/GroupProvider', () => ({
  useGroup: () => ({
    group: {
      _id: 'g1',
      slug: 'home',
      name: 'De Vries',
      timeZone: 'Europe/Amsterdam',
    },
  }),
}))
vi.mock('../group/useShareInvite', () => ({
  useShareInvite: () => ({ code: state.inviteCode, share: state.share }),
}))
vi.mock('./use-today', () => ({ useToday: () => state.today }))
vi.mock('../i18n', async () => {
  const { fmt, plural } = await import('@gather/core/i18n')
  const { en } = await import('../i18n/messages/en')
  return { fmt, plural, useI18n: () => ({ t: en, locale: 'en' }) }
})
vi.mock('../modules/tasks/TaskRow', () => ({ TaskRow: () => null }))
vi.mock('../modules/tasks/taskMenu', () => ({
  useTaskSheets: () => ({ sheets: null, onAction: () => {} }),
}))
vi.mock('../prefs/moduleArrangement', () => ({
  useModuleArrangement: () => ({
    arrangement: { pinned: [] },
    togglePinned: () => {},
  }),
}))
vi.mock('../shell/GroupSwitcherSheet', () => ({
  GroupSwitcherSheet: () => null,
}))
vi.mock('../components/NativeContextMenu', () => ({
  NativeContextMenu: ({ children }: Props) => children,
}))
vi.mock('../components/SwipeableRow', () => ({
  SwipeableRow: ({ children }: Props) => children,
}))
vi.mock('../theme/appearance', () => ({
  useAppearance: () => ({ scheme: 'light' }),
}))
vi.mock('../theme/icons', () => {
  const icons = new Proxy({}, { get: () => () => null })
  return { UI_ICONS: icons, MODULE_ICONS: icons }
})
vi.mock('../modules/baby/icons', () => ({ EVENT_ICONS: {} }))
vi.mock('../features/whats-new/release-notice-sheet', () => ({
  ReleaseNoticeSheet: () => null,
}))
vi.mock('../useHideSplash', () => ({ useHideSplash: () => () => {} }))

// 11:32 in Amsterdam on Thursday 17 December 2026.
const NOW = Date.UTC(2026, 11, 17, 10, 32)
const DATE = '2026-12-17'

function day(overrides: Record<string, unknown> = {}) {
  return {
    date: DATE,
    members: 3,
    events: [],
    tonight: null,
    groceries: [],
    setup: null,
    ...overrides,
  }
}

function render(dayOverrides: Record<string, unknown> = {}) {
  state.today = {
    now: NOW,
    today: DATE,
    memberCount: 3,
    overdue: [],
    dueToday: [],
    lists: [],
    tasks: [],
    rail: [],
    day: day(dayOverrides),
  }
  const view = mount(<Home />)
  unmount = view.unmount
  return view.container
}

const byTestId = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${id}"]`)

function press(root: HTMLElement, id: string) {
  const element = byTestId(root, id)
  if (!element) throw new Error(`no ${id}`)
  element.click()
}

let unmount: (() => void) | undefined
beforeEach(() => {
  state.inviteCode = 'ABC123'
})
afterEach(() => {
  unmount?.()
  unmount = undefined
  vi.clearAllMocks()
})

describe('the groceries line', () => {
  test('one list with open items opens Groceries on that list', () => {
    const root = render({
      groceries: [
        { id: 'ah', name: 'Albert Heijn', open: 4 },
        { id: 'market', name: 'Market', open: 0 },
      ],
    })
    expect(byTestId(root, 'home-groceries')?.textContent).toContain(
      'Albert Heijn',
    )
    byTestId(root, 'home-groceries')?.querySelector('button')?.click()
    expect(state.push).toHaveBeenCalledWith(
      { pathname: '/all/groceries', params: { listId: 'ah' } },
      { withAnchor: true },
    )
  })

  test('several lists with open items open Groceries itself', () => {
    const root = render({
      groceries: [
        { id: 'ah', name: 'Albert Heijn', open: 4 },
        { id: 'market', name: 'Market', open: 2 },
      ],
    })
    byTestId(root, 'home-groceries')?.querySelector('button')?.click()
    expect(state.push).toHaveBeenCalledWith('/all/groceries', {
      withAnchor: true,
    })
  })

  test('nothing open leaves the line out', () => {
    const root = render({
      groceries: [{ id: 'ah', name: 'Albert Heijn', open: 0 }],
    })
    expect(byTestId(root, 'home-groceries')).toBeNull()
  })
})

describe('the setup card', () => {
  test('lists open steps as buttons and done ones as struck rows', () => {
    const root = render({
      setup: { invite: true, dinner: false, calendar: false },
    })
    expect(byTestId(root, 'home-setup')?.textContent).toContain('De Vries')
    expect(byTestId(root, 'home-setup-invite')?.tagName).toBe('DIV')
    expect(byTestId(root, 'home-setup-dinner')?.tagName).toBe('BUTTON')

    press(root, 'home-setup-dinner')
    expect(state.push).toHaveBeenCalledWith(
      {
        pathname: '/all/meal-planner',
        params: { day: DATE, link: expect.any(String) },
      },
      { withAnchor: true },
    )
    press(root, 'home-setup-calendar')
    expect(state.push).toHaveBeenCalledWith('/all/calendar/settings', {
      withAnchor: true,
    })
  })

  test('the invite step shares the code, or opens Groups until it loads', () => {
    const steps = { invite: false, dinner: true, calendar: true }
    let root = render({ setup: steps })
    press(root, 'home-setup-invite')
    expect(state.share).toHaveBeenCalled()
    unmount?.()

    state.inviteCode = undefined
    root = render({ setup: steps })
    press(root, 'home-setup-invite')
    expect(state.push).toHaveBeenCalledWith('/settings/groups', {
      withAnchor: true,
    })
  })

  test('Hide puts it away for this Group', () => {
    const root = render({
      setup: { invite: false, dinner: false, calendar: false },
    })
    press(root, 'home-setup-hide')
    expect(state.hideSetup).toHaveBeenCalledWith({ groupSlug: 'home' })
  })

  test('is absent once the server says so', () => {
    expect(byTestId(render(), 'home-setup')).toBeNull()
  })
})

describe('Tonight', () => {
  const meal = {
    id: 'm1',
    title: 'Pasta pesto',
    prepMinutes: 25,
    eaters: ['Eric', 'Sanne', 'Mila'],
    imageUrl: null,
    recipeId: 'r1' as string | null,
  }

  test('a planned dinner with a recipe opens the recipe', () => {
    const root = render({ tonight: { meal } })
    expect(byTestId(root, 'home-tonight')?.textContent).toContain(
      'Pasta pesto',
    )
    press(root, 'home-tonight')
    expect(state.push).toHaveBeenCalledWith(
      { pathname: '/all/recipes/recipe', params: { recipeId: 'r1' } },
      { withAnchor: true },
    )
  })

  test('a dinner without a recipe opens its meal on the planner', () => {
    const root = render({ tonight: { meal: { ...meal, recipeId: null } } })
    press(root, 'home-tonight')
    expect(state.push).toHaveBeenCalledWith(
      {
        pathname: '/all/meal-planner',
        params: { day: DATE, meal: 'm1', link: expect.any(String) },
      },
      { withAnchor: true },
    )
  })

  test('nothing planned offers to choose dinner', () => {
    const root = render({ tonight: { meal: null } })
    press(root, 'home-tonight-choose')
    expect(state.push).toHaveBeenCalledWith(
      {
        pathname: '/all/meal-planner',
        params: { day: DATE, link: expect.any(String) },
      },
      { withAnchor: true },
    )
  })

  test('a week without a dinner slot leaves it out', () => {
    expect(byTestId(render(), 'home-tonight')).toBeNull()
  })
})

describe('the Today rail', () => {
  const events = [
    {
      id: 'e1',
      eventId: 'e1',
      occurrenceDate: null,
      title: 'Dentist',
      allDay: false,
      startMinutes: 9 * 60,
      location: 'Main street',
      color: 'kitchen',
    },
    {
      id: 'e2',
      eventId: 'e2',
      occurrenceDate: '2026-12-17',
      title: 'Swimming',
      allDay: false,
      startMinutes: 16 * 60,
      location: null,
      color: null,
    },
    {
      id: 'e3',
      eventId: 'e3',
      occurrenceDate: null,
      title: 'Bin day',
      allDay: true,
      location: null,
      color: null,
    },
  ]

  test('puts timed events around now and all-day ones above', () => {
    const root = render({ events })
    const rail = byTestId(root, 'home-rail')
    expect(rail).not.toBeNull()
    const order = [
      'home-rail-all-day',
      'home-rail-item-e1',
      'home-rail-now',
      'home-rail-item-e2',
    ].map((id) => byTestId(root, id))
    expect(order.every(Boolean)).toBe(true)
    for (let i = 1; i < order.length; i++) {
      expect(
        (order[i - 1] as HTMLElement).compareDocumentPosition(
          order[i] as HTMLElement,
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
    expect(byTestId(root, 'home-rail-now')?.textContent).toContain('11:32')
    expect(byTestId(root, 'home-rail-item-e1')?.getAttribute('aria-label')).toBe(
      '09:00, Dentist, Main street',
    )
    expect(root.querySelector('[aria-label="All day: Bin day"]')).not.toBeNull()
  })

  test('an event opens on its own day', () => {
    const root = render({ events })
    press(root, 'home-rail-item-e2')
    expect(state.push).toHaveBeenCalledWith(
      {
        pathname: '/all/calendar/[eventId]',
        params: { eventId: 'e2', occurrenceDate: '2026-12-17' },
      },
      { withAnchor: true },
    )
    press(root, 'home-rail-item-e1')
    expect(state.push).toHaveBeenCalledWith(
      { pathname: '/all/calendar/[eventId]', params: { eventId: 'e1' } },
      { withAnchor: true },
    )
  })

  test('a day with nothing on it says so once', () => {
    const root = render()
    expect(byTestId(root, 'home-rail')).toBeNull()
    expect(byTestId(root, 'home-quiet')).not.toBeNull()
  })
})
