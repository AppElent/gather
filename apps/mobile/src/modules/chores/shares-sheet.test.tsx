// @vitest-environment jsdom
/**
 * Who did what (APP-2204): the sheet names the four weeks it counts, each
 * completer with their count, and says plainly when nobody did anything.
 * React Native is replaced by DOM stand-ins.
 */
import type { ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount } from '../../testing/dom'
import { SharesSheet } from './shares-sheet'

const state = vi.hoisted(() => ({
  shares: undefined as unknown,
  asked: [] as unknown[],
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID, accessibilityLabel }: Props) =>
      h(
        tag,
        {
          'data-testid': testID as string | undefined,
          'aria-label': accessibilityLabel as string | undefined,
        },
        children,
      )
  return {
    View: dom('div'),
    Text: dom('span'),
    ScrollView: dom('div'),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('../../components/NativeSheet', async () => {
  const React = await import('react')
  return {
    NativeSheet: ({
      title,
      subtitle,
      children,
    }: {
      title: string
      subtitle?: string
      children: ReactNode
    }) =>
      React.createElement(
        'section',
        { 'aria-label': title },
        React.createElement('h2', null, subtitle ?? ''),
        children,
      ),
  }
})
vi.mock('../../components/LoadingSkeleton', () => ({
  LoadingSkeleton: () => null,
}))
vi.mock('../../convex/api', () => ({
  api: { chores: { shares: 'chores:shares' } },
}))
vi.mock('../../convex/queries', () => ({
  useQuery: (_: string, args: unknown) => {
    state.asked.push(args)
    return state.shares
  },
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { slug: 'house', timeZone: 'Europe/Amsterdam' } }),
}))
vi.mock('../../i18n', async () => {
  const { en: t } = await import('../../i18n/messages/en')
  const { fmt, plural } = await import('@gather/core/i18n')
  return { fmt, plural, useI18n: () => ({ t, locale: 'en' }) }
})
vi.mock('../../theme/tokens', () => ({
  SIZE: {},
  SPACE: {},
  TYPE: new Proxy({}, { get: () => ({}) }),
  useTokens: () => new Proxy({}, { get: (_, key) => String(key) }),
}))
vi.mock('../tasks/assignee', () => ({
  AssigneeCoin: () => null,
  useTaskPeople: () => ({ byId: new Map() }),
}))

afterEach(() => {
  document.body.innerHTML = ''
  state.asked = []
})

describe('who did what', () => {
  test('names the period and each completer, most first', () => {
    state.shares = {
      since: '2026-11-23',
      until: '2026-12-20',
      total: 5,
      shares: [
        { userId: 'u2', name: 'Sam', count: 4 },
        { userId: 'u9', name: null, count: 1 },
      ],
    }
    const { container } = mount(<SharesSheet listId="l1" onClose={() => {}} />)
    expect(state.asked[0]).toMatchObject({ groupSlug: 'house', listId: 'l1' })
    expect(container.querySelector('h2')?.textContent).toBe('Nov 23 – Dec 20')
    const rows = [...container.querySelectorAll('[data-testid^="shares-u"]')]
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Sam, 4 times',
      'Someone, 1 time',
    ])
  })

  test('says so when nobody did a chore in the period', () => {
    state.shares = {
      since: '2026-11-23',
      until: '2026-12-20',
      total: 0,
      shares: [],
    }
    const { container } = mount(<SharesSheet listId="l1" onClose={() => {}} />)
    expect(
      container.querySelector('[data-testid="shares-none"]')?.textContent,
    ).toBe('Nobody has done a repeating chore on this list in these four weeks.')
  })
})
