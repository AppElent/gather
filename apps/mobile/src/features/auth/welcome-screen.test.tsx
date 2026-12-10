// @vitest-environment jsdom
/**
 * Where the front door puts its buttons (APP-1466): fixed below the scrolling
 * words, and inside the scroll at the accessibility text sizes, where they
 * would otherwise cover the words.
 */
import type { ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import Welcome from '../../../app/(auth)/index'
import { mount } from '../../testing/dom'

type Props = Record<string, unknown> & { children?: ReactNode }
type Style = Record<string, unknown>

const native = vi.hoisted(() => ({ fontScale: 1 }))

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react')
  const flatten = (style: unknown): Style =>
    Array.isArray(style)
      ? Object.assign({}, ...style.map(flatten))
      : ((style || {}) as Style)
  const box = ({ children, style }: Props) =>
    h('div', { 'data-style': JSON.stringify(flatten(style)) }, children)
  return {
    View: box,
    Text: box,
    ScrollView: ({ children }: Props) =>
      h('div', { 'data-testid': 'scroll' }, children),
    Pressable: ({ children, style, testID }: Props) =>
      h(
        'button',
        {
          'data-testid': testID,
          'data-style': JSON.stringify(
            flatten((style as (s: object) => unknown)({ pressed: false })),
          ),
        },
        children,
      ),
    ActivityIndicator: () => null,
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
    useWindowDimensions: () => ({ fontScale: native.fontScale }),
  }
})
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: Props) => children,
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: () => {} }) }))
vi.mock('../../auth/config', () => ({
  devLogin: { email: 'a@b.com', password: 'x' },
}))
vi.mock('../../auth/usePasswordSignIn', () => ({
  usePasswordSignIn: () => ({ submit: vi.fn(), busy: false, error: null }),
}))
vi.mock('../../i18n', async () => {
  const { nl } = await import('../../i18n/messages/nl')
  return { useI18n: () => ({ t: nl, locale: 'nl' }) }
})
vi.mock('../../theme/tokens', () => {
  const any = new Proxy({}, { get: () => ({}) })
  return {
    RADIUS: any,
    SIZE: any,
    TYPE: new Proxy({}, { get: () => ({ lineHeight: 22 }) }),
    useTokens: () => ({ tintOf: () => ({}) }),
  }
})
vi.mock('../../components/AuthError', () => ({ AuthError: () => null }))
vi.mock('../../modules/buildModules', () => ({ moduleShown: () => true }))
vi.mock('../../theme/icons', () => ({
  MODULE_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../useHideSplash', () => ({ useHideSplash: () => () => {} }))

let view: ReturnType<typeof mount> | undefined
function render(fontScale: number) {
  native.fontScale = fontScale
  view = mount(<Welcome />)
  const { container } = view
  const scroll = container.querySelector('[data-testid="scroll"]')
  const buttons = [...container.querySelectorAll('button')]
  return { container, scroll, buttons }
}

afterEach(() => {
  view?.unmount()
  view = undefined
})

const LABELS = ['Inloggen', 'Account aanmaken', 'Inloggen als testgebruiker']

describe('the welcome screen buttons', () => {
  // The default size, and XXXL: the largest below the accessibility sizes.
  test.each([1, 1.35])('stay fixed below the words at %s×', (scale) => {
    const { scroll, buttons } = render(scale)
    expect(buttons.map((b) => b.textContent)).toEqual(LABELS)
    expect(buttons.some((b) => scroll?.contains(b))).toBe(false)
  })

  // AX1 and AX5, the largest.
  test.each([1.65, 3.12])('scroll along after the words at %s×', (scale) => {
    const { scroll, buttons } = render(scale)
    expect(buttons.map((b) => b.textContent)).toEqual(LABELS)
    expect(buttons.every((b) => scroll?.contains(b))).toBe(true)
    const text = scroll?.textContent ?? ''
    expect(text.indexOf('Recepten')).toBeGreaterThan(0)
    expect(text.indexOf('Recepten')).toBeLessThan(text.indexOf('Inloggen'))
  })
})

const styleOf = (el?: HTMLElement | null) =>
  JSON.parse(el?.dataset.style ?? '{}')

describe('what is too wide for the largest text size', () => {
  test('the test sign-in row wraps and its button shrinks', () => {
    const { container } = render(3.12)
    const button = container.querySelector<HTMLElement>(
      '[data-testid="welcome-dev-sign-in"]',
    )
    expect(styleOf(button).flexShrink).toBe(1)
    expect(styleOf(button?.parentElement)).toMatchObject({
      flexDirection: 'row',
      flexWrap: 'wrap',
    })
  })

  test('a Module chip and its name shrink', () => {
    const { container } = render(3.12)
    const name = [...container.querySelectorAll<HTMLElement>('div')].find(
      (el) => el.childElementCount === 0 && el.textContent === 'Maaltijdplanner',
    )
    expect(styleOf(name).flexShrink).toBe(1)
    expect(styleOf(name?.parentElement).flexShrink).toBe(1)
  })
})
