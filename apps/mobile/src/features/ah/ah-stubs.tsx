/**
 * DOM stand-ins for the Naar AH tests: what the sheet, the picker and the
 * settings group draw with, as plain elements a test can press and read.
 * Tests only; a `vi.mock` factory imports the stub it needs.
 */

import type { AhResponse } from '@gather/core/grocery-ah'
import { fmt, plural } from '@gather/core/i18n'
import { act, createElement as h, type ReactNode } from 'react'

import { en } from '../../i18n/messages/en'
import { nl } from '../../i18n/messages/nl'
import type { mount } from '../../testing/dom'

type Props = Record<string, unknown> & { children?: ReactNode }

/** What the phone is, for a test to change before it mounts. */
export const phone = {
  locale: 'en' as 'en' | 'nl',
  fontScale: 1,
  width: 390,
  height: 844,
}
/** What the app handed to iOS. */
export const handed = {
  opened: [] as string[],
  copied: [] as string[],
  shared: [] as string[],
}
export function resetPhone() {
  phone.locale = 'en'
  phone.fontScale = 1
  phone.width = 390
  phone.height = 844
  handed.opened = []
  handed.copied = []
  handed.shared = []
}

const dom =
  (tag: string) =>
  ({
    children,
    testID,
    accessibilityLabel,
    accessibilityRole,
    accessibilityState,
    disabled,
    onPress,
  }: Props) => {
    const state = accessibilityState as
      | { selected?: boolean; checked?: boolean }
      | undefined
    return h(
      tag,
      {
        'data-testid': testID as string | undefined,
        'aria-label': accessibilityLabel as string | undefined,
        role: accessibilityRole as string | undefined,
        'aria-selected': state?.selected ?? state?.checked,
        'aria-disabled': disabled ? true : undefined,
        onClick: disabled ? undefined : (onPress as (() => void) | undefined),
      },
      children,
    )
  }

export const reactNativeStub = () => ({
  Platform: { OS: 'ios' },
  View: dom('div'),
  ScrollView: dom('div'),
  Text: dom('p'),
  Pressable: dom('button'),
  Switch: ({
    testID,
    value,
    onValueChange,
    accessibilityLabel,
  }: {
    testID?: string
    value?: boolean
    onValueChange?: (next: boolean) => void
    accessibilityLabel?: string
  }) =>
    h('button', {
      'data-testid': testID,
      type: 'button',
      role: 'switch',
      'aria-checked': Boolean(value),
      'aria-label': accessibilityLabel,
      onClick: () => onValueChange?.(!value),
    }),
  StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  useWindowDimensions: () => ({
    width: phone.width,
    height: phone.height,
    fontScale: phone.fontScale,
  }),
  Linking: {
    openURL: async (url: string) => {
      handed.opened.push(url)
    },
  },
  Clipboard: {
    setString: (text: string) => {
      handed.copied.push(text)
    },
  },
  Share: {
    share: async (content: { message: string }) => {
      handed.shared.push(content.message)
    },
  },
})

export const nativeSheetStub = () => ({
  NativeSheet: ({
    title,
    leading,
    locked,
    maxHeight,
    onClose,
    children,
  }: {
    title: string
    leading?: ReactNode
    locked?: boolean
    maxHeight?: number
    onClose: () => void
    children: ReactNode
  }) =>
    h(
      'section',
      { 'data-testid': 'sheet', 'data-height': maxHeight },
      leading,
      h('h1', null, title),
      h('button', {
        type: 'button',
        'data-testid': 'sheet-close',
        disabled: locked,
        onClick: onClose,
      }),
      children,
    ),
})

export const buttonStub = () => ({
  Button: (props: {
    testID?: string
    label: string
    onPress: () => void
    disabled?: boolean
    busy?: boolean
  }) =>
    h(
      'button',
      {
        type: 'button',
        'data-testid': props.testID,
        'data-busy': props.busy ? true : undefined,
        disabled: props.disabled || props.busy,
        onClick: props.onPress,
      },
      props.label,
    ),
})

const input = (props: {
  testID?: string
  value?: string
  onChangeText: (text: string) => void
}) =>
  h('input', {
    'data-testid': props.testID,
    'data-value': props.value,
    onInput: (event: { currentTarget: HTMLInputElement }) =>
      props.onChangeText(event.currentTarget.value),
  })
export const fieldStub = () => ({ Field: input })
export const searchFieldStub = () => ({ SearchField: input })

export const insetListStub = () => ({
  InsetList: ({ children }: Props) => h('ul', null, children),
  useInsetSeparator: () => ({}),
  InsetRow: (props: {
    testID?: string
    title?: string
    subtitle?: string
    trailing?: ReactNode
    accessibilityLabel?: string
    onPress?: () => void
    children?: ReactNode
  }) =>
    h(
      'li',
      {
        'data-testid': props.testID,
        'aria-label': props.accessibilityLabel,
        onClick: props.onPress,
      },
      props.title ? h('b', null, props.title) : null,
      props.subtitle ? h('i', null, props.subtitle) : null,
      props.children,
      props.trailing,
    ),
})

export const tokensStub = () => ({
  SPACE: [0, 4, 8, 12, 16, 20, 24],
  SIZE: {},
  RADIUS: {},
  TABULAR: {},
  TYPE: {},
  useTokens: () => ({}),
})
export const iconsStub = () => ({
  UI_ICONS: new Proxy(
    {},
    { get: (_, name) => () => h('i', { 'data-icon': String(name) }) },
  ),
})
export const hapticsStub = () => ({
  haptics: new Proxy({}, { get: () => () => {} }),
})
export const i18nStub = () => ({
  fmt,
  plural,
  useI18n: () => ({
    t: phone.locale === 'nl' ? nl : en,
    locale: phone.locale,
  }),
})
export const tileStub = () => ({ ModuleTile: () => null })
export const groupStub = () => ({
  useGroup: () => ({ group: { name: 'Thuis', slug: 'thuis' } }),
})
export const toastStub = async () => {
  const { useState } = await import('react')
  return {
    useUndoToast: () => {
      const [message, setMessage] = useState<string | null>(null)
      return {
        show: (toast: { message: string }) => setMessage(toast.message),
        toast: message ? h('p', { 'data-testid': 'toast' }, message) : null,
      }
    },
  }
}

type View = ReturnType<typeof mount>
export const find = (view: View, id: string) =>
  view.container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
export const press = (view: View, id: string) =>
  act(() => {
    const target = find(view, id)
    if (!target) throw new Error(`no ${id}`)
    target.click()
  })
export const type = (view: View, id: string, text: string) =>
  act(() => {
    const field = find(view, id) as HTMLInputElement
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
export const disabled = (view: View, id: string) =>
  (find(view, id) as HTMLButtonElement).disabled

/** AH's search answer, in the shape the app API gives. */
export const searchAnswer = (
  products: {
    webshopId: number
    title: string
    salesUnitSize: string
    price?: number
    isBonus?: boolean
  }[],
  total = products.length,
): AhResponse => ({
  status: 200,
  body: {
    products: products.map(({ price, ...product }) => ({
      ...product,
      currentPrice: price,
    })),
    page: { totalElements: total },
  },
})
