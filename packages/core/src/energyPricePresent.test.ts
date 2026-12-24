import { describe, expect, test } from 'vitest'
import { amsterdamDayHours } from './energy'
import {
  type EnergyPriceDay,
  type EnergyPriceView,
  energyCheapestPushMessage,
  energyHourTicks,
  energyNegativeCards,
  energyPriceBuildUp,
  energyPriceChart,
  energyPriceFootnote,
  energyPriceNow,
  energyPriceProblem,
  energyPriceStateLine,
  energyTomorrowLine,
  formatEnergyPrice,
  priceDisplay,
  priceHeading,
} from './energyPresent'
import { en } from './messages/en'
import { nl } from './messages/nl'

const TERMS = {
  supplierName: 'Zonneplan',
  importMarkupEurPerKwh: 0.02,
  energyTaxEurPerKwh: 0.1,
  vatPercent: 21,
}

function day(date: string, price: (hour: number) => number, over: Partial<EnergyPriceDay> = {}) {
  return {
    day: date,
    provider: 'energyzero' as const,
    basis: 'allIn' as const,
    terms: TERMS,
    exportFeeEurPerKwh: -0.01,
    hours: amsterdamDayHours(date).map((start, index) => ({
      start,
      price: price(index),
      market: price(index) / 1.21 - 0.12,
    })),
    ...over,
  }
}
function view(over: Partial<EnergyPriceView> = {}): EnergyPriceView {
  return {
    siteName: 'Thuis',
    canManage: true,
    provider: 'energyzero',
    hasKey: false,
    status: 'ok',
    lastError: null,
    lastFetchedAt: Date.parse('2026-11-20T12:35:00Z'),
    contract: null,
    today: day('2026-11-20', () => 0.3),
    tomorrow: day('2026-11-21', () => 0.3),
    ...over,
  }
}
const NOW = Date.parse('2026-11-20T18:55:00Z')

describe('amounts', () => {
  test('a price that rounds to nothing has no sign', () => {
    expect(formatEnergyPrice(-0.001, 'en')).toBe('€0.00')
    expect(formatEnergyPrice(0.1234, 'en', 3)).toBe('€0.123')
    expect(formatEnergyPrice(0.37, 'nl').replace(/\s/g, ' ')).toBe('€ 0,37')
  })
})

describe('the chart in words', () => {
  test('in Dutch, with the end of the day as 24:00', () => {
    const chart = energyPriceChart(
      day('2026-11-20', (hour) => (hour >= 21 ? 0.1 : hour === 18 ? 0.5 : 0.3)),
      NOW,
      nl.energy,
      'nl',
    )
    expect(chart?.sentence).toContain('21:00 tot 24:00')
    expect(chart?.sentence).toContain('30 cent')
    expect(chart?.bars.filter((bar) => bar.cheapest)).toHaveLength(3)
    expect(chart?.bars.filter((bar) => bar.marked)).toHaveLength(1)
    expect(chart?.bars.filter((bar) => bar.past)).toHaveLength(19)
  })

  test.each([
    ['2026-03-29', 23],
    ['2026-10-25', 25],
  ])('a day the clocks change (%s) has %d bars', (date, hours) => {
    const chart = energyPriceChart(day(date, () => 0.3), null, en.energy, 'en')
    expect(chart?.bars).toHaveLength(hours)
    expect(new Set(chart?.bars.map((bar) => bar.key)).size).toBe(hours)
  })
})

describe('the Now card', () => {
  test('no share of an average that is not above zero', () => {
    const shown = energyPriceNow(
      view({ today: day('2026-11-20', () => -0.05), tomorrow: null }),
      NOW,
      en.energy,
      'en',
    )
    expect(shown?.comparison).toBe('Average for today')
  })

  test('none without a price for this hour', () => {
    expect(
      energyPriceNow(view({ today: null }), NOW, en.energy, 'en'),
    ).toBeNull()
    expect(
      energyPriceNow(
        view(),
        Date.parse('2026-11-22T10:00:00Z'),
        en.energy,
        'en',
      ),
    ).toBeNull()
  })
})

describe('the build-up', () => {
  test('adds up, with no width for a negative market price', () => {
    const prices = day('2026-11-20', () => 0.1)
    const hour = prices.hours[0]
    if (!hour) throw new Error('expected an hour')
    const buildUp = energyPriceBuildUp(prices, hour, en.energy, 'en')
    expect(buildUp?.title).toBe('What makes up €0.100')
    expect(buildUp?.parts[0]?.share).toBe(0)
    expect(
      buildUp?.parts.reduce((total, part) => total + part.share, 0),
    ).toBeCloseTo(1)
    expect(energyPriceBuildUp({ ...prices, terms: null }, hour, en.energy, 'en')).toBeNull()
  })
})

