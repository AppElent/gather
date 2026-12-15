import { amsterdamIsoDate } from '@gather/core/civil-date'
import {
  amsterdamDayOf,
  energyMonthCost,
  energyMonthOf,
  energyYearMonths,
} from '@gather/core/energy'
import {
  capitalise,
  type EnergyChartValues,
  formatEnergyDate,
  formatEnergyNumber,
  type mirrorHeights,
  usageDaysOf,
  type yearPairHeights,
} from '@gather/core/energy-present'
import { readEnergyRefusal } from '@gather/core/refusals'
import { Link } from '@tanstack/react-router'
import { useQueries } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { type ReactNode, useEffect, useId, useMemo, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, type Messages, useI18n } from '../../lib/i18n'
import { type AppLink, linkTo } from '../../lib/links'
import type { Crumb } from '../app/Breadcrumbs'
import { barOpacity, ChartHead, ChartSlider } from './energyChartSlider'

/**
 * What the Energy pages share (APP-494): the day it is in Amsterdam, the
 * trail back to Energy, the segmented control, the period stepper, nav rows
 * and the two chart shapes of the design's chart grammar
 * (`designs/energy/README.md` section 11).
 *
 * Colours are the web palette's own tokens: ink is `--ink`, last year is
 * `--muted`, the baseline is `--hair`, and solar takes `--energy-solar`,
 * Energy's group colour as the phone draws it: the Home text in light (the
 * fill is too faint on `surface` there) and the Home fill in dark (APP-742).
 */

/**
 * A day or a month. Read off `day`, whose `hours` are typed; a month's are
 * always empty, which its handler's type narrows to `never[]`.
 */
export type EnergyPeriod = NonNullable<
  FunctionReturnType<typeof api.energyUsage.day>
>
export type EnergyCostTotals = NonNullable<EnergyPeriod['totals']['cost']>
export type EnergyContractSummary = NonNullable<EnergyPeriod['contract']>

export const PRIMARY =
  'inline-flex min-h-10 items-center justify-center rounded-[var(--radius-control)] bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-60'
export const SECONDARY =
  'inline-flex min-h-10 items-center justify-center rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-60'
/** 16px on phones so iOS does not zoom in on focus, as the kitchen fields. */
export const FIELD =
  'min-h-11 w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface)] px-3 text-[16px] text-[var(--ink)] outline-none focus:border-[var(--ink)] sm:text-sm'
/** The wash card that carries a page's total. */
export const WASH =
  'grid gap-1.5 rounded-[calc(var(--radius-control)*2)] bg-[var(--surface-2)] p-4'
export const NUMERAL =
  'font-rounded text-4xl font-bold leading-tight tabular-nums sm:text-5xl'

function readEnergyClock() {
  const today = amsterdamIsoDate()
  return { today, month: energyMonthOf(today), now: Date.now() }
}

/**
 * Today in Amsterdam, which is the Group's calendar day (ADR-0040). It moves
 * on at midnight and when the tab comes back, so a page left open overnight
 * reaches the new day.
 */
