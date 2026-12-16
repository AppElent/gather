/**
 * Verbruik (APP-494, redesigned in APP-1313, `designs/energy/usage_final.md`):
 * a day, a week, a month or a year of what the home used and where it came
 * from.
 *
 * Every period has the same order: the period switch, the stepper, the total
 * on the Home wash, the chart, Vergeleken (not on Jaar), the battery (Dag
 * only), gas, the facts (Dag and Week) and the row to Costs. The chart is a
 * stacked bar per hour or day: from the grid, from solar and battery, and
 * below the line what went back. kWh / € in the chart's header switches it to
 * what the grid import cost and what export earned. Touching a bar shows its
 * value (APP-1314's pattern).
 *
 * The chosen date carries across a switch: day 3 December → week 49 →
 * December. A site with only typed readings has no hours, so its day says
 * why there is no hour chart. Year sets each month next to the same month a
 * year before.
 *
 * Every chart is one VoiceOver element that states the answer, with the same
 * sentence under it for everyone.
 */
import { addDays, amsterdamIsoDate } from '@gather/core/civil-date'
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
} from '@gather/core/energy-present'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useRouter } from 'expo-router'
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Segmented } from '../../components/Segmented'
import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { moduleHref } from '../../modules/moduleDestination'
import { RADIUS, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { isAccessibilityTextSize } from '../../ui/text-scale'
import { EnergyChargeCard } from './components/energy-charge-card'
import { EnergyChartHead } from './components/energy-chart-head'
import {
  type EnergyChartSelection,
  useEnergyChartSelection,
} from './components/energy-chart-selection'

import { EnergyCompareCard } from './components/energy-compare-card'
import { EnergyDayBars } from './components/energy-day-bars'
import { type EnergyFact, EnergyFactGrid } from './components/energy-fact-grid'
import {
  EnergyChartLegend,
  energySolarColour,
} from './components/energy-mirror-chart'
import { EnergyPeriodStepper } from './components/energy-period-stepper'
import { EnergyTotalCard } from './components/energy-total-card'
import { EnergyUsageChart } from './components/energy-usage-chart'
import { EnergyUsageSkeleton } from './components/energy-usage-skeleton'
import { EnergyYearChart } from './components/energy-year-chart'
import { dayTicks, HOUR_TICKS } from './energy-chart-text'
import { useEnergyYear } from './use-energy-year'

export type EnergyUsageRange = 'day' | 'week' | 'month' | 'year'
export type EnergyUsageUnit = 'kwh' | 'euro'

type Period = NonNullable<FunctionReturnType<typeof api.energyUsage.day>>
type Words = ReturnType<typeof useI18n>['t']['energy']

type Selection = ReturnType<typeof useEnergyChartSelection>

/** The unit switch at the default text size. */
const UNIT_WIDTH = 124

/** Under this many points at the default text size the day is "Wo 9 dec". */
const SHORT_DATE_WIDTH = 320

/** The same day `amount` months on, at most the month's last day and today. */
function shiftMonths(day: string, amount: number, today: string): string {
  const days = energyMonthDays(addEnergyMonths(energyMonthOf(day), amount))
  const date = Math.min(Number(day.slice(8, 10)), days.length)
  const next = days[date - 1] ?? days[0] ?? day
  return next > today ? today : next
}

export function EnergyUsageScreen({
  initialRange,
  initialUnit = 'kwh',
  initialDay,
  initialWeek,
  initialMonth,
  initialYear,
}: {
  initialRange?: EnergyUsageRange
  initialUnit?: EnergyUsageUnit
  initialDay?: string
  initialWeek?: string
  initialMonth?: string
  initialYear?: number
}) {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t, locale } = useI18n()
  const router = useRouter()
  const words = t.energy
  const today = amsterdamIsoDate()
  const thisWeek = energyWeekOf(today)
  const thisMonth = energyMonthOf(today)
  const thisYear = Number(today.slice(0, 4))
  const validDay = initialDay && initialDay <= today ? initialDay : undefined
  const validWeek =
    initialWeek && initialWeek <= thisWeek ? initialWeek : undefined
  const validMonth =
    initialMonth && initialMonth <= thisMonth ? initialMonth : undefined
  const validYear =
    initialYear && initialYear <= thisYear ? initialYear : undefined
  const [range, setRange] = useState<EnergyUsageRange>(
    initialRange ??
      (validDay
        ? 'day'
        : validWeek
          ? 'week'
          : validMonth
            ? 'month'
            : validYear
              ? 'year'
              : 'day'),
  )
  // The day every period is read from, so a switch keeps the date.
  const [anchor, setAnchor] = useState(() => {
    if (validDay) return validDay
    if (validWeek) {
      return validWeek === thisWeek
        ? today
        : (energyWeekDays(validWeek)[0] ?? today)
    }
    if (validMonth) return validMonth === thisMonth ? today : `${validMonth}-01`
    if (validYear) return validYear === thisYear ? today : `${validYear}-01-01`
    return today
  })
  const [unit, setUnit] = useState<EnergyUsageUnit>(initialUnit)
  const selection = useEnergyChartSelection()
  const held: Held = useRef(null)
  // The width in points at the default text size: a small phone with larger
  // text has too little of it for the full date.
  const { width, fontScale } = useWindowDimensions()
  const shortDate = width / fontScale < SHORT_DATE_WIDTH
  const year = Number(anchor.slice(0, 4))

  const go = (next: string) => {
    selection.clear()
    setAnchor(next > today ? today : next)
  }
  const stepper =
    range === 'year'
      ? {
          label: String(year),
          sub: year === thisYear ? words.usage.runningYear : null,
          previousLabel: words.usage.previousYear,
          nextLabel: words.usage.nextYear,
          onPrevious: () => go(shiftMonths(anchor, -12, today)),
          onNext: () => go(shiftMonths(anchor, 12, today)),
          canGoNext: year < thisYear,
        }
      : {
          ...usagePeriodTitle(
            range,
            usagePeriodOf(range, anchor),
            today,
            words,
            locale,
            shortDate,
          ),
          ...(range === 'day'
            ? {
                previousLabel: words.usage.previousDay,
                nextLabel: words.usage.nextDay,
                onPrevious: () => go(addDays(anchor, -1)),
                onNext: () => go(addDays(anchor, 1)),
                canGoNext: anchor < today,
              }
            : range === 'week'
              ? {
                  previousLabel: words.usage.previousWeek,
                  nextLabel: words.usage.nextWeek,
                  onPrevious: () => go(addDays(anchor, -7)),
                  onNext: () => go(addDays(anchor, 7)),
                  canGoNext: energyWeekOf(anchor) < thisWeek,
                }
              : {
                  previousLabel: words.usage.previousMonth,
                  nextLabel: words.usage.nextMonth,
                  onPrevious: () => go(shiftMonths(anchor, -1, today)),
                  onNext: () => go(shiftMonths(anchor, 1, today)),
                  canGoNext: energyMonthOf(anchor) < thisMonth,
                }),
        }

  // A week's costs are in the month of its Thursday.
  const costsMonth =
    range === 'day' || range === 'month'
      ? energyMonthOf(anchor)
      : range === 'week'
        ? energyMonthOf(energyWeekDays(energyWeekOf(anchor))[3] ?? anchor)
        : undefined
  const chooseUnit = (next: EnergyUsageUnit) => {
    selection.clear()
    setUnit(next)
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: words.usage.title,
          headerLargeTitle: false,
        }}
      />
      <ScrollView
        {...selection.beside}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View style={styles.view}>
          <Segmented<EnergyUsageRange>
            shrinkToFit
            options={[
              { value: 'day', label: words.usage.day },
              { value: 'week', label: words.usage.week },
              { value: 'month', label: words.usage.month },
              { value: 'year', label: words.usage.year },
            ]}
            value={range}
            onChange={(next) => {
              selection.clear()
              setRange(next)
            }}
          />
          <EnergyPeriodStepper testID="energy-usage-period" {...stepper} />
          {range === 'year' ? (
            <YearView
              selection={selection}
              held={held}
              year={year}
              today={today}
              unit={unit}
              onUnit={chooseUnit}
            />
          ) : (
            <PeriodView
              held={held}
              kind={range}
              period={usagePeriodOf(range, anchor)}
              today={today}
              unit={unit}
              onUnit={chooseUnit}
              selection={selection}
            />
          )}
          <InsetList>
            <InsetRow
              testID="energy-usage-costs"
              title={words.usage.costsRow}
              subtitle={
                range === 'year'
                  ? words.usage.costsRowYearSub
                  : words.usage.costsRowSub
              }
              chevron
              onPress={() =>
                router.push(
                  moduleHref(
                    '/all/energy/costs',
                    costsMonth ? { month: costsMonth } : undefined,
                  ),
                )
              }
            />
          </InsetList>
        </View>
      </ScrollView>
    </>
  )
}

