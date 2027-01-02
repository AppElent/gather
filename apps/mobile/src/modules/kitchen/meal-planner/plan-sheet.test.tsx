// @vitest-environment jsdom
/**
 * Plan my week with dinner off on two weekdays (APP-2174): a day that holds a
 * dinner stays planned, an off day without one starts skipped, and turned on
 * it is asked for as an off day.
 */
import { resolveMealPreferences } from '@gather/core/meal-preferences'
import { act, createElement, type ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { mount } from '../../../testing/dom'
import { PlanSheet } from './plan-sheet'
import type { WeekData } from './week'

type Props = Record<string, unknown> & { children?: ReactNode; footer?: ReactNode; label?: ReactNode }

const state = vi.hoisted(() => ({
  propose: vi.fn((_: unknown): Promise<{ status: string; count?: number }> => Promise.resolve({ status: 'ai', count: 1 })),
}))

vi.mock('react-native', async () => {
  const h = (await import('react')).createElement
  const box = ({ children }: Props) => h('div', null, children)
  return {
    View: box,
    ScrollView: box,
    ActivityIndicator: () => null,
    TextInput: () => null,
    Text: ({ children }: Props) => h('span', null, children),
    Pressable: ({ children, onPress, testID, accessibilityState, disabled }: Props) =>
      h(
        'button',
        {
          'data-testid': testID,
          'aria-selected': (accessibilityState as { selected?: boolean } | undefined)?.selected,
          disabled,
          onClick: onPress,
        },
        typeof children === 'function' ? null : children,
      ),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('convex/react', () => ({
  useAction: () => state.propose,
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
}))
vi.mock('../../../convex/api', () => ({
  api: { mealPlanDrafts: { propose: 'propose' }, aiUsage: { today: 'today' }, groceryStaples: { list: 'list' } },
}))
vi.mock('../../../convex/queries', () => ({
  useQuery: (name: string) => (name === 'today' ? { used: 0, left: 5, limit: 5 } : { staples: [] }),
}))
vi.mock('../../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { slug: 'home', timeZone: 'Europe/Amsterdam' } }),
}))
vi.mock('../../../feedback/haptics', () => ({
  haptics: { selectionChanged: () => {}, itemSaved: () => {}, actionFailed: () => {} },
}))
vi.mock('../../../theme/icons', () => ({ UI_ICONS: new Proxy({}, { get: () => () => null }) }))
vi.mock('../../../theme/tokens', () => {
  const any: unknown = new Proxy({}, { get: () => ({}) })
  return { RADIUS: any, SIZE: any, SPACE: any, TYPE: any, useTokens: () => ({ tintOf: () => ({}) }) }
})
vi.mock('../../../components/NativeSheet', async () => {
  const h = (await import('react')).createElement
  return { NativeSheet: ({ children, footer }: Props) => h('div', null, children, footer) }
})
vi.mock('../../../ui/inset-list', async () => {
  const h = (await import('react')).createElement
  const box = ({ children }: Props) => h('div', null, children)
  return { InsetList: box, InsetRow: box }
})
vi.mock('../../../ui/sheet-drafts', () => ({
  useSheetDraft: () => ({ track: () => {}, failed: () => {}, gone: () => false }),
}))
vi.mock('./parts', async () => {
  const h = (await import('react')).createElement
  return {
    Chip: ({ label, onPress, testID }: Props) => h('button', { 'data-testid': testID, onClick: onPress }, label),
  }
})
vi.mock('../../../i18n', async () => {
  const i18n = await import('@gather/core/i18n')
  const { en } = await import('@gather/core/messages')
  return { useI18n: () => ({ t: en, locale: 'en' }), fmt: i18n.fmt, plural: i18n.plural }
})

const members = [{ userId: 'daan', name: 'Daan' }] as WeekData['members']
const base = resolveMealPreferences(null, members)
// Dinner off on Wednesday (2) and Sunday (6); Sunday still holds a dinner.
const preferences = {
  ...base,
  slots: { ...base.slots, dinner: { enabled: true, days: [0, 1, 3, 4, 5] } },
}
const dinner = (date: string) => ({ _id: date, date, slot: 'dinner', title: 'Snert', imageUrl: null })
const data = {
  meals: [dinner('2026-11-23'), dinner('2026-11-29')],
  members,
  events: [],
  preferences,
} as unknown as WeekData

afterEach(() => {
  vi.useRealTimers()
  state.propose.mockClear()
  document.body.innerHTML = ''
})

test('dinner-off days: planned only with a dinner, skipped without, and can be turned on', async () => {
  vi.useFakeTimers({ now: new Date('2026-11-23T10:00:00Z'), toFake: ['Date'] })
  const { container } = mount(
    createElement(PlanSheet, {
      weekStart: '2026-11-23',
      data,
      onClose: () => {},
      onPlanned: () => {},
      onChooseYourself: () => {},
      onPreferences: () => {},
    }),
  )
  const day = (date: string) => container.querySelector(`[data-testid="plan-day-${date}"]`) as HTMLButtonElement
  // Sunday is off but holds a dinner: planned. Wednesday is off and empty: skipped.
  expect(day('2026-11-29').textContent).toContain('planned')
  expect(day('2026-11-29').disabled).toBe(true)
  expect(day('2026-11-25').textContent).toContain('skip')
  expect(day('2026-11-25').getAttribute('aria-selected')).toBe('false')
  expect(day('2026-11-25').disabled).toBe(false)
  expect(day('2026-11-26').getAttribute('aria-selected')).toBe('true')

  act(() => day('2026-11-25').click())
  expect(day('2026-11-25').getAttribute('aria-selected')).toBe('true')
  await act(async () => (container.querySelector('[data-testid="plan-submit"]') as HTMLButtonElement).click())
  expect(state.propose).toHaveBeenCalledWith(
    expect.objectContaining({
      dates: ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28'],
      offDates: ['2026-11-25'],
      slots: ['dinner'],
    }),
  )
})

test('at the limit, choosing yourself opens the off day the person picked', async () => {
  vi.useFakeTimers({ now: new Date('2026-11-23T10:00:00Z'), toFake: ['Date'] })
  state.propose.mockResolvedValueOnce({ status: 'limit' })
  const chooseYourself = vi.fn()
  const { container } = mount(
    createElement(PlanSheet, {
      weekStart: '2026-11-23',
      data,
      onClose: () => {},
      onPlanned: () => {},
      onChooseYourself: chooseYourself,
      onPreferences: () => {},
    }),
  )
  const day = (date: string) => container.querySelector(`[data-testid="plan-day-${date}"]`) as HTMLButtonElement
  // Only Wednesday, off for dinner, is asked for.
  for (const date of ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']) act(() => day(date).click())
  await act(async () => (container.querySelector('[data-testid="plan-submit"]') as HTMLButtonElement).click())
  expect(state.propose).toHaveBeenCalledWith(expect.objectContaining({ dates: ['2026-11-25'], offDates: ['2026-11-25'] }))
  act(() => (container.querySelector('[data-testid="plan-limit-choose-yourself"]') as HTMLButtonElement).click())
  expect(chooseYourself).toHaveBeenCalledWith('2026-11-25', 'dinner')
})

test('Plan these with no meal chosen shows nothing to plan, and choosing one brings the days back (APP-2236)', async () => {
  vi.useFakeTimers({ now: new Date('2026-11-23T10:00:00Z'), toFake: ['Date'] })
  const { container } = mount(
    createElement(PlanSheet, {
      weekStart: '2026-11-23',
      data,
      only: ['2026-11-26', '2026-11-27'],
      onClose: () => {},
      onPlanned: () => {},
      onChooseYourself: () => {},
      onPreferences: () => {},
    }),
  )
  const day = (date: string) => container.querySelector(`[data-testid="plan-day-${date}"]`) as HTMLButtonElement
  const submit = () => container.querySelector('[data-testid="plan-submit"]') as HTMLButtonElement
  const dinnerChip = () => container.querySelector('[data-testid="plan-slot-dinner"]') as HTMLButtonElement
  expect(submit().textContent).toContain('Make a plan for 2 days')

  act(() => dinnerChip().click())
  expect(submit().textContent).toContain('Choose a meal to plan')
  expect(submit().disabled).toBe(true)
  for (const date of ['2026-11-23', '2026-11-26', '2026-11-27', '2026-11-29']) {
    expect(day(date).textContent).toContain('skip')
    expect(day(date).getAttribute('aria-selected')).toBe('false')
    expect(day(date).disabled).toBe(true)
  }
  await act(async () => submit().click())
  expect(state.propose).not.toHaveBeenCalled()

  act(() => dinnerChip().click())
  expect(day('2026-11-26').getAttribute('aria-selected')).toBe('true')
  expect(day('2026-11-27').getAttribute('aria-selected')).toBe('true')
  expect(day('2026-11-28').getAttribute('aria-selected')).toBe('false')
  expect(submit().textContent).toContain('Make a plan for 2 days')
})