export function useEnergyToday() {
  const [clock, setClock] = useState(readEnergyClock)
  useEffect(() => {
    const refresh = () =>
      setClock((current) => {
        const next = readEnergyClock()
        return next.today === current.today ? current : next
      })
    const timer = setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return clock
}

/** The same, moving with the minute: for what is said about this hour. */
export function useEnergyMinute() {
  const [clock, setClock] = useState(readEnergyClock)
  useEffect(() => {
    const refresh = () => setClock(readEnergyClock())
    const timer = setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return clock
}

/** The trail from Energy to a page below it. */
export function energyTrail(messages: Messages, label: string): Crumb[] {
  return [
    { label: messages.modules.byId.energy.label, link: linkTo('energy') },
    { label },
  ]
}

/** A server refusal in words: keyed Energy codes first, then the shared reader. */
export function useEnergyRefusal() {
  const { messages } = useI18n()
  const errorText = useErrorMessage()
  return (caught: unknown) => {
    const code = readEnergyRefusal(caught)
    return code
      ? messages.energy.refusals[code]
      : errorText(caught, messages.common.errors.didNotWork)
  }
}

/** "Zonneplan, dynamic · since 1 January 2026". */
export function contractSummary(
  contract: { kind: 'dynamic' | 'fixed'; supplierName?: string; validFrom: string },
  messages: Messages,
  locale: string,
): string {
  const words = messages.energy.contract
  const kind = words[contract.kind]
  const date = formatEnergyDate(contract.validFrom, locale, 'dayMonthYear')
  return contract.supplierName
    ? fmt(words.summary, {
        supplier: contract.supplierName,
        kind: kind.toLocaleLowerCase(locale),
        date,
      })
    : fmt(words.summaryNoSupplier, { kind, date })
}

/** As many decimals as the meter gave, at most three: 24.219,8 or 8.123,456. */
export function readingNumber(value: number, locale: string): string {
  const decimals = Math.min(3, (String(value).split('.')[1] ?? '').length)
  return formatEnergyNumber(value, locale, Math.max(1, decimals))
}

/** The Amsterdam day of a reading's moment, in words. */
export function readingDate(at: number, locale: string): string {
  return formatEnergyDate(amsterdamDayOf(at), locale, 'dayMonthYear')
}

/** Month name with a capital, for captions and titles: "November". */
export function monthTitle(month: string, locale: string, withYear = false) {
  return capitalise(
    formatEnergyDate(month, locale, withYear ? 'monthYear' : 'month'),
  )
}

// -- Controls -------------------------------------------------------------------

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  size = 'regular',
}: {
  label: string
  options: readonly {
    value: T
    label: string
    /** The name a screen reader says, when the label is a symbol. */
    ariaLabel?: string
    disabled?: boolean
  }[]
  value: T
  onChange: (value: T) => void
  /** The small control in a card's header. */
  size?: 'regular' | 'small'
}) {
  const small = size === 'small'
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`grid gap-0.5 rounded-full bg-[var(--surface-2)] p-0.5 ${small ? 'min-h-8' : 'min-h-10'}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={option.ariaLabel}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={`rounded-full px-2 disabled:opacity-35 ${small ? 'min-h-7 text-xs' : 'min-h-9 text-sm'} ${
              selected
                ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-sm'
                : 'text-[var(--muted)]'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/** Previous / next around a period pill; next stops at the running period. */
export function PeriodStepper({
  label,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
  canNext,
  sub,
}: {
  label: string
  /** A second line under the period: "Gisteren", "Lopende week". */
  sub?: string | null
  previousLabel: string
  nextLabel: string
  onPrevious: () => void
  onNext: () => void
  canNext: boolean
}) {
  const button =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink)] disabled:opacity-40'
  return (
    <div className="flex items-center justify-center gap-1">
      <button
        type="button"
        aria-label={previousLabel}
        className={button}
        onClick={onPrevious}
      >
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)]">
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </span>
      </button>
      <span
        aria-live="polite"
        className="inline-flex min-h-9 min-w-0 flex-col items-center justify-center rounded-full bg-[var(--surface-2)] px-4 py-1 text-sm font-semibold"
      >
        {label}
        {sub ? (
          <span className="text-xs font-normal text-[var(--muted)]">{sub}</span>
        ) : null}
      </span>
      <button
        type="button"
        aria-label={nextLabel}
        className={button}
        onClick={onNext}
        disabled={!canNext}
      >
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-2)]">
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </button>
    </div>
  )
}

/** One row of a list of links: a label, a live subtitle and a chevron. */
export function NavRow({
  link,
  label,
  sub,
  danger = false,
}: {
  link: AppLink
  label: string
  sub?: string
  /** The second line says something needs attention. */
  danger?: boolean
}) {
  return (
    <Link
      {...link}
      className="flex min-h-14 items-center gap-3 px-4 py-2 text-[var(--ink)] no-underline hover:bg-[var(--surface-2)]"
    >
      <span className="grid min-w-0 flex-1">
        <span className="text-base">{label}</span>
        {sub ? (
          <span
            className={`text-sm ${danger ? 'font-semibold text-[var(--danger)]' : 'text-[var(--muted)]'}`}
          >
            {sub}
          </span>
        ) : null}
      </span>
      <ChevronRight
        className="h-4 w-4 shrink-0 text-[var(--muted)]"
        aria-hidden="true"
      />
    </Link>
  )
}

