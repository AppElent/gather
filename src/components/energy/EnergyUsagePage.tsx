import { addDays } from '@gather/core/civil-date'
import {
  addEnergyMonths,
  energyMonthDays,
  energyMonthOf,
  energyPeriodRequests,
  energyWeekDays,
  energyWeekNumber,
  energyWeekOf,
  joinEnergyPeriods,
} from '@gather/core/energy'
import {
  capitalise,
  comparableMonths,
  compareYears,
  energyAmountValues,
  energyYearPairValues,
  formatEnergyDate,
  formatEnergyEuro,
  formatEnergyNumber,
  monthName,
  signedDifference,
  type UsagePeriodKind,
  type UsageSlot,
  usageChartLabel,
  usageChartTotal,
  usageCompare,
  usageComparePlan,
  usageDaySentence,
  usageDaySlots,
  usageDaysOf,
  usageEmptyReason,
  usageEuroSplit,
  usageEuroTotals,
  usageEuroTurns,
  usageHasFigure,
  usageHourSentence,
  usageHourSlots,
  usageMissingNotes,
  usagePeriodDays,
  usagePeriodKwh,
  usagePeriodOf,
  usagePeriodTitle,
  usageSlotState,
  usageSplitDay,
  usageUnpricedNote,
  usageWeekday,
  usageWeekdayShort,
  yearComparisonNote,
  yearPairHeights,
} from '@gather/core/energy-present'
import { Link } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import { api } from '../../../convex/_generated/api'
import { fmt, type Messages, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { barOpacity, ChartHead, ChartSlider } from './energyChartSlider'
import { dayTicks } from './energySeries'
import {
  type EnergyPeriod,
  energyTrail,
  Facts,
  Legend,
  type LegendSwatch,
  monthFigure,
  NavRow,
  NUMERAL,
  PeriodStepper,
  RowList,
  Segmented,
  useEnergyToday,
  useEnergyYears,
  ValueRow,
  YearPairBars,
  yearLegend,
} from './energyShared'
import { ChargeChart } from './energySolarCharts'
import { CompareCard, UsageChart } from './energyUsageCharts'

export type EnergyUsageRange = 'day' | 'week' | 'month' | 'year'
type Unit = 'kwh' | 'euro'
type Words = Messages['energy']

const GAS_HEIGHT = 88

/** The same day `amount` months on, at most the month's last day and today. */
function shiftMonths(day: string, amount: number, today: string): string {
  const days = energyMonthDays(addEnergyMonths(energyMonthOf(day), amount))
  const date = Math.min(Number(day.slice(8, 10)), days.length)
  const next = days[date - 1] ?? days[0] ?? day
  return next > today ? today : next
}

/**
 * Verbruik (APP-494, redesigned in APP-1313, `designs/energy/usage_final.md`):
 * a day per hour, a week or a month per day, a year per month next to the
 * year before.
 *
 * The chosen date carries across a switch: 3 December → week 49 → December.
 * Two columns from `lg`: the charts on the left; the total, Vergeleken and
 * the facts on the right. A site with only typed readings has no hours, so
 * its day says why there is no hour chart.
 */
export function EnergyUsagePage({
  initialRange = 'day',
  initialYear,
  initialWeek,
}: {
  initialRange?: EnergyUsageRange
  initialYear?: number
  initialWeek?: string
}) {
  const group = useRequiredCurrentGroup()
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.usage
  const { today, month: thisMonth } = useEnergyToday()
  const thisWeek = energyWeekOf(today)
  const thisYear = Number(today.slice(0, 4))
  const [range, setRange] = useState<EnergyUsageRange>(initialRange)
  // The day every period is read from, so a switch keeps the date.
  const [anchor, setAnchor] = useState(() => {
    if (initialWeek && initialWeek < thisWeek) {
      return energyWeekDays(initialWeek)[0] ?? today
    }
    if (initialYear !== undefined && initialYear < thisYear) {
      return `${initialYear}-01-01`
    }
    return today
  })
  const [unit, setUnit] = useState<Unit>('kwh')
  const held: Held = useRef(null)
  const year = Number(anchor.slice(0, 4))

  const go = (next: string) => {
    setAnchor(next > today ? today : next)
  }
  const stepper =
    range === 'year'
      ? {
          label: String(year),
          sub: year === thisYear ? copy.runningYear : null,
          previousLabel: copy.previousYear,
          nextLabel: copy.nextYear,
          onPrevious: () => go(shiftMonths(anchor, -12, today)),
          onNext: () => go(shiftMonths(anchor, 12, today)),
          canNext: year < thisYear,
        }
      : {
          ...usagePeriodTitle(
            range,
            usagePeriodOf(range, anchor),
            today,
            words,
            locale,
          ),
          ...(range === 'day'
            ? {
                previousLabel: copy.previousDay,
                nextLabel: copy.nextDay,
                onPrevious: () => go(addDays(anchor, -1)),
                onNext: () => go(addDays(anchor, 1)),
                canNext: anchor < today,
              }
            : range === 'week'
              ? {
                  previousLabel: copy.previousWeek,
                  nextLabel: copy.nextWeek,
                  onPrevious: () => go(addDays(anchor, -7)),
                  onNext: () => go(addDays(anchor, 7)),
                  canNext: energyWeekOf(anchor) < thisWeek,
                }
              : {
                  previousLabel: copy.previousMonth,
                  nextLabel: copy.nextMonth,
                  onPrevious: () => go(shiftMonths(anchor, -1, today)),
                  onNext: () => go(shiftMonths(anchor, 1, today)),
                  canNext: energyMonthOf(anchor) < thisMonth,
                }),
        }

  // A week's costs are in the month of its Thursday.
  const costsMonth =
    range === 'year'
      ? undefined
      : energyMonthOf(
          range === 'week'
            ? (energyWeekDays(energyWeekOf(anchor))[3] ?? anchor)
            : anchor,
        )

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <Breadcrumbs trail={energyTrail(messages, copy.title)} className="mb-0" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
        <div className="w-full sm:w-80">
          <Segmented
            label={copy.rangeLabel}
            value={range}
            onChange={setRange}
            options={[
              { value: 'day', label: copy.day },
              { value: 'week', label: copy.week },
              { value: 'month', label: copy.month },
              { value: 'year', label: copy.year },
            ]}
          />
        </div>
      </div>
      <PeriodStepper {...stepper} />
      {range === 'year' ? (
        <YearView
          held={held}
          groupSlug={group.slug}
          year={year}
          today={today}
          thisMonth={thisMonth}
          unit={unit}
          onUnit={setUnit}
        />
      ) : (
        <PeriodView
          held={held}
          groupSlug={group.slug}
          kind={range}
          period={usagePeriodOf(range, anchor)}
          today={today}
          unit={unit}
          onUnit={setUnit}
        />
      )}
      <RowList>
        <NavRow
          link={{
            ...linkTo('energyCosts'),
            search: costsMonth ? { month: costsMonth } : {},
          }}
          label={copy.costsRow}
          sub={range === 'year' ? copy.costsRowYearSub : copy.costsRowSub}
        />
      </RowList>
    </div>
  )
}

