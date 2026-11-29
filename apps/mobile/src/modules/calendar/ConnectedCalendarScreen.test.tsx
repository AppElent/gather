// @vitest-environment jsdom
/**
 * The header menu's Add event (APP-625) opens the floating button's composer:
 * the one `AddEvent`, never a second. The screen, the composer and the editor
 * are stand-ins that show what Calendar hands them.
 */

import { act, createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'

import { mount } from '../../testing/dom'

const state = vi.hoisted(() => ({
  draft: null as null | { status: string },
  mutate: vi.fn(),
  showUndo: vi.fn(),
}))

vi.mock('react-native', () => ({ Alert: { alert: vi.fn() } }))
vi.mock('../../observability/native-presentation', () => ({
  showAlert: vi.fn(),
  usePrompt: () => vi.fn(),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: { itemCompleted: vi.fn(), actionFailed: vi.fn() },
}))
vi.mock('../../ui/undo-toast', () => ({
  useUndoToast: () => ({ show: state.showUndo, toast: null }),
}))
vi.mock('../tasks/taskDates', () => ({ dueLabel: (date: string) => date }))
vi.mock('../tasks/completeTask', () => ({ askCompleteSubtasks: vi.fn() }))
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_1' }) }))
vi.mock('convex/react', () => ({
  useMutation: () => state.mutate,
  useAction: () => vi.fn(),
}))
const push = vi.fn()
vi.mock('expo-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('../../convex/api', () => ({
  api: new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) }),
}))
vi.mock('../../convex/queries', () => ({ useQuery: () => undefined }))
vi.mock('../../feedback/confirmDestructive', () => ({
  confirmDestructive: vi.fn(),
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { _id: 'group_1', slug: 'home' } }),
}))
vi.mock('../../i18n', () => ({
  useI18n: () => ({ t: en, locale: 'en' }),
  fmt: (s: string) => s,
}))
vi.mock('./useCalendarData', () => ({
  useCalendarData: () => ({
    sources: [],
    calendars: [],
    people: [],
    preferencesReady: true,
    view: 'week',
    hiddenCalendarIds: [],
    onEvents: () => {},
  }),
}))
vi.mock('./useCalendarEditor', () => ({
  useCalendarEditor: () => ({
    get draft() {
      return state.draft
    },
    openEdit: () => {
      state.draft = { status: 'editing' }
    },
    resume: () => {},
    discard: () => {},
  }),
}))
vi.mock('./CalendarEventSource', () => ({ CalendarEventSource: () => null }))
vi.mock('./CalendarFilters', () => ({ CalendarFilters: () => null }))
vi.mock('./CalendarManagementSheet', () => ({
  CalendarManagementSheet: () => null,
}))
vi.mock('./CalendarEditor', () => ({
  CalendarEditor: () => createElement('div', { 'data-testid': 'editor' }),
}))
vi.mock('./CalendarScreen', () => ({
  CalendarScreen: (props: {
    onAddEvent: () => void
    onEvent: (event: unknown) => void
    onToggleTask: (task: unknown) => void
  }) =>
    createElement(
      'div',
      null,
      createElement('button', {
        type: 'button',
        'data-testid': 'menu-add-event',
        onClick: props.onAddEvent,
      }),
      createElement('button', {
        type: 'button',
        'data-testid': 'open-event',
        onClick: () => props.onEvent({ id: 'event_1' }),
      }),
      createElement('button', {
        type: 'button',
        'data-testid': 'toggle-task',
        onClick: () =>
          props.onToggleTask({
            id: 'task_1',
            listId: 'list_1',
            title: 'Bin out',
            dueDate: '2026-11-27',
            done: false,
            repeats: false,
          }),
      }),
      createElement('button', {
        type: 'button',
        'data-testid': 'open-read-only-event',
        onClick: () =>
          props.onEvent({
            id: 'event_2:2026-12-09',
            eventId: 'event_2',
            occurrenceDate: '2026-12-09',
            readOnly: true,
          }),
      }),
    ),
}))
vi.mock('./AddEventComposer', () => ({
  AddEvent: (props: {
    open: boolean
    hidden: boolean
    onOpenChange: (open: boolean) => void
  }) =>
    createElement(
      'div',
      null,
      props.open
        ? createElement(
            'button',
            {
              type: 'button',
        'data-testid': 'composer',
              onClick: () => props.onOpenChange(false),
            },
          )
        : props.hidden
          ? null
          : createElement('button', {
              type: 'button',
        'data-testid': 'add-event',
              onClick: () => props.onOpenChange(true),
            }),
    ),
}))

