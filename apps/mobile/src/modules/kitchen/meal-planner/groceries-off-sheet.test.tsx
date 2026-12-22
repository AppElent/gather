// @vitest-environment jsdom
/**
 * After a dinner goes or is swapped, its groceries are offered all ticked;
 * only the ticked ones are taken off, and nothing to offer shows nothing
 * (APP-2021).
 */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount } from '../../../testing/dom'
import { GroceriesOffSheet } from './groceries-off-sheet'

type Props = Record<string, unknown> & {
  children?: ReactNode
  title?: ReactNode
  subtitle?: ReactNode
  footer?: ReactNode
  label?: ReactNode
}

const state = vi.hoisted(() => ({
  offer: undefined as unknown,
  takeOff: vi.fn((_: unknown) => Promise.resolve({ removed: 1, reduced: 0, skipped: 0 })),
}))

vi.mock('react-native', async () => {
  const h = (await import('react')).createElement
  const box = ({ children }: Props) => h('div', null, children)
  return {
    View: box,
    Text: ({ children }: Props) => h('span', null, children),
    ScrollView: box,
    Pressable: ({ children, onPress, testID, accessibilityState }: Props) =>
      h(
        'button',
        {
          'data-testid': testID,
          'aria-checked': (accessibilityState as { checked?: boolean } | undefined)?.checked,
          onClick: onPress,
        },
        typeof children === 'function' ? null : children,
      ),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('convex/react', () => ({ useMutation: () => state.takeOff }))
vi.mock('../../../convex/api', () => ({
  api: { mealGroceries: { offer: 'offer', takeOff: 'takeOff' } },
}))
vi.mock('../../../convex/queries', () => ({ useQuery: () => state.offer }))
vi.mock('../../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { slug: 'home' } }),
}))
vi.mock('../../../feedback/haptics', () => ({
  haptics: { selectionChanged: () => {}, itemSaved: () => {}, actionFailed: () => {} },
}))
vi.mock('../../../theme/icons', () => ({ UI_ICONS: { Check: () => null } }))
vi.mock('../../../theme/tokens', () => ({
  RADIUS: {},
  SPACE: {},
  TABULAR: {},
  TYPE: {},
  useTokens: () => ({ tintOf: () => ({}) }),
}))
vi.mock('../../../components/NativeSheet', async () => {
  const h = (await import('react')).createElement
  return {
    NativeSheet: ({ children, title, subtitle, footer }: Props) =>
      h('div', null, h('h1', null, title), h('p', null, subtitle), children, footer),
  }
})
vi.mock('../../../ui/button', async () => {
  const h = (await import('react')).createElement
  return {
    Button: ({ label, onPress, testID, disabled }: Props) =>
      h('button', { 'data-testid': testID, onClick: onPress, disabled }, label),
  }
})
vi.mock('../../../i18n', async () => {
  const i18n = await import('@gather/core/i18n')
  const { en } = await import('@gather/core/messages')
  return {
    useI18n: () => ({ t: en, locale: 'en' }),
    fmt: i18n.fmt,
    plural: i18n.plural,
  }
})

const meal = { id: 'meal_1', dish: 'recipe:r1', title: 'Pasta puttanesca' }

afterEach(() => {
  state.offer = undefined
  state.takeOff.mockClear()
  document.body.innerHTML = ''
})

describe('GroceriesOffSheet', () => {
  test('offers the dish’s groceries, all ticked, and takes off only what stays ticked', async () => {
    state.offer = [
      { taskId: 't1', listId: 'l1', title: 'Spaghetti', quantity: 300, unit: 'g', change: { kind: 'remove' } },
      {
        taskId: 't2',
        listId: 'l1',
        title: 'Kikkererwten',
        quantity: 4,
        unit: 'blik',
        change: { kind: 'less', to: { quantity: 2, unit: 'blik' } },
      },
    ]
    const onDone = vi.fn()
    const onClose = vi.fn()
    const { container } = mount(createElement(GroceriesOffSheet, { meal, onClose, onDone }))
    expect(container.querySelector('h1')?.textContent).toBe('Also remove 2 groceries?')
    expect(container.textContent).toContain('Comes off')
    expect(container.textContent).toMatch(/4 \S+ → 2 \S+/)
    const remove = container.querySelector('[data-testid="groceries-off-remove"]') as HTMLButtonElement
    expect(remove.textContent).toBe('Remove 2')

    act(() => {
      ;(container.querySelector('[data-testid="groceries-off-Spaghetti"]') as HTMLElement).click()
    })
    expect(remove.textContent).toBe('Remove 1')
    await act(async () => remove.click())
    expect(state.takeOff).toHaveBeenCalledWith({
      groupSlug: 'home',
      mealId: 'meal_1',
      dish: 'recipe:r1',
      items: [{ taskId: 't2', listId: 'l1', from: { quantity: 4, unit: 'blik' }, change: { kind: 'less', to: { quantity: 2, unit: 'blik' } } }],
    })
    expect(onDone).toHaveBeenCalledWith('Grocery list updated.')
    expect(onClose).toHaveBeenCalled()
  })

  test('with nothing of the dish on the list, it closes without showing', () => {
    state.offer = []
    const onClose = vi.fn()
    const { container } = mount(createElement(GroceriesOffSheet, { meal, onClose, onDone: () => {} }))
    expect(container.textContent).toBe('')
    expect(onClose).toHaveBeenCalled()
  })
})
