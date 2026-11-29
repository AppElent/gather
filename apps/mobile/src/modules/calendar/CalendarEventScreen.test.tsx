// @vitest-environment jsdom
/** Edit comes back on the draft a share closed, a copy included (APP-622). */
import { act, createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { closeOpenSheets, openSheet } from '../../components/openSheets'
import { mount } from '../../testing/dom'
import { forgetDrafts } from '../../ui/composer-drafts'
import { CalendarEventScreen } from './CalendarEventScreen'

type Props = Record<string, unknown> & { children?: ReactNode }
type Draft = { draftId: string; status: string; eventId: string | null }

const state = vi.hoisted(() => ({
  draft: null as Draft | null,
  dirty: true,
  edit: () => {},
  closeEditor: () => {},
  openEdit: vi.fn(),
  resume: vi.fn(),
  readOnly: false,
  reminder: { setting: null, personDefault: 15, assigned: true } as {
    setting: number | 'off' | null
    personDefault: number | 'off'
    assigned: boolean
  },
  allDay: false,
  openReminder: () => {},
  choose: (_: number | 'off') => {},
  setReminder: vi.fn(async (_: unknown) => null),
}))

vi.mock('react-native', async () => {
  const h = (await import('react')).createElement
  const box = ({ children, testID }: Props) =>
    h('div', { 'data-testid': testID }, children)
  return {
    View: box,
    Text: box,
    ScrollView: box,
    Pressable: ({ onPress }: Props) => {
      state.edit = onPress as () => void
      return null
    },
    StyleSheet: { create: <T,>(styles: T) => styles, hairlineWidth: 1 },
  }
})
vi.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}))
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'u1' }) }))
vi.mock('@gather/core/calendar', () => ({
  normalizeCalendarEvent: (event: unknown) => event,
}))
vi.mock('../../convex/api', () => ({
  api: new Proxy({}, { get: () => new Proxy({}, { get: (_, key) => key }) }),
}))
vi.mock('../../convex/queries', () => ({
  useQuery: (name: string) =>
    name === 'members'
      ? []
      : name === 'reminder'
        ? state.reminder
        : {
            _id: 'e1',
            title: '',
            date: '2026-11-23',
            assigneeIds: [],
            allDay: state.allDay,
            calendarName: 'School holidays',
            readOnly: state.readOnly || undefined,
          },
  usePaginatedQuery: () => ({ results: [] }),
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({ group: { _id: 'g1', slug: 'home' } }),
}))
vi.mock('../../i18n', async () => {
  const { en } = await import('../../i18n/messages/en')
  const { fmt } = await import('@gather/core/i18n')
  return { useI18n: () => ({ t: en, locale: 'en' }), fmt }
})
vi.mock('../../search/recentRecordsStore', () => ({ useRecordRecent: vi.fn() }))
vi.mock('../../theme/tokens', () => ({
  RADIUS: {},
  TYPE: {},
  useTokens: () => ({ tintOf: () => ({}) }),
}))
vi.mock('../../features/notifications/event-reminder-sheet', () => ({
  EventReminderSheet: ({ onChoose }: Props) => {
    state.choose = onChoose as (choice: number | 'off') => void
    return null
  },
}))
vi.mock('../../observability/native-presentation', () => ({
  showAlert: vi.fn(),
}))
vi.mock('../../ui/inset-list', () => ({
  InsetList: ({ children }: Props) => children,
  InsetRow: ({ onPress }: Props) => {
    state.openReminder = onPress as () => void
    return null
  },
}))
vi.mock('../../ui/section-label', () => ({ SectionLabel: () => null }))
vi.mock('convex/react', () => ({
  useMutation: () => ({ withOptimisticUpdate: () => state.setReminder }),
}))
vi.mock('./calendarDraft', () => ({ isDraftDirty: () => state.dirty }))
vi.mock('./useCalendarEditor', () => ({ useCalendarEditor: () => state }))
vi.mock('./CalendarRepeatField', () => ({
  useRepeatSummary: () => ({ summary: () => 'Weekly' }),
}))
vi.mock('./CalendarEditor', () => ({
  CalendarEditor: ({ onClose }: Props) => {
    state.closeEditor = onClose as () => void
    return null
  },
}))

