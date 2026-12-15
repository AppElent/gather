// @vitest-environment jsdom
/**
 * Usage (APP-494, redesigned in APP-1313, designs/energy/usage_final.md): Day
 * per hour from an hourly source, Week and Month per day, Year against the
 * year before. A site with only typed readings has no hours, so its Day draws
 * no hour chart and no battery chart and says why. Each chart is one
 * adjustable VoiceOver element that states the answer, with its bars hidden;
 * stepping through it selects a bar and says its value.
 */
import { addDays } from '@gather/core/civil-date'
import {
  amsterdamDayHours,
  energyMonthDays,
  energyWeekDays,
} from '@gather/core/energy'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { en } from '../../i18n/messages/en'
import { mount as mountOnce, settle } from '../../testing/dom'
import {
  byTestId,
  energyState,
  resetEnergyState,
  tapChart,
  touchBeside,
  usagePeriod,
} from './energy-test-mocks'
import { EnergyUsageScreen } from './energy-usage-screen'

vi.mock('react-native', async () => (await import('./energy-test-mocks')).reactNativeMock())
vi.mock('react-native-reanimated', async () =>
  (await import('./energy-test-mocks')).reanimatedMock(),
)
vi.mock('react-native-svg', async () => (await import('./energy-test-mocks')).svgMock())
vi.mock('react-native-gesture-handler', async () =>
  (await import('./energy-test-mocks')).gestureHandlerMock(),
)
vi.mock('react-native-safe-area-context', async () =>
  (await import('./energy-test-mocks')).safeAreaMock(),
)
vi.mock('expo-router', async () => (await import('./energy-test-mocks')).routerMock())
vi.mock('convex/react', async () => (await import('./energy-test-mocks')).convexReactMock())
vi.mock('../../convex/api', async () => (await import('./energy-test-mocks')).apiMock())
vi.mock('../../convex/queries', async () => (await import('./energy-test-mocks')).queriesMock())
vi.mock('../../group/GroupProvider', async () => (await import('./energy-test-mocks')).groupMock())
vi.mock('../../i18n', async () => (await import('./energy-test-mocks')).i18nMock())
vi.mock('../../theme/icons', async () => (await import('./energy-test-mocks')).iconsMock())
vi.mock('../../theme/tokens', async () => (await import('./energy-test-mocks')).tokensMock())
vi.mock('../../feedback/haptics', async () => (await import('./energy-test-mocks')).hapticsMock())
vi.mock('../../components/LoadingSkeleton', async () =>
  (await import('./energy-test-mocks')).skeletonMock(),
)
vi.mock('../../components/DateTimeField', async () =>
  (await import('./energy-test-mocks')).dateTimeMock(),
)
vi.mock('../../ui/button', async () => (await import('./energy-test-mocks')).buttonMock())
vi.mock('../../ui/card', async () => (await import('./energy-test-mocks')).cardMock())
vi.mock('../../ui/section-label', async () =>
  (await import('./energy-test-mocks')).sectionLabelMock(),
)
vi.mock('../../ui/inset-list', async () => (await import('./energy-test-mocks')).insetListMock())
vi.mock('../../ui/text-scale', async () => (await import('./energy-test-mocks')).textScaleMock())
vi.mock('../../modules/moduleDestination', async () =>
  (await import('./energy-test-mocks')).moduleDestinationMock(),
)

const NOW = Date.parse('2026-11-23T12:00:00Z')
const TODAY = '2026-11-23'

type WeekArgs = { week: string; month: string }
/** As the server: only the week's days in the month asked for. */
const weekDaysIn = ({ week, month }: WeekArgs) =>
  energyWeekDays(week).filter((day) => day.startsWith(`${month}-`))

const button = (label: string) =>
  document.querySelector<HTMLElement>(`button[aria-label="${label}"]`)