/** The facts under a day or a week: those the site has channels for. */
/**
 * The facts under a day or a week. What came from solar is the use less the
 * import, so it is '—' while the use is not known (`usagePeriodKwh`).
 */
function periodFacts(
  period: Period,
  usageKnown: boolean,
  locale: string,
  words: Words,
): EnergyFact[] {
  const totals = period.totals
  const kwh = (value: number) => formatEnergyNumber(value, locale, 1)
  const unit = words.units.kWh
  const facts: EnergyFact[] = [
    {
      key: 'grid',
      label: words.usage.factFromGrid,
      value: kwh(totals.importKwh),
      unit,
    },
  ]
  if (period.channels.solar || period.channels.battery) {
    facts.push({
      key: 'solar',
      label: words.usage.factFromSolar,
      ...(usageKnown
        ? {
            value: kwh(Math.max(0, totals.consumptionKwh - totals.importKwh)),
            unit,
          }
        : { value: '—' }),
    })
  }
  if (period.channels.gridExport) {
    facts.push({
      key: 'exported',
      label: words.usage.factExported,
      value: kwh(totals.exportKwh),
      unit,
    })
  }
  // The total holds gas too once the site has a gas meter.
  const costLabel = period.channels.gas
    ? words.usage.factCostWithGas
    : words.usage.factCost
  facts.push(
    totals.cost && totals.costStatus === 'ok'
      ? {
          key: 'cost',
          label: costLabel,
          value: formatEnergyEuro(totals.cost.totalCents, locale),
        }
      : {
          key: 'cost',
          label: costLabel,
          value: words.usage.costNotAvailable,
        },
  )
  return facts
}