/** The last view that had its data, and the Group it belongs to. */
type Held = RefObject<{ groupSlug: string; view: ReactNode } | null>

/**
 * `view` once its data is in. Until then the view before it stays, inert, so
 * a switch of period never blanks the page; the first load, and another
 * Group's, show `skeleton`.
 */
function HeldView({
  held,
  groupSlug,
  view,
  skeleton,
}: {
  held: Held
  groupSlug: string
  view: ReactNode | null
  skeleton: ReactNode
}) {
  useEffect(() => {
    if (view !== null) held.current = { groupSlug, view }
  })
  if (view !== null) return <div>{view}</div>
  const before = held.current?.groupSlug === groupSlug ? held.current.view : null
  return (
    <div aria-busy="true" className={before ? 'pointer-events-none' : undefined}>
      {before ?? skeleton}
    </div>
  )
}

/** The period's shape while its first data loads: total, bars, comparison. */
function PeriodSkeleton({ bars }: { bars: number }) {
  const { messages } = useI18n()
  const block = 'rounded-[4px] bg-[var(--surface-2)]'
  return (
    <div
      data-testid="energy-usage-loading"
      className="animate-pulse motion-reduce:animate-none"
    >
      <span role="status" className="sr-only">
        {messages.common.errors.loading}
      </span>
      <Columns
        total={<div className={`${USAGE_WASH} h-36`} />}
        chart={
          <div className="shell-card m-0 grid gap-4">
            <div className={`h-5 w-28 ${block}`} />
            <div
              className="flex items-end border-b border-[var(--hair-strong)]"
              style={{ height: 160, gap: bars > 26 ? 2 : 3 }}
            >
              {Array.from({ length: bars }, (_, index) => (
                <span
                  key={index}
                  data-skeleton-bar=""
                  className="min-w-0 flex-1 rounded-t-[3px] bg-[var(--surface-2)]"
                  style={{ height: `${30 + ((index * 37) % 45)}%` }}
                />
              ))}
            </div>
            <div className={`h-4 w-2/3 ${block}`} />
          </div>
        }
        compare={
          <div className="shell-card m-0 grid gap-4">
            <div className={`h-5 w-28 ${block}`} />
            {[0, 1, 2].map((row) => (
              <div key={row} className={`h-3.5 ${block}`} />
            ))}
          </div>
        }
      />
    </div>
  )
}

/**
 * One order for every period (`usage_final.md`, Screens): total, chart,
 * comparison, battery and gas, facts. From `lg` the charts are the left
 * column and what they mean the right one (380 px); below it both columns
 * dissolve (`contents`) and `order` restores the one order.
 */
