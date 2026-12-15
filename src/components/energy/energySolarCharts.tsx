import {
  type EnergyAssetTerms,
  type EnergyPaybackDay,
  energyMonthOf,
  energyMonthToday,
  energyPaybackDayOf,
  energyPaybackMonths,
} from '@gather/core/energy'
import {
  type EnergyChartValues,
  type EnergySolarBar,
  energyBatteryStrip,
  energyChargeValues,
  energySocNow,
  formatEnergyDate,
} from '@gather/core/energy-present'
import { useQueries } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useMemo } from 'react'
import { api } from '../../../convex/_generated/api'
import { fmt, useI18n } from '../../lib/i18n'
import { barOpacity, ChartSlider } from './energyChartSlider'
import { HOUR_TICKS } from './energySeries'
import { ChartFigure, type EnergyPeriod, FUTURE_BAR } from './energyShared'

/**
 * The solar and battery chart shapes (APP-496, `designs/energy/README.md`
 * §1.4 and §11), and the months a payback adds up.
 */

export type EnergySolarMonth = NonNullable<
  FunctionReturnType<typeof api.energySolar.month>
>
export type EnergyAssetRow = {
  _id: EnergySolarMonth['assets'][number]['_id']
  asset: EnergyAssetTerms
}

const STRIP = {
  charging: 'bg-[var(--ink)]',
  discharging: 'bg-[var(--energy-solar)]',
  idle: 'bg-[var(--surface-2)]',
  future: FUTURE_BAR,
  unknown: '',
}
/** The plot's height in px, which is also one per percent. */
const PLOT = 100
/** The line and its area step back less than a bar: they are one shape. */
const LINE_DIMMED = 0.45

/**
 * The battery's state of charge through a day, a line over a light area, with
 * what the battery did each hour on a strip under it.
 */
export function ChargeChart({
  period,
  isToday,
  now,
}: {
  period: EnergyPeriod
  isToday: boolean
  now: number
}) {
  const { messages, locale } = useI18n()
  const copy = messages.energy.usage
  const solar = messages.energy.solar
  const count = Math.max(1, period.hours.length)
  // A point sits in the middle of its hour, over its own cell of the strip.
  const points = period.hours
    .map((hour, index) =>
      hour.socPercent === null
        ? null
        : {
            x: ((index + 0.5) / count) * 240,
            y: 100 - Math.min(100, Math.max(0, hour.socPercent)),
            percent: hour.socPercent,
          },
    )
    .filter((point) => point !== null)
  const strip = energyBatteryStrip(period.hours, now, messages.energy, locale)
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) return null
  const values = points.map((point) => point.percent)
  const line = points.map((point) => `${point.x},${point.y}`).join(' ')
  const date = formatEnergyDate(period.days[0]?.day ?? '', locale, 'dayMonth')
  const percent = energySocNow(period.hours)
  const percents = period.hours.map((hour) => hour.socPercent)
  const yOf = (index: number) =>
    PLOT - Math.min(100, Math.max(0, percents[index] ?? 0))
  const label = [
    fmt(copy.socLabel, {
      date,
      low: Math.round(Math.min(...values)),
      high: Math.round(Math.max(...values)),
    }),
    strip?.sentence,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <ChartFigure
      title={copy.socTitle}
      aside={
        isToday && percent !== null ? (
          <span className="text-xs text-[var(--muted)] tabular-nums">
            {fmt(copy.socNow, { percent: Math.round(percent) })}
          </span>
        ) : null
      }
      label={label}
      sentence={label}
      legend={
        strip
          ? [
              { label: copy.socCharge, swatch: 'ink' },
              { label: copy.socDischarge, swatch: 'solar' },
              { label: solar.legendIdle, swatch: 'idle' },
              ...(strip.cells.some((cell) => cell.mode === 'future')
                ? [{ label: copy.legendFuture, swatch: 'future' as const }]
                : []),
            ]
          : undefined
      }
    >
      <div className="flex gap-2">
        <div
          aria-hidden="true"
          className="flex h-[100px] w-7 shrink-0 flex-col justify-between text-right text-xs leading-none text-[var(--muted)] tabular-nums"
        >
          <span>100</span>
          <span>50</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <ChartSlider
            testId="energy-soc-chart"
            values={energyChargeValues(
              { slot: 'hour', hours: period.hours.map((hour) => hour.hourStart), now },
              percents,
              strip?.cells.map((cell) => cell.mode) ?? [],
              messages.energy,
              locale,
            )}
            label={label}
            gap={0}
            lineEnd={(index) => (percents[index] == null ? PLOT : yOf(index))}
          >
            {(shown) => (
              <div className="grid gap-1">
                <svg
                  viewBox="0 0 240 100"
                  preserveAspectRatio="none"
                  className="block h-[100px] w-full"
                >
                  <line x1="0" y1="1" x2="240" y2="1" stroke="var(--hair)" vectorEffect="non-scaling-stroke" />
                  <line x1="0" y1="50" x2="240" y2="50" stroke="var(--hair)" vectorEffect="non-scaling-stroke" />
                  <line x1="0" y1="99" x2="240" y2="99" stroke="var(--muted)" vectorEffect="non-scaling-stroke" />
                  <polygon
                    points={`${first.x},100 ${line} ${last.x},100`}
                    fill="var(--home-wash)"
                    opacity={shown === null ? undefined : LINE_DIMMED}
                  />
                  <polyline
                    points={line}
                    fill="none"
                    stroke="var(--ink)"
                    opacity={shown === null ? undefined : LINE_DIMMED}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                {strip ? (
                  <div className="flex gap-0.5">
                    {strip.cells.map((cell, index) => (
                      <span
                        key={cell.key}
                        data-mode={cell.mode}
                        className={`box-border h-2 min-w-0 flex-1 rounded-[2px] ${STRIP[cell.mode]}`}
                        style={{ opacity: barOpacity(shown, index) }}
                      />
                    ))}
                  </div>
                ) : null}
                <div className="flex justify-between text-xs text-[var(--muted)] tabular-nums">
                  {HOUR_TICKS.map((tick) => (
                    <span key={tick}>{tick}</span>
                  ))}
                </div>
                {shown !== null && percents[shown] != null ? (
                  <span
                    data-testid="energy-soc-dot"
                    className="absolute box-border h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--surface)] bg-[var(--ink)]"
                    style={{
                      left: `${((shown + 0.5) / count) * 100}%`,
                      top: yOf(shown),
                    }}
                  />
                ) : null}
              </div>
            )}
          </ChartSlider>
        </div>
      </div>
    </ChartFigure>
  )
}

