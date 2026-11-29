import {
  amsterdamDayOf,
  checkEnergyReading,
  energySwapDefault,
  parseMeterReading,
} from '@gather/core/energy'
import { energyChannelName } from '@gather/core/energy-present'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { type FormEvent, useId, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, useI18n } from '../../lib/i18n'
import { Dialog } from '../app/Dialog'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import {
  FIELD,
  PRIMARY,
  readingDate,
  readingNumber,
  SECONDARY,
  useEnergyRefusal,
  useEnergyToday,
} from './energyShared'

type Meter = NonNullable<
  FunctionReturnType<typeof api.energySources.list>
>['meters'][number]

/**
 * Replacing typed meters (APP-721, `designs/energy/followups_final.md`
 * E721-Web): which counters, the day, and per counter the old meter's last
 * reading (optional) and the new meter's first one, which may be lower. The
 * off-peak and normal counters start switched on together: they are one meter.
 */
export function EnergySwapMeterDialog({
  meters,
  pickedId,
  onClose,
  onDone,
}: {
  meters: readonly Meter[]
  pickedId: Id<'energyChannels'>
  onClose: () => void
  onDone: () => void
}) {
  const group = useRequiredCurrentGroup()
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.sources
  const refusal = useEnergyRefusal()
  const swap = useMutation(api.energyReadings.swapMeter)
  const { today } = useEnergyToday()
  const ids = useId()
  const [picked, setPicked] = useState<readonly string[]>(() =>
    energySwapDefault(meters, pickedId),
  )
  const [day, setDay] = useState(today)
  const [last, setLast] = useState<Record<string, string>>({})
  const [first, setFirst] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const chosen = meters.filter((each) => picked.includes(each._id))

  /** The problems of the typed fields, keyed `last-<id>` and `first-<id>`. */
  const check = () => {
    const found: Record<string, string> = {}
    for (const meter of chosen) {
      const lastText = last[meter._id] ?? ''
      if (meter.last && amsterdamDayOf(meter.last.at) > day) {
        found[`last-${meter._id}`] = words.refusals.swapBeforeReading
      } else if (lastText.trim()) {
        const previous =
          meter.last && amsterdamDayOf(meter.last.at) < day
            ? meter.last.value
            : undefined
        const problem = checkEnergyReading(parseMeterReading(lastText), {
          previous,
        })
        if (problem === 'lowerThanPrevious' && meter.last) {
          found[`last-${meter._id}`] = fmt(words.readings.lower, {
            value: readingNumber(meter.last.value, locale),
          })
        } else if (problem) {
          found[`last-${meter._id}`] =
            problem === 'negative'
              ? words.readings.negative
              : words.readings.notANumber
        }
      }
      const firstText = first[meter._id] ?? ''
      const problem = firstText.trim()
        ? checkEnergyReading(parseMeterReading(firstText))
        : 'missing'
      if (problem) {
        found[`first-${meter._id}`] =
          problem === 'missing'
            ? copy.swapNewNeeded
            : problem === 'negative'
              ? words.readings.negative
              : words.readings.notANumber
      }
    }
    return found
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    if (chosen.length === 0) {
      setFormError(words.refusals.pickChannel)
      return
    }
    const found = check()
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      await swap({
        groupSlug: group.slug,
        day,
        meters: chosen.map((meter) => {
          const lastValue = parseMeterReading(last[meter._id] ?? '')
          return {
            channelId: meter._id,
            ...(lastValue === null ? {} : { lastValue }),
            firstValue: parseMeterReading(first[meter._id] ?? '') as number,
          }
        }),
      })
      onDone()
    } catch (caught) {
      setFormError(refusal(caught))
      setSaving(false)
    }
  }

  const field = (
    key: string,
    label: string,
    hint: string,
    unit: string,
    value: string,
    onChange: (text: string) => void,
  ) => {
    const id = `${ids}-${key}`
    const error = errors[key]
    return (
      <div key={key} className="grid gap-1">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <div className="flex items-center gap-2">
          <input
            id={id}
            className={FIELD}
            inputMode="decimal"
            autoComplete="off"
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
            onChange={(event) => onChange(event.target.value)}
          />
          <span className="w-10 shrink-0 text-sm text-[var(--muted)]">
            {unit}
          </span>
        </div>
        <p id={`${id}-hint`} className="m-0 text-xs text-[var(--muted)]">
          {hint}
        </p>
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
  }

  return (
    <Dialog
      title={copy.swapTitle}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={SECONDARY} onClick={onClose}>
            {messages.common.actions.cancel}
          </button>
          <button
            type="submit"
            form={`${ids}-form`}
            className={PRIMARY}
            disabled={saving}
          >
            {saving ? copy.swapSaving : copy.swapConfirm}
          </button>
        </>
      }
    >
      <form
        id={`${ids}-form`}
        className="grid gap-4"
        onSubmit={submit}
        noValidate
      >
        <fieldset className="m-0 grid gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-sm font-medium">
            {copy.swapChannels}
          </legend>
          <div className="flex flex-wrap gap-2">
            {meters.map((meter) => (
              <label
                key={meter._id}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--hair)] px-3 text-sm has-[:checked]:border-[var(--ink)] has-[:checked]:font-semibold"
              >
                <input
                  type="checkbox"
                  checked={picked.includes(meter._id)}
                  onChange={(event) => {
                    const on = event.target.checked
                    setPicked((current) =>
                      on
                        ? [...current, meter._id]
                        : current.filter((each) => each !== meter._id),
                    )
                  }}
                />
                {energyChannelName(meter, words)}
              </label>
            ))}
          </div>
          <p className="m-0 text-xs text-[var(--muted)]">
            {copy.swapChannelsHint}
          </p>
        </fieldset>
        <label className="grid gap-1 text-sm font-medium" htmlFor={`${ids}-day`}>
          {copy.swapDate}
          <input
            id={`${ids}-day`}
            type="date"
            className={FIELD}
            value={day}
            max={today}
            required
            onChange={(event) => {
              const next = event.target.value
              if (next && next <= today) setDay(next)
            }}
          />
        </label>
        {chosen.map((meter) => {
          const channel = energyChannelName(meter, words)
          const unit = words.units[meter.unit]
          return (
            <div key={meter._id} className="grid gap-3">
              {field(
                `last-${meter._id}`,
                fmt(copy.swapOld, { channel }),
                meter.last
                  ? fmt(copy.swapOldHint, {
                      value: readingNumber(meter.last.value, locale),
                      unit,
                      date: readingDate(meter.last.at, locale),
                    })
                  : copy.swapOldHintNone,
                unit,
                last[meter._id] ?? '',
                (text) =>
                  setLast((current) => ({ ...current, [meter._id]: text })),
              )}
              {field(
                `first-${meter._id}`,
                fmt(copy.swapNew, { channel }),
                copy.swapNewHint,
                unit,
                first[meter._id] ?? '',
                (text) =>
                  setFirst((current) => ({ ...current, [meter._id]: text })),
              )}
            </div>
          )
        })}
        {formError ? (
          <p role="alert" className="m-0 text-sm text-[var(--danger)]">
            {formError}
          </p>
        ) : null}
      </form>
    </Dialog>
  )
}
