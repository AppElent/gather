// @vitest-environment jsdom
/**
 * A `Button` label that wraps at large text sizes: centred, shrinking beside an
 * icon or a spinner, and clear of the corners (APP-1460).
 */
import type { ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { TYPE } from '../theme/tokens'
import { Button } from './button'

type Style = Record<string, unknown>
type Props = Record<string, unknown> & { children?: ReactNode }

const native = vi.hoisted(() => ({
  fontScale: 1,
  pressable: {} as Record<string, unknown>,
  text: {} as Record<string, unknown>,
}))

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react')
  return {
    ActivityIndicator: () => h('i', { 'data-testid': 'spinner' }),
    Pressable: (props: Props) => {
      native.pressable = props
      return h('button', null, props.children)
    },
    Text: (props: Props) => {
      native.text = props
      return h('span', null, props.children)
    },
    View: ({ children }: Props) => h('div', null, children),
    StyleSheet: { create: <T,>(styles: T) => styles },
    useWindowDimensions: () => ({ fontScale: native.fontScale }),
  }
})
vi.mock('../theme/tokens', () => ({
  TYPE: { bodyStrong: { lineHeight: 22 } },
  useTokens: () => ({}),
}))

const flatten = (style: unknown): Style =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flatten))
    : ((style || {}) as Style)

let unmount: (() => void) | undefined
function render(props: Partial<Parameters<typeof Button>[0]> = {}) {
  unmount?.()
  const m = mount(<Button label="House openen" onPress={() => {}} {...props} />)
  unmount = m.unmount
  const surface = native.pressable.style as (s: { pressed: boolean }) => unknown
  return {
    container: m.container,
    label: flatten(native.text.style),
    surface: flatten(surface({ pressed: false })),
  }
}

afterEach(() => {
  unmount?.()
  unmount = undefined
  native.fontScale = 1
})

const VARIANTS = ['primary', 'secondary', 'ghost', 'danger'] as const

describe('a label that wraps', () => {
  test.each(VARIANTS)('is centred and shrinks in %s', (variant) => {
    expect(render({ variant }).label).toMatchObject({
      textAlign: 'center',
      flexShrink: 1,
    })
  })

  test('still shrinks beside an icon and a spinner', () => {
    const { container, label } = render({ icon: <b data-testid="icon" />, busy: true })
    expect(container.querySelector('[data-testid="icon"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="spinner"]')).not.toBeNull()
    expect(label.flexShrink).toBe(1)
  })
})

describe('corners', () => {
  const oneLine = (surface: Style) =>
    TYPE.bodyStrong.lineHeight * native.fontScale +
    2 * (surface.paddingVertical as number) +
    2 * ((surface.borderWidth as number) ?? 0)

  test.each(
    VARIANTS.flatMap((variant) => [1, 1.35, 3.12].map((scale) => [variant, scale] as const)),
  )('one line of %s at %s× is a full pill', (variant, scale) => {
    native.fontScale = scale
    const { surface } = render({ variant })
    expect(surface.borderRadius).toBeGreaterThanOrEqual(oneLine(surface) / 2)
  })

  test.each([1, 1.35, 3.12])(
    'the curve ends before the text beside the first line at %s×',
    (scale) => {
      native.fontScale = scale
      const { surface } = render()
      const r = surface.borderRadius as number
      const fromCentre = r - (surface.paddingVertical as number)
      const curve = r - Math.sqrt(r ** 2 - fromCentre ** 2)
      expect(curve).toBeLessThan(surface.paddingHorizontal as number)
    },
  )
})
