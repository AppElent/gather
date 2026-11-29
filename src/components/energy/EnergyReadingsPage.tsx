import {
  checkEnergyReading,
  type EnergyReadingProblem,
  energyNeedsElectricityMeter,
  parseMeterReading,
} from '@gather/core/energy'
import { energyChannelName } from '@gather/core/energy-present'
import { readEnergyRefusal } from '@gather/core/refusals'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Trash2 } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, type Messages, useI18n } from '../../lib/i18n'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { useConfirmAction } from '../app/ConfirmAction'
import { SurfaceCard } from '../app/ShellPrimitives'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import {
  energyTrail,
  FIELD,
  PRIMARY,
  readingDate,
  readingNumber,
  SECONDARY,
  useEnergyRefusal,
  useEnergyToday,
} from './energyShared'

type ReadingForm = NonNullable<FunctionReturnType<typeof api.energyReadings.form>>
type Channel = ReadingForm['channels'][number]
type RecentReading = FunctionReturnType<typeof api.energyReadings.recent>[number]

/**
 * Typing meter readings (APP-494, design section 10).
 *
 * One cumulative reading per meter for a day. A reading lower than the one
 * before it is refused inline, before anything is sent, because a meter only
 * counts up: a new meter is a new channel under Sources. A site without typed
 * meters first says which ones it reads. Below the form, the readings typed
 * lately, each with a Delete that asks first (APP-714). A site that typed
 * only gas while Home Assistant measured electricity is offered the
 * electricity meter once nothing measures it (APP-723).
 */
export function EnergyReadingsPage() {
  const group = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const copy = messages.energy.readings
  const { today } = useEnergyToday()
  const [day, setDay] = useState(today)
  const form = useQuery(api.energyReadings.form, { groupSlug: group.slug, day })
  const ids = useId()
  // The date stays on screen while another day loads, so it keeps its focus.
  const [hasMeters, setHasMeters] = useState(false)
  if (form && form.channels.length > 0 && !hasMeters) setHasMeters(true)
  const showDate = hasMeters && form !== null

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <Breadcrumbs trail={energyTrail(messages, copy.title)} className="mb-0" />
      <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
      {showDate ? (
        <SurfaceCard className="grid gap-2">
          <label
            className="grid gap-1 text-sm font-medium"
            htmlFor={`${ids}-day`}
          >
            {copy.date}
            <input
              id={`${ids}-day`}
              type="date"
              className={FIELD}
              value={day}
              max={today}
              required
              onChange={(event) => {
                const picked = event.target.value
                if (picked && picked <= today) setDay(picked)
              }}
            />
          </label>
        </SurfaceCard>
      ) : null}
      {form === undefined ? (
        <div className="h-40 animate-pulse rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface-2)]" />
      ) : form === null ? (
        <SurfaceCard>
          <p className="m-0 text-sm">{messages.energy.empty.summary}</p>
        </SurfaceCard>
      ) : form.channels.length === 0 ? (
        <SetupMeters groupSlug={group.slug} measured={form.measured} />
      ) : (
        <>
          <ReadingsForm
            // A new day starts from empty fields.
            key={day}
            groupSlug={group.slug}
            form={form}
            day={day}
          />
          {energyNeedsElectricityMeter(form) ? (
            <SetupMeters
              groupSlug={group.slug}
              measured={form.measured}
              electricityOnly
            />
          ) : null}
          <RecentReadings groupSlug={group.slug} />
        </>
      )}
    </div>
  )
}

/**
 * The readings typed lately, newest first. Deleting one asks first, names
 * the reading, and says usage and costs are worked out again without it.
 */
