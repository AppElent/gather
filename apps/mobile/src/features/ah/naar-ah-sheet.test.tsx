// @vitest-environment jsdom
/**
 * Naar AH (APP-1092) against a mocked AH: link through the browser session
 * and through a pasted link, push in batches, a 401 that asks for a new login
 * without forgetting the old one, a 5xx that offers the rest as text, and
 * Unlink. The sheet, rows and buttons are plain elements.
 */
import type { AhRequest, AhResponse } from '@gather/core/grocery-ah'
import { en as coreEn } from '@gather/core/messages'
import type { ReactNode } from 'react'
import { act } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { mount, settle, until } from '../../testing/dom'

const words = coreEn.tasks.grocery.ah
const state = vi.hoisted(() => ({
  stored: null as null | Record<string, unknown>,
  auth: { type: 'success', url: 'appie://login-exit?code=c-1' } as {
    type: string
    url?: string
  },
  answer: (_request: AhRequest): AhResponse => ({ status: 200, body: {} }),
  requests: [] as AhRequest[],
  shared: [] as string[],
  opened: [] as string[],
  confirm: null as null | (() => void),
  authPending: null as null | Promise<{ type: string; url?: string }>,
  reports: [] as unknown[][],
}))

vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1' }) }))
vi.mock('react-native', async () => {
  const React = await import('react')
  type Props = Record<string, unknown> & { children?: ReactNode }
  return {
    View: ({ children }: Props) => React.createElement('div', null, children),
    Text: ({ children, testID, onPress }: Props) =>
      React.createElement(
        'p',
        { 'data-testid': testID, onClick: onPress },
        children,
      ),
    StyleSheet: { create: <T,>(s: T) => s },
    Linking: { openURL: (url: string) => state.opened.push(url) },
    Share: {
      share: (content: { message: string }) => {
        state.shared.push(content.message)
        return Promise.resolve()
      },
    },
  }
})
vi.mock('../../components/NativeSheet', async () => {
  const React = await import('react')
  return {
    NativeSheet: (props: { title: string; children: ReactNode }) =>
      React.createElement(
        'section',
        { 'data-testid': 'sheet' },
        React.createElement('h1', null, props.title),
        props.children,
      ),
  }
})
vi.mock('../../ui/button', async () => {
  const React = await import('react')
  return {
    Button: (props: {
      testID?: string
      label: string
      onPress: () => void
      disabled?: boolean
      busy?: boolean
    }) =>
      React.createElement(
        'button',
        {
          type: 'button',
          'data-testid': props.testID,
          disabled: props.disabled || props.busy,
          onClick: props.onPress,
        },
        props.label,
      ),
  }
})
vi.mock('../../ui/field', async () => {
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
vi.mock('../../ui/inset-list', async () => {
  const React = await import('react')
  type Props = {
    testID?: string
    title?: string
    subtitle?: string
    trailing?: ReactNode
    onPress?: () => void
    children?: ReactNode
  }
  return {
    InsetList: ({ children }: Props) => React.createElement('ul', null, children),
    InsetRow: (props: Props) =>
      React.createElement(
        'li',
        { 'data-testid': props.testID, onClick: props.onPress },
        props.title,
        props.subtitle ? ` — ${props.subtitle}` : null,
        props.trailing,
      ),
  }
})
vi.mock('../../theme/tokens', () => ({
  SPACE: [0, 4, 8, 12, 16],
  TYPE: {},
  useTokens: () => ({}),
}))
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: new Proxy({}, { get: () => () => {} }),
}))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: (options: { onConfirm: () => void }) => {
    state.confirm = options.onConfirm
  },
}))
vi.mock('../../observability/native-presentation', () => ({
  openAuthSessionAsync: async (url: string, redirect: string) => {
    state.opened.push(`${url} → ${redirect}`)
    return state.authPending ?? state.auth
  },
}))
vi.mock('../../observability/report', () => ({
  reportAhLogin: (...args: unknown[]) => state.reports.push(args),
}))
vi.mock('../../i18n', async () => {
  const { fmt, plural } = await import('@gather/core/i18n')
  return {
    fmt,
    plural,
    useI18n: () => ({
      t: { tasks: coreEn.tasks, common: coreEn.common, actions: { done: 'Done' } },
      locale: 'en',
    }),
  }
})
vi.mock('./ah-session-store', () => ({
  loadAhSession: async (userId: string) =>
    state.stored?.userId === userId ? state.stored : null,
  saveAhSession: async (session: Record<string, unknown>) => {
    state.stored = session
  },
  clearAhSession: async () => {
    state.stored = null
  },
  ahInstallationId: async () => 'install-1',
}))
vi.mock('./ah-transport', () => ({
  ahHosts: () => ({ api: 'https://mock.test', login: 'https://mock.test' }),
  fetchAh: async (request: AhRequest) => {
    state.requests.push(request)
    return state.answer(request)
  },
}))

