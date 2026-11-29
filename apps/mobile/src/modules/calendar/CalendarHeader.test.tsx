// @vitest-environment jsdom
/**
 * The row under the Calendar's native bar (APP-627): Today, then the view
 * switch, whose selection is the presentation. No ⋯ menu is left.
 */
import type { ReactNode } from 'react'
import { act, createElement } from 'react'
import { expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID, accessibilityLabel, accessibilityState, onPress }: Props) =>
      h(
        tag,
        {
          'data-testid': testID as string | undefined,
          'aria-label': accessibilityLabel as string | undefined,
          'aria-selected': (accessibilityState as { selected?: boolean })
            ?.selected,
          onClick: onPress as (() => void) | undefined,
        },
        children,
      )
  return {
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    StyleSheet: {
      create: <T,>(styles: T) => styles,
      absoluteFill: {},
      hairlineWidth: 1,
    },
  }
})
vi.mock('react-native-gesture-handler', () => {
  const chain: Record<string, unknown> = {}
  for (const name of [
    'runOnJS',
    'hitSlop',
    'activeOffsetX',
    'activeOffsetY',
    'onStart',
    'onUpdate',
    'onEnd',
    'onFinalize',
  ])
    chain[name] = () => chain
  return {
    Gesture: { Pan: () => chain },
    GestureDetector: ({ children }: { children: ReactNode }) => children,
  }
})
vi.mock('react-native-reanimated', async () => {
  const React = await import('react')
  return {
    default: {
      View: ({ children }: { children: ReactNode }) =>
        React.createElement('div', null, children),
    },
    cancelAnimation: () => {},
    interpolate: () => 0,
    ReduceMotion: { System: 'system' },
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: unknown) => ({ value }),
    withSpring: (value: unknown) => value,
  }
})
vi.mock('react-native-worklets', () => ({ scheduleOnRN: () => {} }))
vi.mock('../../components/MonthGridView', () => ({ WeekdayStrip: () => null }))
vi.mock('../../feedback/haptics', () => ({
  haptics: { selectionChanged: () => {} },
}))
vi.mock('../../i18n', () => ({
  useI18n: () => ({ t: en, locale: 'en' }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: { pill: 999 },
  SIZE: { hitMin: 44 },
  SPACE: { 1: 4 },
  TABULAR: {},
  TYPE: { bodyStrong: {}, footnoteStrong: {}, subhead: {}, title2: {} },
  useTokens: () => ({
    ground: '#fff',
    surface: '#fff',
    surface2: '#eee',
    ink: '#111',
    hair: '#ddd',
    muted: '#666',
    accentText: '#080',
    tintOf: () => ({ fill: '#0f0', text: '#0a0' }),
  }),
}))

const { CalendarHeader } = await import('./CalendarHeader')

const props = {
  activeDate: '2026-11-18',
  today: '2026-11-24',
  progress: 0,
  events: [],
  people: [],
  onSelectDate: vi.fn(),
  onPage: vi.fn(),
  onToggle: vi.fn(),
  onSettle: vi.fn(),
  onView: vi.fn(),
}

const segment = (container: HTMLElement, label: string) =>
  container.querySelector<HTMLElement>(
    `[data-testid="calendar-view-switch"] [aria-label="${label}"]`,
  )

test('Today jumps to today, and the switch shows the presentation', () => {
  const view = mount(
    createElement(CalendarHeader, { ...props, presentation: 'week' }),
  )
  act(() => {
    view.container
      .querySelector<HTMLElement>('[data-testid="calendar-today"]')
      ?.click()
  })
  expect(props.onSelectDate).toHaveBeenCalledWith('2026-11-24')
  expect(
    ['Month', 'Week', 'Agenda'].map(
      (label) => segment(view.container, label)?.getAttribute('aria-selected'),
    ),
  ).toEqual(['false', 'true', 'false'])

  // The strip was dragged open: the presentation moved, so does the switch.
  view.rerender(
    createElement(CalendarHeader, { ...props, presentation: 'month', progress: 1 }),
  )
  expect(segment(view.container, 'Month')?.getAttribute('aria-selected')).toBe(
    'true',
  )
  view.unmount()
})

test('every segment tap reaches onView, the one already shown too', () => {
  props.onView.mockClear()
  const view = mount(
    createElement(CalendarHeader, { ...props, presentation: 'week' }),
  )
  act(() => segment(view.container, 'Agenda')?.click())
  expect(props.onView).toHaveBeenCalledWith('agenda')
  // The screen decides whether that saves: after an automatic collapse it does.
  act(() => segment(view.container, 'Week')?.click())
  expect(props.onView).toHaveBeenLastCalledWith('week')
  view.unmount()
})

test('the toolbar has no ⋯ menu, title or search of its own any more', () => {
  const view = mount(
    createElement(CalendarHeader, { ...props, presentation: 'week' }),
  )
  expect(
    view.container.querySelector('[data-testid="calendar-view-menu"]'),
  ).toBeNull()
  expect(
    view.container.querySelector('[data-testid="calendar-search"]'),
  ).toBeNull()
  expect(view.container.textContent).not.toContain('November 2026')
  view.unmount()
})
