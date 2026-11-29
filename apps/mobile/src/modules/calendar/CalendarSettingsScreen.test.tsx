// @vitest-environment jsdom
/**
 * "Calendar settings" (APP-627): the view it opens in, a switch per calendar
 * plus Manage, and whose events, all the Member's own in this Group.
 */
import type { ReactNode } from 'react'
import { act, createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { en } from '../../i18n/messages/en'
import { mount } from '../../testing/dom'

const state = vi.hoisted(() => ({
  preferences: undefined as unknown,
  menu: undefined as
    | {
        actions: { id: string; title: string; state: string }[]
        onPressAction: (event: { nativeEvent: { event: string } }) => void
      }
    | undefined,
  setPreferences: vi.fn(async (_args: unknown) => null),
  setVisibility: vi.fn(async (_args: unknown) => null),
  sheets: [] as string[],
  manageHidden: undefined as readonly string[] | undefined,
  filters: undefined as
    | {
        peopleFilter: { userIds: string[]; includeUnassigned: boolean } | null
        onPeople: (
          filter: { userIds: string[]; includeUnassigned: boolean } | null,
        ) => void
      }
    | undefined,
  manageVisibility: undefined as
    | ((id: string, visible: boolean) => void)
    | undefined,
}))

vi.mock('react-native', async () => {
  const React = await import('react')
  const h = React.createElement
  type Props = Record<string, unknown> & { children?: ReactNode }
  const dom =
    (tag: string) =>
    ({ children, testID }: Props) =>
      h(tag, { 'data-testid': testID as string | undefined }, children)
  return {
    View: dom('div'),
    Text: dom('span'),
    Switch: ({ testID, value, onValueChange }: Props) =>
      h('input', {
        type: 'checkbox',
        'data-testid': testID as string,
        checked: value as boolean,
        onChange: () => (onValueChange as (on: boolean) => void)(!value),
      }),
    StyleSheet: { create: <T,>(styles: T) => styles },
  }
})
vi.mock('@expo/ui/community/menu', () => ({
  MenuView: (props: {
    children: ReactNode
    actions: { id: string; title: string; state: string }[]
    onPressAction: (event: { nativeEvent: { event: string } }) => void
  }) => {
    state.menu = props
    return props.children
  },
}))
vi.mock('convex/react', () => ({
  useMutation: (ref: string) =>
    ref === 'setPreferences' ? state.setPreferences : state.setVisibility,
}))
vi.mock('../../convex/api', () => ({
  api: {
    calendar: {
      preferences: 'preferences',
      listCalendars: 'listCalendars',
      setPreferences: 'setPreferences',
      setCalendarVisibility: 'setCalendarVisibility',
    },
    groups: { members: 'members' },
  },
}))
vi.mock('../../convex/queries', () => ({
  useQuery: (ref: string) =>
    ref === 'preferences'
      ? state.preferences
      : [
          { userId: 'u1', name: 'Eric' },
          { userId: 'u2', name: 'Sanne' },
        ],
  usePaginatedQuery: () => ({
    status: 'Exhausted',
    results: [
      { _id: 'c1', name: 'Family', color: 'home' },
      { _id: 'c2', name: 'Football', color: 'money' },
    ],
  }),
}))
vi.mock('../../feedback/haptics', () => ({
  haptics: { selectionChanged: () => {}, actionFailed: () => {} },
}))
vi.mock('../../group/GroupProvider', () => ({
  useGroup: () => ({
    group: { slug: 'huize', name: 'Huize Jansen', timeZone: 'Europe/Amsterdam' },
  }),
}))
vi.mock('../../i18n', async () => {
  const { fmt } = await import('@gather/core/i18n')
  return { fmt, useI18n: () => ({ t: en, locale: 'en' }) }
})
vi.mock('../../theme/tokens', () => ({
  TYPE: { body: {} },
  useTokens: () => ({
    muted: '#666',
    surface2: '#eee',
    tintOf: () => ({ fill: '#0f0' }),
  }),
}))
vi.mock('../../ui/settings-page', async () => {
  const React = await import('react')
  const h = React.createElement
  return {
    SettingsPage: ({
      title,
      testID,
      children,
    }: {
      title: string
      testID: string
      children: ReactNode
    }) => h('main', { 'data-testid': testID }, h('h1', null, title), children),
    SettingsGroup: ({
      title,
      footer,
      children,
    }: {
      title: string
      footer?: string
      children: ReactNode
    }) =>
      h('section', null, h('h2', null, title), children, footer ? h('footer', null, footer) : null),
  }
})
vi.mock('../../ui/inset-list', async () => {
  const React = await import('react')
  const h = React.createElement
  return {
    InsetRow: ({
      title,
      trailing,
      testID,
      onPress,
    }: {
      title: string
      trailing?: ReactNode
      testID?: string
      onPress?: () => void
    }) =>
      h(
        'div',
        { 'data-testid': testID, onClick: onPress, role: 'row' },
        h('span', null, title),
        trailing,
      ),
  }
})
vi.mock('./CalendarFilters', () => ({
  CalendarFilters: (props: NonNullable<typeof state.filters>) => {
    state.filters = props
    state.sheets.push('people')
    return null
  },
}))
vi.mock('./CalendarManagementSheet', () => ({
  CalendarManagementSheet: (props: {
    hiddenCalendarIds: readonly string[]
    onVisibility: (id: string, visible: boolean) => void
  }) => {
    state.manageHidden = props.hiddenCalendarIds
    state.manageVisibility = props.onVisibility
    state.sheets.push('manage')
    return null
  },
}))

const { CalendarSettingsScreen, peopleFilterLabel, viewLabel } = await import(
  './CalendarSettingsScreen'
)

const byTestId = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`[data-testid="${id}"]`)

