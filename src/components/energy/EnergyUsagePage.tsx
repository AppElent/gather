import { addDays } from '@gather/core/civil-date'
import {
  addEnergyMonths,
  energyMonthDays,
  energyMonthOf,
  energyWeekDays,
  energyWeekNumber,
  energyWeekOf,
} from '@gather/core/energy'
import {
  capitalise,
  compareYears,
  energyAmountValues,
  energyYearPairValues,
  formatEnergyDate,
  formatEnergyEuro,
  formatEnergyNumber,
  monthName,
  signedDifference,
  type UsageCompareRow,
  type UsagePeriodKind,
  type UsageSlot,
  usageComparePlan,
  usageCompareTitle,
  usageCutKwh,
  usageCutOf,
  usageDaySentence,
  usageDaySlots,
  usageEmptyReason,
  usageEuroTotals,
  usageHasFigure,
  usageHourSentence,
  usageHourSlots,
  usageMissingNote,
  usagePeriodDays,
  usagePeriodOf,
  usagePeriodTitle,
  usageWeekday,
  usageWeekdayShort,
  yearComparisonNote,
  yearPairHeights,
} from '@gather/core/energy-present'
import { Link } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { type ReactNode, useState } from 'react'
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
  WASH,
  YearPairBars,
  yearLegend,
} from './energyShared'
import { ChargeChart } from './energySolarCharts'
import { CompareCard, UsageChart } from './energyUsageCharts'

export type EnergyUsageRange = 'day' | 'week' | 'month' | 'year'
type Unit = 'kwh' | 'euro'
type Words = Messages['energy']

/** The gas bars of a year, in px. */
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
  const year = Number(anchor.slice(0, 4))

  const go = (next: string) => setAnchor(next > today ? today : next)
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
          groupSlug={group.slug}
          year={year}
          today={today}
          thisMonth={thisMonth}
          unit={unit}
          onUnit={setUnit}
        />
      ) : (
        <PeriodView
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
          link={linkTo('energyCosts')}
          label={copy.costsRow}
          sub={range === 'year' ? copy.costsRowYearSub : copy.costsRowSub}
        />
      </RowList>
    </div>
  )
}

function Loading() {
  return (
    <div className="h-40 animate-pulse rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface-2)]" />
  )
}

/** Charts left, the total and what it means right (380 px) from `lg`. */
function Columns({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <div className="grid gap-4 lg:col-start-2 lg:row-start-1">{aside}</div>
      <div className="grid min-w-0 gap-4 lg:col-start-1 lg:row-start-1">
        {main}
      </div>
    </div>
  )
}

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
    <section aria-label={caption} className={WASH}>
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

