// @vitest-environment jsdom
/**
 * The Done accessory above the iOS decimal keypad (APP-711): present on iOS
 * for decimal keypads, absent on Android and on text keyboards, enabled only
 * while its field has focus (APP-755), and Done dismisses the keyboard.
 */
import { act, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { useKeyboardDoneBar } from './keyboard-done-bar'

type Props = Record<string, unknown> & { children?: ReactNode }

const rn = vi.hoisted(() => ({ os: 'ios', dismiss: vi.fn() }))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  return {
    Platform: {
      get OS() {
        return rn.os
      },
    },
    Keyboard: { dismiss: rn.dismiss },
    Pressable: ({ testID, onPress, children }: Props) =>
      h(
        'button',
        { 'data-testid': testID, onClick: onPress as () => void },
        children as ReactNode,
      ),
    Text: ({ children }: Props) => h('span', null, children),
    View: ({ children }: Props) => h('div', null, children),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 0.5 },
  }
})
const extender = (container: HTMLElement) =>
  container.querySelector('[data-extender]')?.getAttribute('data-extender')
vi.mock('react-native-keyboard-controller', async () => {
  const React = await import('react')
  return {
    KeyboardExtender: ({ enabled, children }: Props) =>
      React.createElement(
        'div',
        { 'data-extender': enabled ? 'on' : 'off' },
        children,
      ),
  }
})
vi.mock('../i18n', () => ({
  useI18n: () => ({ t: { actions: { done: 'Done', next: 'Next' } } }),
}))
vi.mock('../theme/tokens', () => ({
  RADIUS: { pill: 999 },
  SIZE: { hitMin: 44 },
  SPACE: { 1: 4, 2: 8, 4: 16 },
  TYPE: { body: {}, bodyStrong: {} },
  useTokens: () => ({}),
}))

let probe: ReturnType<typeof useKeyboardDoneBar>
function Field(props: Parameters<typeof useKeyboardDoneBar>[0]) {
  probe = useKeyboardDoneBar(props)
  return <>{probe.accessory}</>
}

let unmount: (() => void) | undefined
function render(props: Parameters<typeof useKeyboardDoneBar>[0]) {
  unmount?.()
  const m = mount(<Field {...props} />)
  unmount = m.unmount
  return m.container
}

afterEach(() => {
  unmount?.()
  unmount = undefined
  rn.os = 'ios'
  rn.dismiss.mockClear()
})

describe('useKeyboardDoneBar', () => {
  test('on iOS a decimal keypad gets a Done bar that dismisses the keyboard', () => {
    const container = render({ keyboardType: 'decimal-pad', id: 'amount' })
    expect(container.textContent).toContain('Done')
    expect(container.querySelector('[data-testid="amount-next"]')).toBeNull()
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="amount-done"]')
        ?.click(),
    )
    expect(rn.dismiss).toHaveBeenCalledTimes(1)
  })

  test('the bar is enabled only while its field has focus', () => {
    const container = render({ keyboardType: 'decimal-pad', id: 'amount' })
    expect(extender(container)).toBe('off')
    act(() => probe.onFocus())
    expect(extender(container)).toBe('on')
    act(() => probe.onBlur())
    expect(extender(container)).toBe('off')
  })

  test('a changed keypad does not keep the old field focus', () => {
    let type: 'decimal-pad' | 'number-pad' = 'decimal-pad'
    function Switching() {
      probe = useKeyboardDoneBar({ keyboardType: type, id: 'amount' })
      return <>{probe.accessory}</>
    }
    unmount?.()
    const m = mount(<Switching />)
    unmount = m.unmount
    act(() => probe.onFocus())
    expect(extender(m.container)).toBe('on')
    type = 'number-pad'
    m.rerender(<Switching />)
    expect(extender(m.container)).toBe('off')
    // Back to the first keypad without a new focus: still off.
    type = 'decimal-pad'
    m.rerender(<Switching />)
    expect(extender(m.container)).toBe('off')
    act(() => probe.onFocus())
    expect(extender(m.container)).toBe('on')
  })

  test('Next shows only where there is a next field', () => {
    const onNext = vi.fn()
    const container = render({
      keyboardType: 'decimal-pad',
      id: 'amount',
      onNext,
    })
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="amount-next"]')
        ?.click(),
    )
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  test('a generated id is used when none is given', () => {
    const container = render({ keyboardType: 'decimal-pad' })
    expect(
      container.querySelector('[data-testid^="keyboard-done-"][data-testid$="-done"]'),
    ).not.toBeNull()
  })

  test('Android gets no accessory, and focus does nothing', () => {
    rn.os = 'android'
    const container = render({ keyboardType: 'decimal-pad', id: 'amount' })
    act(() => probe.onFocus())
    expect(container.innerHTML).toBe('')
  })

  test('number-pad also gets a Done bar on iOS', () => {
    const container = render({ keyboardType: 'number-pad', id: 'count' })
    expect(container.querySelector('[data-testid="count-done"]')).not.toBeNull()
  })

  test('text and numbers-and-punctuation keyboards get no accessory', () => {
    for (const keyboardType of ['default', 'numbers-and-punctuation'] as const) {
      const container = render({ keyboardType, id: 'name' })
      expect(container.innerHTML).toBe('')
    }
  })

  test('the input key follows keyboardType so a changed keypad remounts the field', () => {
    const keyFor = (keyboardType?: Parameters<typeof useKeyboardDoneBar>[0]['keyboardType']) => {
      render({ keyboardType, id: 'amount' })
      return probe.inputKey
    }
    const keys = ['default', 'decimal-pad', 'number-pad'].map((k) =>
      keyFor(k as 'default'),
    )
    expect(new Set(keys).size).toBe(3)
    expect(keyFor('decimal-pad')).toBe(keys[1])
    expect(keyFor(undefined)).toBe(keys[0])
    rn.os = 'android'
    expect(keyFor('decimal-pad')).toBe(keys[1])
  })
})
