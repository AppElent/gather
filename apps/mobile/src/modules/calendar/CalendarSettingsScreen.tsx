/**
 * Calendar settings (APP-627): the view the Module opens in, which calendars
 * are shown, and whose events. All three are the Member's own in this Group,
 * on their `memberships` row; they used to be the root's ⋯ menu, which the
 * gear replaced. Used by both doors.
 */
import { MenuView } from '@expo/ui/community/menu'
import type { CalendarPeopleFilter, CalendarView } from '@gather/core/calendar'
import { CALENDAR_OVERLAYS_OFF } from '@gather/core/calendar-overlay'
import { deviceTimeZone } from '@gather/core/time-zones'
import { useMutation } from 'convex/react'
import { useRef, useState } from 'react'
import { StyleSheet, Switch, Text, View } from 'react-native'

import { api, type Id } from '../../convex/api'
import { usePaginatedQuery, useQuery } from '../../convex/queries'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, type Messages, useI18n } from '../../i18n'
import { TYPE, useTokens } from '../../theme/tokens'
import { InsetRow } from '../../ui/inset-list'
import { SettingsGroup, SettingsPage } from '../../ui/settings-page'
import { CalendarFilters } from './CalendarFilters'
import { CalendarManagementSheet } from './CalendarManagementSheet'

const VIEWS: readonly CalendarView[] = ['month', 'week', 'agenda']

/** A view's name as the picker and the root's ⋯ menu always called it. */
export function viewLabel(t: Pick<Messages, 'calendar'>, view: CalendarView) {
  return view === 'month'
    ? t.calendar.month
    : view === 'week'
      ? t.calendar.weekAgenda
      : t.calendar.agenda
}

/**
 * "Everyone" for no filter; otherwise the people (and Unassigned) it keeps, or
 * "Nobody" when it keeps no one, because then the calendar shows no events.
 */
export function peopleFilterLabel(
  t: Pick<Messages, 'calendar'>,
  filter: CalendarPeopleFilter | null,
  people: readonly { id: string; name: string }[],
) {
  if (!filter) return t.calendar.everyone
  const names = people
    .filter((person) => filter.userIds.includes(person.id))
    .map((person) => person.name)
  if (filter.includeUnassigned) names.push(t.calendar.unassigned)
  return names.length > 0 ? names.join(', ') : t.calendar.settings.nobody
}