/** The facts under a day or a week: those the site has channels for. */
function periodFacts(period: EnergyPeriod, words: Words, locale: string) {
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
            value: kwh(Math.max(0, totals.consumptionKwh - totals.importKwh)),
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

function periodArgs(kind: UsagePeriodKind, period: string) {
  return kind === 'day'
    ? { day: period }
    : kind === 'week'
      ? { week: period }
      : { month: period }
}

function PeriodView({
  groupSlug,
  kind,
  period,
  today,
  unit,
  onUnit,
}: {
  groupSlug: string
  kind: UsagePeriodKind
  period: string
  today: string
  unit: Unit
  onUnit: (unit: Unit) => void
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.usage
  // Day, week and month answer the same shape.
  const query = (
    kind === 'day'
      ? api.energyUsage.day
      : kind === 'week'
        ? api.energyUsage.week
        : api.energyUsage.month
  ) as typeof api.energyUsage.day
  const read = (each: string) =>
    ({ groupSlug, today, ...periodArgs(kind, each) }) as {
      groupSlug: string
      today: string
      day: string
    }
  const plan = usageComparePlan(kind, period, today, words, locale)
  const answer = useQuery(query, read(period))
  const previous = useQuery(query, read(plan[1]?.period ?? period))
  const yearEarlier = useQuery(query, read(plan[2]?.period ?? period))

  if (answer === undefined) return <Loading />
  if (answer === null) {
    return <p className="m-0 text-sm">{words.empty.summary}</p>
  }

  const now = Date.now()
  const days = usagePeriodDays(kind, period)
  const totals = answer.totals
  const hasData = totals.daysWithData > 0
  const withHours = kind === 'day' && answer.hasHourly
  const slots: UsageSlot[] =
    kind === 'day'
      ? withHours
        ? usageHourSlots(period, answer.hours, now)
        : []
      : usageDaySlots(answer.days, today)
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
        aside={
          <TotalCard caption={caption} total="—" notes={[copy.emptyTotal]} />
        }
        main={
          <section
            data-testid="energy-usage-empty"
            aria-label={fmt(copy.emptyTitle, { period: periodName })}
            className="shell-card m-0 grid gap-2"
          >
            <h3 className="m-0 text-base font-semibold">
              {fmt(copy.emptyTitle, { period: periodName })}
            </h3>
            <p className="m-0 text-sm">
              {usageEmptyReason(answer.dataSince, days, words, locale)}
            </p>
            <Link
              {...linkTo('energySources')}
              className="justify-self-start text-sm font-semibold text-[var(--ink)]"
            >
              {copy.emptySources}
            </Link>
          </section>
        }
      />
    )
  }

  const euroAvailable = usageHasFigure(slots, 'euro')
  const measure: Unit = unit === 'euro' && euroAvailable ? 'euro' : 'kwh'
  const withSolar = answer.channels.solar || answer.channels.battery
  const selfKwh = Math.max(0, totals.consumptionKwh - totals.importKwh)
  const kwhText = (value: number) => formatEnergyNumber(value, locale, 1)

  // Vergeleken: each period cut at the same point as this one.
  const cut = usageCutOf(days, today, now)
  const answers = [answer, previous, yearEarlier]
  const rows: UsageCompareRow[] = plan.map((row, index) => {
    const each = answers[index]
    return { ...row, kwh: each ? usageCutKwh(each, cut) : null }
  })
  const current = rows[0]?.kwh ?? null

  // The total card.
  const notes: string[] = []
  const quietNotes: string[] = []
  const euro = measure === 'euro' ? usageEuroTotals(slots) : null
  let value = kwhText(totals.consumptionKwh)
  let valueUnit = copy.used
  if (euro) {
    value = formatEnergyNumber(
      (euro.importCents - euro.exportCents) / 100,
      locale,
      2,
    )
    valueUnit = copy.euroTotal
    notes.push(
      fmt(copy.euroSplit, {
        import: formatEnergyEuro(euro.importCents, locale),
        export: formatEnergyEuro(euro.exportCents, locale),
      }),
    )
    if (answer.netMeteringChoice) notes.push(copy.euroBeforeNetting)
  } else {
    const cents = electricityCents(answer)
    const average = kwhText(totals.consumptionKwh / totals.daysWithData)
    if (kind === 'week') {
      notes.push(
        cents === null
          ? fmt(copy.weekAverageNoCost, { kwh: average })
          : fmt(copy.weekAverage, {
              kwh: average,
              cost: formatEnergyEuro(cents, locale),
            }),
      )
    }
    if (kind === 'month') {
      const before =
        previous && previous.totals.daysWithData > 0 ? previous.totals : null
      notes.push(
        before
          ? fmt(copy.noteMonthPrevious, {
              kwh: average,
              previous: capitalise(
                formatEnergyDate(addEnergyMonths(period, -1), locale, 'month'),
              ),
              previousKwh: kwhText(before.consumptionKwh / before.daysWithData),
            })
          : fmt(copy.noteMonthAverage, { kwh: average }),
      )
    }
    if (kind !== 'month' && withSolar && selfKwh > 0) {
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
      const before = rows[1]?.kwh ?? null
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
  const missing = usageMissingNote(slots, words, locale)
  if (missing) notes.push(missing)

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
  // The web chart is wide enough for a label every 2 hours.
  const ticks =
    kind === 'day'
      ? Array.from({ length: 12 }, (_, index) =>
          String(index * 2).padStart(2, '0'),
        )
      : kind === 'week'
        ? slots.map((slot) => usageWeekdayShort(slot.day, locale))
        : dayTicks(slots.length)
  // Without a slot that stands out, the title is the answer.
  const sentence =
    [
      kind === 'day'
        ? usageHourSentence(slots, measure, period === today, words, locale)
        : usageDaySentence(slots, measure, kind === 'week', words, locale),
      measure === 'euro' && answer.netMeteringChoice
        ? copy.euroBeforeNetting
        : '',
    ]
      .filter(Boolean)
      .join(' ') || `${chartTitle}.`

  const showGas =
    answer.channels.gas && slots.some((slot) => slot.gasM3 !== null)
  const gasTitle = kind === 'day' ? copy.gasPerHour : copy.gasPerDay
  const gasTotal = fmt(running ? copy.gasSoFar : copy.gasTotal, {
    m3: kwhText(totals.gasM3 ?? 0),
  })

  return (
    <Columns
      aside={
        <>
          <TotalCard
            caption={caption}
            total={value}
            unit={valueUnit}
            notes={notes}
            quietNotes={quietNotes}
          />
          {current !== null ? (
            <CompareCard title={usageCompareTitle(cut, words)} rows={rows} />
          ) : null}
          {kind !== 'month' ? (
            <Facts facts={periodFacts(answer, words, locale)} />
          ) : null}
        </>
      }
      main={
        <>
          {kind !== 'day' || withHours ? (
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
                label={sentence}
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
          )}
          {withHours && answer.channels.batterySoc ? (
            <ChargeChart
              key={period}
              period={answer}
              isToday={period === today}
              now={now}
            />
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
                key={`${kind}-${period}`}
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
    slots.some((slot) => slot.state === state)
  const estimated = slots.some((slot) => slot.estimated)
  const exported = withExport || slots.some((slot) => slot.exportKwh > 0)
  const items: { label: string; swatch: LegendSwatch }[] = []
  if (measure === 'euro') {
    items.push({ label: copy.legendGridCost, swatch: 'ink' })
    if (exported) items.push({ label: copy.legendExportEarned, swatch: 'hatch' })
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
  groupSlug,
  year,
  today,
  thisMonth,
  unit,
  onUnit,
}: {
  groupSlug: string
  year: number
  today: string
  thisMonth: string
  unit: Unit
  onUnit: (unit: Unit) => void
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.usage
  const years = useEnergyYears(groupSlug, year, today)
  if (years.current.every((each) => each === undefined)) return <Loading />
  if (years.current.every((each) => each === null)) {
    return <p className="m-0 text-sm">{words.empty.summary}</p>
  }
  const current = years.current.map((each) => monthFigure(each, unit))
  const previous = years.previous.map((each) => monthFigure(each, unit))
  const runningIndex =
    Number(thisMonth.slice(0, 4)) === year
      ? Number(thisMonth.slice(5, 7)) - 1
      : null
  const pairs = yearPairHeights(previous, current, runningIndex)
  const compared = compareYears(previous, current, runningIndex)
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
    : `${title}. ${copy.yearNoCompare}`
  const comparison = compared
    ? yearComparisonNote(compared.percent, year - 1, words)
    : null

  const gas = years.current.map((each) => each?.totals.gasM3 ?? null)
  const showGas = gas.some((each) => each !== null && each > 0)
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
      aside={
        <>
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
            ]}
          />
          {compared ? (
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
          ) : null}
        </>
      }
      main={
        <>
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
                  { year, previous, current, runningIndex },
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
          {showGas ? (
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
          ) : null}
        </>
      }
    />
  )
}
