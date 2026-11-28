import {
  type CalendarEvent,
  type CalendarFieldErrors,
  type CalendarPerson,
  hasCalendarErrors,
  occurrenceId,
  validateCalendarFields,
} from '@gather/core/calendar'
import { addDays, compareIsoDates, hourIn } from '@gather/core/civil-date'
import { type EventRepeatPreset, repeatPreset } from '@gather/core/event-repeat'
import { readCalendarRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import { type FormEvent, type ReactNode, useId, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { useConfirmAction } from '../app/ConfirmAction'
import { Dialog } from '../app/Dialog'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { inputClass } from '../recipes/fields'
import { daySectionHeading } from './calendarView'
import { nameOf } from './EventView'
import {
  clockToMinutes,
  clockValue,
  defaultStart,
  type EventValues,
  emptyEvent,
  isChanged,
  moveDate,
  moveStart,
  savedFields,
  startingAt,
  valuesOf,
  withPreset,
} from './eventForm'
import { RepeatFields } from './RepeatFields'
import {
  type EventScope,
  isOccurrence,
  ScopeDialog,
  useCalendarErrorText,
} from './ScopeDialog'
import { useCalendarEvent, type WebCalendar } from './useCalendar'
import { storedId } from './useCalendarEditing'

const PRESETS: Exclude<EventRepeatPreset, 'custom'>[] = [
  'never',
  'day',
  'week',
  'month',
  'year',
]

/**
 * A new event, or an existing one's fields: the phone's composer as a dialog,
 * a sheet below `lg`. One key per opening makes one event however often Save
 * is pressed. Closing with changes asks first.
 *
 * Starts and Ends take a day each, and a time unless it is all day: an end
 * before the start keeps Save off and says why, with the next day one press
 * away for a night (APP-331). Repeat takes a preset or Custom…, and saving
 * one occurrence of a series asks which ones the change is for (APP-330).
 */
export function EventDialog({
  event,
  day,
  today,
  calendars,
  people,
  onSaved,
  onClose,
}: {
  /** The event being edited; absent for a new one. */
  event?: CalendarEvent
  /** The day a new event starts on. */
  day: string
  today: string
  /** The calendars that can be written to. */
  calendars: readonly WebCalendar[]
  people: readonly CalendarPerson[]
  /** `id` names what to open: the event, or the occurrence of a series. */
  onSaved: (saved: { id: string; date: string; calendarId: string }) => void
  onClose: () => void
}) {
  const { slug: groupSlug, timeZone } = useRequiredCurrentGroup()
  const { locale, messages } = useI18n()
  const words = messages.calendar
  const errorText = useCalendarErrorText()
  const add = useMutation(api.calendar.addCalendarEvent)
  const update = useMutation(api.calendar.updateEvent)
  // What is stored now, for a save that comes after somebody else's change.
  const stored = useCalendarEvent(event?.id)
  const latest = useRef(stored)
  latest.current = stored
  const { confirm, dialog } = useConfirmAction()
  const formId = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)

  const [initial] = useState(() =>
    event ? valuesOf(event) : emptyEvent(day, calendars[0]?.id ?? null),
  )
  const [values, setValues] = useState<EventValues>(initial)
  const [key] = useState(() => crypto.randomUUID())
  // The revision the Member was warned about: saving again replaces that one.
  const [warned, setWarned] = useState<number | null>(null)
  const [asNew, setAsNew] = useState(!event)
  const [errors, setErrors] = useState<CalendarFieldErrors>({})
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // Custom… stays open while the Member builds a rule that reads as a preset.
  const [custom, setCustom] = useState(
    () => repeatPreset(initial.repeat, initial.date) === 'custom',
  )
  const [askingScope, setAskingScope] = useState(false)
  // A calendar can go while the dialog is open.
  const calendarId =
    calendars.find(({ id }) => id === values.calendarId)?.id ??
    calendars[0]?.id ??
    null
  const set = (change: Partial<EventValues>) => {
    setValues((current) => ({ ...current, ...change }))
    setFailure(null)
  }

  const close = () => {
    if (submitting.current) return
    if (!isChanged(values, initial)) return onClose()
    confirm({
      title: words.unsavedChanges,
      confirmLabel: words.web.discard,
      run: onClose,
    })
  }

  // What is wrong with the end is said as soon as it is wrong (APP-331).
  const live = validateCalendarFields({ ...values, calendarId })
  const endProblem =
    live.endDate ??
    (live.time === 'endBeforeStart' ? live.time : undefined)
  // The end that would make it right: the start's day, or the next for a night.
  const fixedEnd =
    endProblem === 'endBeforeStart'
      ? compareIsoDates(values.endDate, values.date) < 0
        ? values.date
        : addDays(values.date, 1)
      : null
  const overnight =
    !values.allDay && compareIsoDates(values.endDate, values.date) > 0
  const occurrence = Boolean(event && !asNew && isOccurrence(event))
  // Another calendar or another rule is the series', never one occurrence's.
  const allowThis =
    calendarId === initial.calendarId &&
    JSON.stringify(values.repeat) === JSON.stringify(initial.repeat)

  const save = (submitted: FormEvent) => {
    submitted.preventDefault()
    if (submitting.current || endProblem) return
    const problems = validateCalendarFields({ ...values, calendarId })
    setErrors(problems)
    if (hasCalendarErrors(problems) || !calendarId) {
      if (problems.title) titleRef.current?.focus()
      return
    }
    if (occurrence) setAskingScope(true)
    else void send()
  }

  const send = async (scope?: EventScope) => {
    if (submitting.current || !calendarId) return
    submitting.current = true
    setSaving(true)
    setFailure(null)
    const {
      location,
      notes,
      startMinutes,
      endMinutes,
      endDate,
      repeat,
      ...rest
    } = savedFields(values)
    const fields = {
      ...rest,
      groupSlug,
      calendarId: calendarId as Id<'calendars'>,
      assigneeIds: values.assigneeIds as Id<'users'>[],
    }
    try {
      const id =
        event && !asNew
          ? (
              await update({
                ...fields,
                id: storedId(event),
                expectedRevision: warned ?? event.revision,
                startMinutes,
                endMinutes,
                endDate,
                repeat,
                location,
                notes,
                ...(scope && event.occurrenceDate
                  ? { occurrenceDate: event.occurrenceDate, scope }
                  : {}),
              })
            ).id
          : await add({
              ...fields,
              startMinutes: startMinutes ?? undefined,
              endMinutes: endMinutes ?? undefined,
              endDate: endDate ?? undefined,
              repeat: repeat ?? undefined,
              location: location ?? undefined,
              notes: notes ?? undefined,
              idempotencyKey: key,
            })
      submitting.current = false
      // One occurrence keeps the date it is named by; a series is opened at
      // the occurrence on the day that was saved.
      const opened =
        scope === 'this' && event?.occurrenceDate
          ? occurrenceId(storedId(event), event.occurrenceDate)
          : repeat
            ? occurrenceId(id, values.date)
            : id
      onSaved({ id: opened, date: values.date, calendarId })
    } catch (caught) {
      submitting.current = false
      setSaving(false)
      const refusal = readCalendarRefusal(caught)
      if (refusal === 'conflict') {
        setWarned(latest.current?.revision ?? null)
        setFailure(words.web.conflictSave)
      } else if (
        event &&
        latest.current === null &&
        (refusal === 'not-found' || refusal === 'deleted')
      ) {
        setAsNew(true)
        setFailure(words.web.deletedSave)
      } else setFailure(errorText(caught, words.errors.save))
    }
  }

  // Somebody who left the Group stays on the event until taken off it.
  const choices = [
    ...people.map(({ id }) => id),
    ...initial.assigneeIds.filter(
      (id) => !people.some((person) => person.id === id),
    ),
  ]
  const problem = (field: keyof CalendarFieldErrors) => {
    const kind = errors[field]
    // An end before the start is said below Ends, as it happens.
    return kind && kind !== 'endBeforeStart'
      ? words.validation[kind]
      : undefined
  }

  return (
    <>
      <Dialog
        title={event ? words.web.editTitle : words.newEvent}
        onClose={close}
        initialFocus={titleRef}
        actions={
          <>
            <button
              type="button"
              onClick={close}
              className={buttonClass.secondary}
            >
              {messages.common.actions.cancel}
            </button>
            <button
              type="submit"
              form={formId}
              disabled={saving || endProblem !== undefined}
              className={`${buttonClass.primary} disabled:opacity-40`}
            >
              {saving ? messages.common.actions.saving : words.save}
            </button>
          </>
        }
      >
        <form
          id={formId}
          noValidate
          onSubmit={save}
          className="grid grid-cols-[minmax(0,1fr)] gap-3.5"
        >
          <Field label={words.title} error={problem('title')}>
            {(props) => (
              <input
                {...props}
                ref={titleRef}
                value={values.title}
                placeholder={words.titlePlaceholder}
                onChange={(e) => set({ title: e.target.value })}
                className={inputClass}
              />
            )}
          </Field>
          <Field label={words.calendar} error={problem('calendarId')}>
            {(props) => (
              <select
                {...props}
                value={calendarId ?? ''}
                onChange={(e) => set({ calendarId: e.target.value })}
                className={inputClass}
              >
                {calendars.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <label className="flex min-h-[var(--size-control-min)] items-center gap-2.5 text-subhead">
            <input
              type="checkbox"
              checked={values.allDay}
              onChange={(e) =>
                set({
                  allDay: e.target.checked,
                  ...(!e.target.checked && values.startMinutes === null
                    ? startingAt(
                        defaultStart(values.date, today, hourIn(timeZone)),
                      )
                    : {}),
                })
              }
              className="size-5 accent-[var(--accent-text)]"
            />
            {words.allDay}
          </label>
          <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
            <legend className="mb-1.5 p-0 text-footnote font-semibold text-[var(--muted)]">
              {words.starts}
            </legend>
            <div className={values.allDay ? 'grid' : 'grid grid-cols-2 gap-3'}>
              <Field label={words.web.startDate} error={problem('date')} quiet>
                {(props) => (
                  <input
                    {...props}
                    type="date"
                    value={values.date}
                    onChange={(e) => {
                      const moved = moveDate(values, e.target.value)
                      // An occurrence moves on its own; its series' rule
                      // stays, so "This event only" is still offered.
                      set(
                        custom || occurrence
                          ? { ...moved, repeat: values.repeat }
                          : moved,
                      )
                    }}
                    className={inputClass}
                  />
                )}
              </Field>
              {values.allDay ? null : (
                <Field label={words.startTime} error={problem('time')} quiet>
                  {(props) => (
                    <input
                      {...props}
                      type="time"
                      value={clockValue(values.startMinutes)}
                      onChange={(e) => {
                        const start = clockToMinutes(e.target.value)
                        // Across midnight the end is its own; it does not move.
                        set(
                          overnight
                            ? { startMinutes: start }
                            : moveStart(values, start),
                        )
                      }}
                      className={inputClass}
                    />
                  )}
                </Field>
              )}
            </div>
          </fieldset>
          <fieldset
            className="m-0 grid min-w-0 gap-1.5 border-0 p-0"
            aria-describedby={endProblem ? `${formId}-end` : undefined}
          >
            <legend className="mb-1.5 p-0 text-footnote font-semibold text-[var(--muted)]">
              {words.ends}
            </legend>
            <div className={values.allDay ? 'grid' : 'grid grid-cols-2 gap-3'}>
              <Field label={words.web.endDate} quiet>
                {(props) => (
                  <input
                    {...props}
                    type="date"
                    value={values.endDate}
                    aria-invalid={live.endDate ? true : undefined}
                    onChange={(e) => set({ endDate: e.target.value })}
                    className={inputClass}
                  />
                )}
              </Field>
              {values.allDay ? null : (
                <Field label={words.endTime} quiet>
                  {(props) => (
                    <input
                      {...props}
                      type="time"
                      value={clockValue(values.endMinutes)}
                      aria-invalid={
                        live.time === 'endBeforeStart' ? true : undefined
                      }
                      onChange={(e) =>
                        set({ endMinutes: clockToMinutes(e.target.value) })
                      }
                      className={inputClass}
                    />
                  )}
                </Field>
              )}
            </div>
            {endProblem ? (
              <div
                id={`${formId}-end`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
              >
                <p
                  role="status"
                  className="m-0 text-footnote font-semibold text-[var(--danger)]"
                >
                  {words.validation[endProblem]}
                </p>
                {fixedEnd ? (
                  <button
                    type="button"
                    onClick={() => set({ endDate: fixedEnd })}
                    className={buttonClass.small}
                  >
                    {fmt(words.fixEnd, {
                      date: daySectionHeading(fixedEnd, locale),
                    })}
                  </button>
                ) : null}
              </div>
            ) : overnight ? (
              <p className="m-0 text-footnote text-[var(--muted)]">
                {words.overnightNote}
              </p>
            ) : null}
          </fieldset>
          <Field label={words.repeat.label} error={custom ? undefined : problem('repeat')}>
            {(props) => (
              <select
                {...props}
                value={
                  custom ? 'custom' : repeatPreset(values.repeat, values.date)
                }
                onChange={(e) => {
                  const preset = e.target.value as EventRepeatPreset
                  setCustom(preset === 'custom')
                  set({
                    repeat: withPreset(preset, values.repeat, values.date),
                  })
                }}
                className={inputClass}
              >
                {PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset === 'never'
                      ? words.repeat.never
                      : words.repeat.presets[preset]}
                  </option>
                ))}
                <option value="custom">{words.repeat.custom}</option>
              </select>
            )}
          </Field>
          {custom && values.repeat ? (
            <RepeatFields
              repeat={values.repeat}
              date={values.date}
              error={problem('repeat')}
              onChange={(repeat) => set({ repeat })}
            />
          ) : null}
          {choices.length > 0 ? (
            <fieldset className="m-0 grid gap-1.5 border-0 p-0">
              <legend className="mb-1.5 p-0 text-footnote font-semibold text-[var(--muted)]">
                {words.who}
              </legend>
              <div className="flex flex-wrap gap-2">
                {choices.map((id) => {
                  const on = values.assigneeIds.includes(id)
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        set({
                          assigneeIds: on
                            ? values.assigneeIds.filter((each) => each !== id)
                            : [...values.assigneeIds, id],
                        })
                      }
                      className={`inline-flex min-h-9 pointer-coarse:min-h-[var(--size-control-min)] items-center rounded-[var(--radius-pill)] border px-3.5 text-subhead ${
                        on
                          ? 'border-[var(--ink)] bg-[var(--surface-2)] font-semibold'
                          : 'border-[var(--control-edge)] bg-transparent'
                      }`}
                    >
                      {nameOf(id, people, words.formerMember)}
                    </button>
                  )
                })}
              </div>
            </fieldset>
          ) : null}
          <Field label={words.location} error={problem('location')}>
            {(props) => (
              <input
                {...props}
                value={values.location}
                placeholder={words.locationPlaceholder}
                onChange={(e) => set({ location: e.target.value })}
                className={inputClass}
              />
            )}
          </Field>
          <Field label={words.notes} error={problem('notes')}>
            {(props) => (
              <textarea
                {...props}
                rows={3}
                value={values.notes}
                placeholder={words.notesPlaceholder}
                onChange={(e) => set({ notes: e.target.value })}
                className={inputClass}
              />
            )}
          </Field>
          {failure ? (
            <p role="alert" className="m-0 text-subhead text-[var(--danger)]">
              {failure}
            </p>
          ) : null}
        </form>
      </Dialog>
      {askingScope ? (
        <ScopeDialog
          kind="edit"
          allowThis={allowThis}
          onClose={() => setAskingScope(false)}
          onChoose={(scope) => {
            setAskingScope(false)
            void send(scope)
          }}
        />
      ) : null}
      {dialog}
    </>
  )
}

function Field({
  label,
  error,
  quiet = false,
  children,
}: {
  label: string
  error?: string
  /** Inside a Starts or Ends group, whose legend already says which. */
  quiet?: boolean
  children: (props: {
    id: string
    'aria-invalid': boolean | undefined
    'aria-describedby': string | undefined
  }) => ReactNode
}) {
  const id = useId()
  return (
    <div className="grid min-w-0 gap-1.5">
      <label
        htmlFor={id}
        className={
          quiet
            ? 'sr-only'
            : 'text-footnote font-semibold text-[var(--muted)]'
        }
      >
        {label}
      </label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? `${id}-error` : undefined,
      })}
      {error ? (
        <p
          id={`${id}-error`}
          className="m-0 text-footnote text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}