const press = () => act(() => state.edit())

/** The editor is on `draftId` when a share closes it, leaving `status`. */
async function editAndShare(draftId: string, status: string) {
  const view = mount(createElement(CalendarEventScreen, { eventId: 'e1' }))
  state.draft = { draftId: 'edit:e1', status: 'editing', eventId: 'e1' }
  press()
  state.draft = { draftId, status: 'editing', eventId: null }
  view.rerender(createElement(CalendarEventScreen, { eventId: 'e1' }))
  const sheet = openSheet(() => {
    state.draft = state.draft && { ...state.draft, status }
    act(() => state.closeEditor())
    sheet.closed()
  })
  await closeOpenSheets()
  state.openEdit.mockClear()
  state.resume.mockClear()
  return view
}

afterEach(() => {
  forgetDrafts()
  state.dirty = true
  state.readOnly = false
  state.edit = () => {}
})

// A subscribed calendar's event (APP-332) says where it is from and has no
// Edit.
test('a read-only event shows its source and no Edit', () => {
  state.readOnly = true
  const view = mount(createElement(CalendarEventScreen, { eventId: 'e1' }))
  const strip = view.container.querySelector(
    '[data-testid="calendar-event-read-only"]',
  )
  expect(strip?.textContent).toBe('From School holidays · read only')
  press()
  expect(state.openEdit).not.toHaveBeenCalled()
  view.unmount()
})

test('a copy a share closed is resumed, once', async () => {
  const view = await editAndShare('create:1', 'dismissed')
  press()
  expect(state.resume).toHaveBeenCalledOnce()
  expect(state.openEdit).not.toHaveBeenCalled()
  press()
  expect(state.openEdit).toHaveBeenCalledOnce()
  view.unmount()
})

test('one whose save failed since is shown as it is', async () => {
  const view = await editAndShare('edit:e1', 'error')
  press()
  expect(state.resume).not.toHaveBeenCalled()
  expect(state.openEdit).not.toHaveBeenCalled()
  view.unmount()
})

test('a saved or untouched draft opens the event afresh', async () => {
  const saved = await editAndShare('edit:e1', 'dismissed')
  state.draft = null
  press()
  expect(state.openEdit).toHaveBeenCalledOnce()
  saved.unmount()

  state.dirty = false
  const untouched = await editAndShare('edit:e1', 'dismissed')
  press()
  expect(state.openEdit).toHaveBeenCalledOnce()
  untouched.unmount()
})

describe('the Reminder row (APP-333)', () => {
  const choose = (choice: number | 'off') => {
    const view = mount(createElement(CalendarEventScreen, { eventId: 'e1' }))
    act(() => state.openReminder())
    act(() => state.choose(choice))
    view.unmount()
    return state.setReminder.mock.calls.at(-1)?.[0]
  }
  afterEach(() => {
    state.setReminder.mockClear()
    state.allDay = false
  })

  test('somebody on it choosing their default again follows the default', () => {
    state.reminder = { setting: 5, personDefault: 15, assigned: true }
    expect(choose(15)).toMatchObject({ minutes: null })
  })

  test('somebody not on it keeps 15 minutes as chosen', () => {
    state.reminder = { setting: null, personDefault: 15, assigned: false }
    expect(choose(15)).toMatchObject({ minutes: 15 })
    expect(choose('off')).toMatchObject({ minutes: 'off' })
  })

  test('an all-day event keeps None as chosen: a timed occurrence would remind', () => {
    state.allDay = true
    state.reminder = { setting: 30, personDefault: 15, assigned: true }
    expect(choose('off')).toMatchObject({ minutes: 'off' })
    expect(choose(1440)).toMatchObject({ minutes: 1440 })
  })

  test('somebody on it with no default keeps Off as the default', () => {
    state.reminder = { setting: 30, personDefault: 'off', assigned: true }
    expect(choose('off')).toMatchObject({ minutes: null })
    state.reminder = { setting: null, personDefault: 15, assigned: true }
    expect(choose('off')).toMatchObject({ minutes: 'off' })
  })
})
