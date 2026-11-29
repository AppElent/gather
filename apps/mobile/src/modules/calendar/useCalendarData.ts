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
import { useCallback, useEffect, useMemo, useState } from 'react'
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
type OverlayAnswer = { meals: OverlayMeal[]; tasks: OverlayTask[] }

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
  // Months already read stay while the agenda still shows them, as events
  // do; a new Group or a changed switch starts over.
  const overlayKey = `${groupSlug}:${overlays.meals}:${overlays.tasks}`
  const [keptOverlay, setKeptOverlay] = useState<{
    key: string
    months: Record<string, OverlayAnswer>
  }>({ key: overlayKey, months: {} })
  useEffect(() => {
    setKeptOverlay((kept) => {
      const same = kept.key === overlayKey
      const next = same ? { ...kept.months } : {}
      let changed = !same
      const live = [before, current, after]
      live.forEach((answer, index) => {
        if (!answer || next[months[index]] === answer) return
        next[months[index]] = answer
        changed = true
      })
      if (!changed) return kept
      // A record a live month answered leaves every other kept month, so
      // it cannot come back on its old day once it is deleted or undated.
      const liveIds = new Set<string>()
      for (const answer of live)
        for (const row of [...(answer?.meals ?? []), ...(answer?.tasks ?? [])])
          liveIds.add(row.id)
      for (const [month, answer] of Object.entries(next)) {
        if (months.includes(month)) continue
        const meals = answer.meals.filter((meal) => !liveIds.has(meal.id))
        const tasks = answer.tasks.filter((task) => !liveIds.has(task.id))
        if (
          meals.length !== answer.meals.length ||
          tasks.length !== answer.tasks.length
        )
          next[month] = { meals, tasks }
      }
      return { key: overlayKey, months: next }
    })
  }, [after, before, current, months, overlayKey])
  const overlay = useMemo(() => {
    if (!overlayOn) return undefined
    // By id, kept months first: a task whose due date moved into a live
    // month shows only there, not also on its old day.
    const meals = new Map<string, OverlayMeal>()
    const tasks = new Map<string, OverlayTask>()
    const kept = keptOverlay.key === overlayKey ? keptOverlay.months : {}
    const live = [before, current, after]
    for (const answer of [...Object.values(kept), ...live]) {
      if (!answer) continue
      for (const meal of answer.meals) meals.set(meal.id, meal)
      for (const task of answer.tasks) tasks.set(task.id, task)
    }
    return overlayDays([...meals.values()], [...tasks.values()])
  }, [after, before, current, keptOverlay, overlayKey, overlayOn])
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