export function CalendarSettingsScreen() {
  const { t } = useI18n()
  const tokens = useTokens('home')
  const { group } = useGroup()
  const preferences = useQuery(api.calendar.preferences, {
    groupSlug: group.slug,
  })
  const calendars = usePaginatedQuery(
    api.calendar.listCalendars,
    { groupSlug: group.slug },
    { initialNumItems: 100 },
  )
  const members = useQuery(api.groups.members, { slug: group.slug })
  const setPreferences = useMutation(api.calendar.setPreferences)
  const setVisibility = useMutation(api.calendar.setCalendarVisibility)
  const [sheet, setSheet] = useState<'people' | 'manage' | null>(null)
  // What a switch shows while its write is in flight, so a controlled Switch
  // does not flick back before the server agrees.
  const [intended, setIntended] = useState<Record<string, boolean>>({})
  // Writes in flight per calendar. Convex runs one client's mutations in
  // order, so the last one sent wins and `intended` holds it until all land.
  const inFlight = useRef(new Map<string, number>())
  // The view and people chosen here but not yet back from the server, so a
  // second choice compares against the first rather than a stale snapshot.
  // Each pending choice is its own object, so an earlier save of the same
  // value cannot clear a later one.
  const [pendingView, setPendingView] = useState<{
    view: CalendarView
  } | null>(null)
  const [pendingPeople, setPendingPeople] = useState<{
    filter: CalendarPeopleFilter | null
  } | null>(null)

  const title = fmt(t.settings.modulePage.title, {
    module: t.modules.byId.calendar.label,
  })
  const view = pendingView?.view ?? preferences?.view ?? 'week'
  const hidden: readonly string[] = preferences?.hiddenCalendarIds ?? []
  const peopleFilter = pendingPeople
    ? pendingPeople.filter
    : (preferences?.peopleFilter ?? null)
  const people = (members ?? []).map((member) => ({
    id: member.userId as string,
    name: member.name,
  }))
  const list = calendars.results.map((calendar) => ({
    id: calendar._id as string,
    name: calendar.name,
    color: calendar.color ?? 'home',
    subscription: calendar.subscription,
  }))

  const saveView = (next: CalendarView) => {
    // Against what is known, not the 'week' shown before preferences load:
    // picking Week then must still save it.
    if (next === (pendingView?.view ?? preferences?.view)) return
    haptics.selectionChanged()
    const pending = { view: next }
    setPendingView(pending)
    setPreferences({ groupSlug: group.slug, view: next })
      .catch(() => haptics.actionFailed())
      .finally(() =>
        setPendingView((current) => (current === pending ? null : current)),
      )
  }
  const savePeople = (filter: CalendarPeopleFilter | null) => {
    const pending = { filter }
    setPendingPeople(pending)
    setPreferences({
      groupSlug: group.slug,
      peopleFilter: filter
        ? {
            userIds: [...filter.userIds] as Id<'users'>[],
            includeUnassigned: filter.includeUnassigned,
          }
        : null,
    })
      .catch(() => haptics.actionFailed())
      .finally(() =>
        setPendingPeople((current) => (current === pending ? null : current)),
      )
  }
  const showCalendar = (id: string, visible: boolean) => {
    const count = inFlight.current.get(id) ?? 0
    inFlight.current.set(id, count + 1)
    setIntended((current) => ({ ...current, [id]: visible }))
    setVisibility({
      groupSlug: group.slug,
      calendarId: id as Id<'calendars'>,
      visible,
    })
      .then(() => haptics.selectionChanged())
      .catch(() => haptics.actionFailed())
      .finally(() => {
        const left = (inFlight.current.get(id) ?? 1) - 1
        if (left > 0) {
          inFlight.current.set(id, left)
          return
        }
        inFlight.current.delete(id)
        setIntended(({ [id]: _settled, ...rest }) => rest)
      })
  }

  // What the switches show, so Manage agrees with them mid-write.
  const shownHidden = list
    .filter((calendar) => !(intended[calendar.id] ?? !hidden.includes(calendar.id)))
    .map((calendar) => calendar.id)
  const valueStyle = [styles.value, { color: tokens.muted }]

  return (
    <>
      <SettingsPage title={title} testID="calendar-settings">
        <SettingsGroup
          title={t.calendar.settings.view}
          footer={t.calendar.settings.viewFooter}
        >
          <MenuView
            shouldOpenOnLongPress={false}
            actions={VIEWS.map((each) => ({
              id: each,
              title: viewLabel(t, each),
              state: each === view ? 'on' : 'off',
            }))}
            onPressAction={({ nativeEvent }) =>
              saveView(nativeEvent.event as CalendarView)
            }
          >
            <InsetRow
              testID="calendar-settings-view"
              title={t.calendar.settings.opensIn}
              accessibilityLabel={`${t.calendar.settings.opensIn}, ${viewLabel(t, view)}`}
              trailing={<Text style={valueStyle}>{viewLabel(t, view)}</Text>}
              chevron
            />
          </MenuView>
        </SettingsGroup>
        <SettingsGroup title={t.calendar.settings.calendars}>
          {list.map((calendar) => {
            const visible = !shownHidden.includes(calendar.id)
            return (
              <InsetRow
                key={calendar.id}
                title={calendar.name}
                accessibilityRole="none"
                leading={
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: tokens.tintOf(calendar.color).fill },
                    ]}
                  />
                }
                trailing={
                  <Switch
                    testID={`calendar-settings-calendar-${calendar.id}`}
                    value={visible}
                    accessibilityLabel={calendar.name}
                    onValueChange={(on) => showCalendar(calendar.id, on)}
                    trackColor={{ false: tokens.surface2 }}
                  />
                }
              />
            )
          })}
          <InsetRow
            testID="calendar-settings-manage"
            title={t.calendar.settings.manage}
            chevron
            onPress={() => setSheet('manage')}
          />
        </SettingsGroup>
        <SettingsGroup
          title={t.calendar.settings.people}
          footer={fmt(t.calendar.settings.scopeFooter, { group: group.name })}
        >
          <InsetRow
            testID="calendar-settings-people"
            title={t.calendar.settings.eventsFrom}
            trailing={
              <Text style={valueStyle} numberOfLines={1}>
                {peopleFilterLabel(t, peopleFilter, people)}
              </Text>
            }
            chevron
            onPress={() => setSheet('people')}
          />
        </SettingsGroup>
      </SettingsPage>
      {sheet === 'people' ? (
        <CalendarFilters
          people={people}
          peopleFilter={peopleFilter}
          onPeople={savePeople}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'manage' ? (
        <CalendarManagementSheet
          groupSlug={group.slug}
          timeZone={group.timeZone ?? deviceTimeZone()}
          calendars={list}
          hiddenCalendarIds={shownHidden}
          groupName={group.name}
          overlays={preferences?.overlays ?? CALENDAR_OVERLAYS_OFF}
          onOverlay={(kind, on) => {
            void setPreferences({
              groupSlug: group.slug,
              overlays: { [kind]: on },
            })
          }}
          onVisibility={showCalendar}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  value: { ...TYPE.body, flexShrink: 1, maxWidth: 180 },
  dot: { width: 12, height: 12, borderRadius: 6 },
})