/** An on/off switch; the words it is labelled by sit beside it. */
export function Switch({
  on,
  onChange,
  label,
  describedBy,
  disabled = false,
}: {
  on: boolean
  onChange: (on: boolean) => void
  label: string
  describedBy?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
        on ? 'bg-[var(--accent-text)]' : 'bg-[var(--hair)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${
          on ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}

/** A card of rows separated by hairlines. */
export function RowList({
  children,
  label,
  as = 'div',
}: {
  children: ReactNode
  label?: string
  as?: 'div' | 'nav'
}) {
  const Tag = as
  return (
    <Tag
      aria-label={label}
      className="shell-card grid divide-y divide-[var(--hair)] overflow-hidden p-0"
    >
      {children}
    </Tag>
  )
}

/** A figure in a list: label and sub on the left, the value on the right. */
export function ValueRow({
  label,
  sub,
  value,
  danger = false,
}: {
  label: string
  sub?: string
  value: string
  /** Says `sub` in `danger` words. */
  danger?: boolean
}) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
      <span className="grid min-w-0">
        <span className="text-base">{label}</span>
        {sub ? (
          <span
            className={`text-sm ${danger ? 'font-semibold text-[var(--danger)]' : 'text-[var(--muted)]'}`}
          >
            {sub}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-base font-semibold tabular-nums">
        {value}
      </span>
    </div>
  )
}

/** 2×2 facts; a fact the site cannot measure is left out, never zero. */
export function Facts({
  facts,
}: {
  facts: readonly { label: string; value: string }[]
}) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-3">
      {facts.map((fact) => (
        <div
          key={fact.label}
          className="shell-card grid min-w-0 gap-1 [overflow-wrap:anywhere]"
        >
          <dt className="text-sm text-[var(--muted)]">{fact.label}</dt>
          <dd className="m-0 text-xl font-bold tabular-nums">{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// -- Charts ---------------------------------------------------------------------

export const FUTURE_BAR =
  'border border-dashed border-[var(--muted)] opacity-50'

/** What went back to the grid: Home `text` lines on the Home wash, filling its box. */
export function HatchFill() {
  const id = useId()
  return (
    <svg aria-hidden="true" className="block h-full w-full">
      <defs>
        <pattern
          id={id}
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="4" height="4" style={{ fill: 'var(--home-wash)' }} />
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="4"
            strokeWidth="1.5"
            style={{ stroke: 'var(--home-text)' }}
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}
/** A past slot without data: a finer dotted outline. */
export const MISSING_BAR = 'border border-dotted border-[var(--hair-strong)]'

export type LegendSwatch =
  | 'ink'
  | 'solar'
  | 'muted'
  | 'future'
  | 'outline'
  | 'idle'
  | 'hatch'
  | 'missing'

export function Legend({
  items,
}: {
  items: readonly { label: string; swatch: LegendSwatch }[]
}) {
  const swatch: Record<LegendSwatch, string> = {
    ink: 'bg-[var(--ink)]',
    solar: 'bg-[var(--energy-solar)]',
    muted: 'bg-[var(--muted)]',
    future: FUTURE_BAR,
    outline: 'border-2 border-[var(--ink)]',
    idle: 'bg-[var(--surface-2)] border border-[var(--hair)]',
    hatch: 'overflow-hidden',
    missing: MISSING_BAR,
  }
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-[var(--muted)]">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-2.5 rounded-[3px] ${swatch[item.swatch]}`}
          >
            {item.swatch === 'hatch' ? <HatchFill /> : null}
          </span>
          {item.label}
        </li>
      ))}
    </ul>
  )
}

/**
 * A chart card: a figure whose label and visible sentence say the answer.
 * With a `link` the card opens a page: the link lies over the card and the
 * chart over the link, so a click beside the chart opens it and a click on
 * the chart selects a bar.
 */
export function ChartFigure({
  title,
  aside,
  label,
  sentence,
  children,
  legend,
  link,
}: {
  title: string
  aside?: ReactNode
  label: string
  sentence?: string | null
  children: ReactNode
  legend?: Parameters<typeof Legend>[0]['items']
  link?: AppLink
}) {
  return (
    <figure aria-label={label} className="shell-card relative m-0 grid gap-2">
      <ChartHead title={title} aside={aside}>
        {link ? (
          <>
            <Link
              {...link}
              aria-label={title}
              className="absolute inset-0 rounded-[var(--radius-card)]"
            />
            <div className="relative z-[1]">{children}</div>
          </>
        ) : (
          children
        )}
      </ChartHead>
      {legend ? <Legend items={legend} /> : null}
      {sentence ? <figcaption className="text-sm">{sentence}</figcaption> : null}
    </figure>
  )
}

/**
 * Usage above a baseline in ink, solar below it, one shared scale. A slot
 * still to come is a dashed outline; a past slot without a figure stays empty.
 */
export function MirrorBars({
  slots,
  values,
  label,
  upHeight,
  downHeight,
  ticks,
  showDown,
  testId,
}: {
  slots: ReturnType<typeof mirrorHeights>
  values: EnergyChartValues
  label: string
  upHeight: number
  downHeight: number
  ticks: readonly string[]
  showDown: boolean
  testId?: string
}) {
  const gap = slots.length > 25 ? 2 : 3
  return (
    <ChartSlider
      testId={testId}
      values={values}
      label={label}
      gap={gap}
      lineEnd={(index) => (slots[index]?.future ? upHeight - 4 : upHeight)}
    >
      {(shown) => (
        <>
          <div className="flex items-end" style={{ height: upHeight, gap }}>
            {slots.map((slot, index) => (
              <span
                key={slot.key}
                data-bar={slot.future ? 'future' : slot.empty ? 'empty' : 'up'}
                className={`min-w-0 flex-1 rounded-t-[3px] ${
                  slot.future ? FUTURE_BAR : slot.empty ? '' : 'bg-[var(--ink)]'
                }`}
                style={{
                  opacity: barOpacity(shown, index),
                  height: slot.future
                    ? '4px' // designs/energy §11: a 4 pt dashed stub, never a bar
                    : `${Math.round(slot.up * upHeight)}px`,
                }}
              />
            ))}
          </div>
          <div className="h-px bg-[var(--hair)]" />
          {showDown ? (
            <div
              className="flex items-start"
              style={{ height: downHeight, gap }}
            >
              {slots.map((slot, index) => (
                <span
                  key={slot.key}
                  className="min-w-0 flex-1 rounded-b-[3px] bg-[var(--energy-solar)]"
                  style={{
                    opacity: barOpacity(shown, index),
                    height: slot.future
                      ? 0
                      : `${Math.round(slot.down * downHeight)}px`,
                  }}
                />
              ))}
            </div>
          ) : null}
          <div className="mt-1 flex justify-between text-xs text-[var(--muted)] tabular-nums">
            {ticks.map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
        </>
      )}
    </ChartSlider>
  )
}

export function mirrorLegend(messages: Messages, showSolar: boolean) {
  const words = messages.energy.usage
  return [
    { label: words.legendUsed, swatch: 'ink' as const },
    ...(showSolar ? [{ label: words.legendSolar, swatch: 'solar' as const }] : []),
    { label: words.legendFuture, swatch: 'future' as const },
  ]
}

/** Twelve month pairs: last year muted, this year ink, the running month outlined. */
export function YearPairBars({
  pairs,
  values,
  label,
  labels,
  height,
  testId,
}: {
  pairs: ReturnType<typeof yearPairHeights>
  values: EnergyChartValues
  label: string
  labels: readonly string[]
  height: number
  testId?: string
}) {
  const pairHeight = (pair: (typeof pairs)[number]) => ({
    previous: Math.round(pair.previous * height),
    current: pair.hasCurrent
      ? Math.max(pair.running ? 4 : 0, Math.round(pair.current * height))
      : 0,
  })
  return (
    <ChartSlider
      testId={testId}
      values={values}
      label={label}
      gap={4}
      lineEnd={(index) => {
        const pair = pairs[index]
        if (!pair) return height
        const tops = pairHeight(pair)
        return height - Math.max(tops.previous, tops.current)
      }}
    >
      {(shown) => (
        <>
          <div className="flex items-end gap-1" style={{ height }}>
            {pairs.map((pair, index) => (
              <span
                // Twelve fixed months: the position is the month.
                // biome-ignore lint/suspicious/noArrayIndexKey: months are positions
                key={index}
                className="flex h-full min-w-0 flex-1 items-end gap-px"
                style={{ opacity: barOpacity(shown, index) }}
              >
                <span
                  className="min-w-0 flex-1 rounded-t-[2px] bg-[var(--muted)]"
                  style={{ height: pairHeight(pair).previous }}
                />
                <span
                  data-bar={pair.running ? 'running' : 'current'}
                  className={`box-border min-w-0 flex-1 rounded-t-[2px] ${
                    pair.running
                      ? 'border-2 border-[var(--ink)]'
                      : 'bg-[var(--ink)]'
                  }`}
                  style={{ height: pairHeight(pair).current }}
                />
              </span>
            ))}
          </div>
          <div className="mt-1 flex gap-1 text-[11px] text-[var(--muted)] sm:text-xs">
            {labels.map((month, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: months are positions
              <span key={index} className="min-w-0 flex-1 truncate text-center">
                {month}
              </span>
            ))}
          </div>
        </>
      )}
    </ChartSlider>
  )
}

export function yearLegend(
  messages: Messages,
  year: number,
  running: boolean,
) {
  return [
    { label: String(year - 1), swatch: 'muted' as const },
    { label: String(year), swatch: 'ink' as const },
    ...(running
      ? [{ label: messages.energy.usage.legendRunning, swatch: 'outline' as const }]
      : []),
  ]
}

// -- A year of months -------------------------------------------------------------

/**
 * Two years of months, this year and the one before, one query per month:
 * the server never reads a year of hours in one go (`convex/energyUsage.ts`).
 * The object is stable per year, so the subscriptions are too.
 */
export function useEnergyYears(
  groupSlug: string,
  year: number,
  today: string,
): {
  current: (EnergyPeriod | null | undefined)[]
  previous: (EnergyPeriod | null | undefined)[]
} {
  const queries = useMemo(() => {
    const entries: Record<
      string,
      { query: typeof api.energyUsage.month; args: Record<string, string> }
    > = {}
    for (const month of [
      ...energyYearMonths(year - 1),
      ...energyYearMonths(year),
    ]) {
      entries[month] = {
        query: api.energyUsage.month,
        args: { groupSlug, month, today },
      }
    }
    return entries
  }, [groupSlug, year, today])
  const results = useQueries(queries)
  const read = (month: string): EnergyPeriod | null | undefined => {
    const value = results[month]
    return value instanceof Error ? null : value
  }
  return {
    current: energyYearMonths(year).map(read),
    previous: energyYearMonths(year - 1).map(read),
  }
}

/** A month's figure for the year chart; null when it has none. */
export function monthFigure(
  period: EnergyPeriod | null | undefined,
  unit: 'kwh' | 'euro',
  withoutNet = false,
): number | null {
  if (!period) return null
  if (unit === 'kwh') {
    // Days the grid meter left unknown do not count (APP-1513).
    return usageDaysOf(period.totals) === 0 ? null : period.totals.consumptionKwh
  }
  // A month with only fixed costs gets its bar too (APP-741).
  const cost = withoutNet ? period.totals.costWithoutNet : period.totals.cost
  return (
    energyMonthCost({ costStatus: period.totals.costStatus, cost })?.cents ?? null
  )
}