/** An hourly day: 0.4 kWh an hour, 1.5 at 07:00, each hour 10 cents. */
function hourlyDay({
  day = TODAY,
  kwh = 0.4,
  priced = false,
  channels = {},
}: {
  day?: string
  kwh?: number
  priced?: boolean
  channels?: Record<string, boolean>
} = {}) {
  const hours = amsterdamDayHours(day)
    .filter((start) => start < NOW)
    .map((hourStart, index) => ({
      hourStart,
      hasData: true,
      importKwh: index === 7 ? 1.5 : kwh,
      consumptionKwh: index === 7 ? 1.5 : kwh,
      batteryChargeKwh: null,
      batteryDischargeKwh: null,
      exportKwh: 0,
      solarKwh: null,
      socPercent: 20 + index * 5,
      gasM3: null,
      importCents: priced ? 10 : null,
      exportCents: priced ? 0 : null,
      importEurPerKwh: priced ? 0.25 : null,
    }))
  return usagePeriod({
    days: [day],
    lastDay: day,
    kwhPerDay: hours.reduce((total, hour) => total + hour.consumptionKwh, 0),
    hasHourly: true,
    channels: { battery: true, batterySoc: true, ...channels },
    hours,
  })
}

beforeEach(() => {
  resetEnergyState()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  energyState.queries['energyUsage:month'] = (args: { month: string }) =>
    usagePeriod({
      days: energyMonthDays(args.month),
      lastDay: args.month < '2026-11' ? `${args.month}-31` : '2026-11-22',
      kwhPerDay: args.month < '2026-01' ? 12 : 10,
    })
  energyState.queries['energyUsage:week'] = (args: WeekArgs) =>
    usagePeriod({ days: weekDaysIn(args), lastDay: '2026-11-22' })
  // Days other than today, from typed readings.
  energyState.queries['energyUsage:day'] = (args: { day: string }) =>
    args.day === TODAY
      ? hourlyDay()
      : usagePeriod({ days: [args.day], lastDay: args.day, kwhPerDay: 7 })
})
// A failed test still unmounts its screen, so the next one starts clean.
const mounted = new Set<() => void>()
function mount(element: Parameters<typeof mountOnce>[0]) {
  const view = mountOnce(element)
  const unmount = () => {
    if (!mounted.delete(unmount)) return
    view.unmount()
  }
  mounted.add(unmount)
  return { ...view, unmount }
}

afterEach(() => {
  for (const unmount of [...mounted]) unmount()
  vi.useRealTimers()
})

test('Day from an hourly source draws the hours, the battery and the facts', () => {
  const view = mount(createElement(EnergyUsageScreen))
  const chart = byTestId('energy-usage-hours')
  expect(chart?.getAttribute('role')).toBe('adjustable')
  expect(chart?.getAttribute('aria-label')).toMatch(/kWh/)
  expect(chart?.querySelector('[aria-hidden="true"]')).not.toBeNull()
  // The hours after now are still to come: dashed outlines, not zero bars.
  expect(chart?.querySelectorAll('[data-border-style="dashed"]').length).toBe(
    amsterdamDayHours(TODAY).filter((start) => start > NOW).length,
  )
  // What is read out: the total, and the peak that is also on the screen.
  expect(chart?.getAttribute('aria-label')).toBe(
    'Per hour: 6.3 kWh used. Peak so far: 07:00, 1.50 kWh.',
  )
  expect(document.body.textContent).toContain('Peak so far: 07:00, 1.50 kWh.')
  expect(byTestId('energy-usage-soc')).not.toBeNull()
  expect(byTestId('energy-usage-no-hours')).toBeNull()
  expect(byTestId('energy-fact-grid')).not.toBeNull()
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('6.3')
  view.unmount()
})

test('Day for a site with only meter readings has no hour or battery chart', () => {
  energyState.queries['energyUsage:day'] = usagePeriod({
    days: [TODAY],
    lastDay: TODAY,
    kwhPerDay: 9,
  })
  const view = mount(createElement(EnergyUsageScreen))
  expect(byTestId('energy-usage-hours')).toBeNull()
  expect(byTestId('energy-usage-soc')).toBeNull()
  expect(byTestId('energy-usage-no-hours')?.textContent).toBe(en.energy.usage.noHours)
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('9.0')
  expect(byTestId('energy-usage-total')?.textContent).toContain(
    en.energy.usage.estimatedNote,
  )
  view.unmount()
})

