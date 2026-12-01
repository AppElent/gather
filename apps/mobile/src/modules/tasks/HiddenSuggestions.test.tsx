// @vitest-environment jsdom
/**
 * The names hidden from a grocery list's suggestions (APP-568): the Hidden
 * suggestions sheet shows each one again, or all of them, and the strip's
 * aside says when a due name is on another store's list instead. React
 * Native, the store and the theme are replaced; the components are real.
 */
import type { GroceryHabit } from '@gather/core/groceries'
import { act, type ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { SuggestionStrip } from './GrocerySuggestions'
import { HiddenSuggestionsSheet } from './HiddenSuggestionsSheet'
import type { TaskList } from './types'

const state = vi.hoisted(() => ({
  habits: {
    habits: [] as GroceryHabit[],
    suggestions: [] as GroceryHabit[],
    elsewhere: [] as { key: string; title: string; listName: string }[],
    hidden: [] as { key: string; title: string }[],
  },
  unhideSuggestion: vi.fn(),
  unhideAllSuggestions: vi.fn(),
  addGrocery: vi.fn(),
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID, accessibilityLabel, onPress }: Props) =>
      h(
        tag,
        {
          'data-testid': testID as string | undefined,
          'aria-label': accessibilityLabel as string | undefined,
          onClick: onPress as (() => void) | undefined,
        },
        children,
      )
  return {
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    ScrollView: dom('div'),
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('../../components/NativeSheet', () => ({
  NativeSheet: ({ title, children }: { title: string; children: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}))
vi.mock('../../components/NativeContextMenu', () => ({
  NativeContextMenu: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: new Proxy({}, { get: () => () => {} }),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  const { fmt } = await import('@gather/core/i18n')
  return {
    useI18n: () => ({ t: en, locale: 'en' }),
    fmt,
    plural: () => '',
  }
})
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: {},
  SIZE: {},
  SPACE: [0, 4, 8, 12, 16],
  TABULAR: {},
  TYPE: { bodyStrong: { fontWeight: '600' } },
  useTokens: () => ({ tintOf: () => ({}) }),
}))
vi.mock('../../ui/inset-list', () => ({
  InsetList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  useInsetSeparator: () => ({}),
}))
vi.mock('./GroceryFields', () => ({ useGroceryAmountText: () => () => null }))
vi.mock('./store', () => ({
  useGroceryHabits: () => state.habits,
  useTaskActions: () => ({
    unhideSuggestionKey: state.unhideSuggestion,
    unhideAllSuggestions: state.unhideAllSuggestions,
    addGrocery: state.addGrocery,
  }),
}))

const list = {
  id: 'ah',
  name: 'Albert Heijn',
  writable: true,
  suggestionsOff: false,
  hiddenSuggestionCount: 2,
} as TaskList

const eieren: GroceryHabit = {
  key: 'eieren',
  title: 'eieren',
  count: 4,
  intervalDays: 7,
  lastAt: Date.now() - 8 * 86_400_000,
}

beforeEach(() => {
  state.habits = {
    habits: [],
    suggestions: [],
    elsewhere: [],
    hidden: [
      { key: 'bier', title: 'bier' },
      { key: 'chips', title: 'Chips' },
    ],
  }
  state.unhideSuggestion = vi.fn(() => Promise.resolve(null))
  state.unhideAllSuggestions = vi.fn(() => Promise.resolve(null))
  state.addGrocery = vi.fn(() => Promise.resolve('task'))
})

const button = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent === label,
  ) as HTMLElement

test('the sheet lists the hidden names of this list, capitalised', async () => {
  const view = mount(
    <HiddenSuggestionsSheet list={list} onClose={vi.fn()} onAllShown={vi.fn()} />,
  )
  await settle()
  const text = view.container.textContent ?? ''
  expect(text).toContain(
    'Gather no longer suggests these names on the Albert Heijn list.',
  )
  expect(text).toContain('Bier')
  expect(text).toContain('Chips')
  expect(text).toContain('For this list only.')
})

test('Show again puts that name back and takes its row away', async () => {
  const onClose = vi.fn()
  const view = mount(
    <HiddenSuggestionsSheet list={list} onClose={onClose} onAllShown={vi.fn()} />,
  )
  await settle()
  await act(async () => button(view.container, 'Show Bier again').click())
  expect(state.unhideSuggestion).toHaveBeenCalledWith('ah', 'bier')
  expect(view.container.textContent).not.toContain('Bier')
  // One name is left, so the sheet stays.
  expect(onClose).not.toHaveBeenCalled()
})

test('showing the last name again closes the sheet', async () => {
  state.habits.hidden = [{ key: 'bier', title: 'bier' }]
  const onClose = vi.fn()
  const view = mount(
    <HiddenSuggestionsSheet list={list} onClose={onClose} onAllShown={vi.fn()} />,
  )
  await settle()
  await act(async () => button(view.container, 'Show Bier again').click())
  await settle()
  expect(onClose).toHaveBeenCalled()
})

test('a refused Show again brings the row back', async () => {
  state.unhideSuggestion = vi.fn(() => Promise.reject(new Error('offline')))
  const view = mount(
    <HiddenSuggestionsSheet list={list} onClose={vi.fn()} onAllShown={vi.fn()} />,
  )
  await settle()
  await act(async () => button(view.container, 'Show Bier again').click())
  await settle()
  expect(view.container.textContent).toContain('Bier')
})

test('a name another member hides again shows once the server has it', async () => {
  // A new element each time, as a live query re-renders the sheet.
  const sheet = () => (
    <HiddenSuggestionsSheet list={list} onClose={vi.fn()} onAllShown={vi.fn()} />
  )
  const view = mount(sheet())
  await settle()
  await act(async () => button(view.container, 'Show Bier again').click())
  // The server confirms: Bier is no longer hidden.
  state.habits = { ...state.habits, hidden: [{ key: 'chips', title: 'Chips' }] }
  view.rerender(sheet())
  await settle()
  // Someone hides Bier again while the sheet is open.
  state.habits = {
    ...state.habits,
    hidden: [
      { key: 'bier', title: 'bier' },
      { key: 'chips', title: 'Chips' },
    ],
  }
  view.rerender(sheet())
  await settle()
  expect(view.container.textContent).toContain('Bier')
})

test('Show all again empties the list and says so', async () => {
  const onAllShown = vi.fn()
  const view = mount(
    <HiddenSuggestionsSheet
      list={list}
      onClose={vi.fn()}
      onAllShown={onAllShown}
    />,
  )
  await settle()
  await act(async () => button(view.container, 'Show all again').click())
  await settle()
  expect(state.unhideAllSuggestions).toHaveBeenCalledWith('ah')
  expect(onAllShown).toHaveBeenCalled()
})

test('the strip says a due name is on another store’s list', async () => {
  state.habits.suggestions = [eieren]
  state.habits.elsewhere = [
    { key: 'melk', title: 'melk', listName: 'Albert Heijn' },
  ]
  const view = mount(<SuggestionStrip list={list} onUndoable={vi.fn()} />)
  await settle()
  const text = view.container.textContent ?? ''
  expect(text).toContain('Melk is already on Albert Heijn')
  expect(text).not.toContain('Press and hold to hide')
})

test('without one, the aside keeps the press-and-hold hint', async () => {
  state.habits.suggestions = [eieren]
  const view = mount(<SuggestionStrip list={list} onUndoable={vi.fn()} />)
  await settle()
  expect(view.container.textContent).toContain('Press and hold to hide')
})

test('a tap adds the name as coming from Maybe needed (APP-569)', async () => {
  state.habits.suggestions = [{ ...eieren, quantity: 6 }]
  const view = mount(<SuggestionStrip list={list} onUndoable={vi.fn()} />)
  await settle()
  act(() => {
    ;(
      view.container.querySelector(
        '[data-testid="suggestion-eieren"]',
      ) as HTMLElement
    ).click()
  })
  await settle()
  expect(state.addGrocery).toHaveBeenCalledWith('ah', {
    title: 'eieren',
    quantity: 6,
    unit: undefined,
    addedVia: 'suggestion',
  })
})
