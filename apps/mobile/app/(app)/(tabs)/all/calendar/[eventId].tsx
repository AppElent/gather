import { useLocalSearchParams } from 'expo-router'

import { CalendarEventScreen } from '../../../../../src/modules/calendar/CalendarEventScreen'

export default function CalendarEventRoute() {
  const { eventId, occurrenceDate } = useLocalSearchParams<{
    eventId: string
    occurrenceDate?: string
  }>()
  // Keyed, so no text being typed in one record can reach another (APP-774).
  // `occurrenceDate` names one occurrence of a series (APP-332).
  return (
    <CalendarEventScreen
      key={`${eventId}:${occurrenceDate ?? ''}`}
      eventId={eventId}
      occurrenceDate={occurrenceDate}
    />
  )
}