/** What electricity cost in the period: the total without gas. */
function electricityCents(period: Period): number | null {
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
): Period | null | undefined {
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

/** The last view that had its data, and the Group it belongs to. */
type Held = RefObject<{ groupSlug: string; view: ReactNode } | null>

/**
 * `view` once its data is in. Until then the view before it stays, inert, so
 * a switch of period never blanks the screen; the first load, and another
 * Group's, show a skeleton with the period's number of `bars`.
 */
function HeldView({
  held,
  view,
  bars,
}: {
  held: Held
  view: ReactNode | null
  bars: number
}) {
  const { t } = useI18n()
  const { group } = useGroup()
  useEffect(() => {
    if (view !== null) held.current = { groupSlug: group.slug, view }
  })
  const before =
    held.current?.groupSlug === group.slug ? held.current.view : null
  const loading = view === null
  return (
    <View
      accessibilityState={{ busy: loading }}
      pointerEvents={loading ? 'none' : 'auto'}
      style={styles.view}
    >
      {view ?? before ?? (
        <EnergyUsageSkeleton
          testID="energy-usage-loading"
          bars={bars}
          label={t.actions.loading}
        />
      )}
    </View>
  )
}

interface PeriodViewProps {
  kind: UsagePeriodKind
  period: string
  today: string
  unit: EnergyUsageUnit
  onUnit: (unit: EnergyUsageUnit) => void
  selection: Selection
}

/** Reads the period and the two it is compared with. */
function PeriodView({ held, ...view }: PeriodViewProps & { held: Held }) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const { kind, period, today } = view
  const plan = usageComparePlan(kind, period, today, t.energy, locale)
  const answer = useUsagePeriod(kind, period, group.slug, today)
  const previous = useUsagePeriod(
    kind,
    plan[1]?.period ?? period,
    group.slug,
    today,
  )
  const yearEarlier = useUsagePeriod(
    kind,
    plan[2]?.period ?? period,
    group.slug,
    today,
  )
  const ready =
    answer !== undefined && previous !== undefined && yearEarlier !== undefined
  return (
    <HeldView
      held={held}
      bars={kind === 'day' ? 24 : usagePeriodDays(kind, period).length}
      view={
        !ready ? null : answer === null ? (
          <Text style={[TYPE.body, { color: tokens.muted }]}>
            {t.energy.refusals.notFound}
          </Text>
        ) : (
          <PeriodAnswer
            {...view}
            answer={answer}
            previous={previous}
            yearEarlier={yearEarlier}
          />
        )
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
  selection,
  answer,
  previous,
  yearEarlier,
}: PeriodViewProps & {
  answer: Period
  previous: Period | null
  yearEarlier: Period | null
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const words = t.energy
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
        ? fmt(words.usage.weekNumber, { n: energyWeekNumber(period) })
        : formatEnergyDate(period, locale, 'monthYear')
  const caption =
    kind === 'day'
      ? fmt(period === today ? words.usage.todayCaption : words.usage.dayCaption, {
          date: capitalise(formatEnergyDate(period, locale, 'weekdayDayMonth')),
        })
      : kind === 'week'
        ? fmt(words.usage.weekCaption, { n: energyWeekNumber(period) })
        : fmt(words.usage.monthCaption, {
            from: formatEnergyDate(`${period}-01`, locale, 'dayMonth'),
            to: formatEnergyDate(
              running ? today : (days[days.length - 1] ?? period),
              locale,
              'dayMonth',
            ),
          })

  if (!hasData) {
    return (
      <>
        <EnergyTotalCard
          testID="energy-usage-total"
          caption={caption}
          value="—"
          notes={[words.usage.emptyTotal]}
        />
        <EmptyCard
          period={periodName}
          reason={usageEmptyReason(answer.dataSince, days, words, locale)}
        />
      </>
    )
  }

  const euroAvailable = usageHasFigure(slots, 'euro')
  const measure: EnergyUsageUnit =
    unit === 'euro' && euroAvailable ? 'euro' : 'kwh'
  const withSolar = answer.channels.solar || answer.channels.battery
  const selfKwh = Math.max(0, totals.consumptionKwh - totals.importKwh)
  const kwhText = (value: number) => formatEnergyNumber(value, locale, 1)
  // Null while the grid meter left the use unknown (APP-1513).
  const usedKwh = usagePeriodKwh(kind, answer)
  const split =
    kind === 'day' && answer.days[0] !== undefined && usageSplitDay(answer.days[0])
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
  let valueUnit: string | undefined =
    usedKwh === null ? undefined : words.usage.used
  if (euro) {
    value = formatEnergyNumber(
      (euro.importCents - euro.exportCents) / 100,
      locale,
      2,
    )
    valueUnit = words.usage.euroTotal
    notes.push(usageEuroSplit(euro, words, locale))
    if (answer.netMeteringChoice) notes.push(words.usage.euroBeforeNetting)
    const unpriced = usageUnpricedNote(slots, words)
    if (unpriced) notes.push(unpriced)
  } else {
    const cents = electricityCents(answer)
    const average = kwhText(totals.consumptionKwh / Math.max(1, usageDays))
    if (kind === 'week' && usedKwh !== null) {
      notes.push(
        cents === null
          ? fmt(words.usage.weekAverageNoCost, { kwh: average })
          : fmt(words.usage.weekAverage, {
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
          ? fmt(words.usage.noteMonthPrevious, {
              kwh: average,
              previous: capitalise(
                formatEnergyDate(addEnergyMonths(period, -1), locale, 'month'),
              ),
              previousKwh: kwhText(
                before.consumptionKwh / usageDaysOf(before),
              ),
            })
          : fmt(words.usage.noteMonthAverage, { kwh: average }),
      )
    }
    if (kind !== 'month' && usedKwh !== null && withSolar && selfKwh > 0) {
      notes.push(fmt(words.usage.noteDaySolar, { kwh: kwhText(selfKwh) }))
    }
    if (kind === 'day') {
      const parts: string[] = []
      if (cents !== null) {
        parts.push(
          fmt(running ? words.usage.dayCostNote : words.usage.dayCostNoteDone, {
            cost: formatEnergyEuro(cents, locale),
          }),
        )
      }
      const before = compared?.rows[1]?.kwh ?? null
      if (current !== null && before !== null && Math.abs(current - before) >= 0.05) {
        parts.push(
          fmt(
            current < before
              ? words.usage.dayCompareLess
              : words.usage.dayCompareMore,
            {
              kwh: kwhText(Math.abs(current - before)),
              weekday: usageWeekday(period, locale),
            },
          ),
        )
      }
      if (parts.length) quietNotes.push(parts.join(' · '))
    }
  }
  if (totals.estimated) notes.push(words.usage.estimatedNote)
  if (totals.solarUnmeasured && !euro && usedKwh !== null) {
    notes.push(words.usage.solarUnmeasuredNote)
  }
  if (split) {
    notes.push(fmt(words.usage.splitDay, { source: words.usage.sourceGeneric }))
  }
  const missing = usageMissingNotes(slots, words, locale, { counted: !split })
  notes.push(...missing)
  if (!euro && usedKwh === null && !split && !missing.length) {
    notes.push(words.usage.emptyTotal)
  }

  const usageSelection = selection.of('usage')
  const gasSelection = selection.of('gas')

  const chartTitle =
    kind === 'day'
      ? measure === 'euro'
        ? words.usage.costPerHour
        : words.usage.perHour
      : measure === 'euro'
        ? words.usage.costPerDay
        : kind === 'week'
          ? words.usage.perDay
          : fmt(words.usage.perDayIn, {
              month: formatEnergyDate(period, locale, 'month'),
            })
  const ticks =
    kind === 'day'
      ? HOUR_TICKS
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
          ...(usageEuroTurns(slots) ? [words.usage.euroTurns] : []),
          ...(answer.netMeteringChoice ? [words.usage.euroBeforeNetting] : []),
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

  const showGas =
    answer.channels.gas && slots.some((slot) => slot.gasM3 !== null)
  const gasTitle =
    kind === 'day' ? words.usage.gasPerHour : words.usage.gasPerDay
  const gasTotal = fmt(running ? words.usage.gasSoFar : words.usage.gasTotal, {
    m3: kwhText(totals.gasM3 ?? 0),
  })

  return (
    <>
      <EnergyTotalCard
        testID="energy-usage-total"
        caption={caption}
        value={value}
        unit={valueUnit}
        notes={notes}
        quietNotes={quietNotes}
      />
      {kind !== 'day' || withHours ? (
        <View style={[styles.card, { backgroundColor: tokens.surface }]}>
          <ChartHead
            title={chartTitle}
            selection={usageSelection}
          >
            <UnitSwitch
              value={measure}
              onChange={onUnit}
              euroAvailable={euroAvailable}
            />
          </ChartHead>
          <EnergyUsageChart
            testID={kind === 'day' ? 'energy-usage-hours' : 'energy-usage-days'}
            slots={slots}
            measure={measure}
            upHeight={kind === 'week' ? 110 : 100}
            downHeight={kind === 'day' ? 40 : 36}
            label={chartLabel}
            ticks={ticks}
            selection={usageSelection}
          />
          <UsageLegend
            kind={kind}
            measure={measure}
            slots={slots}
            withSolar={withSolar}
            withExport={answer.channels.gridExport}
          />
          <Text style={[TYPE.subhead, { color: tokens.ink }]}>{sentence}</Text>
        </View>
      ) : (
        <View
          testID="energy-usage-no-hours"
          style={[styles.card, { backgroundColor: tokens.surface }]}
        >
          <Text style={[TYPE.subhead, { color: tokens.ink }]}>
            {words.usage.noHours}
          </Text>
        </View>
      )}
      {compared ? (
        <EnergyCompareCard testID="energy-usage-compare" {...compared} />
      ) : null}
      {withHours && answer.channels.batterySoc ? (
        <EnergyChargeCard
          selection={selection.of('charge')}
          day={period}
          today={today}
          hours={answer.hours}
          now={now}
        />
      ) : null}
      {showGas ? (
        <View
          testID="energy-usage-gas-card"
          style={[styles.card, { backgroundColor: tokens.surface }]}
        >
          <ChartHead
            title={gasTitle}
            selection={gasSelection}
          >
            <Text style={[TYPE.footnote, { color: tokens.muted }]}>
              {words.units.m3}
            </Text>
          </ChartHead>
          <EnergyUsageChart
            testID="energy-usage-gas"
            slots={slots}
            measure="gas"
            upHeight={72}
            downHeight={0}
            label={fmt(words.usage.gasLabel, { title: gasTitle, total: gasTotal })}
            ticks={ticks}
            selection={gasSelection}
          />
          <Text style={[TYPE.subhead, { color: tokens.ink }]}>{gasTotal}</Text>
        </View>
      ) : null}
      {kind !== 'month' ? (
        <EnergyFactGrid
          facts={periodFacts(answer, usedKwh !== null, locale, words)}
        />
      ) : null}
    </>
  )
}

/** No data in this period: why, and the way to the sources. */
function EmptyCard({ period, reason }: { period: string; reason: string }) {
  const tokens = useTokens('home')
  const router = useRouter()
  const { t } = useI18n()
  const words = t.energy
  return (
    <View
      testID="energy-usage-empty"
      style={[styles.card, { backgroundColor: tokens.surface }]}
    >
      <Text
        accessibilityRole="header"
        style={[TYPE.bodyStrong, { color: tokens.ink }]}
      >
        {fmt(words.usage.emptyTitle, { period })}
      </Text>
      <Text style={[TYPE.subhead, { color: tokens.ink }]}>{reason}</Text>
      <Pressable
        testID="energy-usage-empty-sources"
        accessibilityRole="link"
        onPress={() => router.push(moduleHref('/all/energy/sources'))}
        style={styles.link}
      >
        <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>
          {words.usage.emptySources}
        </Text>
      </Pressable>
    </View>
  )
}

/** kWh / € in a chart's head; it grows with the text so "kWh" never breaks. */
function UnitSwitch({
  value,
  onChange,
  euroAvailable,
}: {
  value: EnergyUsageUnit
  onChange: (unit: EnergyUsageUnit) => void
  euroAvailable: boolean
}) {
  const { t } = useI18n()
  const usage = t.energy.usage
  const { fontScale } = useWindowDimensions()
  return (
    <View style={{ width: UNIT_WIDTH * Math.max(1, Math.min(fontScale, 1.5)) }}>
      <Segmented<EnergyUsageUnit>
        compact
        shrinkToFit
        options={[
          { value: 'kwh', label: usage.kwh },
          {
            value: 'euro',
            label: '€',
            accessibilityLabel: euroAvailable
              ? usage.euro
              : `${usage.euro}, ${usage.costNotAvailable}`,
            disabled: !euroAvailable,
          },
        ]}
        value={value}
        onChange={onChange}
      />
    </View>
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
  measure: EnergyUsageUnit
  slots: readonly UsageSlot[]
  withSolar: boolean
  withExport: boolean
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const usage = t.energy.usage
  const has = (state: UsageSlot['state']) =>
    slots.some((slot) => usageSlotState(slot, measure) === state)
  const estimated = slots.some((slot) => slot.estimated)
  const exported = withExport || slots.some((slot) => slot.exportKwh > 0)
  type Item = Parameters<typeof EnergyChartLegend>[0]['items'][number]
  const items: Item[] = []
  if (measure === 'euro') {
    // With amounts on both sides of the line a colour is not a cost or a gain.
    const turns = usageEuroTurns(slots)
    items.push({
      label: turns ? usage.legendFromGrid : usage.legendGridCost,
      kind: 'fill',
      colour: tokens.ink,
    })
    if (exported) {
      items.push({
        label: turns ? usage.legendExported : usage.legendExportEarned,
        kind: 'hatch',
        colour: tokens.ink,
      })
    }
  } else {
    items.push({
      label: estimated ? usage.legendEstimated : usage.legendFromGrid,
      kind: 'fill',
      colour: tokens.ink,
    })
    if (withSolar) {
      items.push({
        label: usage.legendFromSolar,
        kind: 'fill',
        colour: energySolarColour(tokens),
      })
    }
    if (exported) {
      items.push({ label: usage.legendExported, kind: 'hatch', colour: tokens.ink })
    }
  }
  if (has('running')) {
    items.push({
      label: kind === 'day' ? usage.legendThisHour : usage.legendToday,
      kind: 'outline',
      colour: tokens.ink,
    })
  }
  if (has('future')) {
    items.push({
      label: usage.legendFuture,
      kind: 'dashed',
      colour: tokens.hairStrong,
    })
  }
  if (has('missing')) {
    items.push({
      label: usage.legendMissing,
      kind: 'dotted',
      colour: tokens.hairStrong,
    })
  }
  return <EnergyChartLegend items={items} />
}

interface YearAnswerProps {
  year: number
  unit: EnergyUsageUnit
  onUnit: (unit: EnergyUsageUnit) => void
  selection: Selection
  series: ReturnType<typeof useEnergyYear>
}

function YearView({
  held,
  today,
  ...view
}: Omit<YearAnswerProps, 'series'> & { held: Held; today: string }) {
  const { group } = useGroup()
  const series = useEnergyYear(group.slug, view.year, today)
  return (
    <HeldView
      held={held}
      bars={12}
      view={series.loading ? null : <YearAnswer {...view} series={series} />}
    />
  )
}

function YearAnswer({ year, unit, onUnit, series, selection }: YearAnswerProps) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const words = t.energy
  const values = unit === 'kwh' ? series.kwh : series.cents
  const figure = (value: number) =>
    unit === 'kwh'
      ? formatEnergyNumber(value, locale, 0)
      : formatEnergyEuro(value, locale)
  const unitWord = unit === 'kwh' ? words.units.kWh : undefined
  const withUnit = (value: number) =>
    unitWord ? `${figure(value)} ${unitWord}` : figure(value)

  const known = values.current
    .map((value, index) => ({ value, index }))
    .filter(
      (each): each is { value: number; index: number } => each.value !== null,
    )
  const lastIndex = known[known.length - 1]?.index ?? null
  const total = known.reduce((sum, each) => sum + each.value, 0)
  // Grid import alone is no usage to compare; its cost still is (APP-1439).
  const comparable = (figures: (number | null)[], unmeasured: boolean[]) =>
    unit === 'kwh' ? comparableMonths(figures, unmeasured) : figures
  const compared = compareYears(
    comparable(values.previous, series.solarUnmeasured.previous),
    comparable(values.current, series.solarUnmeasured.current),
    series.runningIndex,
  )
  const name = (index: number) => monthName(year, index, locale)
  const initials = Array.from({ length: 12 }, (_, index) =>
    monthName(year, index, locale, 'monthShort')
      .charAt(0)
      .toLocaleUpperCase(locale),
  )

  const caption =
    lastIndex !== null
      ? fmt(words.usage.yearCaption, {
          from: name(known[0]?.index ?? 0),
          to: name(lastIndex),
          year,
        })
      : String(year)
  const notes: string[] = []
  if (known.length === 0) notes.push(words.usage.chartEmpty)
  const comparison = compared
    ? yearComparisonNote(compared.percent, year - 1, words)
    : null
  if (comparison) notes.push(comparison)
  if (unit === 'kwh' && series.solarUnmeasured.current.some(Boolean)) {
    notes.push(words.usage.solarUnmeasuredNote)
  }

  const yearLine = compared
    ? fmt(words.usage.yearLine, {
        from: name(compared.fromIndex),
        to: name(compared.toIndex),
        current: withUnit(compared.current),
        last: withUnit(compared.previous),
      })
    : words.usage.yearNoCompare
  const label = compared
    ? fmt(unit === 'kwh' ? words.usage.yearLabelKwh : words.usage.yearLabelEur, {
        year,
        previous: year - 1,
        from: name(compared.fromIndex),
        to: name(compared.toIndex),
        current: figure(compared.current),
        last: figure(compared.previous),
      })
    : `${fmt(words.usage.perMonth, { year, previous: year - 1 })}${known.length ? `: ${withUnit(total)}` : ''}. ${words.usage.yearNoCompare}`

  // Neither year has anything to draw: say why instead of an empty chart.
  const figures = [series.kwh, series.cents].flatMap((each) => [
    ...each.previous,
    ...each.current,
  ])
  if (figures.every((value) => value === null)) {
    return (
      <>
        <EnergyTotalCard
          testID="energy-usage-total"
          caption={String(year)}
          value="—"
          notes={[words.usage.emptyTotal]}
        />
        <EmptyCard
          period={String(year)}
          reason={usageEmptyReason(
            series.dataSince,
            [`${year}-12-31`],
            words,
            locale,
          )}
        />
      </>
    )
  }

  const gas = series.gas.current
  const showGas = gas.some((each) => each !== null)
  const gasTotal = fmt(
    series.runningIndex !== null ? words.usage.gasSoFar : words.usage.gasTotal,
    {
      m3: formatEnergyNumber(
        gas.reduce<number>((sum, each) => sum + (each ?? 0), 0),
        locale,
        0,
      ),
    },
  )

  const yearSelection = selection.of('year')
  const gasSelection = selection.of('gas')
  return (
    <>
      <EnergyTotalCard
        testID="energy-usage-total"
        caption={caption}
        value={known.length > 0 ? figure(total) : null}
        unit={unit === 'kwh' ? words.usage.used : undefined}
        notes={notes}
      />
      <View style={[styles.card, { backgroundColor: tokens.surface }]}>
        <ChartHead
          title={fmt(words.usage.perMonth, { year, previous: year - 1 })}
          selection={yearSelection}
        >
          <UnitSwitch value={unit} onChange={onUnit} euroAvailable />
        </ChartHead>
        <EnergyYearChart
          testID="energy-usage-year"
          previous={values.previous}
          current={values.current}
          values={energyYearPairValues(
            {
              year,
              previous: values.previous,
              current: values.current,
              runningIndex: series.runningIndex,
              solarUnmeasured: series.solarUnmeasured,
            },
            unit,
            words,
            locale,
          )}
          selection={yearSelection}
          runningIndex={series.runningIndex}
          monthLabels={initials}
          height={130}
          label={label}
        />
        <EnergyChartLegend
          items={[
            { label: String(year - 1), kind: 'fill', colour: tokens.muted },
            { label: String(year), kind: 'fill', colour: tokens.ink },
            ...(series.runningIndex !== null
              ? [
                  {
                    label: words.usage.legendRunning,
                    kind: 'outline' as const,
                    colour: tokens.ink,
                  },
                ]
              : []),
          ]}
        />
        <Text style={[TYPE.subhead, { color: tokens.ink }]}>{yearLine}</Text>
      </View>
      {compared ? (
        <InsetList testID="energy-usage-year-rows">
          <ValueRow
            key="this"
            title={fmt(words.usage.rowThisYear, {
              from: name(compared.fromIndex),
              to: name(compared.toIndex),
              year,
            })}
            subtitle={
              unit === 'kwh'
                ? words.usage.rowThisYearSub
                : words.usage.rowThisYearSubEur
            }
            value={withUnit(compared.current)}
          />
          <ValueRow
            key="last"
            title={fmt(words.usage.rowThisYear, {
              from: name(compared.fromIndex),
              to: name(compared.toIndex),
              year: year - 1,
            })}
            subtitle={words.usage.rowLastYearSub}
            value={withUnit(compared.previous)}
          />
          <ValueRow
            key="difference"
            title={words.usage.rowDifference}
            subtitle={comparison ?? undefined}
            value={signedDifference(compared.difference, withUnit)}
          />
        </InsetList>
      ) : null}
      {showGas ? (
        <View
          testID="energy-usage-gas-card"
          style={[styles.card, { backgroundColor: tokens.surface }]}
        >
          <ChartHead title={words.usage.gasPerMonth} selection={gasSelection}>
            <Text style={[TYPE.footnote, { color: tokens.muted }]}>
              {words.units.m3}
            </Text>
          </ChartHead>
          <EnergyDayBars
            testID="energy-usage-gas"
            bars={gas.map((each, index) => ({
              key: String(index),
              value: each,
              future:
                series.runningIndex !== null && index > series.runningIndex,
            }))}
            values={energyAmountValues(
              { slot: 'month', year, runningIndex: series.runningIndex },
              gas,
              'm3',
              words,
              locale,
            )}
            selection={gasSelection}
            height={72}
            label={fmt(words.usage.gasLabel, {
              title: words.usage.gasPerMonth,
              total: gasTotal,
            })}
            ticks={initials}
          />
          <Text style={[TYPE.subhead, { color: tokens.ink }]}>{gasTotal}</Text>
        </View>
      ) : null}
    </>
  )
}

function ChartHead({
  title,
  selection,
  children,
}: {
  title: string
  selection: EnergyChartSelection
  children?: ReactNode
}) {
  const tokens = useTokens('home')
  const { fontScale } = useWindowDimensions()
  // At the accessibility text sizes the switch goes under the title.
  const stacked = isAccessibilityTextSize(fontScale)
  return (
    <EnergyChartHead selection={selection}>
      <View style={[styles.flex, stacked ? styles.headStack : styles.headRow]}>
        <Text
          accessibilityRole="header"
          style={[TYPE.bodyStrong, !stacked && styles.flex, { color: tokens.ink }]}
        >
          {title}
        </Text>
        {children}
      </View>
    </EnergyChartHead>
  )
}

function ValueRow({
  title,
  subtitle,
  value,
}: {
  title: string
  subtitle?: string
  value: string
}) {
  const tokens = useTokens()
  return (
    <InsetRow
      title={title}
      subtitle={subtitle}
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
      trailing={
        <Text style={[TYPE.bodyStrong, TABULAR, { color: tokens.ink }]}>
          {value}
        </Text>
      }
    />
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], paddingTop: SPACE[3] },
  view: { gap: SPACE[4] },
  card: {
    borderRadius: RADIUS.card,
    paddingHorizontal: SPACE[4],
    paddingTop: 14,
    paddingBottom: SPACE[3],
    gap: SPACE[2],
  },
  flex: { flex: 1 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE[2] },
  headStack: { gap: SPACE[2] },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
})