function Columns({
  total,
  chart,
  compare,
  more,
  facts,
}: {
  total: ReactNode
  chart: ReactNode
  compare?: ReactNode
  more?: ReactNode
  facts?: ReactNode
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <div className="contents lg:col-start-2 lg:row-start-1 lg:grid lg:grid-cols-1 lg:gap-4">
        <div className="order-1 min-w-0">{total}</div>
        {compare ? <div className="order-3 min-w-0">{compare}</div> : null}
        {facts ? <div className="order-5 min-w-0">{facts}</div> : null}
      </div>
      <div className="contents lg:col-start-1 lg:row-start-1 lg:grid lg:grid-cols-1 lg:gap-4">
        <div className="order-2 min-w-0">{chart}</div>
        {more ? (
          <div className="order-4 grid min-w-0 grid-cols-1 gap-4">{more}</div>
        ) : null}
      </div>
    </div>
  )
}

/** The total's card on the Home wash, as on the phone. */
const USAGE_WASH =
  'grid gap-1.5 rounded-[calc(var(--radius-control)*2)] bg-[var(--home-wash)] p-4'

function TotalCard({
  caption,
  total,
  unit,
  notes = [],
  quietNotes = [],
}: {
  caption: string
  total: string
  unit?: string
  notes?: readonly string[]
  quietNotes?: readonly string[]
}) {
  return (
    <section aria-label={caption} className={USAGE_WASH}>
      <span className="text-sm text-[var(--muted)]">{caption}</span>
      <span className="flex flex-wrap items-baseline gap-2">
        <span className={NUMERAL}>{total}</span>
        {unit ? (
          <span className="text-base text-[var(--muted)]">{unit}</span>
        ) : null}
      </span>
      {notes.map((note) => (
        <p key={note} className="m-0 text-sm">
          {note}
        </p>
      ))}
      {quietNotes.map((note) => (
        <p key={note} className="m-0 text-sm text-[var(--muted)]">
          {note}
        </p>
      ))}
    </section>
  )
}

/** No data in this period: why, and the way to the sources. */
function EmptyCard({ period, reason }: { period: string; reason: string }) {
  const { messages } = useI18n()
  const copy = messages.energy.usage
  const title = fmt(copy.emptyTitle, { period })
  return (
    <section
      data-testid="energy-usage-empty"
      aria-label={title}
      className="shell-card m-0 grid gap-2"
    >
      <h3 className="m-0 text-base font-semibold">{title}</h3>
      <p className="m-0 text-sm">{reason}</p>
      <Link
        {...linkTo('energySources')}
        className="justify-self-start text-sm font-semibold text-[var(--ink)]"
      >
        {copy.emptySources}
      </Link>
    </section>
  )
}

/** A chart card: its title and, right, the unit or the kWh / € switch. */
function ChartCard({
  title,
  aside,
  children,
  testId,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
  testId?: string
}) {
  return (
    <section
      aria-label={title}
      data-testid={testId}
      className="shell-card m-0 grid gap-2"
    >
      <ChartHead title={title} aside={aside}>
        {children}
      </ChartHead>
    </section>
  )
}

function UnitSwitch({
  value,
  onChange,
  euroAvailable,
}: {
  value: Unit
  onChange: (unit: Unit) => void
  euroAvailable: boolean
}) {
  const { messages } = useI18n()
  const copy = messages.energy.usage
  return (
    <div className="w-28 shrink-0">
      <Segmented
        size="small"
        label={copy.unitLabel}
        value={value}
        onChange={onChange}
        options={[
          { value: 'kwh', label: copy.kwh },
          {
            value: 'euro',
            label: '€',
            ariaLabel: euroAvailable
              ? copy.euro
              : `${copy.euro}, ${copy.costNotAvailable}`,
            disabled: !euroAvailable,
          },
        ]}
      />
    </div>
  )
}

/**
 * The facts under a day or a week: those the site has channels for. What came
 * from solar is the use less the import, so it is '—' while the use is not
 * known (`usagePeriodKwh`).
 */
function periodFacts(
  period: EnergyPeriod,
  usageKnown: boolean,
  words: Words,
  locale: string,
) {
  const copy = words.usage
  const totals = period.totals
  const kwh = (value: number) =>
    `${formatEnergyNumber(value, locale)} ${words.units.kWh}`
  const costLabel = period.channels.gas ? copy.factCostWithGas : copy.factCost
  return [
    { label: copy.factFromGrid, value: kwh(totals.importKwh) },
    ...(period.channels.solar || period.channels.battery
      ? [
          {
            label: copy.factFromSolar,
            value: usageKnown
              ? kwh(Math.max(0, totals.consumptionKwh - totals.importKwh))
              : '—',
          },
        ]
      : []),
    ...(period.channels.gridExport
      ? [{ label: copy.factExported, value: kwh(totals.exportKwh) }]
      : []),
    {
      // The total holds gas too once the site has a gas meter.
      label: costLabel,
      value:
        totals.cost && totals.costStatus === 'ok'
          ? formatEnergyEuro(totals.cost.totalCents, locale)
          : copy.costNotAvailable,
    },
  ]
}

