// @vitest-environment jsdom
/**
 * A staple row has no element VoiceOver focuses besides its StockPill, so the
 * pill carries the row's Delete: the swiped-open one is hidden while the row
 * is closed (APP-1873).
 */
import type { ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount } from '../../../testing/dom'
import { StockPill } from './in-stock-screen'

type Action = { nativeEvent: { actionName: string } }
const pressables = vi.hoisted(
  () =>
    [] as {
      accessibilityLabel?: string
      accessibilityActions?: { name: string; label: string }[]
      onAccessibilityAction?: (event: Action) => void
    }[],
)

vi.mock('react-native', async () => {
  const React = await import('react')
  const box = ({ children }: { children?: ReactNode }) =>
    React.createElement('div', null, children)
  return {
    Pressable: (props: (typeof pressables)[number] & { children?: ReactNode }) => {
      pressables.push(props)
      return box(props)
    },
    ScrollView: box,
    Text: box,
    TextInput: box,
    View: box,
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('convex/react', () => ({ useMutation: () => () => Promise.resolve() }))
vi.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
vi.mock('../../../convex/api', () => ({ api: {} }))
vi.mock('../../../convex/queries', () => ({ useQuery: () => undefined }))
vi.mock('../../../feedback/confirmDestructive', () => ({
  confirmDestructive: () => {},
}))
vi.mock('../../../feedback/haptics', () => ({ haptics: {} }))
vi.mock('../../../group/GroupProvider', () => ({ useGroup: () => ({}) }))
vi.mock('../../../i18n', () => ({
  fmt: (text: string) => text,
  plural: () => '',
  useI18n: () => ({
    t: { kitchen: { inStock: { low: 'Running low', inStock: 'In stock' } } },
  }),
}))
vi.mock('../../../theme/icons', () => ({
  UI_ICONS: { Check: () => null, TriangleAlert: () => null },
}))
vi.mock('../../../theme/tokens', () => ({
  RADIUS: { pill: 0 },
  SPACE: {},
  TYPE: {},
  useTokens: () => ({}),
}))
vi.mock('../../../ui/inset-list', () => ({}))
vi.mock('../../../ui/screen-header', () => ({}))
vi.mock('../../../ui/section-label', () => ({}))
vi.mock('../../../ui/wash-header', () => ({}))

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
  pressables.length = 0
})

describe('StockPill', () => {
  test('offers the staple row its Delete as an accessibility action', () => {
    const onDelete = vi.fn()
    const onPress = vi.fn()
    const view = mount(
      <StockPill
        low={false}
        label="Mark Rice running low"
        onPress={onPress}
        deleteLabel="Delete"
        onDelete={onDelete}
      />,
    )
    unmount = view.unmount
    const pill = pressables.at(-1)

    expect(pill?.accessibilityLabel).toBe('Mark Rice running low')
    expect(pill?.accessibilityActions).toEqual([{ name: 'delete', label: 'Delete' }])
    pill?.onAccessibilityAction?.({ nativeEvent: { actionName: 'activate' } })
    expect(onDelete).not.toHaveBeenCalled()
    pill?.onAccessibilityAction?.({ nativeEvent: { actionName: 'delete' } })
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onPress).not.toHaveBeenCalled()
  })
})
