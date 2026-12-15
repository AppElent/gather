import {
  energyMirrorValues,
  formatEnergyDate,
  formatEnergyHour,
  formatEnergyNumber,
  highestUsageSlot,
  mirrorHeights,
  peakOf,
  usageMeasured,
} from '@gather/core/energy-present'
import { fmt, type Messages } from '../../lib/i18n'
import type { EnergyPeriod } from './energyShared'

/**
 * The mirrored usage-and-solar series of the Energy charts (APP-494), with
 * the sentence that says what each one shows.
 */

type Hour = EnergyPeriod['hours'][number]

/** What an hour used, by the same rule as a day (battery included). */
export function hourUsageKwh(hour: Hour, _hasSolar?: boolean): number {
  return Math.max(0, hour.consumptionKwh)
}

export function hourSeries(
  period: EnergyPeriod,
  now: number,
  messages: Messages,
  locale: string,
) {
  const words = messages.energy.usage
  const hasSolar = period.channels.solar
  const hours = period.hours
  const measured = hours.map((hour) => ({
    key: String(hour.hourStart),
    up: usageMeasured(hour) ? hourUsageKwh(hour, hasSolar) : null,
    down: hour.hasData && hasSolar ? hour.solarKwh : null,
    future: !hour.hasData && hour.hourStart > now,
  }))
  const slots = mirrorHeights(measured)
  const values = energyMirrorValues(
    { slot: 'hour', hours: hours.map((hour) => hour.hourStart), now },
    measured,
    messages.energy,
    locale,
  )
  const withData = hours.filter((hour) => hour.hasData)
  const known = hours.filter(usageMeasured)
  const used = peakOf(known, (hour) => hourUsageKwh(hour, hasSolar))
  const peak = highestUsageSlot(known, (hour) => hourUsageKwh(hour, hasSolar))
  const solarPeak = hasSolar
    ? highestUsageSlot(withData, (hour) => hour.solarKwh)
    : null
  const day = period.days[0]?.day
  const date = day ? formatEnergyDate(day, locale, 'dayMonth') : ''
  const label =
    used && day
      ? (peak
          ? fmt(words.hourLabel, {
              date,
              hour: formatEnergyHour(peak.item.hourStart, locale),
              kwh: formatEnergyNumber(peak.value, locale),
            })
          : fmt(words.hourLabelFlat, { date })) +
        (solarPeak
          ? fmt(words.hourLabelSolar, {
              hour: formatEnergyHour(solarPeak.item.hourStart, locale),
              kwh: formatEnergyNumber(solarPeak.value, locale),
            })
          : '')
      : words.chartEmpty
  return { slots, values, label }
}

export function daySeries(
  period: EnergyPeriod,
  today: string,
  messages: Messages,
  locale: string,
) {
  const words = messages.energy.usage
  const hasSolar = period.channels.solar
  const measured = period.days.map((day) => ({
    key: day.day,
    up: usageMeasured(day) ? day.consumptionKwh : null,
    down: day.hasData && hasSolar ? day.solarKwh : null,
    future: day.day > today,
  }))
  const slots = mirrorHeights(measured)
  const values = energyMirrorValues(
    { slot: 'day', days: period.days.map((day) => day.day), today },
    measured,
    messages.energy,
    locale,
  )
  const withData = period.days.filter((day) => day.hasData)
  const known = period.days.filter(usageMeasured)
  const used = peakOf(known, (day) => day.consumptionKwh)
  const peak = highestUsageSlot(known, (day) => day.consumptionKwh)
  const solarPeak = hasSolar
    ? highestUsageSlot(withData, (day) => day.solarKwh)
    : null
  const month = period.days[0]?.day.slice(0, 7)
  const monthWord = month ? formatEnergyDate(month, locale, 'month') : ''
  const label =
    used && month
      ? (peak
          ? fmt(words.dayLabel, {
              month: monthWord,
              day: formatEnergyDate(peak.item.day, locale, 'dayMonth'),
              kwh: formatEnergyNumber(peak.value, locale),
            })
          : fmt(words.dayLabelFlat, { month: monthWord })) +
        (solarPeak
          ? fmt(words.dayLabelSolar, {
              day: formatEnergyDate(solarPeak.item.day, locale, 'dayMonth'),
              kwh: formatEnergyNumber(solarPeak.value, locale),
            })
          : '')
      : words.chartEmpty
  return { slots, values, label }
}

/** Axis ticks under a month of days: 1, 10, 20 and the last day. */
export function dayTicks(count: number): string[] {
  return ['1', '10', '20', String(count)]
}

export const HOUR_TICKS = ['00', '06', '12', '18', '24'] as const
