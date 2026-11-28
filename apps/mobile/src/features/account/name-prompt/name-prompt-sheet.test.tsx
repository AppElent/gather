// @vitest-environment jsdom
/**
 * The phone's once-per-account name sheet (APP-665): shown only to an account
 * with no name that was never asked; Save writes the name to Clerk, Later and
 * closing by hand only mark the account asked, and a share closing every sheet
 * marks nothing. The sheet, field and buttons are plain elements.
 */
import { en as coreEn } from '@gather/core/messages'
import type { ReactNode } from 'react'
import { act } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { mount, settle } from '../../../testing/dom'

const words = coreEn.settings.namePrompt
const state = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  closeSheet: () => {},
  closing: new Set<() => void>(),
}))

vi.mock('../../../auth/config', () => ({
  isTestAccount: (email?: string) => email === 'test@example.com',
}))
vi.mock('@clerk/expo', () => ({ useUser: () => ({ user: state.user }) }))
vi.mock('react-native', async () => {
  const React = await import('react')
  type Props = Record<string, unknown> & { children?: ReactNode }
  return {
    View: ({ children }: Props) => React.createElement('div', null, children),
    Text: ({ children }: Props) => React.createElement('p', null, children),
    StyleSheet: { create: <T,>(s: T) => s },
  }
})
vi.mock('../../../components/NativeSheet', async () => {
  const React = await import('react')
  return {
    NativeSheet: (props: {
      title: string
      onClose: () => void
      children: ReactNode
      footer: ReactNode
    }) => {
      state.closeSheet = props.onClose
      return React.createElement(
        'section',
        { 'data-testid': 'sheet' },
        props.title,
        props.children,
        props.footer,
      )
    },
  }
})
vi.mock('../../../components/openSheets', () => ({
  onSheetsClosing: (listener: () => void) => {
    state.closing.add(listener)
    return () => state.closing.delete(listener)
  },
}))
vi.mock('../../../components/AuthError', async () => {
  const React = await import('react')
  return {
    AuthError: ({ message }: { message: string | null }) =>
      message ? React.createElement('p', { role: 'alert' }, message) : null,
  }
})
vi.mock('../../../ui/field', async () => {
  const React = await import('react')
  return {
    Field: (props: { testID: string; onChangeText: (t: string) => void }) =>
      React.createElement('input', {
        'data-testid': props.testID,
        onInput: (e: { currentTarget: HTMLInputElement }) =>
          props.onChangeText(e.currentTarget.value),
      }),
  }
})
vi.mock('../../../ui/button', async () => {
  const React = await import('react')
  return {
    Button: (props: { testID: string; label: string; onPress: () => void }) =>
      React.createElement(
        'button',
        { type: 'button', 'data-testid': props.testID, onClick: props.onPress },
        props.label,
      ),
  }
})
vi.mock('../../../theme/tokens', () => ({
  SPACE: [0, 4, 8, 12, 16],
  TYPE: {},
  useTokens: () => ({}),
}))
vi.mock('../../../i18n', () => ({
  useI18n: () => ({ t: { account: { namePrompt: words } }, locale: 'en' }),
}))

import { NamePromptSheet } from './name-prompt-sheet'

const update = vi.fn()
const updateMetadata = vi.fn()

function signIn(fields: Record<string, unknown> = {}) {
  state.user = {
    firstName: null,
    lastName: null,
    fullName: null,
    username: null,
    unsafeMetadata: {},
    primaryEmailAddress: { emailAddress: 'noor@example.com' },
    update,
    updateMetadata,
    ...fields,
  }
}

const sheet = (view: ReturnType<typeof mount>) =>
  view.container.querySelector('[data-testid="sheet"]')
const press = (view: ReturnType<typeof mount>, id: string) =>
  act(() => {
    ;(view.container.querySelector(`[data-testid="${id}"]`) as HTMLElement).click()
  })