test('Month draws a bar per day, the days to come dashed', async () => {
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.month)?.click()
  await settle()
  const chart = byTestId('energy-usage-days')
  expect(chart?.getAttribute('role')).toBe('adjustable')
  expect(chart?.querySelectorAll('[data-border-style="dashed"]').length).toBe(7)
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('220.0')
  expect(byTestId('energy-usage-period-label')?.textContent).toBe('November 2026')
  view.unmount()
})

test('Year compares the completed months with the year before', () => {
  const view = mount(createElement(EnergyUsageScreen, { initialRange: 'year' }))
  const chart = byTestId('energy-usage-year')
  expect(chart?.getAttribute('role')).toBe('adjustable')
  expect(chart?.getAttribute('aria-label')).toContain('2025')
  expect(byTestId('energy-usage-year-rows')).not.toBeNull()
  expect(byTestId('energy-usage-period-next')?.hasAttribute('disabled')).toBe(true)
  view.unmount()
})

test('the monthly average skips a previous month with unmeasured solar', async () => {
  energyState.queries['energyUsage:month'] = (args: { month: string }) =>
    usagePeriod({
      days: energyMonthDays(args.month),
      lastDay: '2026-11-22',
      solarUnmeasured: args.month === '2026-10',
    })
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.month)?.click()
  await settle()
  expect(document.body.textContent).toContain('On average 10.0 kWh a day.')
  expect(document.body.textContent).not.toContain('October: 10.0 a day.')
  view.unmount()
})

test('a month solar did not measure says its usage is grid import alone (APP-1439)', async () => {
  energyState.queries['energyUsage:month'] = (args: { month: string }) =>
    usagePeriod({
      days: energyMonthDays(args.month),
      lastDay: '2026-11-22',
      solarUnmeasured: true,
    })
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.month)?.click()
  await settle()
  expect(byTestId('energy-usage-total')?.textContent).toContain(
    en.energy.usage.solarUnmeasuredNote,
  )
  view.unmount()
})

test('Year draws a month of grid import alone, says so and leaves it out of the comparison (APP-1439)', () => {
  const base = energyState.queries['energyUsage:month'] as (args: {
    month: string
  }) => ReturnType<typeof usagePeriod>
  energyState.queries['energyUsage:month'] = (args: { month: string }) =>
    args.month === '2026-01'
      ? usagePeriod({
          days: energyMonthDays(args.month),
          lastDay: '2026-01-31',
          solarUnmeasured: true,
        })
      : base(args)
  const view = mount(createElement(EnergyUsageScreen, { initialRange: 'year' }))
  const chart = byTestId('energy-usage-year')
  expect(chart?.getAttribute('aria-label')).toContain('February to October')
  expect(byTestId('energy-usage-total')?.textContent).toContain(
    en.energy.usage.solarUnmeasuredNote,
  )
  // January still counts in the year's total: 10 kWh a day up to 22 November.
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('3,260')
  view.unmount()
})

test('the costs row opens Costs on the month in view', () => {
  const view = mount(createElement(EnergyUsageScreen))
  byTestId('energy-usage-costs')?.click()
  expect(energyState.pushes).toEqual([
    { pathname: '/all/energy/costs', params: { month: '2026-11' } },
  ])
  view.unmount()
})

test('a month in the route opens that month', () => {
  const view = mount(createElement(EnergyUsageScreen, { initialMonth: '2026-09' }))
  expect(byTestId('energy-usage-days')).not.toBeNull()
  expect(byTestId('energy-usage-period-label')?.textContent).toBe('September 2026')
  view.unmount()
})

test('a day in the route opens that day, and its month behind it', async () => {
  const view = mount(createElement(EnergyUsageScreen, { initialDay: '2026-09-14' }))
  expect(byTestId('energy-usage-period-label')?.textContent).toContain('14')
  button(en.energy.usage.month)?.click()
  await settle()
  expect(byTestId('energy-usage-period-label')?.textContent).toBe('September 2026')
  view.unmount()
})

test('a month in the route still to come opens this month', () => {
  const view = mount(
    createElement(EnergyUsageScreen, { initialRange: 'month', initialMonth: '2026-12' }),
  )
  expect(byTestId('energy-usage-period-label')?.textContent).toBe('November 2026')
  view.unmount()
})