function RecentReadings({ groupSlug }: { groupSlug: string }) {
  const { messages, locale } = useI18n()
  const copy = messages.energy.readings
  const recent = useQuery(api.energyReadings.recent, { groupSlug })
  const remove = useMutation(api.energyReadings.remove)
  const { confirm, dialog } = useConfirmAction()
  if (!recent || recent.length === 0) return null

  const describe = (reading: RecentReading) => ({
    channel: energyChannelName(reading, messages.energy),
    value: readingNumber(reading.value, locale),
    unit: messages.energy.units[reading.unit],
    date: readingDate(reading.at, locale),
  })

  return (
    <section aria-labelledby="energy-recent-readings">
      <SurfaceCard className="grid gap-2">
        <h2
          id="energy-recent-readings"
          className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]"
        >
          {copy.recentHeading}
        </h2>
        <ul className="m-0 grid list-none divide-y divide-[var(--hair)] p-0">
          {recent.map((reading) => {
            const words = describe(reading)
            return (
              <li
                key={reading._id}
                className="flex min-h-[var(--size-row-min)] items-center gap-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-sm font-semibold">{words.channel}</p>
                  <p className="m-0 text-sm text-[var(--muted)]">
                    {fmt(copy.recentRow, words)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={fmt(copy.deleteReading, words)}
                  className="grid min-h-9 min-w-9 shrink-0 place-items-center rounded-[var(--radius-control)] text-[var(--danger)]"
                  onClick={() =>
                    confirm({
                      title: copy.deleteTitle,
                      body: fmt(copy.deleteBody, words),
                      confirmLabel: messages.common.actions.delete,
                      errorFallback: copy.deleteFailed,
                      run: async () => {
                        try {
                          await remove({ groupSlug, readingId: reading._id })
                        } catch (caught) {
                          // A keyed refusal reads in words; anything else
                          // falls back to `deleteFailed`.
                          const code = readEnergyRefusal(caught)
                          throw code
                            ? new Error(messages.energy.refusals[code])
                            : caught
                        }
                      },
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
      </SurfaceCard>
      {dialog}
    </section>
  )
}

function problemText(
  problem: EnergyReadingProblem,
  channel: Channel,
  messages: Messages,
  locale: string,
): string {
  const copy = messages.energy.readings
  if (problem === 'lowerThanPrevious' && channel.previous) {
    return fmt(copy.lower, {
      value: readingNumber(channel.previous.value, locale),
    })
  }
  if (problem === 'higherThanNext' && channel.next) {
    return fmt(copy.higher, {
      value: readingNumber(channel.next.value, locale),
      date: readingDate(channel.next.at, locale),
    })
  }
  return problem === 'negative' ? copy.negative : copy.notANumber
}

function ReadingsForm({
  groupSlug,
  form,
  day,
}: {
  groupSlug: string
  form: ReadingForm
  day: string
}) {
  const { messages, locale } = useI18n()
  const copy = messages.energy.readings
  const refusal = useEnergyRefusal()
  const save = useMutation(api.energyReadings.save)
  const ids = useId()
  const [values, setValues] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  /** The problem with one field, or null; a blank field is skipped. */
  const check = (channel: Channel, text: string): string | null => {
    if (!text.trim()) return null
    const value = parseMeterReading(text)
    const problem = checkEnergyReading(value, {
      previous: channel.previous?.value,
      next: channel.next?.value,
    })
    return problem ? problemText(problem, channel, messages, locale) : null
  }

  const validate = (channel: Channel) => {
    const problem = check(channel, values[channel._id] ?? '')
    setErrors((current) => {
      const next = { ...current }
      if (problem) next[channel._id] = problem
      else delete next[channel._id]
      return next
    })
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaved(false)
    setFormError(null)
    const found: Record<string, string> = {}
    const readings: { channelId: Id<'energyChannels'>; value: number }[] = []
    for (const channel of form.channels) {
      const text = values[channel._id] ?? ''
      const problem = check(channel, text)
      if (problem) found[channel._id] = problem
      else if (text.trim()) {
        readings.push({
          channelId: channel._id,
          value: parseMeterReading(text) as number,
        })
      }
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return
    if (readings.length === 0) {
      setFormError(copy.nothingTyped)
      return
    }
    setSaving(true)
    try {
      await save({ groupSlug, day, readings })
      setValues({})
      setSaved(true)
    } catch (caught) {
      setFormError(refusal(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <SurfaceCard className="grid gap-4">
        <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
          {copy.heading}
        </h3>
        {form.channels.map((channel) => {
          const id = `${ids}-${channel._id}`
          const unit = messages.energy.units[channel.unit]
          const error = errors[channel._id]
          const hints = [
            `${id}-previous`,
            channel.onDay ? `${id}-replaces` : null,
            error ? `${id}-error` : null,
          ]
            .filter(Boolean)
            .join(' ')
          return (
            <div key={channel._id} className="grid gap-1">
              <label htmlFor={id} className="text-sm font-semibold">
                {energyChannelName(channel, messages.energy)}
              </label>
              <p
                id={`${id}-previous`}
                className="m-0 text-sm text-[var(--muted)]"
              >
                {channel.previous
                  ? fmt(copy.previous, {
                      value: readingNumber(channel.previous.value, locale),
                      unit,
                      date: readingDate(channel.previous.at, locale),
                    })
                  : copy.previousNone}
              </p>
              <div className="flex items-center gap-2">
                <input
                  id={id}
                  className={FIELD}
                  inputMode="decimal"
                  autoComplete="off"
                  value={values[channel._id] ?? ''}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={hints}
                  onChange={(event) => {
                    const text = event.target.value
                    setValues((current) => ({
                      ...current,
                      [channel._id]: text,
                    }))
                    setSaved(false)
                  }}
                  onBlur={() => validate(channel)}
                />
                <span className="w-10 shrink-0 text-sm text-[var(--muted)]">
                  {unit}
                </span>
              </div>
              {channel.onDay ? (
                <p
                  id={`${id}-replaces`}
                  className="m-0 text-xs text-[var(--muted)]"
                >
                  {fmt(copy.replaces, {
                    value: readingNumber(channel.onDay.value, locale),
                    unit,
                  })}
                </p>
              ) : null}
              {error ? (
                <p
                  id={`${id}-error`}
                  role="alert"
                  className="m-0 text-sm text-[var(--danger)]"
                >
                  {error}
                </p>
              ) : null}
            </div>
          )
        })}
      </SurfaceCard>

      <p className="m-0 text-sm text-[var(--muted)]">{copy.footnote}</p>

      {formError ? (
        <p role="alert" className="m-0 text-sm text-[var(--danger)]">
          {formError}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="m-0 text-sm font-semibold">
          {copy.saved}
        </p>
      ) : null}

      <div>
        <button type="submit" className={PRIMARY} disabled={saving}>
          {saving ? copy.saving : copy.save}
        </button>
      </div>
    </form>
  )
}

/**
 * Which meters the Group reads: one channel per counter. `electricityOnly`
 * adds the electricity meter to a site that reads other meters already.
 */
function SetupMeters({
  groupSlug,
  measured,
  electricityOnly = false,
}: {
  groupSlug: string
  measured: ReadingForm['measured']
  electricityOnly?: boolean
}) {
  const { messages } = useI18n()
  const copy = messages.energy.readings
  const refusal = useEnergyRefusal()
  const setup = useMutation(api.energyReadings.setupChannels)
  const ids = useId()
  const [choice, setChoice] = useState({ split: false, export: false, gas: false })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const covered = measured.includes('gridImport')
  const options: {
    key: keyof typeof choice
    label: string
    hint: string
  }[] = [
    // A connected source measures these already (APP-495).
    ...(covered
      ? []
      : [
          {
            key: 'split' as const,
            label: copy.setupSplit,
            hint: copy.setupSplitHint,
          },
        ]),
    ...(electricityOnly || measured.includes('gridExport')
      ? []
      : [
          {
            key: 'export' as const,
            label: copy.setupExport,
            hint: copy.setupExportHint,
          },
        ]),
    ...(electricityOnly || measured.includes('gas')
      ? []
      : [{ key: 'gas' as const, label: copy.setupGas, hint: copy.setupGasHint }]),
  ]

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await setup({
        groupSlug,
        ...choice,
        sourceLabel: messages.energy.site.manualSourceLabel,
      })
    } catch (caught) {
      setError(refusal(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <SurfaceCard className="grid gap-3">
        <h3 className="m-0 text-lg font-semibold">
          {electricityOnly
            ? copy.electricityTitle
            : covered
              ? copy.measuredTitle
              : copy.setupTitle}
        </h3>
        <p className="m-0 text-sm text-[var(--muted)]">
          {electricityOnly
            ? copy.electricityBody
            : covered
              ? copy.measuredBody
              : copy.setupBody}
        </p>
        {options.map((option) => (
          <label
            key={option.key}
            htmlFor={`${ids}-${option.key}`}
            className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-[var(--hair)] p-3 has-[:checked]:border-[var(--ink)]"
          >
            <input
              id={`${ids}-${option.key}`}
              type="checkbox"
              checked={choice[option.key]}
              aria-describedby={`${ids}-${option.key}-hint`}
              onChange={(event) => {
                const checked = event.target.checked
                setChoice((current) => ({ ...current, [option.key]: checked }))
              }}
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent-text)]"
            />
            <span className="grid gap-0.5">
              <span className="text-sm font-semibold">{option.label}</span>
              <span
                id={`${ids}-${option.key}-hint`}
                className="text-xs text-[var(--muted)]"
              >
                {option.hint}
              </span>
            </span>
          </label>
        ))}
        {error ? (
          <p role="alert" className="m-0 text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}
        {covered && options.length === 0 ? null : (
          <div>
            <button
              type="submit"
              // Below the readings form, whose Save stays the one primary action.
              className={electricityOnly ? SECONDARY : PRIMARY}
              disabled={
                saving ||
                (covered && !options.some((option) => choice[option.key]))
              }
            >
              {electricityOnly ? copy.electricitySubmit : copy.setupSubmit}
            </button>
          </div>
        )}
      </SurfaceCard>
    </form>
  )
}
