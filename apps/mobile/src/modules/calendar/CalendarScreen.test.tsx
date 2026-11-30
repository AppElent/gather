// @vitest-environment jsdom
/**
 * Calendar's selected date follows a Group time zone change when the person
 * was sitting on today, and stays put when they had picked another day
 * (APP-834). The root draws the native bar with the month, search and the
 * gear, and the view switch follows the presentation (APP-627).
 */
import type { ReactNode } from 'react'
import {
  act,
  createElement,
  useEffect,
  useLayoutEffect,
  useState,
} from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'

const captured = vi.hoisted(() => ({
  headerActiveDate: '' as string,
  headerToday: '' as string,
  agendaSelectedDate: '' as string,
  onSelectDate: undefined as ((date: string) => void) | undefined,
  presentation: '' as string,
  /** Every presentation the header was drawn with, in order. */
  presentations: [] as string[],
  actionFailed: vi.fn(),
  onView: undefined as ((view: 'month' | 'week' | 'agenda') => void) | undefined,
  onSettle: undefined as
    | ((progress: number, velocity: number) => void)
    | undefined,
  onDragUp: undefined as (() => void) | undefined,
  screenOptions: undefined as Record<string, unknown> | undefined,
  headerButtons: undefined as Record<string, unknown> | undefined,
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID }: Props) =>
      h(tag, { 'data-testid': testID as string | undefined }, children)
  return {
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    Platform: { OS: 'ios' },
    StatusBar: { currentHeight: 0 },
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('expo-constants', () => ({ default: { statusBarHeight: 0 } }))
vi.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: Record<string, unknown> }) => {
      captured.screenOptions = options
      return null
    },
  },
}))
vi.mock('../../ui/module-header-buttons', () => ({
  ModuleHeaderButtons: (props: Record<string, unknown>) => {
    captured.headerButtons = props
    return null
  },
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: {
    actionFailed: () => captured.actionFailed(),
    selectionChanged: () => {},
  },
}))
vi.mock('../../i18n', () => ({
  useI18n: () => ({ t: en, locale: 'en' }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: { pill: 999 },
  TYPE: { bodyStrong: {}, footnoteStrong: {} },
  useTokens: () => ({
    ground: '#fff',
    surface2: '#eee',
    ink: '#111',
    accentText: '#080',
  }),
}))
vi.mock('./CalendarHeader', () => ({
  CalendarHeader: (props: {
    activeDate: string
    today: string
    presentation: string
    onSelectDate: (date: string) => void
    onView: (view: 'month' | 'week' | 'agenda') => void
    onSettle: (progress: number, velocity: number) => void
  }) => {
    captured.headerActiveDate = props.activeDate
    captured.headerToday = props.today
    captured.onSelectDate = props.onSelectDate
    captured.presentation = props.presentation
    captured.presentations.push(props.presentation)
    captured.onView = props.onView
    captured.onSettle = props.onSettle
    return null
  },
}))
vi.mock('./CalendarAgenda', () => ({
  CalendarAgenda: (props: { selectedDate: string; onDragUp: () => void }) => {
    captured.agendaSelectedDate = props.selectedDate
    captured.onDragUp = props.onDragUp
    return null
  },
}))

const { CalendarScreen } = await import('./CalendarScreen')
const { showChosenView } = await import('./calendarPreferences')

const baseProps = {
  data: { calendars: [], events: [], people: [], hiddenCalendarIds: [] },
  onActiveDate: vi.fn(),
  onEvent: vi.fn(),
  onDeleteEvent: vi.fn(),
  preferredView: 'week' as const,
  sourceNodes: null,
  onViewChange: vi.fn(async (_view: string): Promise<unknown> => null),
  hasDraft: false,
  onResumeDraft: vi.fn(),
}

beforeEach(() => {
  captured.headerActiveDate = ''
  captured.headerToday = ''
  captured.agendaSelectedDate = ''
  captured.onSelectDate = undefined
  captured.presentations = []
  captured.actionFailed.mockClear()
  baseProps.onActiveDate.mockClear()
  baseProps.onViewChange.mockClear()
  captured.screenOptions = undefined
  captured.headerButtons = undefined
})

test('selected date follows a zone change when sitting on today', () => {
  const view = mount(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-24' }),
  )
  expect(captured.headerActiveDate).toBe('2026-11-24')
  expect(captured.agendaSelectedDate).toBe('2026-11-24')

  view.rerender(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-25' }),
  )
  expect(captured.headerToday).toBe('2026-11-25')
  expect(captured.headerActiveDate).toBe('2026-11-25')
  expect(captured.agendaSelectedDate).toBe('2026-11-25')
  expect(baseProps.onActiveDate).toHaveBeenLastCalledWith('2026-11-25')
  view.unmount()
})

test('a date the person chose stays put when the zone changes', () => {
  const view = mount(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-24' }),
  )
  act(() => {
    captured.onSelectDate?.('2026-12-10')
  })
  expect(captured.headerActiveDate).toBe('2026-12-10')

  view.rerender(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-25' }),
  )
  expect(captured.headerToday).toBe('2026-11-25')
  expect(captured.headerActiveDate).toBe('2026-12-10')
  expect(captured.agendaSelectedDate).toBe('2026-12-10')
  view.unmount()
})

test('the root shows the native bar: the month inline, then search and the gear', () => {
  const view = mount(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-24' }),
  )
  expect(captured.screenOptions).toMatchObject({
    headerShown: true,
    title: 'November 2026',
    headerLargeTitle: false,
  })
  const headerRight = captured.screenOptions?.headerRight as () => ReactNode
  mount(createElement(() => headerRight()))
  expect(captured.headerButtons).toMatchObject({
    moduleLabel: 'Calendar',
    search: 'calendar',
    settingsHref: '/all/calendar/settings',
  })

  // The title follows the visible date.
  act(() => {
    captured.onSelectDate?.('2027-01-05')
  })
  expect(captured.screenOptions?.title).toBe('January 2027')
  view.unmount()
})

test('the view switch picks a view and follows a drag of the strip', () => {
  const view = mount(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-24' }),
  )
  expect(captured.presentation).toBe('week')

  act(() => {
    captured.onView?.('agenda')
  })
  expect(captured.presentation).toBe('agenda')
  expect(baseProps.onViewChange).toHaveBeenLastCalledWith('agenda')

  act(() => {
    captured.onView?.('week')
  })
  // Dragged open: the switch now says Month, and so does the preference.
  act(() => {
    captured.onSettle?.(1, 0)
  })
  expect(captured.presentation).toBe('month')
  expect(baseProps.onViewChange).toHaveBeenLastCalledWith('month')
  view.unmount()
})

test('after an automatic collapse, tapping the shown Week saves it', () => {
  const view = mount(
    createElement(CalendarScreen, {
      ...baseProps,
      preferredView: 'month',
      today: '2026-11-24',
    }),
  )
  expect(captured.presentation).toBe('month')
  act(() => captured.onDragUp?.())
  expect(captured.presentation).toBe('week')
  expect(baseProps.onViewChange).not.toHaveBeenCalled()

  act(() => captured.onView?.('week'))
  expect(baseProps.onViewChange).toHaveBeenCalledWith('week')
  // Now Week is the preference too: tapping it again saves nothing more.
  act(() => captured.onView?.('week'))
  expect(baseProps.onViewChange).toHaveBeenCalledOnce()
  view.unmount()
})

test('a view picked in Calendar settings shows when you come back', () => {
  const view = mount(
    createElement(CalendarScreen, { ...baseProps, today: '2026-11-24' }),
  )
  expect(captured.presentation).toBe('week')
  view.rerender(
    createElement(CalendarScreen, {
      ...baseProps,
      preferredView: 'agenda',
      today: '2026-11-24',
    }),
  )
  expect(captured.presentation).toBe('agenda')
  // It came from the server: nothing is saved back.
  expect(baseProps.onViewChange).not.toHaveBeenCalled()
  view.unmount()
})

type View = 'month' | 'week' | 'agenda'
type Preferences = { view: View }

/**
 * `calendar.preferences` as the Convex client keeps it: the server's answer
 * with every pending save's optimistic update replayed on top, in order. A
 * save resolves once its own result is in. Each server result reaches the
 * root through `setState`, so it is queued here and delivered when the test
 * says: on the phone, Fabric can commit a result and run its effect only after
 * a later save has resolved (APP-1033).
 */
function convexPreferences(initial: View) {
  let server: Preferences = { view: initial }
  let shown = server
  const queued: Preferences[] = []
  const pending: {
    args: { groupSlug: string; view: View }
    resolve: () => void
    reject: (error: Error) => void
  }[] = []
  const listeners = new Set<() => void>()
  const local = () => {
    let working = server
    for (const save of pending)
      showChosenView(
        {
          getQuery: () => working,
          setQuery: (_query: unknown, _args: unknown, next: Preferences) => {
            working = next
          },
        } as never,
        save.args,
      )
    return working
  }
  const show = (next: Preferences) => {
    shown = next
    for (const listener of listeners) listener()
  }
  const settle = (index: number) => {
    const [save] = pending.splice(index, 1)
    if (!save) throw new Error(`no save ${index}`)
    return save
  }
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    get: () => shown,
    /** A tap's save: its optimistic update shows at once, as in Convex. */
    save: (args: { groupSlug: string; view: View }) =>
      new Promise<null>((resolve, reject) => {
        pending.push({ args, resolve: () => resolve(null), reject })
        show(local())
      }),
    /** The oldest pending save's result comes in and the save resolves. */
    land: () => {
      const save = settle(0)
      server = { view: save.args.view }
      queued.push(local())
      save.resolve()
    },
    /** The oldest pending save is refused; its optimistic update is dropped. */
    refuse: () => {
      const save = settle(0)
      queued.push(local())
      save.reject(new Error('refused'))
    },
    /** Another writer, such as Calendar settings, changed the view. */
    changeOnServer: (view: View) => {
      server = { view }
      queued.push(local())
    },
    /** The next queued result reaches the root. */
    deliver: () => {
      const next = queued.shift()
      if (!next) throw new Error('nothing queued')
      show(next)
    },
  }
}