test('Month names the busiest day only when one day stands out', async () => {
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.month)?.click()
  await settle()
  // Every day uses 10 kWh: no busiest day, the total is the answer.
  expect(byTestId('energy-usage-days')?.getAttribute('aria-label')).toBe(
    'Per day in November: 220.0 kWh used.',
  )
  expect(document.body.textContent).not.toContain('busiest')
  view.unmount()

  energyState.queries['energyUsage:month'] = (args: { month: string }) => {
    const period = usagePeriod({
      days: energyMonthDays(args.month),
      lastDay: '2026-11-22',
      kwhPerDay: 10,
    })
    const fifth = period.days[4]
    if (fifth) fifth.consumptionKwh = 18
    period.totals.consumptionKwh = 228
    return period
  }
  const peaked = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.month)?.click()
  await settle()
  expect(byTestId('energy-usage-days')?.getAttribute('aria-label')).toBe(
    'Per day in November: 228.0 kWh used, 8.0 kWh solar. Thursday, November 5 was the busiest day: 18.0 kWh.',
  )
  peaked.unmount()
})

test('Day names no peak hour when every hour uses the same', () => {
  const day = hourlyDay()
  for (const hour of day.hours as { importKwh: number; consumptionKwh: number }[]) {
    hour.importKwh = 0.4
    hour.consumptionKwh = 0.4
  }
  Object.assign(day.days[0] as object, { importKwh: 5.2, consumptionKwh: 5.2 })
  Object.assign(day.totals, { importKwh: 5.2, consumptionKwh: 5.2 })
  energyState.queries['energyUsage:day'] = day
  const view = mount(createElement(EnergyUsageScreen))
  expect(byTestId('energy-usage-hours')?.getAttribute('aria-label')).toBe(
    'Per hour: 5.2 kWh used.',
  )
  view.unmount()
})

test('stepping through the chart selects an hour, says its value and ticks once per bar', async () => {
  const view = mount(createElement(EnergyUsageScreen))
  const chart = byTestId('energy-usage-hours') as HTMLElement
  const key = (name: string) =>
    chart.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
  // The first step lands on the running hour.
  key('ArrowRight')
  await settle()
  expect(byTestId('energy-usage-hours-callout')?.textContent).toContain('13:00–14:00')
  // Nothing of it is in yet, which is not the same as no usage.
  expect(byTestId('energy-usage-hours-callout')?.textContent).toContain('Not known yet')
  key('ArrowLeft')
  await settle()
  expect(chart.getAttribute('aria-valuetext')).toBe('12:00–13:00, 0.40 kWh used')
  expect(energyState.haptics).toEqual(['selectionChanged', 'selectionChanged'])
  // The other bars dim; the selected one keeps its look.
  expect(chart.querySelectorAll('[data-opacity="0.32"]').length).toBeGreaterThan(20)
  // A tap on the chart is the chart's own; one beside it closes the label.
  tapChart('energy-usage-hours', 55)
  await settle()
  expect(byTestId('energy-usage-hours-callout')).not.toBeNull()
  touchBeside('energy-usage-total')
  await settle()
  expect(byTestId('energy-usage-hours-callout')).toBeNull()
  key('ArrowRight')
  await settle()
  expect(byTestId('energy-usage-hours-callout')).not.toBeNull()
  // Switching the period closes the label.
  button(en.energy.usage.week)?.click()
  await settle()
  expect(document.querySelector('[data-testid$="-callout"]')).toBeNull()
  view.unmount()
})

