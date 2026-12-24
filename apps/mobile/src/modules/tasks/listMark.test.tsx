// @vitest-environment jsdom
/**
 * A plain list's row tile wears its initial on a tint (APP-2119), from the
 * same `plainListMark` the web's `ListTile` draws; a list with a kind, an
 * icon or a colour of its own keeps its glyph tile.
 */
import { plainListMark } from '@gather/core/task-lists'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { mount } from '../../testing/dom'
import { ListTile } from './listFace'

vi.mock('react-native', async () => {
  const React = await import('react')
  const dom =
    (tag: string) =>
    ({
      children,
      testID,
      style,
    }: {
      children?: ReactNode
      testID?: string
      style?: unknown
    }) => {
      const flat = Object.assign(
        {},
        ...[style].flat(3).filter(Boolean),
      ) as Record<string, unknown>
      return React.createElement(
        tag,
        {
          'data-testid': testID,
          'data-bg': flat.backgroundColor,
          'data-color': flat.color,
        },
        children,
      )
    }
  return {
    Platform: { OS: 'ios', select: (o: { ios?: unknown }) => o.ios },
    View: dom('div'),
    Text: dom('span'),
    Pressable: dom('button'),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('../../theme/tokens', () => ({
  RADIUS: {},
  SPACE: {},
  TYPE: { cardLabel: {}, body: {} },
  useTokens: () => ({
    surface2: 'surface-2',
    ink: 'ink',
    tintOf: (group: string) => ({
      fill: `${group}-fill`,
      on: `${group}-on`,
      text: `${group}-text`,
      wash: `${group}-wash`,
    }),
  }),
}))
vi.mock('../../ui/module-tile', () => ({
  TILE_METRICS: { xs: {}, s: {}, m: {}, l: {} },
  ModuleTile: ({ group }: { group: string }) => (
    <div data-testid="module-tile" data-group={group} />
  ),
}))
vi.mock('./icons', () => ({ TASK_ICONS: {}, TASK_LIST_GLYPHS: {} }))
vi.mock('./store', () => ({ useTaskActions: () => ({}) }))
vi.mock('../../components/NativeSheet', () => ({ NativeSheet: () => null }))
vi.mock('../../feedback/haptics', () => ({ haptics: {} }))
vi.mock('../../i18n', () => ({ useI18n: () => ({ t: {} }) }))
vi.mock('../../ui/radio-props', () => ({ radioProps: () => ({}) }))

const plain = {
  provider: 'local' as const,
  kind: 'plain' as const,
  icon: 'list' as const,
  color: 'home' as const,
  name: 'weekend',
}

let unmount: (() => void) | undefined
afterEach(() => unmount?.())

test('a plain list row draws its initial on the tint plainListMark picks', () => {
  const mark = plainListMark(plain)
  if (!mark) throw new Error('expected a mark')
  const view = mount(<ListTile list={plain} size="s" />)
  unmount = view.unmount
  const tile = view.container.querySelector('[data-testid="list-mark"]')
  expect(tile?.textContent).toBe('W')
  expect(tile?.getAttribute('data-bg')).toBe(`${mark.color}-wash`)
  // Group-coloured text on a wash fails 4.5:1 (contrast.test.ts): ink.
  expect(tile?.querySelector('span')?.getAttribute('data-color')).toBe('ink')
})

test.each([
  ['a chosen icon', { ...plain, icon: 'gift' as const }],
  ['a chosen colour', { ...plain, color: 'money' as const }],
  ['another kind', { ...plain, kind: 'chores' as const, icon: 'sparkles' as const }],
  ['an old grocery list', { ...plain, grocery: true }],
])('a list with %s keeps its glyph tile', (_, list) => {
  const view = mount(<ListTile list={list} size="s" />)
  unmount = view.unmount
  expect(view.container.querySelector('[data-testid="list-mark"]')).toBeNull()
  expect(view.container.querySelector('[data-testid="module-tile"]')).not.toBeNull()
})

test('the mark is only drawn at the row size', () => {
  const view = mount(<ListTile list={plain} size="m" />)
  unmount = view.unmount
  expect(view.container.querySelector('[data-testid="list-mark"]')).toBeNull()
})