/**
 * The root as `useQuery` feeds it: each result through `setState`, so React
 * schedules its passive effects in a later task. `afterCommit` runs in the
 * commit itself, before those effects; `afterEffects` once they ran (the
 * root's own run first, as a child's do).
 */
function ConnectedRoot({
  store,
  afterCommit,
  afterEffects,
}: {
  store: ReturnType<typeof convexPreferences>
  afterCommit?: { current: (() => void) | null }
  afterEffects?: { current: (() => void) | null }
}) {
  const [preferences, setPreferences] = useState(store.get)
  useEffect(
    () => store.subscribe(() => setPreferences(store.get())),
    [store],
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per delivered result
  useLayoutEffect(() => {
    const run = afterCommit?.current
    if (!afterCommit || !run) return
    afterCommit.current = null
    run()
  }, [preferences])
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per delivered result
  useEffect(() => {
    const run = afterEffects?.current
    if (!afterEffects || !run) return
    afterEffects.current = null
    run()
  }, [preferences])
  const { view } = preferences
  return createElement(CalendarScreen, {
    ...baseProps,
    today: '2026-11-24',
    preferredView: view,
    onViewChange: (next: View) => store.save({ groupSlug: 'home', view: next }),
  })
}

test('quick taps never show an earlier view, even when its effect runs late', async () => {
  const store = convexPreferences('week')
  const afterCommit: { current: (() => void) | null } = { current: null }
  const afterEffects: { current: (() => void) | null } = { current: null }
  const view = mount(
    createElement(ConnectedRoot, { store, afterCommit, afterEffects }),
  )
  act(() => captured.onView?.('month'))
  act(() => captured.onView?.('agenda'))
  expect(captured.presentation).toBe('agenda')
  // Month's save lands; its result is on its way to the root.
  await act(async () => store.land())
  captured.presentations = []
  // Month's result commits while Agenda's save is still pending. Agenda's
  // save then resolves before React runs that commit's passive effect.
  afterCommit.current = () => store.land()
  globalThis.IS_REACT_ACT_ENVIRONMENT = false
  try {
    const effectsRan = new Promise<void>((resolve) => {
      afterEffects.current = resolve
    })
    store.deliver()
    await effectsRan
    // Let a render the effect asked for commit too.
    await new Promise((resolve) => setTimeout(resolve, 0))
  } finally {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
  }
  expect(afterCommit.current).toBeNull()
  act(() => store.deliver())
  expect(captured.presentations).not.toContain('month')
  expect(captured.presentation).toBe('agenda')
  view.unmount()
})

test('a refused save goes back to the saved view and says so', async () => {
  const store = convexPreferences('week')
  const view = mount(createElement(ConnectedRoot, { store }))
  act(() => captured.onView?.('agenda'))
  expect(captured.presentation).toBe('agenda')
  await act(async () => store.refuse())
  act(() => store.deliver())
  expect(captured.presentation).toBe('week')
  expect(captured.actionFailed).toHaveBeenCalledOnce()
  // A change from Calendar settings after that still shows.
  act(() => store.changeOnServer('month'))
  act(() => store.deliver())
  expect(captured.presentation).toBe('month')
  view.unmount()
})

test('a there-and-back tap leaves later Settings changes visible', async () => {
  const store = convexPreferences('week')
  const view = mount(createElement(ConnectedRoot, { store }))
  // Week to Month and back; the root ends on Week without a detour.
  act(() => captured.onView?.('month'))
  act(() => captured.onView?.('week'))
  captured.presentations = []
  await act(async () => {
    store.land()
    store.land()
  })
  act(() => store.deliver())
  act(() => store.deliver())
  expect(captured.presentations).not.toContain('month')
  expect(captured.presentation).toBe('week')
  act(() => store.changeOnServer('month'))
  act(() => store.deliver())
  expect(captured.presentation).toBe('month')
  view.unmount()
})
