import { addMonths, isoWeekday, parseIsoDate } from '@gather/core/civil-date'
import {
  EVENT_REPEAT_COUNT_MAX,
  EVENT_REPEAT_EVERY_MAX,
  EVENT_REPEAT_UNITS,
  type EventMonthRule,
  type EventRepeat,
  type EventRepeatEnds,
  type EventRepeatNth,
  type EventRepeatUnit,
  nthWord,
} from '@gather/core/event-repeat'
import { useId } from 'react'
import { fmt, useI18n } from '../../lib/i18n'
import { inputClass } from '../recipes/fields'
import { weekdayName } from './calendarView'
import { useRepeatSummary } from './EventView'

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

/** Which of its weekday a date is in its month: the 2nd Tuesday; 5th is last. */
export function nthOf(date: string): EventRepeatNth {
  const n = Math.ceil((parseIsoDate(date)?.day ?? 1) / 7)
  return n >= 5 ? -1 : (n as EventRepeatNth)
}

/** A rule with only what its unit uses, as the server keeps it. */
export function ruleFor(
  unit: EventRepeatUnit,
  rule: EventRepeat,
  date: string,
): EventRepeat {
  return {
    unit,
    every: rule.every,
    ...(unit === 'week'
      ? { weekdays: rule.weekdays?.length ? rule.weekdays : [isoWeekday(date)] }
      : {}),
    ...(unit === 'month' && rule.monthRule ? { monthRule: rule.monthRule } : {}),
    ends: rule.ends,
  }
}

type EndsKind = 'never' | 'until' | 'count'
const endsKind = (ends: EventRepeatEnds): EndsKind =>
  'until' in ends ? 'until' : 'count' in ends ? 'count' : 'never'

/**
 * Custom…: every N days, weeks, months or years, the weekdays, a month rule
 * (day 15, the 2nd Tuesday, the last day) and when it ends, with the rule in
 * a line below (APP-330). `date` is the event's first day.
 */
