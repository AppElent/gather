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
} from '@gather/core/energy-present'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useRouter } from 'expo-router'
import { type ReactNode, useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { LoadingSkeleton } from '../../components/LoadingSkeleton'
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
import { EnergyYearChart } from './components/energy-year-chart'
import { dayTicks, HOUR_TICKS } from './energy-chart-text'
import { useEnergyYear } from './use-energy-year'

export type EnergyUsageRange = 'day' | 'week' | 'month' | 'year'
export type EnergyUsageUnit = 'kwh' | 'euro'

type Period = NonNullable<FunctionReturnType<typeof api.energyUsage.day>>
type Words = ReturnType<typeof useI18n>['t']['energy']
type Selection = ReturnType<typeof useEnergyChartSelection>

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
        <Segmented<EnergyUsageRange>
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
            year={year}
            today={today}
            unit={unit}
            onUnit={chooseUnit}
            selection={selection}
          />
        ) : (
          <PeriodView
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
      </ScrollView>
    </>
  )
}

/** The facts under a day or a week: those the site has channels for. */
function periodFacts(period: Period, locale: string, words: Words): EnergyFact[] {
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
      value: kwh(Math.max(0, totals.consumptionKwh - totals.importKwh)),
      unit,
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

function periodArgs(kind: UsagePeriodKind, period: string) {
  return kind === 'day'
    ? { day: period }
    : kind === 'week'
      ? { week: period }
      : { month: period }
}

function PeriodView({
  kind,
  period,
  today,
  unit,
  onUnit,
  selection,
}: {
  kind: UsagePeriodKind
  period: string
  today: string
  unit: EnergyUsageUnit
  onUnit: (unit: EnergyUsageUnit) => void
  selection: Selection
}) {
  const tokens = useTokens('home')
  const router = useRouter()
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  // Day, week and month answer the same shape.
  const query = (
    kind === 'day'
      ? api.energyUsage.day
      : kind === 'week'
        ? api.energyUsage.week
        : api.energyUsage.month
  ) as typeof api.energyUsage.day
  const read = (each: string) =>
    ({ groupSlug: group.slug, today, ...periodArgs(kind, each) }) as {
      groupSlug: string
      today: string
      day: string
    }
  const plan = usageComparePlan(kind, period, today, words, locale)
  const answer = useQuery(query, read(period))
  const previous = useQuery(query, read(plan[1]?.period ?? period))
  const yearEarlier = useQuery(query, read(plan[2]?.period ?? period))

  if (answer === undefined) {
    return <LoadingSkeleton rows={4} label={t.actions.loading} />
  }
  if (answer === null) {
    return (
      <Text style={[TYPE.body, { color: tokens.muted }]}>
        {words.refusals.notFound}
      </Text>
    )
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
        ? fmt(words.usage.weekNumber, { n: energyWeekNumber(period) })
        : formatEnergyDate(period, locale, 'monthYear')
  const caption =
    kind === 'day'
      ? fmt(period === today ? words.usage.todayCaption : words.usage.dayCaption, {
          date: formatEnergyDate(period, locale, 'dayMonth'),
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
        <View
          testID="energy-usage-empty"
          style={[styles.card, { backgroundColor: tokens.surface }]}
        >
          <Text
            accessibilityRole="header"
            style={[TYPE.bodyStrong, { color: tokens.ink }]}
          >
            {fmt(words.usage.emptyTitle, { period: periodName })}
          </Text>
          <Text style={[TYPE.subhead, { color: tokens.ink }]}>
            {usageEmptyReason(answer.dataSince, days, words, locale)}
          </Text>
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
      </>
    )
  }

  const euroAvailable = usageHasFigure(slots, 'euro')
  const measure: EnergyUsageUnit =
    unit === 'euro' && euroAvailable ? 'euro' : 'kwh'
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
  let valueUnit = words.usage.used
  if (euro) {
    value = formatEnergyNumber(
      (euro.importCents - euro.exportCents) / 100,
      locale,
      2,
    )
    valueUnit = words.usage.euroTotal
    notes.push(
      fmt(words.usage.euroSplit, {
        import: formatEnergyEuro(euro.importCents, locale),
        export: formatEnergyEuro(euro.exportCents, locale),
      }),
    )
    if (answer.netMeteringChoice) notes.push(words.usage.euroBeforeNetting)
  } else {
    const cents = electricityCents(answer)
    const average = kwhText(totals.consumptionKwh / totals.daysWithData)
    if (kind === 'week') {
      notes.push(
        cents === null
          ? fmt(words.usage.weekAverageNoCost, { kwh: average })
          : fmt(words.usage.weekAverage, {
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
          ? fmt(words.usage.noteMonthPrevious, {
              kwh: average,
              previous: capitalise(
                formatEnergyDate(addEnergyMonths(period, -1), locale, 'month'),
              ),
              previousKwh: kwhText(before.consumptionKwh / before.daysWithData),
            })
          : fmt(words.usage.noteMonthAverage, { kwh: average }),
      )
    }
    if (kind !== 'month' && withSolar && selfKwh > 0) {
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
      const before = rows[1]?.kwh ?? null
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
  const missing = usageMissingNote(slots, words, locale)
  if (missing) notes.push(missing)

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
  // Without a slot that stands out, the title is the answer.
  const sentence =
    [
      kind === 'day'
        ? usageHourSentence(slots, measure, period === today, words, locale)
        : usageDaySentence(slots, measure, kind === 'week', words, locale),
      measure === 'euro' && answer.netMeteringChoice
        ? words.usage.euroBeforeNetting
        : '',
    ]
      .filter(Boolean)
      .join(' ') || `${chartTitle}.`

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
          <ChartHead title={chartTitle} selection={usageSelection}>
            <UnitSlot>
              <Segmented<EnergyUsageUnit>
                compact
                options={[
                  { value: 'kwh', label: words.usage.kwh },
                  {
                    value: 'euro',
                    label: '€',
                    accessibilityLabel: euroAvailable
                      ? words.usage.euro
                      : `${words.usage.euro}, ${words.usage.costNotAvailable}`,
                    disabled: !euroAvailable,
                  },
                ]}
                value={measure}
                onChange={onUnit}
              />
            </UnitSlot>
          </ChartHead>
          <EnergyUsageChart
            testID={kind === 'day' ? 'energy-usage-hours' : 'energy-usage-days'}
            slots={slots}
            measure={measure}
            upHeight={kind === 'week' ? 110 : 100}
            downHeight={kind === 'day' ? 40 : 36}
            label={sentence}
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
      {current !== null ? (
        <EnergyCompareCard
          testID="energy-usage-compare"
          title={usageCompareTitle(cut, words)}
          rows={rows}
        />
      ) : null}
      {withHours && answer.channels.batterySoc ? (
        <EnergyChargeCard
          day={period}
          today={today}
          hours={answer.hours}
          now={now}
          selection={selection.of('charge')}
        />
      ) : null}
      {showGas ? (
        <View
          testID="energy-usage-gas-card"
          style={[styles.card, { backgroundColor: tokens.surface }]}
        >
          <ChartHead title={gasTitle} selection={gasSelection}>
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
        <EnergyFactGrid facts={periodFacts(answer, locale, words)} />
      ) : null}
    </>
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
    slots.some((slot) => slot.state === state)
  const estimated = slots.some((slot) => slot.estimated)
  const exported = withExport || slots.some((slot) => slot.exportKwh > 0)
  type Item = Parameters<typeof EnergyChartLegend>[0]['items'][number]
  const items: Item[] = []
  if (measure === 'euro') {
    items.push({ label: usage.legendGridCost, kind: 'fill', colour: tokens.ink })
    if (exported) {
      items.push({
        label: usage.legendExportEarned,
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

function YearView({
  year,
  today,
  unit,
  onUnit,
  selection,
}: {
  year: number
  today: string
  unit: EnergyUsageUnit
  onUnit: (unit: EnergyUsageUnit) => void
  selection: Selection
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  const series = useEnergyYear(group.slug, year, today)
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
  const compared = compareYears(
    values.previous,
    values.current,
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
  if (known.length === 0 && !series.loading) notes.push(words.usage.chartEmpty)
  const comparison = compared
    ? yearComparisonNote(compared.percent, year - 1, words)
    : null
  if (comparison) notes.push(comparison)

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
    : `${fmt(words.usage.perMonth, { year, previous: year - 1 })}. ${words.usage.yearNoCompare}`

  const yearSelection = selection.of('year')
  const gasSelection = selection.of('gas')
  const gas = series.gas.current
  const showGas = gas.some((each) => each !== null && each > 0)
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
          <UnitSlot>
            <Segmented<EnergyUsageUnit>
              compact
              options={[
                { value: 'kwh', label: words.usage.kwh },
                {
                  value: 'euro',
                  label: '€',
                  accessibilityLabel: words.usage.euro,
                },
              ]}
              value={unit}
              onChange={onUnit}
            />
          </UnitSlot>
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

/** The kWh / € switch's width: "kWh" fits its half on one line. */
function UnitSlot({ children }: { children: ReactNode }) {
  const { fontScale } = useWindowDimensions()
  const width = isAccessibilityTextSize(fontScale)
    ? ('100%' as const)
    : 120 * Math.max(1, fontScale)
  return <View style={{ width }}>{children}</View>
}

/** The title and, at the right, the unit or the kWh / € switch. */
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
  content: { paddingHorizontal: SPACE[4], paddingTop: SPACE[3], gap: SPACE[4] },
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
