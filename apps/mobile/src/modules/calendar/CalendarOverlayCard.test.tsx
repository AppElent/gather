// @vitest-environment jsdom
/**
 * A day's dinner and due tasks under its events (APP-343): one row each, the
 * meal opens its recipe, a task opens itself, and its ring ticks it off.
 */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'
import { CalendarOverlayCard } from './CalendarOverlayCard'

type Props = Record<string, unknown> & { children?: ReactNode }

vi.mock('react-native', async () => {
  const h = (await import('react')).createElement
  const box =
    (tag: string) =>
    ({ children, testID, onPress, accessibilityLabel, accessibilityState }: Props) =>
      h(
        tag,
        {
          'data-testid': testID as string | undefined,
          'aria-label': accessibilityLabel as string | undefined,
          'aria-checked':
            (accessibilityState as { checked?: boolean } | undefined)?.checked,
          onClick: onPress as (() => void) | undefined,
        },
        typeof children === 'function' ? null : children,
      )
  return {
    View: box('div'),
    Text: box('span'),
    Pressable: box('button'),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('../../i18n', async () => {
  const actual = await vi.importActual<typeof import('../../i18n/messages/en')>(
    '../../i18n/messages/en',
  )
  return {
    useI18n: () => ({ t: actual.en, locale: 'en' }),
    fmt: (text: string, values: Record<string, string>) =>
      text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? ''),
  }
})
vi.mock('../../theme/icons', () => ({
  MODULE_ICONS: { ChefHat: () => null },
  UI_ICONS: { Check: () => null },
}))
vi.mock('../../theme/tokens', () => ({
  SIZE: { hitMin: 44 },
  TYPE: { subhead: {}, footnote: {} },
  useTokens: () => ({
    surface2: '#eee',
    ink: '#111',
    muted: '#666',
    hair: '#ddd',
    onInk: '#fff',
    tintOf: () => ({ fill: '#0B7C75', on: '#fff', text: '#0B7C75' }),
  }),
}))

let view: ReturnType<typeof mount> | null = null
afterEach(() => {
  view?.unmount()
  view = null
})

const meal = {
  id: 'meal-1',
  date: '2026-11-27',
  title: 'Stamppot',
  recipeId: 'recipe-1',
}
const open = {
  id: 'task-1',
  listId: 'list-1',
  title: 'Green bin out',
  dueDate: '2026-11-27',
  done: false,
}
const done = { ...open, id: 'task-2', title: 'Buy gift', done: true }

function render(day: Parameters<typeof CalendarOverlayCard>[0]['day']) {
  const handlers = { onMeal: vi.fn(), onTask: vi.fn(), onToggleTask: vi.fn() }
  view = mount(
    createElement(CalendarOverlayCard, {
      date: '2026-11-27',
      day,
      ...handlers,
    }),
  )
  const find = (id: string) =>
    view?.container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  return { handlers, find }
}

test('shows the dinner and each task as its own row', () => {
  const { find } = render({ meal, tasks: [open, done] })
  expect(find('calendar-overlay-meal-2026-11-27')?.textContent).toContain(
    'Dinner · Stamppot',
  )
  expect(find('calendar-overlay-task-task-1')?.textContent).toContain(
    'Green bin out',
  )
  expect(find('calendar-overlay-toggle-task-1')?.getAttribute('aria-label')).toBe(
    en.calendar.overlay.markDone.replace('{title}', 'Green bin out'),
  )
  expect(
    find('calendar-overlay-toggle-task-2')?.getAttribute('aria-checked'),
  ).toBe('true')
})

test('a tap opens the record and the ring ticks the task off', () => {
  const { find, handlers } = render({ meal, tasks: [open] })
  act(() => find('calendar-overlay-meal-2026-11-27')?.click())
  expect(handlers.onMeal).toHaveBeenCalledWith(meal)
  act(() => find('calendar-overlay-task-task-1')?.click())
  expect(handlers.onTask).toHaveBeenCalledWith(open)
  act(() => find('calendar-overlay-toggle-task-1')?.click())
  expect(handlers.onToggleTask).toHaveBeenCalledWith(open)
})

test('draws nothing for a day with neither', () => {
  const { find } = render({ meal: null, tasks: [] })
  expect(find('calendar-overlay-2026-11-27')).toBeNull()
})