describe('negative prices', () => {
  test('under net metering nothing is said about a cost', () => {
    const prices = day('2026-11-20', () => 0.3, { exportFeeEurPerKwh: null })
    const hours = prices.hours.map((hour, at) =>
      at === 13 ? { ...hour, market: -0.1 } : hour,
    )
    expect(
      energyNegativeCards({ ...prices, hours }, en.energy, 'en'),
    ).toMatchObject([
      { title: 'The market price is negative from 13:00 to 14:00.' },
    ])
  })
})

describe('where prices come from', () => {
  test('the line under Home', () => {
    const prices = day('2026-11-20', () => 0.3)
    expect(energyPriceFootnote(prices, en.energy)).toContain('Zonneplan')
    expect(
      energyPriceFootnote({ ...prices, provider: 'tibber', terms: null }, en.energy),
    ).toContain('from Tibber')
    expect(
      energyPriceFootnote({ ...prices, basis: 'market', terms: null }, en.energy),
    ).toContain('excl. VAT')
  })

  test('tomorrow missing is a problem only once it is due', () => {
    const early = Date.parse('2026-11-20T09:00:00Z')
    expect(energyPriceProblem(view({ tomorrow: null }), early)).toBeNull()
    expect(energyPriceProblem(view({ tomorrow: null }), NOW)).toBe('late')
    expect(energyTomorrowLine(early, nl.energy)).toContain('13:30')
    expect(energyTomorrowLine(NOW, en.energy)).toBe('Tomorrow’s prices are not in yet.')
  })

  test('a key just saved is fetching, not failing', () => {
    const saved = view({ provider: 'tibber', hasKey: true, lastFetchedAt: null, today: null, tomorrow: null })
    expect(energyPriceStateLine(saved, NOW, en.energy, 'en')).toEqual({
      text: 'Tibber · fetching prices…',
      problem: false,
    })
  })

  test.each(['unreachable', 'badAnswer', 'keyRejected', 'noSubscription', 'late', 'newer-code'])(
    'problem %s has words in both languages',
    (lastError) => {
      for (const [words, locale] of [[en.energy, 'en'], [nl.energy, 'nl']] as const) {
        const { text, problem } = energyPriceStateLine(
          view({ provider: 'tibber', status: 'error', lastError }),
          NOW,
          words,
          locale,
        )
        expect(problem).toBe(true)
        expect(text).toContain('Tibber')
        expect(text).toContain('13:35')
        expect(text).not.toMatch(/[{}]/)
      }
    },
  )
})

describe('the cheapest-hours push', () => {
  // Cheapest 02:00–05:00 all-in; the market is below zero 13:00–15:00.
  const prices = {
    day: '2026-11-24',
    hours: amsterdamDayHours('2026-11-24').map((start, hour) => ({
      start,
      price: hour >= 2 && hour < 5 ? 0.08 : 0.25,
      market: hour === 13 || hour === 14 ? -0.02 : 0.1,
    })),
  }

  test('names the block, its average and the hours below zero, in Dutch', () => {
    const message = energyCheapestPushMessage(
      prices,
      { blockHours: 3, includeNegative: true },
      nl.energy,
      'nl',
    )
    expect(
      message && { ...message, body: message.body.replace(/\s/g, ' ') },
    ).toEqual({
      title: 'Morgen goedkoopst: 02:00–05:00',
      body: 'Gemiddeld € 0,08 per kWh. 13:00–15:00 onder nul. Tik voor de prijzen.',
    })
  })

  test('takes the block length, and leaves the negative hours out when asked', () => {
    expect(
      energyCheapestPushMessage(
        prices,
        { blockHours: 4, includeNegative: false },
        en.energy,
        'en',
      ),
    ).toEqual({
      title: 'Cheapest tomorrow: 01:00–05:00',
      body: 'Average €0.12 per kWh. Tap for the prices.',
    })
  })

  test('says nothing for a day without the hours', () => {
    expect(
      energyCheapestPushMessage(
        { ...prices, hours: [] },
        { blockHours: 1, includeNegative: true },
        en.energy,
        'en',
      ),
    ).toBeNull()
  })
})

