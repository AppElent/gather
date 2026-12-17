import { energyWeekDays } from '@gather/core/energy'
import { en } from '@gather/core/messages'
import { act, fireEvent, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { renderInGroup } from '../app/testing'
import { EnergyUsagePage } from './EnergyUsagePage'
import { calloutShift } from './energyChartSlider'
import type { EnergyPeriod } from './energyShared'
import { CHANNELS, day, daysPeriod, monthPeriod, NO_HOUR_PRICE } from './testing'

/**
 * Verbruik (APP-494, APP-1313): a day per hour, a week or a month per day, a
 * year next to the year before. Every chart is a slider whose value is the
 * selected bar; hover, a click and the keyboard show its callout.
 */

const state = vi.hoisted(() => ({
  days: {} as Record<string, unknown>,
  weeks: {} as Record<string, unknown>,
  months: {} as Record<string, unknown>,
  /** Every query still on its way. */
  loading: false,
}))

/** As the server: only the week's days in the month asked for. */
function weekPart(args: { week?: string; month?: string }) {
  const week = state.weeks[args.week ?? ''] as EnergyPeriod | undefined
  if (!week) return null
  const inMonth = week.days.filter((row) => row.day.startsWith(`${args.month}-`))
  const withData = inMonth.filter((row) => row.hasData)
  const sum = (pick: (row: (typeof inMonth)[number]) => number) =>
    withData.reduce((total, row) => total + pick(row), 0)
  return {
    ...week,
    days: inMonth,
    totals: {
      ...week.totals,
      importKwh: sum((row) => row.importKwh),
      consumptionKwh: sum((row) => row.consumptionKwh),
      daysWithData: withData.length,
      firstDay: withData[0]?.day ?? null,
      lastDay: withData.at(-1)?.day ?? null,
    },
  }
}

vi.mock('convex/react', () => ({
  useQuery: (
    name: string,
    args: { day?: string; week?: string; month?: string },
  ) =>
    state.loading
      ? undefined
      : name === 'energyUsage:day'
        ? (state.days[args.day ?? ''] ?? null)
        : name === 'energyUsage:week'
          ? weekPart(args)
          : (state.months[args.month ?? ''] ?? null),
  useQueries: (queries: Record<string, { args: { month: string } }>) =>
    Object.fromEntries(
      Object.entries(queries).map(([key, entry]) => [
        key,
        state.loading ? undefined : (state.months[entry.args.month] ?? null),
      ]),
    ),
}))

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    className,
  }: {
    children: ReactNode
    to: string
    search?: { month?: string }
    className?: string
  }) => (
    <a
      href={search?.month ? `${to}?month=${search.month}` : to}
      className={className}
    >
      {children}
    </a>
  ),
}))

vi.mock('../../../convex/_generated/api', () => ({
  api: {
    energyUsage: {
      month: 'energyUsage:month',
      week: 'energyUsage:week',
      day: 'energyUsage:day',
    },
  },
}))

const TODAY = '2026-11-20'
const DAY_START = Date.parse('2026-11-19T23:00:00Z')

/** 20 November by the hour up to 19:00: 0.3 kWh an hour, 2 at 18:00. */
function hourlyDay({
  priced = false,
  gas = false,
}: { priced?: boolean; gas?: boolean } = {}): EnergyPeriod {
  const base = monthPeriod('2026-11', TODAY, {
    hasHourly: true,
    channels: {
      ...CHANNELS,
      solar: true,
      battery: true,
      batterySoc: true,
      gas,
    },
  })
  return {
    ...base,
    days: [
      day(TODAY, {
        importKwh: 8,
        exportKwh: 1,
        solarKwh: 3,
        consumptionKwh: 10,
        gasM3: gas ? 2.4 : null,
      }),
    ],
    hours: Array.from({ length: 24 }, (_, index) => ({
      hourStart: DAY_START + index * 3_600_000,
      hasData: index < 20,
      usageMeasured: index < 20,
      usageCounted: index < 20,
      importKwh: index === 18 ? 2 : 0.3,
      consumptionKwh: index === 18 ? 2 : 0.3,
      batteryChargeKwh: null,
      batteryDischargeKwh: null,
      exportKwh: 0,
      solarKwh: index === 12 ? 1.2 : 0.1,
      socPercent: index < 20 ? 20 + index * 3 : null,
      ...NO_HOUR_PRICE,
      gasM3: gas && index < 20 ? (index === 7 ? 0.8 : 0.1) : null,
      importCents: priced && index < 20 ? 10 : null,
      exportCents: priced && index < 20 ? 0 : null,
      importEurPerKwh: priced && index < 20 ? 0.25 : null,
    })),
    totals: {
      ...base.totals,
      importKwh: 8,
      exportKwh: 1,
      solarKwh: 3,
      gasM3: gas ? 2.4 : null,
      consumptionKwh: 10,
      daysWithData: 1,
      firstDay: TODAY,
      lastDay: TODAY,
    },
  }
}

