import {
  type CalendarEvent,
  type CalendarPeopleFilter,
  type CalendarView,
  filterCalendarEvents,
} from '@gather/core/calendar'
import {
  CALENDAR_OVERLAYS_OFF,
  type CalendarOverlays,
  type OverlayMeal,
  type OverlayTask,
  overlayDays,
} from '@gather/core/calendar-overlay'
import {
  applySourceReport,
  calendarSourceKey,
  isMonthLoaded,
  mergeSourceEvents,
} from '@gather/core/calendar-sources'
import { addMonths, monthStart } from '@gather/core/civil-date'
import { useCallback, useMemo, useState } from 'react'
import { api } from '../../convex/api'
import { usePaginatedQuery, useQuery } from '../../convex/queries'

import type { CalendarScreenData } from './CalendarScreen'

export interface CalendarConnectedData extends CalendarScreenData {
  view: CalendarView
  peopleFilter: CalendarPeopleFilter | null
  sources: {
    sourceKey: string
    calendarId: string
    calendarName: string
    color: CalendarEvent['color']
    month: string
  }[]
  onEvents: (
    sourceKey: string,
    events: CalendarEvent[],
    complete: boolean,
  ) => void
  preferencesReady: boolean
  /** The Member's two switches in this Group (APP-343). */
  overlays: CalendarOverlays
}

/**
 * One month's dinners and due tasks, or nothing while both switches are off.
 * The server reads only what is switched on; the same three months as the
 * events, so the overlay never runs ahead of them.
 */
function useOverlayMonth(groupSlug: string, month: string, on: boolean) {
  return useQuery(
    api.calendar.overlay,
    on
      ? { groupSlug, from: monthStart(month), toExclusive: addMonths(monthStart(month), 1) }
      : 'skip',
  )
}

export function useCalendarData(
  groupSlug: string,
  activeDate: string,
): CalendarConnectedData {
  const calendars = usePaginatedQuery(
    api.calendar.listCalendars,
    { groupSlug },
    { initialNumItems: 100 },
  )
  const preferences = useQuery(api.calendar.preferences, { groupSlug })
  const members = useQuery(api.groups.members, { slug: groupSlug })
  const [sourceState, setSourceState] = useState<{
    groupSlug: string
    events: Record<string, CalendarEvent[]>
  }>({ groupSlug, events: {} })
  const sourceEvents = useMemo(
    () => (sourceState.groupSlug === groupSlug ? sourceState.events : {}),
    [groupSlug, sourceState],
  )

  const onEvents = useCallback(
    (sourceKey: string, events: CalendarEvent[], complete: boolean) => {
      setSourceState((current) => {
        const base = current.groupSlug === groupSlug ? current.events : {}
        const next = applySourceReport(base, sourceKey, events, complete)
        return next === current.events ? current : { groupSlug, events: next }
      })
    },
    [groupSlug],
  )

  const months = useMemo(
    () =>
      [-1, 0, 1].map((offset) =>
        addMonths(monthStart(activeDate), offset),
      ),
    [activeDate],
  )
  const overlays = preferences?.overlays ?? CALENDAR_OVERLAYS_OFF
  const overlayOn = overlays.meals || overlays.tasks
  const before = useOverlayMonth(groupSlug, months[0], overlayOn)
  const current = useOverlayMonth(groupSlug, months[1], overlayOn)
  const after = useOverlayMonth(groupSlug, months[2], overlayOn)
  const overlay = useMemo(() => {
    if (!overlayOn) return undefined
    const meals: OverlayMeal[] = []
    const tasks: OverlayTask[] = []
    for (const answer of [before, current, after]) {
      if (!answer) continue
      meals.push(...answer.meals)
      tasks.push(...answer.tasks)
    }
    return overlayDays(meals, tasks)
  }, [after, before, current, overlayOn])
  const pages = calendars.results
  const sources = useMemo(
    () =>
      pages.flatMap((calendar) =>
        months.map((month) => ({
          sourceKey: calendarSourceKey(calendar._id, month),
          calendarId: calendar._id,
          calendarName: calendar.name,
          color: calendar.color ?? 'home',
          month,
        })),
      ),
    [months, pages],
  )
  const deduped = useMemo(
    () =>
      mergeSourceEvents(
        sourceEvents,
        pages.map((calendar) => calendar._id),
      ),
    [pages, sourceEvents],
  )
  const people = useMemo(
    () =>
      (members ?? []).map((member) => ({
        id: member.userId,
        name: member.name,
      })),
    [members],
  )
  const calendarIds = useMemo(
    () =>
      calendars.status === 'LoadingFirstPage'
        ? null
        : pages.map((calendar) => calendar._id as string),
    [calendars.status, pages],
  )
  const monthLoaded = useCallback(
    (month: string) => isMonthLoaded(sourceEvents, calendarIds, month),
    [calendarIds, sourceEvents],
  )
  const hiddenCalendarIds = useMemo(
    () => preferences?.hiddenCalendarIds ?? [],
    [preferences?.hiddenCalendarIds],
  )
  const events = useMemo(
    () =>
      filterCalendarEvents(
        deduped,
        hiddenCalendarIds,
        preferences?.peopleFilter ?? null,
      ),
    [deduped, hiddenCalendarIds, preferences?.peopleFilter],
  )

  return {
    calendars: pages.map((calendar) => ({
      id: calendar._id,
      name: calendar.name,
      color: calendar.color ?? 'home',
      subscription: calendar.subscription,
    })),
    events,
    people,
    hiddenCalendarIds,
    view: preferences?.view ?? 'week',
    peopleFilter: preferences?.peopleFilter ?? null,
    preferencesReady: preferences !== undefined,
    overlays,
    overlay,
    sources,
    onEvents,
    monthLoaded,
  }
}