/** How full the battery is. The words beside it say it, so it is decoration. */
export function SocBar({ percent }: { percent: number }) {
  return (
    <div
      aria-hidden="true"
      className="h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]"
    >
      <div
        className="h-full rounded-full bg-[var(--ink)]"
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

/** Bars in solar's colour on one scale, with an average as a dashed line when given. */
export function SolarBars({
  bars,
  values,
  label,
  height,
  ticks,
  average,
  testId,
}: {
  bars: readonly EnergySolarBar[]
  values: EnergyChartValues
  label: string
  height: number
  ticks: readonly string[]
  average?: number
  testId?: string
}) {
  const gap = bars.length > 25 ? 2 : 3
  const top = Math.max(average ?? 0, ...bars.map((bar) => bar.height), 0)
  const scale = (value: number) =>
    top > 0 ? Math.round((value / top) * height) : 0
  const barHeight = (bar: EnergySolarBar) =>
    bar.future ? 4 : scale(bar.height)
  return (
    <ChartSlider
      testId={testId}
      values={values}
      label={label}
      gap={gap}
      lineEnd={(index) => {
        const bar = bars[index]
        return bar ? height - barHeight(bar) : height
      }}
    >
      {(shown) => (
        <>
          <div
            className="relative flex items-end"
            style={{ height, gap }}
          >
            {bars.map((bar, index) => (
              <span
                key={bar.key}
                data-bar={bar.future ? 'future' : 'up'}
                className={`min-w-0 flex-1 rounded-t-[3px] ${bar.future ? FUTURE_BAR : 'bg-[var(--energy-solar)]'}`}
                style={{
                  opacity: barOpacity(shown, index),
                  height: barHeight(bar),
                }}
              />
            ))}
            {average !== undefined ? (
              <span
                data-average=""
                className="absolute inset-x-0 border-t-[1.5px] border-dashed border-[var(--ink)] outline outline-1 outline-[var(--surface)]"
                style={{ bottom: scale(average) }}
              />
            ) : null}
          </div>
          <div className="h-px bg-[var(--hair)]" />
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

/**
 * Every day since the first figures: this month from the page's own
 * `energySolar.month` (`solar`, up to `today`), each month before it from one
 * `energySolar.paybackMonth`, so the server never reads a year of hours in one
 * go. Those read no assets, so editing one leaves the past months be
 * (APP-962). `null` while a month is still loading.
 */
export function useEnergyPaybackDays(
  groupSlug: string,
  solar: EnergySolarMonth,
  today: string,
): { days: EnergyPaybackDay[]; partial: boolean } | null {
  const all = energyPaybackMonths(
    solar.assets.map((each) => each.asset),
    solar.firstDay,
    today,
  )
  const thisMonth = all.includes(energyMonthOf(today))
  const months = all.filter((month) => month !== energyMonthOf(today)).join(',')
  const queries = useMemo(() => {
    const entries: Record<
      string,
      {
        query: typeof api.energySolar.paybackMonth
        args: Record<string, string>
      }
    > = {}
    for (const month of months ? months.split(',') : []) {
      entries[month] = {
        query: api.energySolar.paybackMonth,
        args: { groupSlug, month, today: energyMonthToday(month, today) },
      }
    }
    return entries
  }, [groupSlug, months, today])
  const results = Object.values(useQueries(queries))
  if (results.some((each) => each === undefined)) return null
  return {
    days: [
      ...results.flatMap((each) =>
        each instanceof Error || !each ? [] : (each as EnergyPaybackDay[]),
      ),
      ...(thisMonth ? solar.days.map(energyPaybackDayOf) : []),
    ],
    partial: results.some((each) => each instanceof Error || each === null),
  }
}