export function RepeatFields({
  repeat,
  date,
  error,
  onChange,
}: {
  repeat: EventRepeat
  date: string
  error?: string
  onChange: (repeat: EventRepeat) => void
}) {
  const { locale, messages } = useI18n()
  const words = messages.calendar.repeat
  const web = messages.calendar.web
  const summary = useRepeatSummary()
  const id = useId()
  const set = (change: Partial<EventRepeat>) => onChange({ ...repeat, ...change })
  const day = parseIsoDate(date)?.day ?? 1
  const weekday = isoWeekday(date)
  const monthRule: EventMonthRule = repeat.monthRule ?? { day }
  const monthChoices: { key: string; rule: EventMonthRule; label: string }[] = [
    { key: 'day', rule: { day }, label: fmt(words.onDay, { day }) },
    {
      key: 'nth',
      rule: { nth: nthOf(date), weekday },
      label: fmt(words.onNth, {
        nth: nthWord(nthOf(date), words.nth),
        weekday: weekdayName(weekday, locale),
      }),
    },
    { key: 'last', rule: { last: true }, label: words.onLast },
  ]
  const monthKey =
    'last' in monthRule ? 'last' : 'nth' in monthRule ? 'nth' : 'day'
  const ends = endsKind(repeat.ends)
  const skips =
    repeat.unit === 'month' && 'day' in monthRule && monthRule.day > 28

  return (
    <fieldset
      className="m-0 grid min-w-0 gap-3 rounded-[var(--radius-control)] border-0 bg-[var(--surface-2)] p-3"
      aria-describedby={`${id}-summary`}
    >
      <legend className="sr-only">{words.customTitle}</legend>
      <div className="grid grid-cols-[minmax(0,5rem)_minmax(0,1fr)] items-end gap-2">
        <label className="grid gap-1.5 text-footnote font-semibold text-[var(--muted)]">
          {words.every}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={EVENT_REPEAT_EVERY_MAX}
            value={repeat.every}
            onChange={(e) =>
              set({
                every: Math.max(
                  1,
                  Math.min(EVENT_REPEAT_EVERY_MAX, Number(e.target.value) || 1),
                ),
              })
            }
            className={inputClass}
          />
        </label>
        <label className="grid gap-1.5 text-footnote font-semibold text-[var(--muted)]">
          {words.unit}
          <select
            value={repeat.unit}
            onChange={(e) =>
              onChange(
                ruleFor(e.target.value as EventRepeatUnit, repeat, date),
              )
            }
            className={inputClass}
          >
            {EVENT_REPEAT_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {fmt(
                  repeat.every === 1
                    ? words.everyCount[unit].one
                    : words.everyCount[unit].other,
                  { count: repeat.every },
                ).replace(/^\d+\s*/, '')}
              </option>
            ))}
          </select>
        </label>
      </div>
      {repeat.unit === 'week' ? (
        <fieldset className="m-0 grid gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 text-footnote font-semibold text-[var(--muted)]">
            {words.on}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((weekdayNumber) => {
              const days = repeat.weekdays ?? [weekday]
              const on = days.includes(weekdayNumber)
              return (
                <button
                  key={weekdayNumber}
                  type="button"
                  aria-pressed={on}
                  aria-label={weekdayName(weekdayNumber, locale)}
                  // One day at least: the last one cannot be taken off.
                  onClick={() =>
                    on && days.length === 1
                      ? undefined
                      : set({
                          weekdays: on
                            ? days.filter((each) => each !== weekdayNumber)
                            : [...days, weekdayNumber].sort(),
                        })
                  }
                  className={`inline-flex min-h-9 min-w-11 pointer-coarse:min-h-[var(--size-control-min)] items-center justify-center rounded-[var(--radius-pill)] border px-2.5 text-footnote ${
                    on
                      ? 'border-[var(--ink)] bg-[var(--surface)] font-semibold'
                      : 'border-[var(--control-edge)] bg-transparent'
                  }`}
                >
                  {weekdayName(weekdayNumber, locale, 'short')}
                </button>
              )
            })}
          </div>
        </fieldset>
      ) : null}
      {repeat.unit === 'month' ? (
        <fieldset className="m-0 grid gap-1 border-0 p-0">
          <legend className="mb-1.5 p-0 text-footnote font-semibold text-[var(--muted)]">
            {words.on}
          </legend>
          {monthChoices.map((choice) => (
            <label
              key={choice.key}
              className="flex min-h-9 pointer-coarse:min-h-[var(--size-control-min)] items-center gap-2.5 text-subhead"
            >
              <input
                type="radio"
                name={`${id}-month`}
                checked={monthKey === choice.key}
                onChange={() => set({ monthRule: choice.rule })}
                className="size-4 accent-[var(--accent-text)]"
              />
              {choice.label}
            </label>
          ))}
        </fieldset>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-2">
        <label className="grid gap-1.5 text-footnote font-semibold text-[var(--muted)]">
          {words.endsLabel}
          <select
            value={ends}
            onChange={(e) => {
              const kind = e.target.value as EndsKind
              set({
                ends:
                  kind === 'until'
                    ? { until: addMonths(date, 1) }
                    : kind === 'count'
                      ? { count: 10 }
                      : { never: true },
              })
            }}
            className={inputClass}
          >
            <option value="never">{words.endsNever}</option>
            <option value="until">{words.endsOn}</option>
            <option value="count">{words.endsAfter}</option>
          </select>
        </label>
        {'until' in repeat.ends ? (
          <label className="grid gap-1.5 text-footnote font-semibold text-[var(--muted)]">
            {web.repeatUntil}
            <input
              type="date"
              value={repeat.ends.until}
              min={date}
              aria-invalid={error ? true : undefined}
              onChange={(e) => set({ ends: { until: e.target.value } })}
              className={inputClass}
            />
          </label>
        ) : 'count' in repeat.ends ? (
          <label className="grid gap-1.5 text-footnote font-semibold text-[var(--muted)]">
            {web.repeatCount}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={EVENT_REPEAT_COUNT_MAX}
              value={repeat.ends.count}
              onChange={(e) =>
                set({
                  ends: {
                    count: Math.max(
                      1,
                      Math.min(
                        EVENT_REPEAT_COUNT_MAX,
                        Number(e.target.value) || 1,
                      ),
                    ),
                  },
                })
              }
              className={inputClass}
            />
          </label>
        ) : null}
      </div>
      <p
        id={`${id}-summary`}
        className="m-0 text-footnote text-[var(--muted)]"
        aria-live="polite"
      >
        {summary(repeat, date)}
        {skips
          ? ` ${fmt(words.skipsNote, { day: 'day' in monthRule ? monthRule.day : day })}`
          : ''}
      </p>
      {error ? (
        <p role="alert" className="m-0 text-footnote text-[var(--danger)]">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}
