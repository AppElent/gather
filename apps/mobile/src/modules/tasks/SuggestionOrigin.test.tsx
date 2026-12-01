// @vitest-environment jsdom
/**
 * A grocery item's "From Maybe needed" words (APP-569): the adder's name only
 * when another Member added it, none for somebody the Group no longer knows,
 * and nothing for an item from anywhere else. React Native, Convex and the
 * theme are replaced; the hook and the line are real.
 */
import type { ReactNode } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import { mount, settle } from '../../testing/dom'
import { SuggestionOrigin, useSuggestionOrigin } from './SuggestionOrigin'
import type { Task } from './types'

const state = vi.hoisted(() => ({ me: 'u-me' as string | undefined }))

vi.mock('react-native', async () => {
  const React = await import('react')
  const dom =
    (tag: string) =>
    ({ children, testID }: { children?: ReactNode; testID?: string }) =>
      React.createElement(tag, { 'data-testid': testID }, children)
  return {
    View: dom('div'),
    Text: dom('span'),
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('../../convex/api', () => ({ api: { users: { me: 'users:me' } } }))
vi.mock('../../convex/queries', () => ({
  useQuery: () => (state.me ? { _id: state.me } : undefined),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  return {
    useI18n: () => ({ t: en, locale: 'en' }),
    fmt: (text: string, values: Record<string, string>) =>
      text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? ''),
  }
})
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({
  TYPE: { footnoteStrong: {} },
  useTokens: () => ({ accentText: '#a0522d' }),
}))
vi.mock('./assignee', () => ({
  useTaskPeople: () => ({
    byId: new Map([
      ['u-me', { id: 'u-me', name: 'Eric', initial: 'E' }],
      ['u-sanne', { id: 'u-sanne', name: 'Sanne', initial: 'S' }],
    ]),
  }),
}))

const item = (createdBy?: string): Task => ({
  id: 'melk',
  listId: 'list',
  title: 'Melk',
  done: false,
  labels: [],
  order: 0,
  addedVia: 'suggestion',
  ...(createdBy ? { createdBy } : {}),
})

/** The line as a list draws it: the hook's words in `SuggestionOrigin`. */
function Line({ task }: { task: Task }) {
  const text = useSuggestionOrigin()(task)
  return text ? <SuggestionOrigin taskId={task.id} text={text} /> : null
}

async function line(task: Task) {
  const view = mount(<Line task={task} />)
  await settle()
  const text = view.container.querySelector('[data-testid="origin-melk"]')
    ?.textContent
  view.unmount()
  return text
}

beforeEach(() => {
  state.me = 'u-me'
})

test('an item the viewer added says only where it came from', async () => {
  expect(await line(item('u-me'))).toBe('From Maybe needed')
})

test('an item another Member added names them', async () => {
  expect(await line(item('u-sanne'))).toBe('From Maybe needed · Sanne')
})

test('somebody no longer in the Group goes unnamed', async () => {
  expect(await line(item('u-gone'))).toBe('From Maybe needed')
})

test('before the viewer is known, nobody is named', async () => {
  state.me = undefined
  expect(await line(item('u-sanne'))).toBe('From Maybe needed')
})

test('an item from anywhere else has no line', async () => {
  expect(await line({ ...item('u-sanne'), addedVia: undefined })).toBeUndefined()
})
