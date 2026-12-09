// @vitest-environment jsdom
/**
 * Home's one-time offer of Avondoverzicht and Eten vanavond (APP-1261): when
 * it shows, what Turn on and No thanks save, and what it says when iOS
 * blocks notifications or the save fails.
 */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { DailyPushOfferCard } from './daily-push-offer-card'

interface Entry {
  groupId: string
  offered: boolean
  eveningBriefing: null
  dinnerNudge: null
}

const state = vi.hoisted(() => ({
  settings: undefined as
    | { mutedGroupIds: string[]; dailyPushes: Entry[] }
    | undefined,
  answer: vi.fn(async (_args: unknown) => null),
  ask: vi.fn(async (_reason: string) => true),
  openSettings: vi.fn(),
}))

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react')
  const pass =
    (tag: string) =>
    ({ children, testID }: { children?: ReactNode; testID?: string }) =>
      h(tag, { 'data-testid': testID }, children)
  return {
    StyleSheet: { create: (s: unknown) => s },
    Linking: { openSettings: state.openSettings },
    Pressable: ({
      children,
      testID,
      onPress,
      disabled,
      accessibilityLabel,
    }: {
      children?: ReactNode | ((s: { pressed: boolean }) => ReactNode)
      testID?: string
      onPress?: () => void
      disabled?: boolean
      accessibilityLabel?: string
    }) =>
      h(
        'button',
        {
          'data-testid': testID,
          'aria-label': accessibilityLabel,
          disabled,
          onClick: onPress,
        },
        typeof children === 'function' ? children({ pressed: false }) : children,
      ),
    Text: pass('span'),
    View: pass('div'),
    useWindowDimensions: () => ({ fontScale: 1 }),
  }
})
vi.mock('convex/react', () => ({
  useMutation: () =>
    Object.assign((args: unknown) => state.answer(args), {
      withOptimisticUpdate: () => (args: unknown) => state.answer(args),
    }),
}))
vi.mock('../../convex/api', () => ({
  api: { notifications: { settings: 'settings', answerDailyPushOffer: 'answer' } },
}))
vi.mock('../../convex/queries', () => ({ useQuery: () => state.settings }))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { _id: 'g1', slug: 'home', name: 'Thuis' } }),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  return {
    useI18n: () => ({ t: en, locale: 'en' }),
    fmt: (text: string, values: Record<string, string | number>) =>
      text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key])),
  }
})
vi.mock('./use-push-permission', () => ({
  usePushPermission: () => ({ ask: state.ask }),
}))
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => {
  const any: unknown = new Proxy({}, { get: () => ({}) })
  return { SPACE: any, TYPE: any, useTokens: () => ({}) }
})
vi.mock('../../ui/button', async () => {
  const { createElement: h } = await import('react')
  return {
    Button: ({
      label,
      testID,
      onPress,
      disabled,
      busy,
    }: {
      label: string
      testID?: string
      onPress: () => void
      disabled?: boolean
      busy?: boolean
    }) =>
      h(
        'button',
        { 'data-testid': testID, disabled: disabled || busy, onClick: onPress },
        label,
      ),
  }
})
vi.mock('../../ui/card', async () => {
  const { createElement: h } = await import('react')
  return { Card: ({ children }: { children: ReactNode }) => h('div', {}, children) }
})
vi.mock('../../ui/header-icon-button', async () => {
  const { createElement: h } = await import('react')
  return {
    HeaderIconButton: ({
      testID,
      label,
      onPress,
      disabled,
    }: {
      testID?: string
      label: string
      onPress: () => void
      disabled?: boolean
    }) =>
      h('button', {
        'data-testid': testID,
        'aria-label': label,
        disabled,
        onClick: onPress,
      }),
  }
})
vi.mock('../../ui/module-tile', () => ({
  ModuleTile: () => null,
  moduleTile: () => null,
}))
vi.mock('../../ui/text-scale', () => ({ isAccessibilityTextSize: () => false }))

const entry = (offered = false): Entry => ({
  groupId: 'g1',
  offered,
  eveningBriefing: null,
  dinnerNudge: null,
})