function type(view: ReturnType<typeof mount>, text: string) {
  const input = view.container.querySelector(
    '[data-testid="name-prompt-name"]',
  ) as HTMLInputElement
  act(() => {
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  update.mockReset().mockResolvedValue({})
  updateMetadata.mockReset().mockResolvedValue({})
  state.closing.clear()
  signIn()
})

describe('NamePromptSheet', () => {
  test('asks an account with no name that was never asked', () => {
    const view = mount(<NamePromptSheet />)
    expect(sheet(view)?.textContent).toContain(words.title)
    view.unmount()
  })

  test('asks nobody with a name, already asked, loading, or the test account', () => {
    for (const fields of [
      { firstName: 'Noor' },
      { unsafeMetadata: { nameAsked: true } },
      { primaryEmailAddress: { emailAddress: 'test@example.com' } },
    ]) {
      signIn(fields)
      const view = mount(<NamePromptSheet />)
      expect(sheet(view)).toBeNull()
      view.unmount()
    }
    state.user = null
    const view = mount(<NamePromptSheet />)
    expect(sheet(view)).toBeNull()
    view.unmount()
  })

  test('Save writes the name to Clerk and marks the account asked', async () => {
    const view = mount(<NamePromptSheet />)
    type(view, ' Anne  van der Berg ')
    press(view, 'name-prompt-save')
    await act(() => settle())

    expect(update).toHaveBeenCalledWith({ firstName: 'Anne van der Berg' })
    expect(updateMetadata).toHaveBeenCalledTimes(1)
    expect(updateMetadata).toHaveBeenCalledWith({
      unsafeMetadata: { nameAsked: true },
    })
    expect(sheet(view)).toBeNull()
    view.unmount()
  })

  test('a blank Save asks for a name and writes nothing', () => {
    const view = mount(<NamePromptSheet />)
    press(view, 'name-prompt-save')
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(
      words.required,
    )
    expect(update).not.toHaveBeenCalled()
    expect(updateMetadata).not.toHaveBeenCalled()
    view.unmount()
  })

  test('a failed Save keeps the sheet and says so', async () => {
    update.mockRejectedValue(new Error('offline'))
    const view = mount(<NamePromptSheet />)
    type(view, 'Noor')
    press(view, 'name-prompt-save')
    await act(() => settle())

    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(
      words.failed,
    )
    expect(sheet(view)).not.toBeNull()
    expect(updateMetadata).not.toHaveBeenCalled()
    view.unmount()
  })

  test('Later, or closing it by hand, marks the account asked once', () => {
    const view = mount(<NamePromptSheet />)
    press(view, 'name-prompt-later')
    expect(sheet(view)).toBeNull()
    expect(update).not.toHaveBeenCalled()
    expect(updateMetadata).toHaveBeenCalledTimes(1)
    view.unmount()

    updateMetadata.mockClear()
    const again = mount(<NamePromptSheet />)
    act(() => state.closeSheet())
    expect(sheet(again)).toBeNull()
    expect(updateMetadata).toHaveBeenCalledTimes(1)
    again.unmount()
  })

  test('closing it while a save fails does not mark the account asked', async () => {
    let reject: (error: Error) => void = () => {}
    update.mockReturnValue(
      new Promise((_, r) => {
        reject = r
      }),
    )
    const view = mount(<NamePromptSheet />)
    type(view, 'Noor')
    press(view, 'name-prompt-save')
    act(() => state.closeSheet())
    await act(async () => {
      reject(new Error('offline'))
      await settle()
    })
    expect(updateMetadata).not.toHaveBeenCalled()
    view.unmount()
  })

  test('a share closing every sheet is not an answer', () => {
    const view = mount(<NamePromptSheet />)
    act(() => {
      for (const listener of state.closing) listener()
      state.closeSheet()
    })
    expect(sheet(view)).toBeNull()
    expect(updateMetadata).not.toHaveBeenCalled()
    view.unmount()
  })
})