test('the year, its gas and the charge level say their bar too', async () => {
  energyState.queries['energyUsage:day'] = hourlyDay()
  energyState.queries['energyUsage:month'] = (args: { month: string }) => {
    const period = usagePeriod({
      days: energyMonthDays(args.month),
      lastDay: args.month < '2026-11' ? `${args.month}-31` : '2026-11-22',
      kwhPerDay: args.month < '2026-01' ? 12 : 10,
      channels: { gas: true },
    })
    for (const day of period.days) if (day.hasData) day.gasM3 = 2 as never
    period.totals.gasM3 = 60 as never
    return period
  }
  const view = mount(createElement(EnergyUsageScreen))
  tapChart('energy-soc-chart', 25)
  expect(byTestId('energy-soc-chart-callout')?.textContent).toContain('25%')
  expect(byTestId('energy-soc-dot')).not.toBeNull()
  button(en.energy.usage.year)?.click()
  await settle()
  expect(byTestId('energy-soc-dot')).toBeNull()
  tapChart('energy-usage-year', 30)
  expect(byTestId('energy-usage-year-callout')?.textContent).toContain('February')
  expect(byTestId('energy-usage-year-callout')?.textContent).toContain('kWh')
  tapChart('energy-usage-gas', 30)
  expect(byTestId('energy-usage-year-callout')).toBeNull()
  expect(byTestId('energy-usage-gas-callout')?.textContent).toContain('m³')
  view.unmount()
})

test('kWh / € shows what each hour cost, and is off without prices', async () => {
  energyState.queries['energyUsage:day'] = (args: { day: string }) =>
    hourlyDay({ day: args.day, priced: true })
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.euro)?.click()
  await settle()
  expect(document.body.textContent).toContain(en.energy.usage.costPerHour)
  expect(byTestId('energy-usage-total')?.textContent).toContain(en.energy.usage.euroTotal)
  // 13 priced hours of 10 cents.
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('1.30')
  view.unmount()

  energyState.queries['energyUsage:day'] = hourlyDay()
  const unpriced = mount(createElement(EnergyUsageScreen))
  const euro = button(`${en.energy.usage.euro}, ${en.energy.usage.costNotAvailable}`)
  expect(euro?.hasAttribute('disabled')).toBe(true)
  unpriced.unmount()
})

test('Vergeleken compares today with last Monday up to the running hour', async () => {
  energyState.queries['energyUsage:day'] = (args: { day: string }) =>
    hourlyDay({ day: args.day, kwh: args.day === TODAY ? 0.4 : 0.5 })
  const view = mount(createElement(EnergyUsageScreen))
  const card = byTestId('energy-usage-compare')
  expect(card?.textContent).toContain('Compared, up to 13:00')
  expect(card?.textContent).toContain('Last Monday')
  expect(card?.textContent).toContain(en.energy.usage.compareYearEarlier)
  view.unmount()
})

test('Week shows its seven days with the week number, and the date carries across', async () => {
  const view = mount(createElement(EnergyUsageScreen, { initialDay: '2026-11-03' }))
  button(en.energy.usage.week)?.click()
  await settle()
  expect(byTestId('energy-usage-period-label')?.textContent).toBe('Nov 2 – Nov 8')
  expect(byTestId('energy-usage-period-sub')?.textContent).toBe('Week 45')
  const chart = byTestId('energy-usage-days')
  expect(chart?.textContent).toContain('Mon')
  expect(byTestId('energy-usage-total')?.textContent).toContain('Week 45, Monday to Sunday')
  expect(byTestId('energy-fact-grid')).not.toBeNull()
  button(en.energy.usage.month)?.click()
  await settle()
  expect(byTestId('energy-usage-period-label')?.textContent).toBe('November 2026')
  view.unmount()
})

test("a week's costs open the month of its Thursday", () => {
  const view = mount(createElement(EnergyUsageScreen, { initialWeek: '2026-W44' }))
  byTestId('energy-usage-costs')?.click()
  expect(energyState.pushes).toEqual([
    { pathname: '/all/energy/costs', params: { month: '2026-10' } },
  ])
  view.unmount()
})

test('a period without data says why and links to the sources', async () => {
  const view = mount(createElement(EnergyUsageScreen, { initialRange: 'week' }))
  // This week (23 to 29 November) has nothing in yet.
  expect(byTestId('energy-usage-period-sub')?.textContent).toBe('Week 48, running')
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('—')
  expect(byTestId('energy-usage-empty')?.textContent).toContain('No data for Week 48')
  expect(byTestId('energy-usage-empty')?.textContent).toContain(en.energy.usage.emptyGap)
  expect(byTestId('energy-usage-days')).toBeNull()
  expect(byTestId('energy-usage-compare')).toBeNull()
  byTestId('energy-usage-empty-sources')?.click()
  expect(energyState.pushes).toEqual(['/all/energy/sources'])
  view.unmount()
})

