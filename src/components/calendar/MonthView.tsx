import type { CalendarEvent } from '@gather/core/calendar'
import { Fragment, useEffect, useMemo, useRef } from 'react'
import { fmt, plural, useI18n } from '../../lib/i18n'
import {
  dayTitle,
  eventsOn,
  isMultiDay,
  type MonthBar,
  monthBars,
  monthWeeks,
  sameMonth,
  weekdayShort,
} from './calendarView'
import { COLOR_BAR, COLOR_TINT } from './colors'
import { RepeatMark } from './EventRow'

const SHOWN = 2
/** A bar's row: 16 px of text and the 2 px between rows. */
const LANE = 18
/** Below the day's number: the cell's 4 px padding, 24 px, a 2 px gap. */
const BARS_TOP = 30

/**
 * The month as a card of five or six weeks. A day shows up to two events and
 * how many more it has; below `md` there is only room for their colours. A
 * multi-day event is a bar across its days, cut off where it runs on into the
 * next week, which it starts as a cut-off bar (APP-331). One day is the tab
 * stop, and the arrow keys (`useCalendarKeys`) take it along.
 */
export function MonthView({
  day,
  today,
  events,
  onSelect,
}: {
  day: string
  today: string
  events: readonly CalendarEvent[]
  onSelect: (date: string) => void
}) {
  const { locale, messages } = useI18n()
  const words = messages.calendar
  const gridRef = useRef<HTMLDivElement>(null)
  const weeks = monthWeeks(day)
  const layout = useMemo(
    () =>
      weeks.map((week) => {
        const bars = monthBars(week, events)
        const lanes = Math.min(
          SHOWN,
          bars.reduce((most, bar) => Math.max(most, bar.lane + 1), 0),
        )
        return { week, bars, lanes }
      }),
    [weeks, events],
  )

  // Focus that was on a day goes along with the day the arrows selected.
  useEffect(() => {
    if (!gridRef.current?.contains(document.activeElement)) return
    gridRef.current
      .querySelector<HTMLElement>(`[data-date="${day}"]`)
      ?.focus({ preventScroll: true })
  }, [day])

  return (
    <div className="rounded-[var(--radius-card)] bg-[var(--surface)] px-2 pt-2 pb-2.5">
      <div
        aria-hidden="true"
        className="grid grid-cols-7 pt-1 pb-1.5 text-center text-[12px] font-semibold text-[var(--muted)]"
      >
        {weeks[0].map((date) => (
          <span key={date}>{weekdayShort(date, locale)}</span>
        ))}
      </div>
      <div
        ref={gridRef}
        data-calendar-grid=""
        data-weeks={weeks.length}
        className="grid grid-cols-7 gap-0.5"
      >
        {layout.map(({ week, bars, lanes }, row) => (
          <Fragment key={week[0]}>
            {week.map((date, column) => {
              const dayEvents = eventsOn(events, date)
              const barred = bars.filter(
                (bar) =>
                  bar.lane < lanes &&
                  bar.start <= column &&
                  column < bar.start + bar.span,
              ).length
              const singles = dayEvents.filter((event) => !isMultiDay(event))
              const chips = singles.slice(0, Math.max(0, SHOWN - lanes))
              const more = dayEvents.length - barred - chips.length
              const inMonth = sameMonth(date, day)
              const name = [
                dayTitle(date, locale),
                ...(dayEvents.length > 0
                  ? [plural(locale, dayEvents.length, words.web.eventCount)]
                  : []),
              ].join(', ')
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  aria-label={name}
                  aria-pressed={date === day}
                  aria-current={date === today ? 'date' : undefined}
                  tabIndex={date === day ? 0 : -1}
                  onClick={() => onSelect(date)}
                  style={{ gridRow: row + 1, gridColumn: column + 1 }}
                  className={`relative flex h-14 min-w-0 cursor-pointer flex-col gap-0.5 overflow-hidden rounded-[var(--radius-control)] border-0 p-1 text-left max-md:items-center md:h-[86px] ${
                    date === today
                      ? 'bg-[var(--home-wash)]'
                      : date === day
                        ? 'bg-[var(--surface-2)]'
                        : 'bg-transparent hover:bg-[var(--surface-2)]'
                  } ${date === day ? 'outline-2 outline-offset-[-2px] outline-[var(--hair-strong)]' : ''} focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ink)]`}
                >
                  <span
                    className={`grid h-6 min-w-6 shrink-0 place-items-center self-start rounded-[var(--radius-pill)] px-1 text-footnote font-semibold tabular-nums max-md:self-center ${
                      date === today
                        ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                        : inMonth
                          ? 'text-[var(--ink)]'
                          : 'text-[var(--muted)]'
                    }`}
                  >
                    {Number(date.slice(8))}
                  </span>
                  <span className="flex gap-0.5 md:hidden" aria-hidden="true">
                    {dayEvents.slice(0, 3).map((event) => (
                      <span
                        key={event.id}
                        className={`size-1.5 rounded-[var(--radius-pill)] ${COLOR_BAR[event.color]}`}
                      />
                    ))}
                  </span>
                  {lanes > 0 ? (
                    <span
                      aria-hidden="true"
                      className="block shrink-0 max-md:hidden"
                      style={{ height: lanes * LANE - 2 }}
                    />
                  ) : null}
                  {chips.map((event) => (
                    <span
                      key={event.id}
                      className={`block w-full shrink-0 truncate rounded-[5px] px-[5px] text-[11px] leading-4 text-[var(--ink)] max-md:hidden ${COLOR_TINT[event.color]}`}
                    >
                      {event.title}
                      {event.repeat ? (
                        <>
                          {' '}
                          <RepeatMark />
                        </>
                      ) : null}
                    </span>
                  ))}
                  {more > 0 ? (
                    <span className="block truncate px-[5px] text-[11px] leading-4 text-[var(--ink)] max-md:hidden">
                      {fmt(words.web.more, { count: more })}
                    </span>
                  ) : null}
                </button>
              )
            })}
            {bars
              .filter((bar) => bar.lane < lanes)
              .map((bar) => (
                <Bar key={`${bar.event.id}:${week[0]}`} bar={bar} row={row} />
              ))}
          </Fragment>
        ))}
      </div>
    </div>
  )
}

/**
 * A multi-day event over its days in one week. Drawn over the days' buttons,
 * which name how many events each day has; a press goes to the day beneath.
 */
function Bar({ bar, row }: { bar: MonthBar; row: number }) {
  const { event, start, span, lane, continues, continuesAfter } = bar
  return (
    <span
      aria-hidden="true"
      data-bar={event.id}
      data-continues={continues ? '' : undefined}
      data-continues-after={continuesAfter ? '' : undefined}
      className={`pointer-events-none relative z-[1] flex h-4 min-w-0 items-center gap-1 self-start truncate px-[5px] text-[11px] leading-4 text-[var(--ink)] max-md:hidden ${COLOR_TINT[event.color]} ${
        continues ? 'rounded-l-none' : 'ml-1 rounded-l-[5px]'
      } ${continuesAfter ? 'rounded-r-none' : 'mr-1 rounded-r-[5px]'}`}
      style={{
        gridColumn: `${start + 1} / span ${span}`,
        gridRow: row + 1,
        marginTop: BARS_TOP + lane * LANE,
      }}
    >
      <span
        className={`h-full w-[3px] shrink-0 ${continues ? 'hidden' : ''} -ml-[5px] ${COLOR_BAR[event.color]}`}
      />
      <span className="truncate">
        {continues ? '‹ ' : ''}
        {event.title}
      </span>
      {event.repeat ? <RepeatMark /> : null}
    </span>
  )
}
