// @vitest-environment jsdom
/**
 * A waiting grocery item's two actions on the phone (APP-987): what each
 * writes, what its Undo writes, and that Repeat's Never on one is its Stop
 * repeating.
 */
import { act } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { mount } from '../../testing/dom'
import { useTaskSheets } from './taskMenu'
import type { Task } from './types'
import { useWaitingActions } from './waiting'

const mocks = vi.hoisted(() => ({
  actions: {
    bringForward: vi.fn(async () => true),
    stopRepeating: vi.fn(async () => undefined),
    waitAgain: vi.fn(async () => undefined),
  },
  announceMove: vi.fn(),
  writeFailed: vi.fn(),
  lists: [] as { _id: string; grocery: boolean }[],
  repeatSheet: { onNever: undefined as undefined | (() => void) },
}))

vi.mock('expo-router', () => ({ useIsFocused: () => false }))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: vi.fn(),
}))
vi.mock('../../feedback/haptics', () => ({ haptics: { itemSaved: vi.fn() } }))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { slug: 'h', timeZone: 'Europe/Amsterdam' } }),
}))
vi.mock('../../i18n', async () => {
  const { en: t } = await import('../../i18n/messages/en')
  return {
    fmt: (text: string, values: Record<string, string>) =>
      text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? ''),
    useI18n: () => ({ t, locale: 'en' }),
  }
})
vi.mock('../../ui/undo-toast', () => ({
  useUndoToast: () => ({ show: vi.fn(), toast: null }),
}))
vi.mock('./completeTask', () => ({ useCompleteTask: vi.fn() }))
vi.mock('./DueTimeSheet', () => ({ DueTimeSheet: vi.fn() }))
vi.mock('./ReminderSheet', () => ({ ReminderSheet: vi.fn() }))
vi.mock('./RepeatSheet', () => ({
  RepeatSheet: (props: { onNever?: () => void }) => {
    mocks.repeatSheet.onNever = props.onNever
    return 'repeat sheet'
  },
}))
vi.mock('./sections', () => ({ MoveToSectionSheet: vi.fn() }))
vi.mock('./sheets', () => ({ DueDateSheet: vi.fn() }))
vi.mock('./store', () => ({
  announceMove: mocks.announceMove,
  onMoved: vi.fn(() => () => {}),
  onOccurrenceCompleted: vi.fn(),
  takeMove: vi.fn(),
  useTaskActions: () => mocks.actions,
  useTaskLists: () => mocks.lists,
}))
vi.mock('./taskDates', () => ({ dueLabel: vi.fn() }))
vi.mock('./writeFailed', () => ({ useWriteFailed: () => mocks.writeFailed }))

const MONTHLY = { mode: 'fixed', unit: 'month', every: 1, monthDay: 31 } as const

const coffee = {
  id: 'koffie',
  title: 'Koffie',
  done: false,
  labels: [],
  order: 0,
  listId: 'groceries',
  dueDate: '2026-11-30',
  repeat: MONTHLY,
  everChecked: true,
} as unknown as Task

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
  mocks.lists = [
    { _id: 'groceries', grocery: true },
    { _id: 'chores', grocery: false },
  ]
  mocks.repeatSheet.onNever = undefined
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

function actions() {
  const probe: { current?: ReturnType<typeof useWaitingActions> } = {}
  function Probe() {
    probe.current = useWaitingActions()
    return null
  }
  const view = mount(<Probe />)
  return { probe, unmount: view.unmount }
}

test('Put on the list now brings it forward; Undo waits for the same date and rule', async () => {
  const { probe, unmount } = actions()
  const news = await probe.current?.bringBack(coffee)
  expect(mocks.actions.bringForward).toHaveBeenCalledWith('koffie')
  expect(news?.message).toBe('Koffie is back on the list')
  news?.undo()
  expect(mocks.actions.waitAgain).toHaveBeenCalledWith('koffie', {
    dueDate: '2026-11-30',
    repeat: MONTHLY,
  })
  unmount()
})

test('Stop repeating checks it off without a rule; Undo reopens it waiting', async () => {
  const { probe, unmount } = actions()
  const news = await probe.current?.stop(coffee)
  expect(mocks.actions.stopRepeating).toHaveBeenCalledWith('koffie')
  expect(news?.message).toBe('Koffie no longer repeats')
  news?.undo()
  expect(mocks.actions.waitAgain).toHaveBeenCalledWith('koffie', {
    dueDate: '2026-11-30',
    repeat: MONTHLY,
    reopen: true,
  })
  unmount()
})

test('an item that does not wait (any more) is left alone', async () => {
  const { probe, unmount } = actions()
  const due = { ...coffee, dueDate: '2026-11-20' }
  const never = { ...coffee, everChecked: false }
  expect(await probe.current?.bringBack(due)).toBeNull()
  expect(await probe.current?.stop(never)).toBeNull()
  expect(mocks.actions.bringForward).not.toHaveBeenCalled()
  expect(mocks.actions.stopRepeating).not.toHaveBeenCalled()
  unmount()
})

test('a failed write says so and gives no undo', async () => {
  mocks.actions.bringForward.mockRejectedValueOnce(new Error('offline'))
  const { probe, unmount } = actions()
  expect(await probe.current?.bringBack(coffee)).toBeNull()
  expect(mocks.writeFailed).toHaveBeenCalled()
  unmount()
})

function repeatSheetFor(task: Task) {
  let onAction = (_task: Task, _action: string) => {}
  function Screen() {
    const sheets = useTaskSheets({ tasks: [task] })
    onAction = sheets.onAction
    return sheets.sheets
  }
  const view = mount(<Screen />)
  act(() => onAction(task, 'repeat'))
  return view
}

test("Repeat's Never on a waiting grocery item stops it repeating", async () => {
  const view = repeatSheetFor(coffee)
  expect(mocks.repeatSheet.onNever).toBeTypeOf('function')
  await act(async () => mocks.repeatSheet.onNever?.())
  expect(mocks.actions.stopRepeating).toHaveBeenCalledWith('koffie')
  expect(mocks.announceMove).toHaveBeenCalledWith(
    expect.objectContaining({
      taskId: 'koffie',
      message: 'Koffie no longer repeats',
    }),
  )
  view.unmount()
})

test("Repeat's Never clears the rule as before off Groceries, or once it is due", () => {
  const chore = { ...coffee, listId: 'chores' }
  repeatSheetFor(chore).unmount()
  expect(mocks.repeatSheet.onNever).toBeUndefined()
  repeatSheetFor({ ...coffee, dueDate: '2026-11-20' }).unmount()
  expect(mocks.repeatSheet.onNever).toBeUndefined()
})
