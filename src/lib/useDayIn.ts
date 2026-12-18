import { todayIn } from '@gather/core/civil-date'
import { type ClockNow, nowIn } from '@gather/core/task-dates'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

function everyMinute(onChange: () => void) {
  const timer = setInterval(onChange, 60_000)
  return () => clearInterval(timer)
}

/**
 * A value read from the clock, read again each minute while the page stays
 * open. `read` answers a primitive, so a component re-renders only when the
 * answer itself changes.
 */
export function useEveryMinute<T extends string | number | boolean>(
  read: () => T,
): T {
  return useSyncExternalStore(everyMinute, read, read)
}

/**
 * The calendar day in a zone, moving on at its midnight while the page stays
 * open (APP-991), as the phone's `useGroupToday`. Checked each minute; a
 * component re-renders only when the day itself changes.
 */
export function useDayIn(timeZone: string | undefined): string {
  return useEveryMinute(useCallback(() => todayIn(timeZone), [timeZone]))
}

/**
 * The day and the minute in a zone (APP-1259), moving on each minute while
 * the page stays open: when a timed task turns late.
 */
export function useClockIn(timeZone: string | undefined): ClockNow {
  const key = useEveryMinute(
    useCallback(() => {
      const now = nowIn(timeZone)
      return `${now.today} ${now.time}`
    }, [timeZone]),
  )
  return useMemo(() => {
    const [today = '', time = ''] = key.split(' ')
    return { today, time }
  }, [key])
}