beforeEach(() => {
  state.settings = { mutedGroupIds: [], dailyPushes: [entry()] }
  state.answer.mockReset().mockResolvedValue(null)
  state.ask.mockReset().mockResolvedValue(true)
  state.openSettings.mockReset()
})
afterEach(() => {
  document.body.innerHTML = ''
})

const byTestId = (id: string) =>
  document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)

async function press(id: string) {
  const element = byTestId(id)
  if (!element) throw new Error(`no ${id}`)
  act(() => element.click())
  await settle()
}

test('shows until answered, and never in a muted Group', () => {
  mount(createElement(DailyPushOfferCard))
  expect(byTestId('daily-push-offer')).not.toBeNull()
  expect(document.body.textContent).toContain('Two short notifications from Thuis.')
  expect(
    byTestId('daily-push-offer-eveningBriefing')?.getAttribute('aria-label'),
  ).toBe('Evening briefing at 20:00, selected')

  document.body.innerHTML = ''
  state.settings = { mutedGroupIds: [], dailyPushes: [entry(true)] }
  mount(createElement(DailyPushOfferCard))
  expect(byTestId('daily-push-offer')).toBeNull()

  document.body.innerHTML = ''
  state.settings = { mutedGroupIds: ['g1'], dailyPushes: [entry()] }
  mount(createElement(DailyPushOfferCard))
  expect(byTestId('daily-push-offer')).toBeNull()
})

test('Turn on saves both, then asks iOS, and goes', async () => {
  mount(createElement(DailyPushOfferCard))
  await press('daily-push-offer-turn-on')
  expect(state.answer).toHaveBeenCalledWith({
    groupSlug: 'home',
    evening: true,
    dinner: true,
  })
  expect(state.ask).toHaveBeenCalledWith('settings')
  expect(byTestId('daily-push-offer')).toBeNull()
})

test('an option untapped stays off; iOS saying no turns the card into the way to iOS Settings', async () => {
  state.ask.mockResolvedValue(false)
  mount(createElement(DailyPushOfferCard))
  await press('daily-push-offer-dinnerNudge')
  expect(
    byTestId('daily-push-offer-dinnerNudge')?.getAttribute('aria-label'),
  ).toBe('Dinner tonight at 16:00, not selected')
  await press('daily-push-offer-turn-on')
  expect(state.answer).toHaveBeenCalledWith({
    groupSlug: 'home',
    evening: true,
    dinner: false,
  })
  expect(byTestId('daily-push-offer-blocked')).not.toBeNull()
  expect(document.body.textContent).toContain(
    "so the evening briefing won't arrive",
  )
  const open = [...document.querySelectorAll('button')].find(
    (b) => b.textContent === 'Open iOS Settings',
  )
  act(() => open?.click())
  expect(state.openSettings).toHaveBeenCalled()
  await press('daily-push-offer-close')
  expect(byTestId('daily-push-offer-blocked')).toBeNull()
})

test('No thanks, or Turn on with nothing ticked, answers without turning anything on', async () => {
  mount(createElement(DailyPushOfferCard))
  await press('daily-push-offer-no-thanks')
  expect(state.answer).toHaveBeenCalledWith({
    groupSlug: 'home',
    evening: false,
    dinner: false,
  })
  expect(state.ask).not.toHaveBeenCalled()
  expect(byTestId('daily-push-offer')).toBeNull()

  document.body.innerHTML = ''
  state.answer.mockClear()
  mount(createElement(DailyPushOfferCard))
  await press('daily-push-offer-eveningBriefing')
  await press('daily-push-offer-dinnerNudge')
  await press('daily-push-offer-turn-on')
  expect(state.answer).toHaveBeenCalledWith({
    groupSlug: 'home',
    evening: false,
    dinner: false,
  })
  expect(state.ask).not.toHaveBeenCalled()
})

test('a failed save keeps the card and says so', async () => {
  state.answer.mockRejectedValue(new Error('offline'))
  mount(createElement(DailyPushOfferCard))
  await press('daily-push-offer-turn-on')
  expect(byTestId('daily-push-offer')).not.toBeNull()
  expect(document.body.textContent).toContain("Couldn't be saved. Try again.")
  expect(state.ask).not.toHaveBeenCalled()
})