describe('Prices display preferences', () => {
  const terms = {
    ...TERMS,
    importMarkupEurPerKwh: 0.01653,
    energyTaxEurPerKwh: 0.09161,
  }
  const date = '2026-12-11'
  const now = Date.parse('2026-12-11T17:00:00Z')
  const prices = day(date, () => 0, { terms })
  prices.hours = prices.hours.map((hour, i) => {
    const market = i === 18 ? 0.21433 : 0.1
    return { ...hour, market, price: (market + 0.01653 + 0.09161) * 1.21 }
  })

  test.each([
    [null, '0.390', '40 ct', '0.252', []],
    ['exVat', '0.322', '35 ct', '0.208', ['vat']],
    ['bare', '0.231', '25 ct', '0.117', ['tax', 'vat']],
  ] as const)(
    'Zonneplan at 18:00 with %s',
    (saved, amount, scale, cheap, excluded) => {
      const shown = priceDisplay(view(), prices, now, saved, en.energy, 'en')
      expect(priceHeading(prices, now, saved, en.energy, 'en')).toContain(
        '€' + amount,
      )
      expect(shown?.chart.scale[0]).toBe(scale)
      expect(shown?.chart.facts[1]?.value).toContain('€' + cheap)
      expect(shown?.chart.facts[2]?.value).toContain('€' + amount)
      expect(shown?.chart.bars[18]?.height).toBeCloseTo(
        ((shown?.chart.expensive.price ?? 0) * 100) / parseFloat(scale),
      )
      expect(
        shown?.buildUp?.parts
          .filter((part) => part.excluded)
          .map((part) => part.key),
      ).toEqual(excluded)
      expect(shown?.buildUp?.title).toBe('What makes up €0.390')
      expect(prices.hours[18]?.price).toBeCloseTo(0.3901887)
    },
  )

  test('uses the contract VAT rate, without rounding each price before averaging', () => {
    const custom = day(date, () => 0.12345, {
      terms: { ...terms, vatPercent: 9 },
    })
    const result = priceDisplay(view(), custom, null, 'exVat', en.energy, 'en')
    expect(result?.chart.average).toBeCloseTo(0.12345 / 1.09, 10)
    expect(result?.foot).toContain('9%')
    expect(result?.buildUp).toBeNull()
  })

  test('a saved unsupported or corrupt choice falls back to the account total even without a market quote', () => {
    const account = day(date, () => 0.363, { terms: null, provider: 'tibber' })
    account.hours = account.hours.map((hour) => ({ ...hour, market: null }))
    for (const saved of ['bare', 'invalid']) {
      const shown = priceDisplay(view(), account, now, saved, en.energy, 'en')
      expect(shown?.menu?.choices[0]?.checked).toBe(true)
      expect(shown?.menu?.choices[2]?.disabled).toBe(true)
      expect(shown?.chart.current?.price).toBe(0.363)
      expect(shown?.buildUp).toBeNull()
    }
    expect(priceHeading(account, now, 'exVat', en.energy, 'en')).toBe(
      'Power now €0.300 per kWh, excl. VAT',
    )
    const market = {
      ...account,
      basis: 'market' as const,
      provider: 'energyzero' as const,
    }
    const shown = priceDisplay(
      view({ contract: { kind: 'fixed', supplierName: null } }),
      market,
      now,
      'exVat',
      nl.energy,
      'nl',
    )
    expect(shown?.menu).toBeNull()
    expect(shown?.note).toContain('vaste tarieven')
    expect(shown?.chart.current?.price).toBe(0.363)
  })
})

describe('the axis under hour bars (APP-704)', () => {
  const ticksOf = (date: string) =>
    energyHourTicks(amsterdamDayHours(date).map((start) => ({ start })))

  test('a day of 24 hours is a quarter apart', () => {
    expect(ticksOf('2026-11-20')).toEqual([
      { label: '00', at: 0 },
      { label: '06', at: 6 / 24 },
      { label: '12', at: 12 / 24 },
      { label: '18', at: 18 / 24 },
      { label: '24', at: 1 },
    ])
  })

  test('the spring day of 23 hours puts 06 at its own bar', () => {
    // 02:00 does not exist, so 06:00 is the sixth bar, not the seventh.
    expect(ticksOf('2026-03-29').map((tick) => tick.at)).toEqual([
      0,
      5 / 23,
      11 / 23,
      17 / 23,
      1,
    ])
  })

  test('the autumn day of 25 hours puts 06 an hour further', () => {
    expect(ticksOf('2026-10-25').map((tick) => tick.at)).toEqual([
      0,
      7 / 25,
      13 / 25,
      19 / 25,
      1,
    ])
  })

  test('the chart carries them', () => {
    const chart = energyPriceChart(day('2026-03-29', () => 0.3), null, nl.energy, 'nl')
    expect(chart?.ticks[1]).toEqual({ label: '06', at: 5 / 23 })
  })
})

describe('a price under one cent (APP-704)', () => {
  const cheap = (price: number) =>
    day('2026-11-21', (hour) => (hour === 18 ? price : 0.3))

  test('reads with a decimal instead of "0 cent"', () => {
    const chart = energyPriceChart(
      day('2026-11-21', (hour) => (hour < 3 ? 0.004 : 0.3)),
      null,
      nl.energy,
      'nl',
    )
    expect(chart?.sentence).toContain('gemiddeld 0,4 cent')
  })

  test('keeps a small negative price negative', () => {
    const chart = energyPriceChart(
      day('2026-11-21', (hour) => (hour < 3 ? -0.003 : 0.3)),
      null,
      en.energy,
      'en',
    )
    expect(chart?.sentence).toContain('on average -0.3 cents')
  })

  test('whole cents stay whole', () => {
    const chart = energyPriceChart(cheap(0.3), null, nl.energy, 'nl')
    expect(chart?.sentence).toContain('30 cent')
  })
})
