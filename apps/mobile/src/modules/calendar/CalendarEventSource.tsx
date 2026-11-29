import {
  type CalendarEvent,
  normalizeCalendarEvent,
} from '@gather/core/calendar'
import { addMonths, monthStart } from '@gather/core/civil-date'
import { useEffect } from 'react'
import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'

export function CalendarEventSource({
  groupSlug,
  calendarId,
  calendarName,
  color,
  month,
  sourceKey,
  onEvents,
}: {
  groupSlug: string
  calendarId: string
  calendarName: string
  color: CalendarEvent['color']
  month: string
  sourceKey: string
  onEvents: (
    sourceKey: string,
    events: CalendarEvent[],
    complete: boolean,
  ) => void
}) {
  const from = monthStart(month)
  const toExclusive = addMonths(from, 1)
  // Each occurrence of a repeating event and each multi-day event that runs
  // into the month, expanded by the server (APP-330, 331).
  const result = useQuery(api.calendar.listOccurrences, {
    groupSlug,
    calendarId: calendarId as never,
    from,
    toExclusive,
  })

  useEffect(() => {
    if (result === undefined) return
    const events = result.map((event) =>
      normalizeCalendarEvent({
        id: event.id,
        eventId: event.eventId,
        occurrenceDate: event.occurrenceDate,
        calendarId: event.calendarId,
        calendarName,
        color,
        title: event.title,
        date: event.date,
        endDate: event.endDate,
        allDay: event.allDay,
        startMinutes: event.startMinutes,
        endMinutes: event.endMinutes,
        assigneeIds: event.assigneeIds,
        location: event.location,
        notes: event.notes,
        repeat: event.repeat,
        revision: event.revision,
        readOnly: event.readOnly,
      }),
    )
    onEvents(sourceKey, events, true)
  }, [calendarName, color, onEvents, result, sourceKey])

  return null
}
