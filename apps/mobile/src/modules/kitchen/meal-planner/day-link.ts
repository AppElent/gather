import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** Where a day's row sits in the week, from its `onLayout`. */
export type DayLayout = { y: number; height: number }

let links = 0

/**
 * The params of a link that opens the planner on `day`, with tonight's meal
 * if given. `link` is new on every call, so a second link to the day the
 * planner already shows still reveals it (APP-1883).
 */
export function plannerDayParams(day: string, meal?: string) {
  links += 1
  const link = `${Date.now().toString(36)}-${links}`
  return meal ? { day, meal, link } : { day, link }
}

/** What tells one link from the next: its day and its `link` param. */
export function dayLinkKey(day: string | undefined, link: string | undefined) {
  return day ? `${day}#${link ?? ''}` : undefined
}

/**
 * Shows the day a link names (`?day=`) once that day's row is laid out
 * (APP-1261, APP-1871).
 *
 * A link that names another day of the week already open lays out no row
 * again, so the hook keeps each row's last layout and shows the new day from
 * it (APP-1880). New rows (another week or Group) forget them: pass a
 * `rows` key that changes with them.
 *
 * A repeat link for the same day differs only by its `link` param, which
 * makes it a new link that shows the day again (APP-1883).
 *
 * Pass every row's layout to `layout`; `show` runs once for each link.
 */
export function useDayLink(
  openDay: string | undefined,
  link: string | undefined,
  rows: string,
  show: (layout: DayLayout) => void,
) {
  const key = dayLinkKey(openDay, link)
  const pending = useRef(openDay)
  const layouts = useRef(new Map<string, DayLayout>())
  const [seen, setSeen] = useState(key)
  if (seen !== key) {
    setSeen(key)
    if (openDay) pending.current = openDay
  }
  // A layout effect: the new rows report their layout after it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new rows are the trigger
  useLayoutEffect(() => {
    layouts.current.clear()
  }, [rows])
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new link is the trigger
  useEffect(() => {
    const date = pending.current
    const known = date ? layouts.current.get(date) : undefined
    if (!known) return
    pending.current = undefined
    show(known)
  }, [key])
  return (date: string, next: DayLayout) => {
    layouts.current.set(date, next)
    if (pending.current !== date) return
    pending.current = undefined
    show(next)
  }
}