/** What electricity cost in the period: the total without gas. */
function electricityCents(period: EnergyPeriod): number | null {
  const cost = period.totals.cost
  return cost && period.totals.costStatus === 'ok'
    ? cost.totalCents - cost.gasCents
    : null
}

/** One period as a whole: a week over two months is asked for per month. */
function useUsagePeriod(
  kind: UsagePeriodKind,
  period: string,
  groupSlug: string,
  today: string,
): EnergyPeriod | null | undefined {
  // Day, week and month answer the same shape.
  const query = (
    kind === 'day'
      ? api.energyUsage.day
      : kind === 'week'
        ? api.energyUsage.week
        : api.energyUsage.month
  ) as typeof api.energyUsage.day
  const [first, second] = energyPeriodRequests(kind, period)
  const args = (request: Record<string, string>) =>
    ({ groupSlug, today, ...request }) as {
      groupSlug: string
      today: string
      day: string
    }
  const start = useQuery(query, args(first))
  const rest = useQuery(query, second ? args(second) : 'skip')
  return joinEnergyPeriods(second ? [start, rest] : [start])
}

interface PeriodViewProps {
  kind: UsagePeriodKind
  period: string
  today: string
  unit: Unit
  onUnit: (unit: Unit) => void
}

/** Reads the period and the two it is compared with. */
function PeriodView({
  held,
  groupSlug,
  ...view
}: PeriodViewProps & { held: Held; groupSlug: string }) {
  const { messages, locale } = useI18n()
  const { kind, period, today } = view
  const plan = usageComparePlan(kind, period, today, messages.energy, locale)
  const answer = useUsagePeriod(kind, period, groupSlug, today)
  const previous = useUsagePeriod(
    kind,
    plan[1]?.period ?? period,
    groupSlug,
    today,
  )
  const yearEarlier = useUsagePeriod(
    kind,
    plan[2]?.period ?? period,
    groupSlug,
    today,
  )
  const ready =
    answer !== undefined && previous !== undefined && yearEarlier !== undefined
  return (
    <HeldView
      held={held}
      groupSlug={groupSlug}
      view={
        !ready ? null : answer === null ? (
          <p className="m-0 text-sm">{messages.energy.empty.summary}</p>
        ) : (
          <PeriodAnswer
            {...view}
            answer={answer}
            previous={previous}
            yearEarlier={yearEarlier}
          />
        )
      }
      skeleton={
        <PeriodSkeleton
          bars={kind === 'day' ? 24 : usagePeriodDays(kind, period).length}
        />
      }
    />
  )
}

