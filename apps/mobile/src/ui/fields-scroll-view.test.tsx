// @vitest-environment jsdom
/**
 * A page with fields under a header follows the keyboard without the scroll
 * clamp that hides its top under the header (APP-1872, APP-1881).
 */
import type { ReactNode } from 'react'
import { expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'

const seen = vi.hoisted(() => ({ props: {} as Record<string, unknown> }))
vi.mock('react-native', () => ({
  ScrollView: ({ children, ...props }: { children?: ReactNode }) => {
    seen.props = props
    return <div>{children}</div>
  },
}))

const { FieldsScrollView } = await import('./fields-scroll-view')

test('asks for keyboard insets only together with the overflow that skips the clamp', () => {
  mount(<FieldsScrollView testID="form" keyboardDismissMode="on-drag" />)
  expect(seen.props).toMatchObject({
    contentInsetAdjustmentBehavior: 'automatic',
    keyboardShouldPersistTaps: 'handled',
    keyboardDismissMode: 'on-drag',
    automaticallyAdjustKeyboardInsets: true,
    scrollToOverflowEnabled: true,
    testID: 'form',
  })
})
