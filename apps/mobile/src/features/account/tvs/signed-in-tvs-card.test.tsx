// @vitest-environment jsdom
/**
 * The Gather TV card under Devices (APP-1006): hidden without TVs, one row per
 * TV, and Sign out confirms with the TV's name before it signs it out. React
 * Native is replaced by plain elements; Convex and the alert are spies.
 */
import { en as coreEn } from '@gather/core/messages'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { mount, settle } from '../../../testing/dom'

const state = vi.hoisted(() => ({
  tvs: undefined as unknown,
  revoke: vi.fn(),
  confirm: vi.fn(),
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const View = ({ children, testID, accessibilityLabel, onPress }: Props) =>
    h(
      onPress ? 'button' : 'div',
      {
        'data-testid': testID as string | undefined,
        'aria-label': accessibilityLabel as string | undefined,
        onClick: onPress as (() => void) | undefined,
      },
      children as ReactNode,
    )
  return {
    View,
    Pressable: View,
    Text: ({ children }: Props) => h('span', null, children as ReactNode),
    StyleSheet: { create: <T,>(s: T) => s, hairlineWidth: 1 },
  }
})
vi.mock('convex/react', () => ({ useMutation: () => state.revoke }))
vi.mock('../../../convex/api', () => ({
  api: { tvGrants: { list: 'tvGrants:list', revoke: 'tvGrants:revoke' } },
}))
vi.mock('../../../convex/queries', () => ({ useLiveQuery: () => state.tvs }))
vi.mock('../../../feedback/confirmDestructive', () => ({
  confirmDestructive: state.confirm,
}))
vi.mock('../../../components/SettingsCard', async () => {
  const React = await import('react')
  return {
    SettingsCard: ({ title, description, children }: Record<string, ReactNode>) =>
      React.createElement('section', null, title, description, children),
  }
})
vi.mock('lucide-react-native/icons/tv-minimal', () => ({ default: () => null }))
vi.mock('../../../theme/glyph', () => ({ glyph: () => () => null }))
vi.mock('../../../theme/tokens', () => ({ TYPE: {}, useTokens: () => ({}) }))
vi.mock('../../../i18n', async () => ({
  useI18n: () => ({
    t: {
      account: { tvs: coreEn.settings.signedInTvs },
      common: { actions: { cancel: 'Cancel' } },
    },
    locale: 'en',
  }),
  fmt: (await import('@gather/core/i18n')).fmt,
}))

import { SignedInTvsCard } from './signed-in-tvs-card'

const living = {
  grantId: 'tv_living',
  name: 'Woonkamer',
  createdAt: new Date(2026, 10, 24).getTime(),
  lastSeenAt: Date.now(),
}

beforeEach(() => {
  state.tvs = undefined
  state.revoke.mockReset()
  state.revoke.mockResolvedValue(null)
  state.confirm.mockReset()
})

describe('SignedInTvsCard', () => {
  test('renders nothing until the list answers, nor without TVs', () => {
    const view = mount(<SignedInTvsCard onError={vi.fn()} />)
    expect(view.container.textContent).toBe('')
    state.tvs = []
    view.rerender(<SignedInTvsCard onError={vi.fn()} />)
    expect(view.container.textContent).toBe('')
    view.unmount()
  })

  test('one row per TV, and Sign out asks first, naming it', async () => {
    state.tvs = [living]
    const view = mount(<SignedInTvsCard onError={vi.fn()} />)
    expect(view.container.textContent).toContain('Gather TV')
    expect(view.container.textContent).toContain('Woonkamer')
    expect(view.container.textContent).toContain('Signed in Nov 24 · Last used today')
    const button = view.container.querySelector(
      '[data-testid="account-revoke-tv-tv_living"]',
    ) as HTMLElement
    expect(button.getAttribute('aria-label')).toBe('Sign out of Woonkamer')
    button.click()
    expect(state.revoke).not.toHaveBeenCalled()
    expect(state.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Sign out of Woonkamer?', confirm: 'Sign out' }),
    )
    state.confirm.mock.calls[0][0].onConfirm()
    await settle()
    expect(state.revoke).toHaveBeenCalledWith({ grantId: 'tv_living' })
    view.unmount()
  })

  test('a failed sign-out shows the TV error line', async () => {
    state.tvs = [living]
    state.revoke.mockRejectedValue(new Error('offline'))
    const onError = vi.fn()
    const view = mount(<SignedInTvsCard onError={onError} />)
    ;(
      view.container.querySelector(
        '[data-testid="account-revoke-tv-tv_living"]',
      ) as HTMLElement
    ).click()
    state.confirm.mock.calls[0][0].onConfirm()
    await settle()
    expect(onError).toHaveBeenCalledWith(coreEn.settings.signedInTvs.failed)
    view.unmount()
  })
})