beforeEach(() => {
  state.preferences = {
    view: 'month',
    hiddenCalendarIds: ['c2'],
    peopleFilter: { userIds: ['u2'], includeUnassigned: true },
  }
  state.setPreferences.mockClear()
  state.setVisibility.mockClear()
  state.sheets = []
})

test('the page has its title, three sections and their footers', () => {
  const view = mount(createElement(CalendarSettingsScreen))
  const text = view.container.textContent ?? ''
  expect(view.container.querySelector('h1')?.textContent).toBe(
    'Calendar settings',
  )
  expect(
    [...view.container.querySelectorAll('h2')].map((each) => each.textContent),
  ).toEqual(['View', 'Calendars', 'People'])
  expect(text).toContain('The view you pick in the calendar is remembered too.')
  expect(text).toContain(
    'These choices are only for you, in Huize Jansen. Calendars and events are shared with your group.',
  )
  view.unmount()
})

test('Opens in shows the remembered view, and the picker saves another', () => {
  const view = mount(createElement(CalendarSettingsScreen))
  expect(byTestId(view.container, 'calendar-settings-view')?.textContent).toBe(
    'Opens inMonth',
  )
  expect(state.menu?.actions.map(({ id, state: on }) => [id, on])).toEqual([
    ['month', 'on'],
    ['week', 'off'],
    ['agenda', 'off'],
  ])
  act(() => state.menu?.onPressAction({ nativeEvent: { event: 'month' } }))
  // The view already set writes nothing.
  expect(state.setPreferences).not.toHaveBeenCalled()
  act(() => state.menu?.onPressAction({ nativeEvent: { event: 'agenda' } }))
  expect(state.setPreferences).toHaveBeenCalledWith({
    groupSlug: 'huize',
    view: 'agenda',
  })
  view.unmount()
})

/** Make `mock` hold each call until its release is called, in call order. */
function holdCalls(mock: typeof state.setPreferences) {
  const releases: (() => void)[] = []
  mock.mockImplementation(
    () =>
      new Promise((resolve) => {
        releases.push(() => resolve(null))
      }),
  )
  return releases
}

test('Week picked before preferences load is still saved', () => {
  state.preferences = undefined
  const view = mount(createElement(CalendarSettingsScreen))
  act(() => state.menu?.onPressAction({ nativeEvent: { event: 'week' } }))
  expect(state.setPreferences).toHaveBeenCalledWith({
    groupSlug: 'huize',
    view: 'week',
  })
  view.unmount()
})

