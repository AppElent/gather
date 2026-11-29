import { type CalendarEvent, spanPosition } from '@gather/core/calendar'
import { Link } from '@tanstack/react-router'
import { Repeat } from 'lucide-react'
import { fmt, useMessages } from '../../lib/i18n'
import type { AppLink } from '../../lib/links'
import { eventStart, eventTime } from './calendarView'
import { COLOR_BAR } from './colors'

export interface EventRowContext {
  /**
   * Where an event goes from the day it is listed on: the panel, or a page of
   * its own below `lg`.
   */
  linkOf: (event: CalendarEvent, date: string) => AppLink
  /** "Nora · Gezin", with "read-only" for a subscribed calendar. */
  subtitleOf: (event: CalendarEvent) => string
  /** What `?event=` names: the event, or the occurrence, open in the panel. */
  openId?: string
}

/** The ↻ a repeating event carries wherever it shows (APP-330). */
export function RepeatMark({ className = 'size-3' }: { className?: string }) {
  return (
    <Repeat
      data-repeat-mark=""
      className={`inline shrink-0 align-[-1px] ${className}`}
      strokeWidth={2.4}
      aria-hidden="true"
    />
  )
}

/**
 * What a row says about where it is in a series or a span, for its name:
 * "Repeats", "Day 2 of 5".
 */
export function useEventMarks() {
  const words = useMessages().calendar
  return (event: CalendarEvent, date: string): string[] => {
    const position = spanPosition(event, date)
    return [
      ...(position ? [fmt(words.dayOfSpan, position)] : []),
      ...(event.repeat ? [words.repeats] : []),
    ]
  }
}

/**
 * One event in a day's list: colour bar, time, title, who and calendar. On a
 * multi-day event's later days, its times on that day and "Day 2 of 5".
 */
export function EventRow({
  event,
  date,
  linkOf,
  subtitleOf,
  openId,
}: EventRowContext & { event: CalendarEvent; date: string }) {
  const words = useMessages().calendar
  const marks = useEventMarks()(event, date)
  const position = spanPosition(event, date)
  const subtitle = [
    ...(position ? [fmt(words.dayOfSpan, position)] : []),
    subtitleOf(event),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li
      className={`relative flex min-h-14 gap-3 px-3.5 py-2 first:rounded-t-[inherit] last:rounded-b-[inherit] hover:bg-[var(--surface-2)] [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)] ${
        openId === event.id ? 'bg-[var(--surface-2)]' : ''
      }`}
    >
      <span
        aria-hidden="true"
        className={`w-1 shrink-0 rounded-[var(--radius-pill)] ${COLOR_BAR[event.color]}`}
      />
      <span className="w-12 shrink-0 pt-0.5 text-footnote text-[var(--muted)] tabular-nums">
        {eventStart(event, words.web.allDayRow, date)}
      </span>
      <Link
        {...linkOf(event, date)}
        data-event={event.id}
        aria-label={[
          event.title,
          eventTime(event, words.web.allDayRow, date),
          ...marks,
          subtitleOf(event),
        ]
          .filter(Boolean)
          .join(', ')}
        aria-current={openId === event.id ? 'true' : undefined}
        className="grid min-w-0 flex-1 content-start text-inherit no-underline outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-[var(--ink)]"
      >
        <span className="text-subhead font-semibold text-[var(--ink)] break-words">
          {event.title}
          {event.repeat ? (
            <>
              {' '}
              <RepeatMark className="size-3.5 text-[var(--muted)]" />
            </>
          ) : null}
        </span>
        <span className="text-footnote text-[var(--muted)] break-words">
          {subtitle}
        </span>
      </Link>
    </li>
  )
}