test('a year without data says why instead of drawing an empty chart', async () => {
  energyState.queries['energyUsage:month'] = () => null
  const view = mount(createElement(EnergyUsageScreen, { initialRange: 'year' }))
  await settle()
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('—')
  expect(byTestId('energy-usage-empty')?.textContent).toContain('No data for 2026')
  expect(byTestId('energy-usage-year')).toBeNull()
  view.unmount()
})

test('gas has its own card when the site measures it', async () => {
  energyState.queries['energyUsage:week'] = (args: WeekArgs) => {
    const period = usagePeriod({
      days: weekDaysIn(args),
      lastDay: '2026-11-22',
      channels: { gas: true },
    })
    for (const day of period.days as { hasData: boolean; gasM3: number | null }[]) {
      if (day.hasData) day.gasM3 = 2
    }
    return period
  }
  const view = mount(
    createElement(EnergyUsageScreen, { initialWeek: '2026-W47' }),
  )
  expect(byTestId('energy-usage-gas-card')?.textContent).toContain(
    en.energy.usage.gasPerDay,
  )
  expect(byTestId('energy-usage-gas')?.getAttribute('role')).toBe('adjustable')
  view.unmount()
})

test('a day with a gap in the hours says what is missing', () => {
  const day = hourlyDay()
  const hours = day.hours as { hasData: boolean }[]
  for (const index of [2, 3]) {
    const hour = hours[index]
    if (hour) hour.hasData = false
  }
  energyState.queries['energyUsage:day'] = day
  const view = mount(createElement(EnergyUsageScreen))
  expect(byTestId('energy-usage-total')?.textContent).toContain(
    '02:00 to 04:00 is missing',
  )
  expect(
    byTestId('energy-usage-hours')?.querySelectorAll('[data-border-style="dotted"]').length,
  ).toBe(2)
  view.unmount()
})

test('a confirmed zero without stored rows still shows usage', () => {
  const period = hourlyDay()
  Object.assign(period.totals as object, { daysWithData: 0, usageDays: 1, consumptionKwh: 0 })
  for (const row of [...(period.days as object[]), ...(period.hours as object[])]) {
    Object.assign(row, { hasData: false, usageMeasured: true, usageCounted: true, importKwh: 0, consumptionKwh: 0 })
  }
  energyState.queries['energyUsage:day'] = period
  const view = mount(createElement(EnergyUsageScreen))
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('0.0')
  view.unmount()
})

test('hours the grid meter caught up count in the total, and say so (APP-1513)', () => {
  const day = hourlyDay()
  for (const index of [2, 3]) {
    Object.assign((day.hours as object[])[index] as object, { usageMeasured: false })
  }
  energyState.queries['energyUsage:day'] = day
  const view = mount(createElement(EnergyUsageScreen))
  expect(byTestId('energy-usage-total')?.textContent).toContain(
    '02:00 to 04:00 has no figure per hour. The total does count those hours.',
  )
  expect(byTestId('energy-usage-total-value')?.textContent).not.toBe('—')
  expect(byTestId('energy-usage-hours')?.getAttribute('aria-label')).toContain('Per hour: 6.3 kWh used.')
  view.unmount()
})

test('a day sent partly with another day has no total of its own (APP-1513)', () => {
  const day = hourlyDay()
  Object.assign((day.days as object[])[0] as object, { usageMeasured: false, usageCounted: true })
  energyState.queries['energyUsage:day'] = day
  const view = mount(createElement(EnergyUsageScreen))
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('—')
  expect(byTestId('energy-usage-total')?.textContent).toContain(
    'No total for this day: the source sent part of its use together with another day.',
  )
  expect(byTestId('energy-usage-hours')?.getAttribute('aria-label')).toMatch(/^Per hour\. /)
  view.unmount()
})

test('the stepper names yesterday', () => {
  const view = mount(
    createElement(EnergyUsageScreen, { initialDay: addDays(TODAY, -1) }),
  )
  expect(byTestId('energy-usage-period-sub')?.textContent).toBe(
    en.energy.usage.yesterday,
  )
  view.unmount()
})