function PeriodAnswer({
  kind,
  period,
  today,
  unit,
  onUnit,
  answer,
  previous,
  yearEarlier,
}: PeriodViewProps & {
  answer: EnergyPeriod
  previous: EnergyPeriod | null
  yearEarlier: EnergyPeriod | null
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.usage
  const plan = usageComparePlan(kind, period, today, words, locale)

  const now = Date.now()
  const days = usagePeriodDays(kind, period)
  const totals = answer.totals
  const hasData = totals.daysWithData > 0 || usageDaysOf(totals) > 0
  const withHours = kind === 'day' && answer.hasHourly
  const slots: UsageSlot[] =
    kind === 'day'
      ? withHours
        ? usageHourSlots(period, answer.hours, now)
        : []
      : usageDaySlots(answer.days, today, answer.hasHourly)
  const running = days.includes(today)
  const periodName =
    kind === 'day'
      ? formatEnergyDate(period, locale, 'dayMonth')
      : kind === 'week'
        ? fmt(copy.weekNumber, { n: energyWeekNumber(period) })
        : formatEnergyDate(period, locale, 'monthYear')
  const caption =
    kind === 'day'
      ? fmt(period === today ? copy.todayCaption : copy.dayCaption, {
          date: capitalise(formatEnergyDate(period, locale, 'weekdayDayMonth')),
        })
      : kind === 'week'
        ? fmt(copy.weekCaption, { n: energyWeekNumber(period) })
        : fmt(copy.monthCaption, {
            from: formatEnergyDate(`${period}-01`, locale, 'dayMonth'),
            to: formatEnergyDate(
              running ? today : (days[days.length - 1] ?? period),
              locale,
              'dayMonth',
            ),
          })

  if (!hasData) {
    return (
      <Columns
        total={
          <TotalCard caption={caption} total="—" notes={[copy.emptyTotal]} />
        }
        chart={
          <EmptyCard
            period={periodName}
            reason={usageEmptyReason(answer.dataSince, days, words, locale)}
          />
        }
      />
    )
  }

  const euroAvailable = usageHasFigure(slots, 'euro')
  const measure: Unit = unit === 'euro' && euroAvailable ? 'euro' : 'kwh'
  const withSolar = answer.channels.solar || answer.channels.battery
  const selfKwh = Math.max(0, totals.consumptionKwh - totals.importKwh)
  const kwhText = (value: number) => formatEnergyNumber(value, locale, 1)
  // Null while the grid meter left the use unknown (APP-1513).
  const usedKwh = usagePeriodKwh(kind, answer)
  const split = kind === 'day' && answer.days[0] !== undefined && usageSplitDay(answer.days[0])
  const usageDays = usageDaysOf(totals)

  const compared = usageCompare({
    kind,
    plan,
    periods: [answer, previous, yearEarlier],
    today,
    now,
    words,
    locale,
  })
  const current = compared?.rows[0]?.kwh ?? null

  // The total card.
  const notes: string[] = []
  const quietNotes: string[] = []
  const euro = measure === 'euro' ? usageEuroTotals(slots) : null
  let value = usedKwh === null ? '—' : kwhText(usedKwh)
  let valueUnit: string | undefined = usedKwh === null ? undefined : copy.used
  if (euro) {
    value = formatEnergyNumber(
      (euro.importCents - euro.exportCents) / 100,
      locale,
      2,
    )
    valueUnit = copy.euroTotal
    notes.push(usageEuroSplit(euro, words, locale))
    if (answer.netMeteringChoice) notes.push(copy.euroBeforeNetting)
    const unpriced = usageUnpricedNote(slots, words)
    if (unpriced) notes.push(unpriced)
  } else {
    const cents = electricityCents(answer)
    const average = kwhText(totals.consumptionKwh / Math.max(1, usageDays))
    if (kind === 'week' && usedKwh !== null) {
      notes.push(
        cents === null
          ? fmt(copy.weekAverageNoCost, { kwh: average })
          : fmt(copy.weekAverage, {
              kwh: average,
              cost: formatEnergyEuro(cents, locale),
            }),
      )
    }
    if (kind === 'month' && usedKwh !== null) {
      const before =
        previous &&
        usageDaysOf(previous.totals) > 0 &&
        !previous.totals.solarUnmeasured &&
        !totals.solarUnmeasured
          ? previous.totals
          : null
      notes.push(
        before
          ? fmt(copy.noteMonthPrevious, {
              kwh: average,
              previous: capitalise(
                formatEnergyDate(addEnergyMonths(period, -1), locale, 'month'),
              ),
              previousKwh: kwhText(
                before.consumptionKwh / usageDaysOf(before),
              ),
            })
          : fmt(copy.noteMonthAverage, { kwh: average }),
      )
    }
    if (kind !== 'month' && usedKwh !== null && withSolar && selfKwh > 0) {
      notes.push(fmt(copy.noteDaySolar, { kwh: kwhText(selfKwh) }))
    }
    if (kind === 'day') {
      const parts: string[] = []
      if (cents !== null) {
        parts.push(
          fmt(running ? copy.dayCostNote : copy.dayCostNoteDone, {
            cost: formatEnergyEuro(cents, locale),
          }),
        )
      }
      const before = compared?.rows[1]?.kwh ?? null
      if (
        current !== null &&
        before !== null &&
        Math.abs(current - before) >= 0.05
      ) {
        parts.push(
          fmt(current < before ? copy.dayCompareLess : copy.dayCompareMore, {
            kwh: kwhText(Math.abs(current - before)),
            weekday: usageWeekday(period, locale),
          }),
        )
      }
      if (parts.length) quietNotes.push(parts.join(' · '))
    }
  }
  if (totals.estimated) notes.push(copy.estimatedNote)
  if (totals.solarUnmeasured && !euro && usedKwh !== null) notes.push(copy.solarUnmeasuredNote)
  if (split) {
    notes.push(fmt(copy.splitDay, { source: copy.sourceGeneric }))
  }
  const missing = usageMissingNotes(slots, words, locale, { counted: !split })
  notes.push(...missing)
  if (!euro && usedKwh === null && !split && !missing.length) {
    notes.push(copy.emptyTotal)
  }

  const chartTitle =
    kind === 'day'
      ? measure === 'euro'
        ? copy.costPerHour
        : copy.perHour
      : measure === 'euro'
        ? copy.costPerDay
        : kind === 'week'
          ? copy.perDay
          : fmt(copy.perDayIn, {
              month: formatEnergyDate(period, locale, 'month'),
            })
  // The web chart is wide enough for a label every 2 hours, 00 to 24.
  const ticks =
    kind === 'day'
      ? Array.from({ length: 13 }, (_, index) =>
          String(index * 2).padStart(2, '0'),
        )
      : kind === 'week'
        ? slots.map((slot) => usageWeekdayShort(slot.day, locale))
        : dayTicks(slots.length)
  const standsOut =
    kind === 'day'
      ? usageHourSentence(slots, measure, period === today, words, locale)
      : usageDaySentence(slots, measure, kind === 'week', words, locale)
  const aside =
    measure === 'euro'
      ? [
          ...(usageEuroTurns(slots) ? [copy.euroTurns] : []),
          ...(answer.netMeteringChoice ? [copy.euroBeforeNetting] : []),
        ]
      : []
  // Without a slot that stands out, the total is the answer.
  const chartTotal = usageChartTotal(
    { euro, usedKwh, selfKwh, exportKwh: totals.exportKwh },
    words,
    locale,
  )
  const sentence = [standsOut || chartTotal, ...aside].join(' ')
  const chartLabel = usageChartLabel(
    chartTitle,
    chartTotal,
    [standsOut, ...aside].filter(Boolean).join(' '),
  )

  const showCharge = withHours && answer.channels.batterySoc
  const showGas =
    answer.channels.gas && slots.some((slot) => slot.gasM3 !== null)
  const gasTitle = kind === 'day' ? copy.gasPerHour : copy.gasPerDay
  const gasTotal = fmt(running ? copy.gasSoFar : copy.gasTotal, {
    m3: kwhText(totals.gasM3 ?? 0),
  })

  return (
    <Columns
      total={
        <TotalCard
          caption={caption}
          total={value}
          unit={valueUnit}
          notes={notes}
          quietNotes={quietNotes}
        />
      }
      compare={
        compared ? <CompareCard {...compared} /> : null
      }
      facts={
        kind !== 'month' ? (
          <Facts
            facts={periodFacts(answer, usedKwh !== null, words, locale)}
          />
        ) : null
      }
      chart={
        kind !== 'day' || withHours ? (
          <ChartCard
            title={chartTitle}
            aside={
              <UnitSwitch
                value={measure}
                onChange={onUnit}
                euroAvailable={euroAvailable}
              />
            }
          >
            <UsageChart
              key={`${kind}-${period}-${measure}`}
              testId={
                kind === 'day' ? 'energy-usage-hours' : 'energy-usage-days'
              }
              slots={slots}
              measure={measure}
              upHeight={kind === 'week' ? 150 : 140}
              downHeight={kind === 'day' ? 56 : 48}
              label={chartLabel}
              ticks={ticks}
            />
            <UsageLegend
              kind={kind}
              measure={measure}
              slots={slots}
              withSolar={withSolar}
              withExport={answer.channels.gridExport}
            />
            <p className="m-0 text-sm">{sentence}</p>
          </ChartCard>
        ) : (
          <p className="shell-card m-0 text-sm">{copy.noHours}</p>
        )
      }
      more={
        showCharge || showGas ? (
          <>
            {showCharge ? (
              <ChargeChart key={period} period={answer} isToday={period === today} now={now} />
            ) : null}
            {showGas ? (
              <ChartCard
                testId="energy-usage-gas-card"
                title={gasTitle}
                aside={
                  <span className="text-xs text-[var(--muted)]">
                    {words.units.m3}
                  </span>
                }
              >
                <UsageChart
                  key={`${kind}-${period}-${measure}`}
                  testId="energy-usage-gas"
                  slots={slots}
                  measure="gas"
                  upHeight={88}
                  downHeight={0}
                  label={fmt(copy.gasLabel, { title: gasTitle, total: gasTotal })}
                  ticks={ticks}
                />
                <p className="m-0 text-sm">{gasTotal}</p>
              </ChartCard>
            ) : null}
          </>
        ) : null
      }
    />
  )
}

function UsageLegend({
  kind,
  measure,
  slots,
  withSolar,
  withExport,
}: {
  kind: UsagePeriodKind
  measure: Unit
  slots: readonly UsageSlot[]
  withSolar: boolean
  withExport: boolean
}) {
  const { messages } = useI18n()
  const copy = messages.energy.usage
  const has = (state: UsageSlot['state']) =>
    slots.some((slot) => usageSlotState(slot, measure) === state)
  const estimated = slots.some((slot) => slot.estimated)
  const exported = withExport || slots.some((slot) => slot.exportKwh > 0)
  const items: { label: string; swatch: LegendSwatch }[] = []
  if (measure === 'euro') {
    // With amounts on both sides of the line a colour is not a cost or a gain.
    const turns = usageEuroTurns(slots)
    items.push({
      label: turns ? copy.legendFromGrid : copy.legendGridCost,
      swatch: 'ink',
    })
    if (exported) {
      items.push({
        label: turns ? copy.legendExported : copy.legendExportEarned,
        swatch: 'hatch',
      })
    }
  } else {
    items.push({
      label: estimated ? copy.legendEstimated : copy.legendFromGrid,
      swatch: 'ink',
    })
    if (withSolar) items.push({ label: copy.legendFromSolar, swatch: 'solar' })
    if (exported) items.push({ label: copy.legendExported, swatch: 'hatch' })
  }
  if (has('running')) {
    items.push({
      label: kind === 'day' ? copy.legendThisHour : copy.legendToday,
      swatch: 'outline',
    })
  }
  if (has('future')) items.push({ label: copy.legendFuture, swatch: 'future' })
  if (has('missing')) {
    items.push({ label: copy.legendMissing, swatch: 'missing' })
  }
  return <Legend items={items} />
}

function YearView({
  held,
  groupSlug,
  ...view
}: Omit<YearAnswerProps, 'years'> & { held: Held; groupSlug: string }) {
  const { messages } = useI18n()
  const years = useEnergyYears(groupSlug, view.year, view.today)
  const ready = [...years.current, ...years.previous].every(
    (each) => each !== undefined,
  )
  return (
    <HeldView
      held={held}
      groupSlug={groupSlug}
      view={
        !ready ? null : years.current.every((each) => each === null) ? (
          <p className="m-0 text-sm">{messages.energy.empty.summary}</p>
        ) : (
          <YearAnswer {...view} years={years} />
        )
      }
      skeleton={<PeriodSkeleton bars={12} />}
    />
  )
}

interface YearAnswerProps {
  year: number
  today: string
  thisMonth: string
  unit: Unit
  onUnit: (unit: Unit) => void
  years: ReturnType<typeof useEnergyYears>
}

function YearAnswer({ year, thisMonth, unit, onUnit, years }: YearAnswerProps) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.usage
  const current = years.current.map((each) => monthFigure(each, unit))
  const previous = years.previous.map((each) => monthFigure(each, unit))
  const runningIndex =
    Number(thisMonth.slice(0, 4)) === year
      ? Number(thisMonth.slice(5, 7)) - 1
      : null
  const pairs = yearPairHeights(previous, current, runningIndex)
  // Grid import alone is no usage to compare; its cost still is (APP-1439).
  const flags = (periods: readonly (EnergyPeriod | null | undefined)[]) =>
    periods.map((each) => each?.totals.solarUnmeasured === true)
  const unmeasured = {
    previous: flags(years.previous),
    current: flags(years.current),
  }
  const comparable = (figures: (number | null)[], missing: boolean[]) =>
    unit === 'kwh' ? comparableMonths(figures, missing) : figures
  const compared = compareYears(
    comparable(previous, unmeasured.previous),
    comparable(current, unmeasured.current),
    runningIndex,
  )
  const figure = (value: number) =>
    unit === 'kwh'
      ? formatEnergyNumber(value, locale, 0)
      : formatEnergyEuro(value, locale)
  const show = (value: number) =>
    unit === 'kwh' ? `${figure(value)} ${words.units.kWh}` : figure(value)
  const withData = current
    .map((value, index) => (value === null ? null : index))
    .filter((index) => index !== null)
  const firstIndex = withData[0]
  const lastIndex = withData[withData.length - 1]
  const total = current.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const estimated = years.current.some((each) => each?.totals.estimated)
  const solarUnmeasured =
    unit === 'kwh' &&
    unmeasured.current.some(Boolean)
  const name = (index: number) => monthName(year, index, locale)
  const title = fmt(copy.perMonth, { year, previous: year - 1 })

  const sentence = compared
    ? fmt(copy.yearLine, {
        from: name(compared.fromIndex),
        to: name(compared.toIndex),
        current: show(compared.current),
        last: show(compared.previous),
      })
    : copy.yearNoCompare
  const label = compared
    ? fmt(unit === 'kwh' ? copy.yearLabelKwh : copy.yearLabelEur, {
        year,
        previous: year - 1,
        from: name(compared.fromIndex),
        to: name(compared.toIndex),
        current: figure(compared.current),
        last: figure(compared.previous),
      })
    : `${title}${withData.length ? `: ${show(total)}` : ''}. ${copy.yearNoCompare}`
  const comparison = compared
    ? yearComparisonNote(compared.percent, year - 1, words)
    : null

  // Neither year has anything to draw: say why instead of an empty chart.
  const nothing = [...years.previous, ...years.current].every(
    (each) =>
      monthFigure(each, 'kwh') === null && monthFigure(each, 'euro') === null,
  )
  if (nothing) {
    return (
      <Columns
        total={
          <TotalCard
            caption={String(year)}
            total="—"
            notes={[copy.emptyTotal]}
          />
        }
        chart={
          <EmptyCard
            period={String(year)}
            reason={usageEmptyReason(
              years.current[years.current.length - 1]?.dataSince ?? null,
              [`${year}-12-31`],
              words,
              locale,
            )}
          />
        }
      />
    )
  }

  const gas = years.current.map((each) => each?.totals.gasM3 ?? null)
  const showGas = gas.some((each) => each !== null)
  const gasMax = Math.max(0, ...gas.map((each) => each ?? 0))
  const gasTotal = fmt(runningIndex !== null ? copy.gasSoFar : copy.gasTotal, {
    m3: formatEnergyNumber(
      gas.reduce<number>((sum, each) => sum + (each ?? 0), 0),
      locale,
      0,
    ),
  })
  const gasLabel = fmt(copy.gasLabel, {
    title: copy.gasPerMonth,
    total: gasTotal,
  })
  const isFuture = (index: number) =>
    runningIndex !== null && index > runningIndex
  const gasHeight = (index: number) =>
    isFuture(index)
      ? 4
      : gasMax > 0
        ? Math.round(((gas[index] ?? 0) / gasMax) * GAS_HEIGHT)
        : 0
  const monthLabels = Array.from({ length: 12 }, (_, index) =>
    monthName(year, index, locale, 'monthShort'),
  )

  return (
    <Columns
      total={
        <TotalCard
          caption={
            firstIndex !== undefined && lastIndex !== undefined
              ? fmt(copy.yearCaption, {
                  from: capitalise(name(firstIndex)),
                  to: name(lastIndex),
                  year,
                })
              : String(year)
          }
          total={withData.length > 0 ? figure(total) : '—'}
          unit={unit === 'kwh' && withData.length > 0 ? copy.used : undefined}
          notes={[
            ...(comparison ? [comparison] : []),
            ...(estimated ? [copy.estimatedNote] : []),
            ...(solarUnmeasured ? [copy.solarUnmeasuredNote] : []),
          ]}
        />
      }
      compare={
        compared ? (
          <RowList>
            <ValueRow
              label={fmt(copy.rowThisYear, {
                from: name(compared.fromIndex),
                to: name(compared.toIndex),
                year,
              })}
              sub={unit === 'kwh' ? copy.rowThisYearSub : copy.rowThisYearSubEur}
              value={show(compared.current)}
            />
            <ValueRow
              label={fmt(copy.rowThisYear, {
                from: name(compared.fromIndex),
                to: name(compared.toIndex),
                year: year - 1,
              })}
              sub={copy.rowLastYearSub}
              value={show(compared.previous)}
            />
            <ValueRow
              label={copy.rowDifference}
              sub={comparison ?? undefined}
              value={signedDifference(compared.difference, show)}
            />
          </RowList>
        ) : null
      }
      chart={
        <ChartCard
          title={title}
          aside={
            <UnitSwitch value={unit} onChange={onUnit} euroAvailable />
          }
        >
          <figure aria-label={label} className="m-0 grid gap-2">
            <YearPairBars
              key={`${year}-${unit}`}
              testId="energy-usage-year"
              pairs={pairs}
              values={energyYearPairValues(
                {
                  year,
                  previous,
                  current,
                  runningIndex,
                  solarUnmeasured: unmeasured,
                },
                unit,
                words,
                locale,
              )}
              label={label}
              height={160}
              labels={monthLabels}
            />
            <Legend items={yearLegend(messages, year, runningIndex !== null)} />
            <figcaption className="text-sm">{sentence}</figcaption>
          </figure>
        </ChartCard>
      }
      more={
        showGas ? (
          <ChartCard
            testId="energy-usage-gas-card"
            title={copy.gasPerMonth}
            aside={
              <span className="text-xs text-[var(--muted)]">
                {words.units.m3}
              </span>
            }
          >
            <figure aria-label={gasLabel} className="m-0 grid gap-2">
              <ChartSlider
                key={year}
                testId="energy-usage-gas"
                values={energyAmountValues(
                  { slot: 'month', year, runningIndex },
                  gas,
                  'm3',
                  words,
                  locale,
                )}
                label={gasLabel}
                gap={3}
                lineEnd={(index) => GAS_HEIGHT - gasHeight(index)}
              >
                {(shown) => (
                  <>
                    <div
                      className="flex items-end gap-[3px]"
                      style={{ height: GAS_HEIGHT }}
                    >
                      {gas.map((_, index) => (
                        <span
                          key={monthLabels[index]}
                          data-bar={
                            isFuture(index)
                              ? 'future'
                              : runningIndex === index
                                ? 'running'
                                : 'past'
                          }
                          className={`min-w-0 flex-1 rounded-t-[3px] ${
                            isFuture(index)
                              ? 'border border-dashed border-[var(--hair-strong)] opacity-50'
                              : runningIndex === index
                                ? 'border-2 border-[var(--ink)]'
                                : 'bg-[var(--ink)]'
                          }`}
                          style={{
                            opacity: barOpacity(shown, index),
                            height: gasHeight(index),
                          }}
                        />
                      ))}
                    </div>
                    <div className="mt-2 flex gap-[3px] text-xs text-[var(--muted)]">
                      {monthLabels.map((month) => (
                        <span key={month} className="min-w-0 flex-1 text-center">
                          {month.charAt(0).toLocaleUpperCase(locale)}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </ChartSlider>
              <figcaption className="text-sm">{gasTotal}</figcaption>
            </figure>
          </ChartCard>
        ) : null
      }
    />
  )
}
