// @vitest-environment jsdom
/**
 * Recently deleted on the phone (APP-346, artboards D2 and D3): who deleted
 * each note and the days it has left, Restore or Delete for good from a row's
 * sheet, and Empty after a confirmation.
 */
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'
import { deletedLine, RecentlyDeleted } from './RecentlyDeletedScreen'

const DAY = 24 * 60 * 60 * 1000

const state = vi.hoisted(() => ({
  deleted: undefined as unknown,
  calls: [] as [string, string?][],
  sheet: undefined as
    | { options: { title: string; message: string; options: string[] }; pick: (i: number) => void }
    | undefined,
  confirm: undefined as
    | { title: string; message?: string; confirm: string; onConfirm: () => void }
    | undefined,
  headerRight: undefined as (() => ReactNode) | undefined,
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  return {
    View: ({ children }: Props) => h('div', null, children),
    Text: ({ children, style }: Props) =>
      h(
        'span',
        {
          'data-color': (style as { color?: string }[] | undefined)
            ?.flat?.()
            .map((each) => each?.color)
            .filter(Boolean)
            .join(''),
        },
        children,
      ),
    Pressable: ({ children, testID, onPress }: Props) =>
      h(
        'button',
        { 'data-testid': testID, onClick: onPress as () => void },
        typeof children === 'function' ? null : children,
      ),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
    FlatList: ({
      data,
      renderItem,
      keyExtractor,
      ListHeaderComponent,
      ListEmptyComponent,
    }: {
      data: unknown[]
      renderItem: (info: { item: unknown; index: number }) => ReactNode
      keyExtractor: (item: unknown) => string
      ListHeaderComponent?: ReactNode
      ListEmptyComponent?: ReactNode
    }) =>
      h(
        'div',
        null,
        ListHeaderComponent,
        data.length === 0
          ? ListEmptyComponent
          : data.map((item, index) =>
              h('div', { key: keyExtractor(item) }, renderItem({ item, index })),
            ),
      ),
  }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: { headerRight?: () => ReactNode } }) => {
      state.headerRight = options.headerRight
      return null
    },
  },
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { _id: 'g1', slug: 'home', name: 'Familie Jansen' } }),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  const { fmt, plural } = await import('@gather/core/i18n')
  return { fmt, plural, useI18n: () => ({ t: en, locale: 'en' }) }
})
vi.mock('../../feedback/haptics', () => ({
  haptics: new Proxy({}, { get: () => () => {} }),
}))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: (request: typeof state.confirm) => {
    state.confirm = request
  },
}))
vi.mock('../../observability/native-presentation', () => ({
  showActionSheet: (
    options: NonNullable<typeof state.sheet>['options'],
    pick: (i: number) => void,
  ) => {
    state.sheet = { options, pick }
  },
}))
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: { card: 12 },
  TYPE: {},
  useTokens: () => ({ muted: 'muted', danger: 'danger' }),
}))
vi.mock('../../components/LoadingSkeleton', () => ({
  LoadingSkeleton: () => <div data-testid="loading" />,
}))
vi.mock('../../ui/undo-toast', () => ({
  useUndoToast: () => ({ show: () => {}, toast: null }),
}))
vi.mock('./store', () => ({
  useDeletedNotes: () => state.deleted,
  useNoteActions: () => ({
    restoreNote: async (id: string) => {
      state.calls.push(['restore', id])
    },
    deleteForGood: async (id: string) => {
      state.calls.push(['deleteForGood', id])
    },
    emptyDeleted: async () => {
      state.calls.push(['empty'])
    },
  }),
}))

const deleted = (id: string, title: string, more: object = {}) => ({
  id,
  title,
  deletedAt: Date.now() - DAY,
  deletedByName: 'Anne',
  deletedByMe: false,
  ...more,
})

beforeEach(() => {
  state.calls = []
  state.sheet = undefined
  state.confirm = undefined
  state.headerRight = undefined
  state.deleted = {
    more: false,
    notes: [
      deleted('a', 'Old groceries', { deletedByMe: true, deletedAt: Date.now() }),
      deleted('b', 'Garden ideas', { deletedAt: Date.now() - 28 * DAY }),
    ],
  }
})

test('says who deleted each note and how long it has, in danger under 3 days', () => {
  const view = mount(<RecentlyDeleted />)
  const text = view.container.textContent ?? ''
  expect(text).toContain(
    'Notes stay here for 30 days, then they are gone for good. Everyone in Familie Jansen sees them.',
  )
  expect(text).toContain('Deleted by you · 30 days left')
  const soon = [...view.container.querySelectorAll('span')].find(
    (span) => span.textContent === 'Deleted by Anne · 2 days left',
  )
  expect(soon?.dataset.color).toBe('danger')
  view.unmount()
})

test("a row's sheet restores or deletes for good", () => {
  const view = mount(<RecentlyDeleted />)
  ;(view.container.querySelector('[data-testid="notes-deleted-b"]') as HTMLElement).click()
  expect(state.sheet?.options.title).toBe('Garden ideas')
  expect(state.sheet?.options.message).toMatch(/^Deleted by Anne on /)
  expect(state.sheet?.options.options).toEqual([
    'Restore',
    'Delete for good',
    'Cancel',
  ])
  state.sheet?.pick(0)
  state.sheet?.pick(2)
  expect(state.calls).toEqual([['restore', 'b']])
  // Delete for good asks first.
  state.sheet?.pick(1)
  expect(state.confirm?.title).toBe('Delete “Garden ideas” for good?')
  expect(state.calls).toEqual([['restore', 'b']])
  state.confirm?.onConfirm()
  expect(state.calls).toEqual([
    ['restore', 'b'],
    ['deleteForGood', 'b'],
  ])
  view.unmount()
})

test('Empty asks first, then empties', () => {
  const view = mount(<RecentlyDeleted />)
  const header = mount(<div>{state.headerRight?.()}</div>)
  ;(header.container.querySelector('[data-testid="notes-deleted-empty"]') as HTMLElement).click()
  expect(state.confirm).toMatchObject({
    title: 'Empty Recently deleted?',
    message: 'All 2 notes are deleted for good. This cannot be undone.',
  })
  expect(state.calls).toEqual([])
  state.confirm?.onConfirm()
  expect(state.calls).toEqual([['empty']])
  header.unmount()
  view.unmount()
})

test('a cut list says so in the Empty confirmation', () => {
  state.deleted = { ...(state.deleted as object), more: true }
  const view = mount(<RecentlyDeleted />)
  const header = mount(<div>{state.headerRight?.()}</div>)
  ;(header.container.querySelector('[data-testid="notes-deleted-empty"]') as HTMLElement).click()
  expect(state.confirm?.message).toBe(
    'All 2+ notes are deleted for good. This cannot be undone.',
  )
  header.unmount()
  view.unmount()
})

test('says when nothing is there, and has no Empty', () => {
  state.deleted = { more: false, notes: [] }
  const view = mount(<RecentlyDeleted />)
  expect(view.container.textContent).toContain(
    'Nothing was deleted in the last 30 days.',
  )
  expect(state.headerRight?.()).toBeNull()
  view.unmount()
})

test('a deleted account reads as no one in particular', () => {
  const note = deleted('c', 'x', { deletedByName: null })
  expect(deletedLine(note, 1, en, 'en')).toBe('Deleted · 1 day left')
})
