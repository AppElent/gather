// @vitest-environment jsdom
/**
 * The swap sheet hands the screen what the server says its writes replaced,
 * so the groceries offered are the old dish's even when another member swapped
 * it meanwhile: on close after a Choose still on its way, on Choose yourself,
 * and after Save and plan (APP-2023).
 */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount, settle } from '../../../testing/dom'
import { SwapSheet } from './swap-sheet'

type Props = Record<string, unknown> & { children?: ReactNode; label?: ReactNode }

const state = vi.hoisted(() => ({
  close: () => {},
  swap: vi.fn((_: unknown): Promise<unknown> => Promise.resolve({ status: 'ok', left: 4, alternatives: [] })),
  idea: vi.fn((_: unknown): Promise<unknown> => Promise.resolve({ status: 'none', left: 1 })),
  choose: vi.fn((_: unknown): Promise<unknown> => Promise.resolve({ id: 'm1', previous: null })),
  unchoose: vi.fn((_: unknown): Promise<unknown> => Promise.resolve(true)),
  saveIdea: vi.fn((_: unknown): Promise<unknown> => Promise.resolve({ recipeId: 'r9' })),
}))

vi.mock('react-native', async () => {
  const h = (await import('react')).createElement
  const box = ({ children, testID }: Props) => h('div', { 'data-testid': testID }, children)
  return {
    View: box,
    Text: ({ children }: Props) => h('span', null, children),
    ScrollView: box,
    ActivityIndicator: () => null,
    TextInput: () => null,
    Pressable: ({ children, onPress, testID }: Props) =>
      h('button', { 'data-testid': testID, onClick: onPress }, typeof children === 'function' ? null : children),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('convex/react', () => ({
  useConvexConnectionState: () => ({ isWebSocketConnected: true }),
  useAction: (name: 'swap' | 'idea') => state[name],
  useMutation: (name: 'choose' | 'unchoose' | 'saveIdea') => state[name],
}))
vi.mock('../../../convex/api', () => ({
  api: {
    aiUsage: { today: 'today' },
    groceryStaples: { list: 'staples' },
    mealIdeas: { swap: 'swap', idea: 'idea', choose: 'choose', unchoose: 'unchoose', saveIdea: 'saveIdea' },
  },
}))
vi.mock('../../../convex/queries', () => ({ useQuery: () => undefined }))
vi.mock('../../../components/NativeSheet', async () => {
  const h = (await import('react')).createElement
  return {
    NativeSheet: ({ children, onClose }: Props) => {
      state.close = onClose as () => void
      return h('div', null, children)
    },
  }
})
vi.mock('../../../ui/sheet-drafts', () => ({
  useSheetDraft: () => ({ kept: undefined, track: () => {}, failed: () => {}, gone: () => false }),
}))
vi.mock('../../../feedback/haptics', () => ({
  haptics: { selectionChanged: () => {}, itemSaved: () => {}, actionFailed: () => {} },
}))
vi.mock('../../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { _id: 'g1', slug: 'home', name: 'Home' } }),
}))
vi.mock('../../../i18n', async () => {
  const i18n = await import('@gather/core/i18n')
  const { en } = await import('@gather/core/messages')
  return { useI18n: () => ({ t: en, locale: 'en' }), fmt: i18n.fmt, plural: i18n.plural }
})
vi.mock('../../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../../theme/tokens', () => {
  const any: unknown = new Proxy({}, { get: () => ({}) })
  return {
    RADIUS: any,
    SIZE: any,
    SPACE: any,
    TYPE: any,
    useTokens: () => ({ tintOf: () => ({}) }),
  }
})
vi.mock('./parts', () => ({ Chip: () => null, MealThumb: () => null }))
vi.mock('./plan-sheet', async () => {
  const h = (await import('react')).createElement
  return {
    LimitCard: ({ testID, onChooseYourself }: Props) =>
      h('button', { 'data-testid': testID, onClick: onChooseYourself }, 'Choose yourself'),
    PrimaryButton: ({ label, testID, onPress }: Props) =>
      h('button', { 'data-testid': testID, onClick: onPress }, label),
  }
})

const data = {
  meals: [{ _id: 'm1', date: '2026-11-25', slot: 'dinner', title: 'Pasta', recipeId: 'r1' }],
  members: [],
  events: [],
  preferences: { memberDefaults: [] },
} as never

/** What another member's swap left in the slot before ours landed. */
const raced = { title: 'Curry', recipeId: 'r5' }

function open(props: Record<string, unknown> = {}) {
  const calls = {
    onClose: vi.fn(),
    onChooseYourself: vi.fn(),
    onReplaced: vi.fn(),
    onSaved: vi.fn(),
  }
  const view = mount(
    createElement(SwapSheet, {
      date: '2026-11-25',
      slot: 'dinner',
      replacing: 'm1' as never,
      current: { title: 'Pasta' },
      data,
      ...calls,
      ...props,
    }),
  )
  const press = (testID: string) =>
    act(() => {
      ;(view.container.querySelector(`[data-testid="${testID}"]`) as HTMLElement).click()
    })
  return { ...view, ...calls, press }
}

afterEach(() => {
  for (const fn of [state.swap, state.idea, state.choose, state.unchoose, state.saveIdea]) fn.mockClear()
  document.body.innerHTML = ''
})

describe('SwapSheet (APP-2023)', () => {
  test('closed while Choose is on its way, it offers the dish the server says Choose replaced, with an Undo', async () => {
    state.swap.mockResolvedValueOnce({
      status: 'ok',
      left: 4,
      alternatives: [{ recipeId: 'r2', title: 'Risotto', source: 'ai' }],
    })
    let land: (value: unknown) => void = () => {}
    state.choose.mockReturnValueOnce(new Promise((resolve) => (land = resolve)))
    const sheet = open()
    await settle()
    sheet.press('swap-choose-r2')
    act(() => state.close())
    expect(sheet.onClose).toHaveBeenCalled()
    expect(sheet.onReplaced).not.toHaveBeenCalled()

    await act(async () => land({ id: 'm1', previous: raced }))
    await settle()
    expect(sheet.onReplaced).toHaveBeenCalledTimes(1)
    const [dish, was, meal, undo] = sheet.onReplaced.mock.calls[0] as [string, unknown, string, () => void]
    expect(dish).toBe('recipe:r2')
    expect(was).toEqual({ dish: 'recipe:r5', title: 'Curry' })
    expect(meal).toBe('m1')

    undo()
    expect(state.unchoose).toHaveBeenCalledWith({
      groupSlug: 'home',
      id: 'm1',
      chosen: { recipeId: 'r2', mealEntryId: undefined },
      previous: raced,
    })
  })

  test('a member’s swap between two Kies: the second offers and undoes to what it really replaced', async () => {
    state.swap.mockResolvedValueOnce({
      status: 'ok',
      left: 4,
      alternatives: [
        { recipeId: 'r2', title: 'Risotto', source: 'ai' },
        { recipeId: 'r3', title: 'Tacos', source: 'ai' },
      ],
    })
    state.choose
      .mockResolvedValueOnce({ id: 'm1', previous: { title: 'Pasta', recipeId: 'r1' } })
      .mockResolvedValueOnce({ id: 'm1', previous: raced })
    const sheet = open()
    await settle()
    sheet.press('swap-choose-r2')
    await settle()
    sheet.press('swap-choose-r3')
    await settle()
    act(() => state.close())
    await settle()

    const [dish, was, meal, undo] = sheet.onReplaced.mock.calls[0] as [string, unknown, string, () => void]
    expect(dish).toBe('recipe:r3')
    expect(was).toEqual({ dish: 'recipe:r5', title: 'Curry' })
    expect(meal).toBe('m1')
    undo()
    expect(state.unchoose).toHaveBeenCalledWith(expect.objectContaining({ previous: raced }))
  })

  test('Choose yourself hands Pick the dish Choose left and what it replaced', async () => {
    state.swap.mockResolvedValueOnce({
      status: 'ok',
      left: 1,
      alternatives: [{ recipeId: 'r2', title: 'Risotto', source: 'ai' }],
    })
    state.choose.mockResolvedValueOnce({ id: 'm1', previous: raced })
    state.idea.mockResolvedValueOnce({ status: 'limit' })
    const sheet = open()
    await settle()
    sheet.press('swap-choose-r2')
    await settle()
    sheet.press('swap-new-idea')
    await settle()
    sheet.press('swap-limit')
    await settle()

    expect(sheet.onChooseYourself).toHaveBeenCalledWith(
      'recipe:r2',
      { dish: 'recipe:r5', title: 'Curry' },
      'm1',
      expect.any(Function),
    )
    expect(sheet.onReplaced).not.toHaveBeenCalled()
    // Left without a pick, the toast's Undo still undoes the swap, groceries and all.
    const undo = sheet.onChooseYourself.mock.calls[0]?.[3] as (groceries: unknown) => void
    undo([])
    expect(state.unchoose).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'm1', previous: raced, groceries: [] }),
    )
  })

  test('over a proposal, a second Kies that raced a member offers what it replaced, for the new dinner', async () => {
    state.swap.mockResolvedValueOnce({
      status: 'ok',
      left: 4,
      alternatives: [
        { recipeId: 'r2', title: 'Risotto', source: 'ai' },
        { recipeId: 'r3', title: 'Tacos', source: 'ai' },
      ],
    })
    state.choose
      .mockResolvedValueOnce({ id: 'm9', previous: null })
      .mockResolvedValueOnce({ id: 'm9', previous: raced })
    const sheet = open({ replacing: undefined, current: { title: 'Stew' } })
    await settle()
    sheet.press('swap-choose-r2')
    await settle()
    sheet.press('swap-choose-r3')
    await settle()
    act(() => state.close())
    await settle()

    expect(state.choose).toHaveBeenLastCalledWith(expect.objectContaining({ replaceId: 'm9' }))
    expect(sheet.onReplaced).toHaveBeenCalledWith(
      'recipe:r3',
      { dish: 'recipe:r5', title: 'Curry' },
      'm9',
      expect.any(Function),
    )
  })

  test('Save and plan offers the dish the server says it replaced, without an Undo', async () => {
    state.idea.mockResolvedValueOnce({
      status: 'ai',
      left: 3,
      idea: {
        title: 'Shakshuka',
        servings: 2,
        prepMinutes: 25,
        ingredients: [{ name: 'Eggs', quantity: 4 }],
        steps: ['Cook'],
      },
    })
    state.saveIdea.mockResolvedValueOnce({ recipeId: 'r9', mealId: 'm1', previous: raced })
    const sheet = open()
    await settle()
    sheet.press('swap-new-idea')
    await settle()
    sheet.press('idea-save-plan')
    await settle()

    expect(state.saveIdea).toHaveBeenCalledWith(
      expect.objectContaining({ plan: { date: '2026-11-25', slot: 'dinner', replaceId: 'm1' } }),
    )
    expect(sheet.onClose).toHaveBeenCalled()
    expect(sheet.onSaved).toHaveBeenCalled()
    expect(sheet.onReplaced).toHaveBeenCalledWith('recipe:r9', { dish: 'recipe:r5', title: 'Curry' }, 'm1', undefined)
  })
})