test('the first load has the shape of the period', () => {
  energyState.queries = {}
  const view = mount(createElement(EnergyUsageScreen, { initialRange: 'week' }))
  expect(
    document.querySelectorAll('[data-testid="energy-usage-loading-bar"]').length,
  ).toBe(7)
  view.unmount()
})

test('a switch keeps the period before it until the new one is in', async () => {
  energyState.queries['energyUsage:week'] = undefined
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.week)?.click()
  await settle()
  expect(byTestId('energy-usage-hours')).not.toBeNull()
  expect(byTestId('energy-usage-loading')).toBeNull()
  button(en.energy.usage.month)?.click()
  await settle()
  expect(byTestId('energy-usage-hours')).toBeNull()
  expect(byTestId('energy-usage-days')).not.toBeNull()
  view.unmount()
})

test('a running week is compared up to a weekday', () => {
  vi.setSystemTime(NOW + 2 * 24 * 3_600_000)
  energyState.queries['energyUsage:week'] = (args: WeekArgs) =>
    usagePeriod({ days: weekDaysIn(args), lastDay: '2026-11-25' })
  const view = mount(createElement(EnergyUsageScreen, { initialRange: 'week' }))
  expect(byTestId('energy-usage-compare')?.textContent).toContain(
    'Compared, up to Tuesday',
  )
  view.unmount()
})

test('a week over two months draws seven days and adds both parts up', () => {
  const view = mount(createElement(EnergyUsageScreen, { initialWeek: '2026-W44' }))
  const chart = byTestId('energy-usage-days')
  expect(chart?.textContent).toContain('Mon')
  expect(chart?.textContent).toContain('Sun')
  expect(byTestId('energy-usage-total-value')?.textContent).toBe('70.0')
  view.unmount()
})

test('a gap in the week before is compared over the same days, and says so', () => {
  energyState.queries['energyUsage:week'] = (args: WeekArgs) => {
    const period = usagePeriod({ days: weekDaysIn(args), lastDay: '2026-11-22' })
    if (args.week === '2026-W46') {
      for (const day of period.days.slice(0, 2)) day.hasData = false
    }
    return period
  }
  const view = mount(createElement(EnergyUsageScreen, { initialWeek: '2026-W47' }))
  const card = byTestId('energy-usage-compare')
  expect(card?.textContent).toContain('50.0 kWh')
  expect(card?.textContent).not.toContain('70.0 kWh')
  expect(card?.textContent).toContain(en.energy.usage.compareSharedDays)
  view.unmount()
})

test('€ says when sending power back cost money, and which hours lack a price', async () => {
  const day = hourlyDay({ priced: true })
  const hours = day.hours as Record<string, number | null>[]
  Object.assign(hours[11] as object, { exportKwh: 1, exportCents: 50 })
  Object.assign(hours[12] as object, { importCents: null, exportCents: null })
  energyState.queries['energyUsage:day'] = day
  const view = mount(createElement(EnergyUsageScreen))
  button(en.energy.usage.euro)?.click()
  await settle()
  const total = byTestId('energy-usage-total')?.textContent
  expect(total).toContain('€1.20 from the grid, €0.50 paid for export.')
  expect(total).toContain('Hours without a price: 1. The total leaves them out.')
  view.unmount()
})

test('gas in Year shows as soon as a month has a figure, also when it is 0', () => {
  const withGas = (gasM3: number | null) => (args: { month: string }) => {
    const period = usagePeriod({
      days: energyMonthDays(args.month),
      lastDay: args.month < '2026-11' ? `${args.month}-31` : '2026-11-22',
      channels: { gas: true },
    })
    return { ...period, totals: { ...period.totals, gasM3 } }
  }
  energyState.queries['energyUsage:month'] = withGas(0)
  const zero = mount(createElement(EnergyUsageScreen, { initialRange: 'year' }))
  expect(document.body.textContent).toContain(en.energy.usage.gasPerMonth)
  zero.unmount()
  energyState.queries['energyUsage:month'] = withGas(null)
  const none = mount(createElement(EnergyUsageScreen, { initialRange: 'year' }))
  expect(document.body.textContent).not.toContain(en.energy.usage.gasPerMonth)
  none.unmount()
})
