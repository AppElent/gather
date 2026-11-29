// @vitest-environment jsdom
/**
 * Sending lines of a note to a list (APP-350): each line goes through the
 * Drop commit as a text Drop into the list picked, and the sheet offers the
 * Drop registry's destinations with the lists each writes into. React Native
 * is replaced by DOM stand-ins.
 */
import type { ReactNode } from 'react'
import { act } from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { dropTargetById, type NoteLineTarget } from '../../drop/dropTargets'
import { en } from '../../i18n/messages/en'
import { mount, settle } from '../../testing/dom'
import {
  type LineDestination,
  NoteLineSelect,
  SendLinesSheet,
  type SendResult,
  useSendNoteLines,
} from './SendLines'

const state = vi.hoisted(() => ({
  commit: vi.fn(),
  lists: [] as unknown[] | undefined,
  counts: [] as unknown[],
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID, accessibilityState }: Props) =>
      h(
        tag,
        {
          'data-testid': testID as string | undefined,
          'data-checked': (accessibilityState as { checked?: boolean })
            ?.checked,
        },
        children,
      )
  return {
    View: dom('div'),
    ScrollView: dom('div'),
    useWindowDimensions: () => ({ width: 390, height: 844 }),
    Text: dom('span'),
    ActivityIndicator: () => null,
    Pressable: ({ children, testID, onPress, accessibilityState }: Props) =>
      h(
        'button',
        {
          'data-testid': testID as string | undefined,
          'data-checked': String(
            (accessibilityState as { checked?: boolean })?.checked,
          ),
          onClick: onPress,
        },
        children,
      ),
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
vi.mock('expo-constants', () => ({ default: {} }))
vi.mock('convex/react', () => ({ useMutation: () => vi.fn() }))
vi.mock('../../convex/api', () => ({
  api: {
    taskLists: { list: 'taskLists.list', create: 'taskLists.create' },
    tasks: { openCounts: 'tasks.openCounts' },
  },
}))
vi.mock('../../convex/queries', () => ({
  useQuery: (name: string) =>
    name === 'taskLists.list' ? state.lists : state.counts,
}))
vi.mock('../../drop/useDropCommit', () => ({
  useDropCommit: () => state.commit,
}))
vi.mock('../buildModules', () => ({ moduleShown: () => true }))
vi.mock('../../i18n', async () => {
  const { en: t } = await import('../../i18n/messages/en')
  const { fmt } = await import('@gather/core/i18n')
  return { fmt, useI18n: () => ({ t, locale: 'en' }) }
})
vi.mock('../../observability/native-presentation', () => ({
  showAlert: () => {},
  usePrompt: () => () => {},
}))
vi.mock('../../observability/report', () => ({ reportError: () => {} }))
vi.mock('../../theme/icons', () => ({
  UI_ICONS: new Proxy({}, { get: () => () => null }),
  MODULE_ICONS: new Proxy({}, { get: () => () => null }),
}))
vi.mock('../../theme/tokens', () => ({
  RADIUS: {},
  SIZE: { hitMin: 44 },
  TYPE: new Proxy({}, { get: () => ({}) }),
  useTokens: () => tokens,
}))
vi.mock('../../components/NativeSheet', async () => {
  const React = await import('react')
  return {
    NativeSheet: ({ title, subtitle, children }: Record<string, ReactNode>) =>
      React.createElement(
        'section',
        { 'data-testid': 'sheet' },
        React.createElement('h2', null, title),
        React.createElement('p', null, subtitle),
        children,
      ),
  }
})

const tokens = new Proxy(
  { tintOf: () => ({ fill: 'fill', on: 'on', wash: 'wash' }) },
  {
    get: (target, key) =>
      key in target ? target[key as keyof typeof target] : String(key),
  },
) as never

const group = { _id: 'g1', slug: 'jansen' } as never
const groceries = dropTargetById('grocery-line') as NoteLineTarget
const tasks = dropTargetById('task-new') as NoteLineTarget

beforeEach(() => {
  state.commit.mockReset()
  state.lists = []
  state.counts = []
})

function sender() {
  const out: { send?: ReturnType<typeof useSendNoteLines> } = {}
  function Probe() {
    out.send = useSendNoteLines(group)
    return null
  }
  mount(<Probe />)
  const send = out.send
  if (!send) throw new Error('not mounted')
  return send
}

describe('sending lines', () => {
  test('each line goes to the picked list as a text Drop, in order', async () => {
    state.commit.mockImplementation(async () => ({
      ok: true,
      href: '/all/groceries?listId=l1',
    }))
    const send = sender()
    const destination: LineDestination = {
      target: groceries,
      listId: 'l1',
      listName: 'Albert Heijn',
    }
    const result = await send(destination, ['Sunscreen', 'Chargers', '2 kg flour'])
    expect(result).toEqual({ ok: true, sent: 3, href: '/all/groceries?listId=l1' })
    expect(state.commit.mock.calls.map(([input]) => input)).toEqual(
      ['Sunscreen', 'Chargers', '2 kg flour'].map((text) => ({
        target: groceries,
        drop: { kind: 'text', text },
        group,
        pick: { id: 'l1' },
      })),
    )
  })

  test('a failure stops the rest and says how many went before it', async () => {
    const boom = new Error('offline')
    state.commit
      .mockResolvedValueOnce({ ok: true, href: '/all/tasks/l2' })
      .mockRejectedValueOnce(boom)
    const send = sender()
    const result: SendResult = await send(
      { target: tasks, listId: 'l2', listName: 'Household' },
      ['one', 'two', 'three'],
    )
    expect(result).toEqual({ ok: false, sent: 1, error: boom })
    expect(state.commit).toHaveBeenCalledTimes(2)
  })
})

describe('choosing lines', () => {
  test('a circle before each line that can be sent; tapping it toggles', () => {
    const toggled: number[] = []
    const view = mount(
      <NoteLineSelect
        body={'## Packing\n- [ ] Sunscreen\nmilk'}
        selected={new Set([2])}
        onToggle={(index) => toggled.push(index)}
        tokens={tokens}
      />,
    )
    const q = (id: string) =>
      view.container.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
    expect(q('note-line-0')).toBeNull()
    expect(q('note-line-1')?.dataset.checked).toBe('false')
    expect(q('note-line-2')?.dataset.checked).toBe('true')
    act(() => q('note-line-1')?.click())
    expect(toggled).toEqual([1])
  })
})

describe('Send to…', () => {
  test('grocery lists under Groceries, other writable lists under Tasks', async () => {
    state.lists = [
      { _id: 'g', name: 'Albert Heijn', grocery: true, writable: true },
      { _id: 'h', name: 'Household', grocery: false, writable: true },
      { _id: 'n', name: 'From Todoist', grocery: false, writable: false },
    ]
    state.counts = [{ listId: 'h', open: 12 }]
    const picked: LineDestination[] = []
    const view = mount(
      <SendLinesSheet
        group={group}
        count={3}
        busy={null}
        onPick={(destination) => picked.push(destination)}
        onClose={() => {}}
      />,
    )
    await settle()
    const text = view.container.textContent ?? ''
    expect(text).toContain('Send 3 lines to…')
    expect(text).toContain(en.notes.lines.stay)
    expect(text.indexOf('Groceries')).toBeLessThan(text.indexOf('Tasks'))
    expect(text).toContain('12 open')
    expect(text).toContain(en.notes.lines.newList)
    expect(text).not.toContain('From Todoist')
    act(() =>
      view.container
        .querySelector<HTMLButtonElement>('[data-testid="note-lines-to-g"]')
        ?.click(),
    )
    expect(picked).toEqual([
      { target: groceries, listId: 'g', listName: 'Albert Heijn' },
    ])
  })
})