test('a later view choice wins over earlier saves still landing', async () => {
  state.preferences = { ...(state.preferences as object), view: 'week' }
  const releases = holdCalls(state.setPreferences)
  const view = mount(createElement(CalendarSettingsScreen))
  const row = () => byTestId(view.container, 'calendar-settings-view')
  const pick = (event: string) =>
    act(() => state.menu?.onPressAction({ nativeEvent: { event } }))
  pick('month')
  pick('agenda')
  // The server still says Week; the row already says Agenda.
  expect(row()?.textContent).toBe('Opens inAgenda')
  pick('month')
  expect(state.setPreferences).toHaveBeenCalledTimes(3)
  // The first Month save lands: it must not clear the last Month choice.
  await act(async () => releases[0]?.())
  state.preferences = { ...(state.preferences as object), view: 'month' }
  view.rerender(createElement(CalendarSettingsScreen))
  // Agenda's save lands next and the server says Agenda for a moment.
  await act(async () => releases[1]?.())
  state.preferences = { ...(state.preferences as object), view: 'agenda' }
  view.rerender(createElement(CalendarSettingsScreen))
  expect(row()?.textContent).toBe('Opens inMonth')
  await act(async () => releases[2]?.())
  state.setPreferences.mockImplementation(async () => null)
  view.unmount()
})

test('a second people tap builds on the first before it is saved', async () => {
  const releases = holdCalls(state.setPreferences)
  const view = mount(createElement(CalendarSettingsScreen))
  act(() => byTestId(view.container, 'calendar-settings-people')?.click())
  act(() =>
    state.filters?.onPeople({ userIds: ['u2', 'u1'], includeUnassigned: true }),
  )
  // The sheet already has the new filter, so its next tap starts from it.
  expect(state.filters?.peopleFilter).toEqual({
    userIds: ['u2', 'u1'],
    includeUnassigned: true,
  })
  expect(
    byTestId(view.container, 'calendar-settings-people')?.textContent,
  ).toBe('Events fromEric, Sanne, Unassigned')
  await act(async () => releases[0]?.())
  state.setPreferences.mockImplementation(async () => null)
  view.unmount()
})

test('a switch per calendar shows and hides it', async () => {
  const releases = holdCalls(state.setVisibility)
  const view = mount(createElement(CalendarSettingsScreen))
  const family = byTestId(view.container, 'calendar-settings-calendar-c1') as HTMLInputElement
  const football = byTestId(view.container, 'calendar-settings-calendar-c2') as HTMLInputElement
  expect(family.checked).toBe(true)
  expect(football.checked).toBe(false)
  act(() => football.click())
  expect(state.setVisibility).toHaveBeenCalledWith({
    groupSlug: 'huize',
    calendarId: 'c2',
    visible: true,
  })
  // Manage shows what the switch shows mid-write, and turning it back off
  // there is sent too, not dropped: the last write wins.
  act(() => byTestId(view.container, 'calendar-settings-manage')?.click())
  expect(state.manageHidden).toEqual([])
  act(() => state.manageVisibility?.('c2', false))
  expect(state.setVisibility).toHaveBeenLastCalledWith({
    groupSlug: 'huize',
    calendarId: 'c2',
    visible: false,
  })
  expect(state.manageHidden).toEqual(['c2'])
  await act(async () => {
    for (const release of releases) release()
  })
  state.setVisibility.mockImplementation(async () => null)
  view.unmount()
})

test('Manage calendars and Events from open their sheets', () => {
  const view = mount(createElement(CalendarSettingsScreen))
  expect(byTestId(view.container, 'calendar-settings-people')?.textContent).toBe(
    'Events fromSanne, Unassigned',
  )
  act(() => byTestId(view.container, 'calendar-settings-manage')?.click())
  expect(state.sheets).toContain('manage')
  act(() => byTestId(view.container, 'calendar-settings-people')?.click())
  expect(state.sheets).toContain('people')
  view.unmount()
})

test('the labels name the views and the people filter', () => {
  const t = { calendar: en.calendar }
  expect(viewLabel(t, 'week')).toBe('Week + agenda')
  const people = [
    { id: 'u1', name: 'Eric' },
    { id: 'u2', name: 'Sanne' },
  ]
  expect(peopleFilterLabel(t, null, people)).toBe('Everyone')
  expect(
    peopleFilterLabel(t, { userIds: ['u1'], includeUnassigned: false }, people),
  ).toBe('Eric')
  // A filter that keeps no one hides every event: it is not "Everyone".
  expect(
    peopleFilterLabel(t, { userIds: [], includeUnassigned: false }, people),
  ).toBe('Nobody')
})