const { ConnectedCalendarScreen } = await import('./ConnectedCalendarScreen')

const press = (container: HTMLElement, testId: string) =>
  act(() => {
    container.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!.click()
  })
const count = (container: HTMLElement, testId: string) =>
  container.querySelectorAll(`[data-testid="${testId}"]`).length

beforeEach(() => {
  state.draft = null
  state.mutate.mockReset()
  state.showUndo.mockReset()
})

test('a repeating task ticked off offers the same undo as in Tasks', async () => {
  state.mutate.mockResolvedValueOnce({
    completionId: 'completion_1',
    dueDate: '2026-12-04',
  })
  const { container, unmount } = mount(createElement(ConnectedCalendarScreen))
  press(container, 'toggle-task')
  await act(async () => {})
  expect(state.showUndo).toHaveBeenCalledTimes(1)
  const toast = state.showUndo.mock.calls[0][0]
  expect(toast.message).toBe(en.tasks.repeat.completed)
  state.mutate.mockResolvedValueOnce(null)
  await act(async () => toast.undo.onPress())
  expect(state.mutate).toHaveBeenLastCalledWith({
    completionId: 'completion_1',
    groupSlug: 'home',
  })
  unmount()
})

test('a second tap on a task ring waits for the first to land', async () => {
  let land = () => {}
  state.mutate.mockImplementation(
    () => new Promise<void>((resolve) => (land = resolve)),
  )
  const { container, unmount } = mount(createElement(ConnectedCalendarScreen))
  press(container, 'toggle-task')
  press(container, 'toggle-task')
  expect(state.mutate).toHaveBeenCalledTimes(1)
  await act(async () => land())
  press(container, 'toggle-task')
  expect(state.mutate).toHaveBeenCalledTimes(2)
  unmount()
})

test('the menu opens the add button’s composer, once', () => {
  const { container, unmount } = mount(createElement(ConnectedCalendarScreen))
  expect(count(container, 'composer')).toBe(0)

  press(container, 'menu-add-event')
  expect(count(container, 'composer')).toBe(1)
  expect(count(container, 'add-event')).toBe(0)

  // Chosen again while it is open, it is still the one composer.
  press(container, 'menu-add-event')
  expect(count(container, 'composer')).toBe(1)

  // Closed, the floating button is back and opens the same composer.
  press(container, 'composer')
  expect(count(container, 'add-event')).toBe(1)
  press(container, 'add-event')
  expect(count(container, 'composer')).toBe(1)
  unmount()
})

test('the menu does nothing while the full editor is up', () => {
  const { container, unmount } = mount(createElement(ConnectedCalendarScreen))
  press(container, 'open-event')
  expect(count(container, 'editor')).toBe(1)

  press(container, 'menu-add-event')
  expect(count(container, 'composer')).toBe(0)
  unmount()
})

// A subscribed calendar's event opens to be read, never in the editor
// (APP-332).
test('a read-only event opens its own screen, not the editor', () => {
  push.mockClear()
  const { container, unmount } = mount(createElement(ConnectedCalendarScreen))
  press(container, 'open-read-only-event')
  expect(count(container, 'editor')).toBe(0)
  expect(push).toHaveBeenCalledWith({
    pathname: '/all/calendar/[eventId]',
    params: { eventId: 'event_2', occurrenceDate: '2026-12-09' },
  })
  unmount()
})
