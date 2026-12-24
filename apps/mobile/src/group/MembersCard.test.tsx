// @vitest-environment jsdom
/** Who is in the Current Group, on the Groups screen (APP-1262). */
import { createElement, type ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../testing/dom'
import { MembersCard, manageMembersUrl } from './MembersCard'

type Member = {
  userId: string
  name: string
  imageUrl?: string
  role: 'admin' | 'member'
}
const state = vi.hoisted(() => ({
  members: undefined as Member[] | undefined,
  me: { _id: 'u1' } as { _id: string } | null | undefined,
  opened: [] as string[],
}))

vi.mock('react-native', () => {
  const el =
    (tag: string) =>
    ({ children, testID }: { children?: ReactNode; testID?: string }) =>
      createElement(tag, { 'data-testid': testID }, children)
  return {
    StyleSheet: { create: (s: unknown) => s },
    Text: el('span'),
    View: el('div'),
  }
})
vi.mock('expo-image', () => ({
  Image: ({ source, testID }: { source: { uri: string }; testID: string }) =>
    createElement('img', { src: source.uri, 'data-testid': testID }),
}))
vi.mock('../convex/api', () => ({ api: { groups: { members: '' } } }))
vi.mock('../convex/queries', () => ({ useQuery: () => state.members }))
vi.mock('../auth/useViewer', () => ({ useViewer: () => state.me }))
vi.mock('./GroupProvider', () => ({
  useGroup: () => ({ group: { _id: 'g-jansen', slug: 'jansen' } }),
}))
vi.mock('../feedback/openWebPage', () => ({
  openWebPage: async (url: string) => {
    state.opened.push(url)
  },
}))
vi.mock('../i18n', async () => {
  const { en } = await import('../i18n/messages/en')
  return { useI18n: () => ({ t: en, locale: 'en' }) }
})
vi.mock('../theme/icons', () => ({ UI_ICONS: { ExternalLink: () => null } }))
vi.mock('../theme/tokens', () => ({
  SIZE: { tileM: 36 },
  TYPE: {},
  useTokens: () => ({}),
}))
vi.mock('../ui/inset-list', () => ({
  InsetList: ({ children }: { children: ReactNode }) =>
    createElement('ul', null, children),
  InsetRow: (props: {
    testID: string
    title: string
    subtitle?: string
    accessibilityLabel?: string
    leading?: ReactNode
    onPress?: () => void
  }) =>
    createElement(
      'li',
      {
        'data-testid': props.testID,
        'aria-label': props.accessibilityLabel,
        onClick: props.onPress,
      },
      props.leading,
      createElement('b', null, props.title),
      props.subtitle ? createElement('i', null, props.subtitle) : null,
    ),
}))

const find = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${id}"]`)

beforeEach(() => {
  state.members = [
    {
      userId: 'u1',
      name: 'Anna',
      imageUrl: 'https://img.example/anna.png',
      role: 'admin',
    },
    { userId: 'u2', name: 'Bram', role: 'member' },
  ]
  state.me = { _id: 'u1' }
  state.opened = []
})

test('lists each Member with their photo or initials, You and Admin', () => {
  const { container } = mount(createElement(MembersCard))
  const anna = find(container, 'member-u1')
  const bram = find(container, 'member-u2')

  expect(anna?.querySelector('img')?.getAttribute('src')).toBe(
    'https://img.example/anna.png',
  )
  expect(anna?.querySelector('i')?.textContent).toBe('You · Admin')
  expect(anna?.getAttribute('aria-label')).toBe('Anna, You, Admin')

  expect(find(bram as HTMLElement, 'member-initials')?.textContent).toBe('B')
  expect(bram?.querySelector('i')).toBeNull()
})

test("sends role changes to the web, for the phone's own Group (APP-2119)", () => {
  const { container } = mount(createElement(MembersCard))
  find(container, 'manage-members-on-web')?.click()
  expect(state.opened).toEqual([manageMembersUrl('g-jansen')])
  expect(manageMembersUrl('g-jansen')).toMatch(
    /^https:\/\/.+\/group-settings\?group=g-jansen$/,
  )
})

test('while the Members load, only the way to the web shows', () => {
  state.members = undefined
  const { container } = mount(createElement(MembersCard))
  expect(container.querySelectorAll('li')).toHaveLength(1)
  expect(find(container, 'manage-members-on-web')).not.toBeNull()
})