function manualDay(): EnergyPeriod {
  const base = monthPeriod('2026-11', TODAY, {}, { estimated: true })
  return {
    ...base,
    days: [day(TODAY, { estimated: true })],
    totals: { ...base.totals, consumptionKwh: 10, daysWithData: 1 },
  }
}

const slider = (name: RegExp | string) => screen.getByRole('slider', { name })

beforeEach(() => {
  state.loading = false
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T18:55:00Z'))
  state.days = { [TODAY]: hourlyDay() }
  state.weeks = {
    '2026-W47': daysPeriod(energyWeekDays('2026-W47'), TODAY),
    '2026-W46': daysPeriod(energyWeekDays('2026-W46'), TODAY, {}, {
      consumptionKwh: 12,
    }),
  }
  state.months = {}
  for (const month of ['2025-01', '2025-02', '2025-03', '2025-11']) {
    state.months[month] = monthPeriod(month, TODAY, {}, { consumptionKwh: 12 })
  }
  for (const month of ['2026-01', '2026-02', '2026-03', '2026-10']) {
    state.months[month] = monthPeriod(month, TODAY)
  }
  state.months['2026-11'] = monthPeriod('2026-11', TODAY)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('EnergyUsagePage', () => {
  test('a day per hour, with the charge level and the facts', () => {
    renderInGroup(<EnergyUsagePage />)
    expect(screen.getAllByRole('link', { name: 'Energy' })[0]).toHaveAttribute(
      'href',
      '/energy',
    )
    const tabs = screen.getByRole('tablist', { name: 'Period' })
    expect(within(tabs).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(
      ['Day', 'Week', 'Month', 'Year'],
    )
    expect(within(tabs).getByRole('tab', { name: 'Day' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const chart = slider(/Peak so far: 18:00, 2\.00 kWh/)
    expect(chart).toHaveAttribute('tabindex', '0')
    expect(chart).toHaveAttribute('aria-valuemin', '0')
    expect(chart).toHaveAttribute('aria-valuemax', '23')
    expect(
      screen.getByRole('figure', {
        name: 'Battery charge level on November 20, from 20% to 77%.',
      }),
    ).toBeInTheDocument()
    // In the legend and in the facts.
    expect(screen.getAllByText('From solar and battery')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled()
  })

  test('the Costs row opens the month of the day, week or month shown (APP-1386)', () => {
    renderInGroup(<EnergyUsagePage />)
    const href = () =>
      screen.getByRole('link', { name: /Costs per month/ }).getAttribute('href')
    expect(href()).toBe('/energy/costs?month=2026-11')
    for (let step = 0; step < 20; step++) {
      fireEvent.click(screen.getByRole('button', { name: 'Previous day' }))
    }
    expect(href()).toBe('/energy/costs?month=2026-10')
    fireEvent.click(screen.getByRole('tab', { name: 'Month' }))
    expect(href()).toBe('/energy/costs?month=2026-10')
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(href()).toBe('/energy/costs?month=2026-09')
    fireEvent.click(screen.getByRole('tab', { name: 'Year' }))
    expect(href()).toBe('/energy/costs')
  })

  test.each([
    // Monday 30 March, Thursday 2 April.
    ['2026-W14', '2026-04'],
    // Thursday 29 October, Sunday 1 November.
    ['2026-W44', '2026-10'],
  ])('the Costs row of week %s opens the month of its Thursday', (week, month) => {
    renderInGroup(<EnergyUsagePage initialRange="week" initialWeek={week} />)
    expect(screen.getByRole('link', { name: /Costs per month/ })).toHaveAttribute(
      'href',
      `/energy/costs?month=${month}`,
    )
  })

  test('the keyboard steps through the hours and Esc closes the callout', () => {
    renderInGroup(<EnergyUsagePage />)
    const chart = slider(/Peak so far: 18:00, 2\.00 kWh/)
    act(() => chart.focus())
    // Focus lands on the running hour.
    expect(chart).toHaveAttribute('aria-valuenow', '19')
    expect(chart.getAttribute('aria-valuetext')).toMatch(/^19:00–20:00/)
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(chart).toHaveAttribute('aria-valuenow', '18')
    const callout = screen.getByTestId('energy-usage-hours-callout')
    expect(callout).toHaveAttribute('aria-hidden', 'true')
    expect(callout).toHaveTextContent('18:00–19:00')
    expect(callout).toHaveTextContent('2.00 kWh')
    fireEvent.keyDown(chart, { key: 'End' })
    expect(chart).toHaveAttribute('aria-valuenow', '23')
    expect(screen.getByTestId('energy-usage-hours-callout')).toHaveTextContent(
      'Not known yet',
    )
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(chart).toHaveAttribute('aria-valuenow', '0')
    fireEvent.keyDown(chart, { key: 'Escape' })
    expect(chart).not.toHaveAttribute('aria-valuenow')
    expect(
      screen.queryByTestId('energy-usage-hours-callout'),
    ).not.toBeInTheDocument()
  })

  test('hover shows a bar and steps the others back', () => {
    renderInGroup(<EnergyUsagePage />)
    const chart = slider(/Peak so far: 18:00, 2\.00 kWh/)
    const bars = chart.querySelectorAll<HTMLElement>('[data-bar]')
    expect(bars).toHaveLength(24)
    fireEvent.pointerEnter(
      chart.querySelector('[data-column="12"]') as HTMLElement,
    )
    expect(screen.getByTestId('energy-usage-hours-callout')).toHaveTextContent(
      '12:00–13:00',
    )
    expect(bars[3]).toHaveStyle({ opacity: '0.32' })
    expect(bars[12]).not.toHaveStyle({ opacity: '0.32' })
    const columns = chart.querySelectorAll<HTMLElement>('[data-column]')
    fireEvent.pointerLeave(chart)
    expect(screen.queryByTestId('energy-usage-hours-callout')).not.toBeInTheDocument()
    fireEvent.pointerEnter(columns[12] as HTMLElement)
    fireEvent.click(columns[12] as HTMLElement)
    fireEvent.pointerLeave(chart)
    expect(chart).toHaveAttribute('aria-valuenow', '12')
    // A second click on the same bar lets go.
    fireEvent.click(columns[12] as HTMLElement)
    expect(chart).not.toHaveAttribute('aria-valuenow')

    // Also while the pointer is still on it.
    fireEvent.pointerEnter(columns[12] as HTMLElement)
    fireEvent.click(columns[12] as HTMLElement)
    fireEvent.click(columns[12] as HTMLElement)
    expect(
      screen.queryByTestId('energy-usage-hours-callout'),
    ).not.toBeInTheDocument()

    // Esc closes a callout that only hovering opened.
    fireEvent.pointerEnter(columns[5] as HTMLElement)
    expect(
      screen.getByTestId('energy-usage-hours-callout'),
    ).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(
      screen.queryByTestId('energy-usage-hours-callout'),
    ).not.toBeInTheDocument()

    // A click beside the chart lets go too.
    fireEvent.click(columns[12] as HTMLElement)
    expect(chart).toHaveAttribute('aria-valuenow', '12')
    fireEvent.click(document.body)
    expect(chart).not.toHaveAttribute('aria-valuenow')
  })

  test('€ shows what each hour cost, and is off without prices', () => {
    renderInGroup(<EnergyUsagePage />)
    expect(screen.getByRole('tab', { name: /Euro/ })).toBeDisabled()
  })

  test('€ switches the chart and the total to costs', () => {
    state.days[TODAY] = hourlyDay({ priced: true })
    renderInGroup(<EnergyUsagePage />)
    fireEvent.click(screen.getByRole('tab', { name: 'Euro' }))
    expect(
      screen.getByRole('region', { name: 'Cost per hour' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('€2.00 from the grid, €0.00 back for export.'),
    ).toBeInTheDocument()
    // Every hour costs the same, so the chart's name is the total.
    expect(slider(/^Cost per hour: €2\.00 from the grid\./)).toBeInTheDocument()
  })

  test('€ says when sending power back cost money, and which hours lack a price', () => {
    const period = hourlyDay({ priced: true })
    const hours = period.hours
    Object.assign(hours[12] as object, { exportKwh: 1, exportCents: 50 })
    Object.assign(hours[13] as object, { importCents: null, exportCents: null })
    state.days[TODAY] = period
    renderInGroup(<EnergyUsagePage />)
    fireEvent.click(screen.getByRole('tab', { name: 'Euro' }))
    expect(
      screen.getByText('€1.90 from the grid, €0.50 paid for export.'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Hours without a price: 1. The total leaves them out.'),
    ).toBeInTheDocument()
    const bars = slider(/^Cost per hour/).querySelectorAll('[data-bar]')
    expect(bars[13]).toHaveAttribute('data-bar', 'missing')
    expect(screen.getByText(/Above the line is what you pay/)).toBeInTheDocument()
  })

  test('a week per day, with Vergeleken, carried over from the day', () => {
    renderInGroup(<EnergyUsagePage />)
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }))
    expect(screen.getByText('Week 47')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled()
    const days = screen.getByTestId('energy-usage-days')
    expect(days.querySelectorAll('[data-bar]')).toHaveLength(7)
    const compare = screen.getByRole('region', { name: /Compared/ })
    expect(within(compare).getByText('Week 46')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()
    fireEvent.click(screen.getByRole('tab', { name: 'Day' }))
    expect(screen.getByText('Friday, November 13')).toBeInTheDocument()
  })

  test('a week over two months draws seven days and adds both parts up', () => {
    state.weeks['2026-W44'] = daysPeriod(energyWeekDays('2026-W44'), TODAY)
    renderInGroup(<EnergyUsagePage initialRange="week" initialWeek="2026-W44" />)
    expect(
      screen.getByTestId('energy-usage-days').querySelectorAll('[data-bar]'),
    ).toHaveLength(7)
    expect(screen.getByText('70.0')).toBeInTheDocument()
  })

  test('a confirmed zero without stored rows still shows usage', () => {
    const period = hourlyDay()
    Object.assign(period.totals as object, { daysWithData: 0, usageDays: 1, consumptionKwh: 0 })
    for (const row of [...(period.days as object[]), ...(period.hours as object[])]) {
      Object.assign(row, { hasData: false, usageMeasured: true, usageCounted: true, importKwh: 0, consumptionKwh: 0 })
    }
    state.days[TODAY] = period
    renderInGroup(<EnergyUsagePage />)
    expect(screen.queryByTestId('energy-usage-empty')).not.toBeInTheDocument()
    expect(screen.getAllByText('0.0').length).toBeGreaterThan(0)
  })

  test('hours the grid meter caught up count in the total, and say so (APP-1513)', () => {
    const period = hourlyDay()
    for (const index of [2, 3]) {
      Object.assign(period.hours[index] as object, { usageMeasured: false })
    }
    state.days[TODAY] = period
    renderInGroup(<EnergyUsagePage />)
    expect(
      screen.getByText('02:00 to 04:00 has no figure per hour. The total does count those hours.'),
    ).toBeInTheDocument()
    expect(screen.getByText('10.0')).toBeInTheDocument()
    expect(slider(/^Per hour: 10\.0 kWh used/)).toBeInTheDocument()
  })

  test('a day sent partly with another day has no total of its own (APP-1513)', () => {
    const period = hourlyDay()
    Object.assign(period.days[0] as object, { usageMeasured: false })
    for (const index of [20, 21, 22, 23]) {
      Object.assign(period.hours[index] as object, { usageCounted: true })
    }
    state.days[TODAY] = period
    renderInGroup(<EnergyUsagePage />)
    expect(
      screen.getByText(
        'No total for this day: the source sent part of its use together with another day. The week and month totals do count it.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/The total does count/)).not.toBeInTheDocument()
    expect(slider(/^Per hour\. Peak/)).toBeInTheDocument()
    expect(screen.queryByText('10.0')).not.toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  test('a gap in the week before is compared over the same days, and says so', () => {
    const before = state.weeks['2026-W46'] as EnergyPeriod
    for (const row of before.days.slice(0, 2)) {
      row.hasData = false
      row.usageMeasured = false
      row.usageCounted = false
    }
    renderInGroup(<EnergyUsagePage initialRange="week" />)
    const compare = screen.getByRole('region', { name: 'Compared, up to Thursday' })
    // Wednesday and Thursday: 2 × 10 against 2 × 12.
    expect(within(compare).getByText('20.0 kWh')).toBeInTheDocument()
    expect(within(compare).getByText('24.0 kWh')).toBeInTheDocument()
    expect(
      within(compare).getByText('Counts only the days every period has data for.'),
    ).toBeInTheDocument()
  })

  test('opens on the week the link names', () => {
    renderInGroup(<EnergyUsagePage initialRange="week" initialWeek="2026-W46" />)
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()
  })

  test('a day without data says why and links to the sources', () => {
    const base = manualDay()
    state.days[TODAY] = {
      ...base,
      dataSince: '2026-12-01',
      days: [day(TODAY, { hasData: false })],
      totals: { ...base.totals, consumptionKwh: 0, daysWithData: 0, usageDays: 0 },
    }
    renderInGroup(<EnergyUsagePage />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText('No usage in this period yet.')).toBeInTheDocument()
    const empty = screen.getByTestId('energy-usage-empty')
    expect(within(empty).getByRole('link')).toHaveAttribute(
      'href',
      '/energy/sources',
    )
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    expect(screen.queryByText('0.0')).not.toBeInTheDocument()
  })

  test('a year without data says why instead of drawing an empty chart', () => {
    for (const month of Object.keys(state.months)) {
      const base = monthPeriod(month, TODAY)
      state.months[month] = {
        ...base,
        totals: {
          ...base.totals,
          consumptionKwh: 0,
          daysWithData: 0,
          usageDays: 0,
          cost: null,
          costStatus: 'noData',
        },
      }
    }
    renderInGroup(<EnergyUsagePage />)
    fireEvent.click(screen.getByRole('tab', { name: 'Year' }))
    expect(screen.getByTestId('energy-usage-empty')).toHaveTextContent(
      'No data for 2026',
    )
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByRole('figure')).not.toBeInTheDocument()
  })

  test('a site with only typed readings has no hour chart', () => {
    state.days[TODAY] = manualDay()
    renderInGroup(<EnergyUsagePage />)
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    expect(
      screen.getByText(/Meter readings give an estimate per day/),
    ).toBeInTheDocument()
    expect(screen.getByText(/Estimated from meter readings/)).toBeInTheDocument()
  })

  test('gas per hour when the site has a gas meter', () => {
    state.days[TODAY] = hourlyDay({ gas: true })
    renderInGroup(<EnergyUsagePage />)
    const card = screen.getByTestId('energy-usage-gas-card')
    const gas = within(card).getByRole('slider')
    act(() => gas.focus())
    fireEvent.keyDown(gas, { key: 'Home' })
    fireEvent.keyDown(gas, { key: 'ArrowRight' })
    expect(gas.getAttribute('aria-valuetext')).toMatch(/01:00–02:00, 0\.10 m³/)
  })

  test('a month per day names its one clear peak', () => {
    const period = monthPeriod('2026-11', TODAY)
    const fifth = period.days[4]
    if (fifth) fifth.consumptionKwh = 18
    state.months['2026-11'] = period
    renderInGroup(<EnergyUsagePage />)
    fireEvent.click(screen.getByRole('tab', { name: 'Month' }))
    expect(slider(/November 5 was the busiest day: 18\.0 kWh/)).toBeInTheDocument()
    expect(
      screen.getByText(/On average .* kWh a day\. October: 10\.0 a day\./),
    ).toBeInTheDocument()
  })

  test.each(['2026-10', '2026-11'])('no monthly average comparison with grid-only days in %s', (month) => {
    state.months[month] = monthPeriod(month, TODAY, {}, { solarUnmeasured: true })
    renderInGroup(<EnergyUsagePage initialRange="month" />)
    expect(screen.getByText(/^On average .* kWh a day\.$/)).toBeInTheDocument()
  })

  test('opens on the year the link names', () => {
    renderInGroup(<EnergyUsagePage initialRange="year" initialYear={2025} />)
    expect(screen.getByRole('button', { name: 'Next year' })).toBeEnabled()
    expect(screen.getByText('Per month, 2025 and 2024')).toBeInTheDocument()
  })

  test('a year next to the year before, over the same completed months', () => {
    renderInGroup(<EnergyUsagePage initialRange="year" />)
    expect(screen.getByRole('tab', { name: 'Year' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    // January–March: 310 + 280 + 310 kWh this year against 12 kWh a day.
    expect(
      screen.getByRole('figure', {
        name: 'Usage per month, 2026 next to 2025. January to March: 900 kWh, last year 1,080 kWh.',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('Difference')).toBeInTheDocument()
    const year = screen.getByTestId('energy-usage-year')
    fireEvent.click(year.querySelector('[data-column="0"]') as HTMLElement)
    const callout = screen.getByTestId('energy-usage-year-callout')
    expect(callout).toHaveTextContent('310 kWh')
    expect(callout).toHaveTextContent('January')
    expect(callout).toHaveTextContent('2025')

    fireEvent.click(screen.getByRole('tab', { name: 'Euro' }))
    expect(
      screen.getByRole('figure', { name: /^Costs per month, 2026 next to 2025/ }),
    ).toBeInTheDocument()
  })

  test('a week solar did not measure says its usage is grid import alone (APP-1439)', () => {
    state.weeks['2026-W47'] = daysPeriod(energyWeekDays('2026-W47'), TODAY, {}, {
      solarUnmeasured: true,
    })
    renderInGroup(<EnergyUsagePage initialRange="week" />)
    expect(screen.getByText(en.energy.usage.solarUnmeasuredNote)).toBeInTheDocument()
    // Nothing to compare it with: grid import alone would read as a saving.
    expect(
      screen.queryByRole('region', { name: /^Compared/ }),
    ).not.toBeInTheDocument()
  })

  test('a year draws a month of grid import alone, says so and compares without it (APP-1439)', () => {
    state.months['2026-01'] = monthPeriod('2026-01', TODAY, {}, {
      solarUnmeasured: true,
    })
    renderInGroup(<EnergyUsagePage initialRange="year" />)
    // February–March only: 280 + 310 kWh against 12 kWh a day.
    expect(
      screen.getByRole('figure', {
        name: 'Usage per month, 2026 next to 2025. February to March: 590 kWh, last year 708 kWh.',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(en.energy.usage.solarUnmeasuredNote)).toBeInTheDocument()
    // Costs are still compared over every month.
    fireEvent.click(screen.getByRole('tab', { name: 'Euro' }))
    expect(
      screen.queryByText(en.energy.usage.solarUnmeasuredNote),
    ).not.toBeInTheDocument()
  })

  test('the first load has the shape of the period', () => {
    state.loading = true
    renderInGroup(<EnergyUsagePage initialRange="week" />)
    const loading = screen.getByTestId('energy-usage-loading')
    expect(loading.querySelectorAll('[data-skeleton-bar]')).toHaveLength(7)
    expect(within(loading).getByRole('status')).toHaveTextContent('Loading…')
  })

  test('a switch keeps the period before it until the new one is in', () => {
    const { rerender } = renderInGroup(<EnergyUsagePage />)
    state.loading = true
    for (const name of ['Week', 'Year']) {
      fireEvent.click(screen.getByRole('tab', { name }))
      expect(screen.getByTestId('energy-usage-hours')).toBeInTheDocument()
      expect(screen.queryByTestId('energy-usage-loading')).not.toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }))
    state.loading = false
    rerender(<EnergyUsagePage />)
    expect(screen.queryByTestId('energy-usage-hours')).not.toBeInTheDocument()
    expect(screen.getByTestId('energy-usage-days')).toBeInTheDocument()
  })

  test('a running week is compared up to a weekday, a month up to a date', () => {
    renderInGroup(<EnergyUsagePage initialRange="week" />)
    expect(
      screen.getByRole('region', { name: 'Compared, up to Thursday' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Month' }))
    expect(
      screen.getByRole('region', { name: 'Compared, 1 to 19' }),
    ).toBeInTheDocument()
  })
})

describe('calloutShift', () => {
  test('keeps the callout inside the chart at both ends', () => {
    // 330 px chart, 300 px callout over the second of seven bars.
    expect(330 * (1.5 / 7) - 150 + calloutShift(330, 300, 1.5 / 7)).toBe(0)
    expect(330 * (6.5 / 7) + 150 + calloutShift(330, 300, 6.5 / 7)).toBeCloseTo(330)
  })

  test('leaves a callout that fits centred on its bar', () => {
    expect(calloutShift(600, 120, 0.5)).toBe(0)
  })

  test('starts at the left edge when the callout fills the chart', () => {
    expect(240 * 0.5 - 120 + calloutShift(240, 240, 0.5)).toBe(0)
  })
})