import { NaarAhSheet } from './naar-ah-sheet'

const LINKED = {
  userId: 'user_1',
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresAt: Date.now() + 7 * 86_400_000,
  linkedAt: Date.now(),
}
const TOKEN: AhResponse = {
  status: 200,
  body: { access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 604800 },
}
const items = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ title: `item ${index}` }))

type View = ReturnType<typeof mount>
const find = (view: View, id: string) =>
  view.container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const press = (view: View, id: string) =>
  act(() => {
    const target = find(view, id)
    if (!target) throw new Error(`no ${id}`)
    target.click()
  })
const patches = () =>
  state.requests.filter((request) => request.method === 'PATCH')

beforeEach(() => {
  state.stored = null
  state.auth = { type: 'success', url: 'appie://login-exit?code=c-1' }
  state.answer = (request) =>
    request.url.endsWith('/auth/token') ? TOKEN : { status: 200, body: {} }
  state.requests = []
  state.shared = []
  state.opened = []
  state.confirm = null
  state.authPending = null
  state.reports = []
})

describe('NaarAhSheet', () => {
  test('not linked: logs in through the appie callback, then confirms', async () => {
    const view = mount(<NaarAhSheet items={items(3)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login') !== null)
    expect(view.container.textContent).toContain(words.notAh)
    press(view, 'ah-login')
    await until(() => find(view, 'ah-push') !== null)

    expect(state.opened[0]).toBe(
      'https://mock.test/secure/oauth/authorize?client_id=appie&redirect_uri=appie%3A%2F%2Flogin-exit&response_type=code → appie://login-exit',
    )
    expect(JSON.parse(state.requests[0]?.body ?? '')).toEqual({
      clientId: 'appie',
      code: 'c-1',
    })
    expect(state.stored).toMatchObject({
      userId: 'user_1',
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
    })
    expect(find(view, 'ah-push')?.textContent).toBe('Put 3 on My list')
    view.unmount()
  })

  test('a cancelled login stores nothing, and points at the paste route', async () => {
    state.auth = { type: 'cancel' }
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login') !== null)
    press(view, 'ah-login')
    await settle()
    expect(state.stored).toBeNull()
    expect(find(view, 'ah-login')).not.toBeNull()
    expect(view.container.textContent).toContain(words.loginDismissed)
    expect(state.reports).toEqual([['dismissed']])
    view.unmount()
  })

  test.each([
    [
      'no code in the answer',
      { type: 'success', url: 'appie://login-exit?error=denied' },
      () => ({ status: 200, body: {} }) as AhResponse,
      [['no-code']],
      words.loginNoCode,
    ],
    [
      'AH refuses the code',
      undefined,
      () => ({ status: 400, body: { message: 'Incorrect request' } }) as AhResponse,
      [['refused', 400]],
      'AH refused the login code (error 400)',
    ],
    [
      'AH being down',
      undefined,
      () => ({ status: 503, body: null }) as AhResponse,
      [['refused', 503]],
      'AH cannot be reached right now (error 503)',
    ],
    [
      'AH answers without a token',
      undefined,
      () => ({ status: 200, body: null }) as AhResponse,
      [['unreadable', 200]],
      words.loginFailed,
    ],
    [
      'no connection',
      undefined,
      () => ({ status: 'offline' }) as AhResponse,
      [['offline', undefined]],
      words.loginOffline,
    ],
  ])('a login that stops at %s says so, and reports only the stage', async (
    _name,
    auth,
    answer,
    reports,
    message,
  ) => {
    if (auth) state.auth = auth
    state.answer = answer
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login') !== null)
    press(view, 'ah-login')
    await until(() => state.reports.length > 0)
    await settle()
    expect(state.reports).toEqual(reports)
    expect(JSON.stringify(state.reports)).not.toContain('c-1')
    expect(view.container.textContent).toContain(message)
    expect(state.stored).toBeNull()
    view.unmount()
  })

  test('the pasted link logs in too', async () => {
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login-trouble') !== null)
    press(view, 'ah-login-trouble')
    const input = find(view, 'ah-paste-field') as HTMLInputElement
    act(() => {
      input.value = 'https://example.com/?code=x'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(view.container.textContent).toContain(words.pasteInvalid)
    expect((find(view, 'ah-paste-submit') as HTMLButtonElement).disabled).toBe(true)
    act(() => {
      input.value = 'appie://login-exit?code=pasted'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    press(view, 'ah-paste-submit')
    await until(() => find(view, 'ah-push') !== null)
    expect(JSON.parse(state.requests[0]?.body ?? '').code).toBe('pasted')
    view.unmount()
  })

  test('the paste route shares the login link for a computer', async () => {
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login-trouble') !== null)
    press(view, 'ah-login-trouble')
    expect(view.container.textContent).toContain(words.pasteStep1)
    press(view, 'ah-paste-share')
    expect(state.shared).toEqual([
      'https://mock.test/secure/oauth/authorize?client_id=appie&redirect_uri=appie%3A%2F%2Flogin-exit&response_type=code',
    ])
    view.unmount()
  })

  test('an expired pasted code says so', async () => {
    state.answer = () => ({ status: 400, body: {} })
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login-trouble') !== null)
    press(view, 'ah-login-trouble')
    const input = find(view, 'ah-paste-field') as HTMLInputElement
    act(() => {
      input.value = 'appie://login-exit?code=old'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    press(view, 'ah-paste-submit')
    await until(() => state.reports.length > 0)
    await settle()
    expect(state.reports).toEqual([['refused', 400]])
    expect(view.container.textContent).toContain(words.pasteInvalid)
    view.unmount()
  })

  test('linked: pushes every item in batches of 25, as text', async () => {
    state.stored = LINKED
    const view = mount(<NaarAhSheet items={items(30)} onClose={() => {}} />)
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(find(view, 'ah-done')?.textContent).toBe('30 items are on My list')
    expect(patches().map((r) => JSON.parse(r.body ?? '').items.length)).toEqual([
      25, 5,
    ])
    expect(JSON.parse(patches()[0]?.body ?? '').items[0]).toEqual({
      description: 'item 0',
      quantity: 1,
      type: 'SHOPPABLE',
      originCode: 'PRD',
      strikeThrough: false,
    })
    view.unmount()
  })

  test('a 401 after a refresh asks for a new login and keeps the session', async () => {
    state.stored = LINKED
    state.answer = (request) =>
      request.url.endsWith('/refresh') ? TOKEN : { status: 401, body: {} }
    const view = mount(<NaarAhSheet items={items(2)} onClose={() => {}} />)
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-failed') !== null)
    expect(find(view, 'ah-relogin')).not.toBeNull()
    // Refreshed once, so the rotated session is what stays.
    expect(state.stored).toMatchObject({ accessToken: 'access-2' })
    press(view, 'ah-relogin')
    expect(find(view, 'ah-login')).not.toBeNull()
    view.unmount()
  })

  test('a 5xx part way says how many went, and shares the rest as text', async () => {
    state.stored = LINKED
    let calls = 0
    state.answer = () => {
      calls += 1
      return calls === 1 ? { status: 200, body: {} } : { status: 503, body: null }
    }
    const view = mount(<NaarAhSheet items={items(27)} onClose={() => {}} />)
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-failed') !== null)
    expect(find(view, 'ah-partial')?.textContent).toBe('25 of 27 are on My list.')
    expect(find(view, 'ah-relogin')).toBeNull()
    press(view, 'ah-copy')
    expect(state.shared).toEqual(['item 25\nitem 26'])
    expect(state.stored).not.toBeNull()
    view.unmount()
  })

  test('Retry after a partial failure sends only what AH did not take', async () => {
    state.stored = LINKED
    let calls = 0
    state.answer = () => {
      calls += 1
      return calls === 2 ? { status: 503, body: null } : { status: 200, body: {} }
    }
    const view = mount(<NaarAhSheet items={items(27)} onClose={() => {}} />)
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-retry') !== null)
    press(view, 'ah-retry')
    await until(() => find(view, 'ah-push') !== null)
    expect(find(view, 'ah-push')?.textContent).toBe('Put 2 on My list')
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    const sent = patches().map((r) =>
      JSON.parse(r.body ?? '').items.map((i: { description: string }) => i.description),
    )
    expect(sent.at(-1)).toEqual(['item 25', 'item 26'])
    expect(sent.flat().filter((d: string) => d === 'item 0')).toHaveLength(1)
    view.unmount()
  })

  test('an answer that lands after the sheet closed writes and sends nothing', async () => {
    state.stored = LINKED
    let release: (response: AhResponse) => void = () => {}
    state.answer = (request) =>
      request.method === 'PATCH'
        ? (new Promise<AhResponse>((resolve) => {
            release = resolve
          }) as unknown as AhResponse)
        : TOKEN
    const view = mount(<NaarAhSheet items={items(30)} onClose={() => {}} />)
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => patches().length === 1)
    // Closed mid-push, then Unlink or sign-out clears the Keychain.
    view.unmount()
    state.stored = null
    await act(async () => release({ status: 401, body: {} }))
    await settle()
    // No refresh, no second batch, and no session written back.
    expect(state.requests.filter((r) => r.url.endsWith('/refresh'))).toEqual([])
    expect(patches()).toHaveLength(1)
    expect(state.stored).toBeNull()
  })

  test('after a new login, only what AH did not take is sent', async () => {
    state.stored = LINKED
    let patched = 0
    state.answer = (request) => {
      if (request.url.endsWith('/auth/token')) return TOKEN
      if (request.url.endsWith('/refresh')) return { status: 401, body: {} }
      patched += 1
      return patched === 2 ? { status: 401, body: {} } : { status: 200, body: {} }
    }
    const view = mount(<NaarAhSheet items={items(27)} onClose={() => {}} />)
    await until(() => find(view, 'ah-push') !== null)
    press(view, 'ah-push')
    await until(() => find(view, 'ah-relogin') !== null)
    press(view, 'ah-relogin')
    press(view, 'ah-login')
    await until(() => find(view, 'ah-push') !== null)
    expect(find(view, 'ah-push')?.textContent).toBe('Put 2 on My list')
    press(view, 'ah-push')
    await until(() => find(view, 'ah-done') !== null)
    expect(JSON.parse(patches().at(-1)?.body ?? '').items).toHaveLength(2)
    view.unmount()
  })

  test('a browser login that ends after the sheet closed links nothing', async () => {
    let finish: (result: { type: string; url?: string }) => void = () => {}
    state.authPending = new Promise((resolve) => {
      finish = resolve
    })
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-login') !== null)
    press(view, 'ah-login')
    view.unmount()
    await act(async () =>
      finish({ type: 'success', url: 'appie://login-exit?code=late' }),
    )
    await settle()
    expect(state.requests).toEqual([])
    expect(state.stored).toBeNull()
  })

  test('nothing unchecked: nothing to send', async () => {
    state.stored = LINKED
    const view = mount(<NaarAhSheet items={[]} onClose={() => {}} />)
    await until(() => find(view, 'ah-nothing') !== null)
    expect((find(view, 'ah-push') as HTMLButtonElement).disabled).toBe(true)
    view.unmount()
  })

  test('Unlink asks first, then forgets the login', async () => {
    state.stored = LINKED
    const view = mount(<NaarAhSheet items={items(1)} onClose={() => {}} />)
    await until(() => find(view, 'ah-unlink') !== null)
    press(view, 'ah-unlink')
    expect(state.stored).not.toBeNull()
    await act(async () => state.confirm?.())
    await until(() => find(view, 'ah-login') !== null)
    expect(state.stored).toBeNull()
    view.unmount()
  })
})
