// @vitest-environment jsdom
/**
 * Calendar's selected date follows a Group time zone change when the person
 * was sitting on today, and stays put when they had picked another day
 * (APP-834). The root draws the native bar with the month, search and the
 * gear, and the view switch follows the presentation (APP-627).
 */
import type { ReactNode } from 'react'
import { act, createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'

const captured = vi.hoisted(() => ({
  headerActiveDate: '' as string,
  headerToday: '' as string,
  agendaSelectedDate: '' as string,
  onSelectDate: undefined as ((date: string) => void) | undefined,
  presentation: '' as string,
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
  haptics: { actionFailed: () => {}, selectionChanged: () => {} },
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

test('quick taps are not undone by their own saves landing', async () => {
  const saves: { resolve: () => void; reject: () => void }[] = []
  baseProps.onViewChange.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        saves.push({ resolve: () => resolve(null), reject })
      }),
  )
  const props = { ...baseProps, today: '2026-11-24' }
  const view = mount(createElement(CalendarScreen, props))
  act(() => captured.onView?.('month'))
  act(() => captured.onView?.('agenda'))
  expect(captured.presentation).toBe('agenda')
  // Month's save echoes back first: the switch stays on Agenda.
  view.rerender(createElement(CalendarScreen, { ...props, preferredView: 'month' }))
  expect(captured.presentation).toBe('agenda')
  await act(async () => saves[0]?.resolve())
  view.rerender(createElement(CalendarScreen, { ...props, preferredView: 'agenda' }))
  // The second save fails; nothing stays stuck after it.
  await act(async () => saves[1]?.reject())
  // A change from Calendar settings after that still shows.
  view.rerender(createElement(CalendarScreen, { ...props, preferredView: 'month' }))
  expect(captured.presentation).toBe('month')
  baseProps.onViewChange.mockImplementation(async () => null)
  view.unmount()
})

test('a there-and-back tap leaves later Settings changes visible', async () => {
  const props = { ...baseProps, today: '2026-11-24' }
  const view = mount(createElement(CalendarScreen, props))
  // Week to Month and back; only the final Week ever reaches the root.
  await act(async () => captured.onView?.('month'))
  await act(async () => captured.onView?.('week'))
  view.rerender(createElement(CalendarScreen, props))
  view.rerender(createElement(CalendarScreen, { ...props, preferredView: 'month' }))
  expect(captured.presentation).toBe('month')
  view.unmount()
})
