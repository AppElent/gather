/**
 * How Energy prices read (APP-493): amounts, the chart's bars, the sentence
 * that says what a chart shows, and the price source's state. Shared by the
 * web and the phone so both say the same thing (ADR-0017); each draws the
 * bars itself.
 */

import { capitalise, formatEnergyDate, formatEnergyHour, formatEnergyMoment } from './energyPresent'
import {
  averageEnergyPrice,
  cheapestEnergyBlock,
  ENERGY_PRICE_PROVIDER_NAMES,
  ENERGY_PRICES_EXPECTED,
  type EnergyCheapestPush,
  type EnergyPriceBlock,
  type EnergyPriceHour,
  type EnergyPriceProblem,
  type EnergyPriceProvider,
  energyHourAt,
  energyPriceHeights,
  energyPriceNeedsKey,
  energyPriceParts,
  energyTomorrowDue,
  judgeEnergyPrice,
  mostExpensiveEnergyHour,
  negativeEnergyWindows,
  nextCheapestEnergyBlock,
  readEnergyPriceProblem,
} from './energyPrices'
import { amsterdamDayStart } from './energyUsage'
import { fmt } from './i18n'
import type { Messages } from './messages/en'

type EnergyWords = Messages['energy']

const HOUR_MS = 3_600_000

/** A day of prices, as `energyPrices.view` returns it. */
export interface EnergyPriceDay {
  day: string
  provider: EnergyPriceProvider
  basis: 'allIn' | 'market'
  terms: {
    supplierName: string | null
    importMarkupEurPerKwh: number
    energyTaxEurPerKwh: number
    vatPercent: number
  } | null
  exportFeeEurPerKwh: number | null
  hours: EnergyPriceHour[]
}

/** Prices of today and tomorrow, as `energyPrices.view` returns them. */
export interface EnergyPriceView {
  siteName: string
  canManage: boolean
  provider: EnergyPriceProvider
  hasKey: boolean
  status: 'ok' | 'error' | 'needsKey'
  lastError: string | null
  lastFetchedAt: number | null
  contract: { kind: 'dynamic' | 'fixed'; supplierName: string | null } | null
  today: EnergyPriceDay | null
  tomorrow: EnergyPriceDay | null
}

/** "€ 0,37". Three decimals for the parts of a price. */
export function formatEnergyPrice(
  eur: number,
  locale: string,
  decimals = 2,
): string {
  // A price that rounds to nothing has no sign: never "€ -0,00".
  const rounded = Number(eur.toFixed(decimals)) || 0
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(rounded)
}

/**
 * "21" or "21,4" cents. A price that rounds to no cents at all gets one more
 * decimal, so 0.4 cent or a small negative price never reads as "0 cents"
 * (APP-704).
 */
function cents(eur: number, locale: string, detailed: boolean): string {
  const digits = detailed ? 1 : 0
  const at = (decimals: number) =>
    Number((eur * 100).toFixed(decimals)) || 0
  const decimals = at(digits) === 0 ? digits + 1 : digits
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: decimals,
  }).format(at(decimals))
}

/** An hour on a day's axis. The end of a day is 24:00, not 00:00. */
export function energyHourLabel(at: number, day: string, locale: string): string {
  const label = formatEnergyHour(at, locale)
  if (label !== '00:00' && label !== '24:00') return label
  return at > amsterdamDayStart(day) ? '24:00' : '00:00'
}

/** A label under hour bars, and where it stands: 0 at the left, 1 at the right. */
export interface EnergyHourTick {
  label: string
  at: number
}

/**
 * The axis under a day's hour bars: 00, 06, 12 and 18 at the start of the bar
 * of that hour, 24 at the end. On a day of 23 or 25 hours those bars are not a
 * quarter of the width apart, so evenly spread labels would sit an hour off
 * (APP-704).
 */
export function energyHourTicks(
  hours: readonly { start: number }[],
): EnergyHourTick[] {
  const count = hours.length
  if (count === 0) return []
  const ticks = ['00', '06', '12', '18'].flatMap((label) => {
    const index = hours.findIndex(
      (hour) => formatEnergyHour(hour.start, 'nl').slice(0, 2) === label,
    )
    return index < 0 ? [] : [{ label, at: index / count }]
  })
  return [...ticks, { label: '24', at: 1 }]
}

const windowOf = (
  block: { start: number; end: number },
  day: string,
  locale: string,
) => ({
  from: energyHourLabel(block.start, day, locale),
  to: energyHourLabel(block.end, day, locale),
})

export interface EnergyPriceBar {
  key: string
  height: number
  /** In the cheapest three hours. */
  cheapest: boolean
  past: boolean
  /** The hour an outline points at: now, or tomorrow's most expensive. */
  marked: boolean
}

export interface EnergyPriceChart {
  scale: string[]
  bars: EnergyPriceBar[]
  ticks: EnergyHourTick[]
  average: number
  cheapest: EnergyPriceBlock
  expensive: EnergyPriceHour
  /** The hour it is, on today's chart. */
  current: EnergyPriceHour | null
  /** The figure's label and the sentence under it. */
  sentence: string
  facts: { label: string; value: string }[]
  legend: { label: string; swatch: 'ink' | 'outline' }[]
}

/** One day's chart. `now` is null for tomorrow. */
export function energyPriceChart(
  prices: EnergyPriceDay,
  now: number | null,
  words: EnergyWords,
  locale: string,
  detailed = false,
): EnergyPriceChart | null {
  const { hours, day } = prices
  const average = averageEnergyPrice(hours)
  const cheapest = cheapestEnergyBlock(hours)
  const expensive = mostExpensiveEnergyHour(hours)
  if (average === null || !cheapest || !expensive) return null
  const copy = words.prices
  const current = now === null ? null : energyHourAt(hours, now)
  const top = Math.max(1, Math.ceil(expensive.price * 20)) / 20
  const heights = detailed
    ? hours.map((hour) => Math.max(0, hour.price / top))
    : energyPriceHeights(hours)
  const scale = detailed
    ? [top, top / 2].map((value) =>
        fmt(copy.scale, {
          value: new Intl.NumberFormat(locale, {
            maximumFractionDigits: 1,
          }).format(value * 100),
        }),
      )
    : []
  const decimals = detailed ? 3 : 2
  const marked = now === null ? expensive : current
  const said = {
    ...windowOf(cheapest, day, locale),
    average: cents(cheapest.average, locale, detailed),
    hour: energyHourLabel(expensive.start, day, locale),
    max: cents(expensive.price, locale, detailed),
  }
  return {
    scale,
    bars: hours.map((hour, index) => ({
      key: String(hour.start),
      height: heights[index] ?? 0,
      cheapest: hour.start >= cheapest.start && hour.start < cheapest.end,
      past: now !== null && hour.start + HOUR_MS <= now,
      marked: hour === marked,
    })),
    ticks: energyHourTicks(hours),
    average,
    cheapest,
    expensive,
    current,
    sentence:
      now === null
        ? fmt(copy.sentenceTomorrow, said)
        : current
          ? fmt(copy.sentenceToday, {
              ...said,
              now: cents(current.price, locale, detailed),
            })
          : fmt(copy.sentenceTodayNoNow, said),
    facts: [
      {
        label: copy.factAverage,
        value: formatEnergyPrice(average, locale, decimals),
      },
      {
        label: copy.factCheapest,
        value: fmt(copy.factBlock, {
          ...windowOf(cheapest, day, locale),
          price: formatEnergyPrice(cheapest.average, locale, decimals),
        }),
      },
      {
        label: copy.factExpensive,
        value: fmt(copy.factHour, {
          hour: energyHourLabel(expensive.start, day, locale),
          price: formatEnergyPrice(expensive.price, locale, decimals),
        }),
      },
    ],
    legend: [
      { label: copy.legendCheapest, swatch: 'ink' },
      ...(now === null
        ? [{ label: copy.legendExpensive, swatch: 'outline' as const }]
        : current
          ? [
              {
                label: fmt(copy.legendNow, {
                  hour: energyHourLabel(current.start, day, locale),
                }),
                swatch: 'outline' as const,
              },
            ]
          : []),
    ],
  }
}

const bases = ['allIn', 'exVat', 'bare'] as const
export type PriceBasis = (typeof bases)[number]

/** Resolve each day independently. A temporary fallback never replaces the saved choice. */
function displayDay(day: EnergyPriceDay, saved: string | null) {
  const basis: PriceBasis | 'market' =
    day.basis === 'market'
      ? 'market'
      : saved === 'bare' && day.terms
        ? 'bare'
        : saved === 'exVat'
          ? 'exVat'
          : 'allIn'
  const { terms } = day
  if (basis === 'market' || basis === 'allIn')
    return { basis, hours: day.hours }
  const hours = day.hours.map((hour) => {
    const net = hour.price / (1 + (terms?.vatPercent ?? 21) / 100)
    return {
      ...hour,
      price: basis === 'bare' ? net - (terms?.energyTaxEurPerKwh ?? 0) : net,
    }
  })
  return { basis, hours }
}

export function priceHeading(
  today: EnergyPriceDay | null,
  now: number,
  saved: string | null,
  words: EnergyWords,
  locale: string,
) {
  const copy = words.prices
  if (!today) return copy.nowNone
  const { basis, hours } = displayDay(today, saved)
  const current = energyHourAt(hours, now)
  if (!current) return copy.nowNone
  const template =
    basis === 'market'
      ? copy.nowMarket
      : basis === 'allIn'
        ? copy.now
        : copy.nowNet[basis]
  return fmt(template, { price: formatEnergyPrice(current.price, locale, 3) })
}

/** Only Prices projects the response. Home, export warnings and notifications keep their original inputs. */
export function priceDisplay(
  view: EnergyPriceView,
  day: EnergyPriceDay,
  now: number | null,
  saved: string | null,
  words: EnergyWords,
  locale: string,
) {
  const copy = words.prices
  const { basis, hours } = displayDay(day, saved)
  const prices = { ...day, hours }
  const chart = energyPriceChart(prices, now, words, locale, true)
  if (!chart) return null
  const provider = ENERGY_PRICE_PROVIDER_NAMES[day.provider]
  const supplier = day.terms?.supplierName
  const source = supplier
    ? fmt(copy.contractSource, { provider, supplier })
    : provider
  const account = basis !== 'market' && !day.terms
  const menu =
    basis === 'market'
      ? null
      : {
          title: copy.menuTitle,
          label: copy.basis[basis],
          pill: basis === 'bare' ? copy.bareShort : copy.basis[basis],
          choices: bases.map((id) => ({
            id,
            label: copy.basis[id],
            checked: basis === id,
            disabled: account && id === 'bare',
            detail:
              account && id === 'bare'
                ? copy.noSeparateTax
                : account && id === 'allIn'
                  ? copy.accountTotal
                  : copy.menuSub[id],
          })),
        }
  const foot = fmt(copy.foot[basis], {
    source,
    percent: new Intl.NumberFormat(locale).format(day.terms?.vatPercent ?? 21),
  })
  return {
    chart,
    prices,
    menu,
    foot,
    caption: fmt(basis === 'market' ? copy.captionMarket : copy.caption, {
      date: capitalise(formatEnergyDate(day.day, locale, 'weekdayDayMonth')),
    }),
    note: account ? copy.accountNote : energyPriceBasisNote(view, day, words),
    buildUp: chart.current
      ? energyPriceBuildUp(day, chart.current, words, locale, basis)
      : null,
  }
}

export type PriceMenu = NonNullable<
  NonNullable<ReturnType<typeof priceDisplay>>['menu']
>

export interface EnergyPriceNow {
  caption: string
  price: string
  unit: string
  /** Bold on screen; the sentence after it starts with the same word. */
  judgement: string
  comparison: string
  next: string | null
  /** The card in one sentence. */
  label: string
}

/** Home's Now card, or null without a price for this hour. */
export function energyPriceNow(
  view: Pick<EnergyPriceView, 'today' | 'tomorrow'>,
  now: number,
  words: EnergyWords,
  locale: string,
): EnergyPriceNow | null {
  const { today, tomorrow } = view
  if (!today) return null
  const hour = energyHourAt(today.hours, now)
  const average = averageEnergyPrice(today.hours)
  if (!hour || average === null) return null
  const copy = words.home
  const { judgement, percent } = judgeEnergyPrice(hour.price, average)
  const judged = {
    judgement: copy[judgement],
    percent: String(Math.abs(percent ?? 0)),
  }
  const comparison = fmt(
    percent === null
      ? copy.plain
      : percent === 0
        ? copy.same
        : percent > 0
          ? copy.above
          : copy.below,
    judged,
  )
  const block = nextCheapestEnergyBlock(
    today.hours,
    tomorrow?.hours ?? null,
    now,
  )
  const next = block
    ? fmt(block.on === 'today' ? copy.nextToday : copy.nextTomorrow, {
        ...windowOf(
          block,
          block.on === 'today' ? today.day : (tomorrow?.day ?? today.day),
          locale,
        ),
        price: formatEnergyPrice(block.average, locale),
      })
    : null
  const price = formatEnergyPrice(hour.price, locale)
  const unit = today.basis === 'allIn' ? copy.perKwh : copy.nowMarket
  return {
    caption: fmt(
      copy.now,
      windowOf({ start: hour.start, end: hour.start + HOUR_MS }, today.day, locale),
    ),
    price,
    unit,
    judgement: judged.judgement,
    comparison,
    next,
    label: [`${copy.nowLabel}: ${price} ${unit}`, comparison, next]
      .filter(Boolean)
      .join('. '),
  }
}

/** The negative-price cards of a day. */
export function energyNegativeCards(
  prices: EnergyPriceDay,
  words: EnergyWords,
  locale: string,
): { key: string; title: string; body: string }[] {
  const copy = words.prices
  return negativeEnergyWindows(prices.hours, prices.exportFeeEurPerKwh).map(
    (window) => {
      const range = windowOf(window, prices.day, locale)
      return window.eurPerKwh === null
        ? {
            key: String(window.start),
            title: fmt(copy.negative, range),
            body: copy.negativeBody,
          }
        : {
            key: String(window.start),
            title: fmt(copy.negativeCost, range),
            body: fmt(copy.negativeCostBody, {
              price: formatEnergyPrice(window.eurPerKwh, locale),
            }),
          }
    },
  )
}

export interface EnergyPriceBuildUp {
  title: string
  label: string
  note: string | null
  /** Shares of the bar, 0 to 1. A negative part has no width. */
  parts: {
    key: 'market' | 'markup' | 'tax' | 'vat'
    label: string
    value: string
    excluded: boolean
    share: number
  }[]
}

/** "What makes up € 0.37" for one hour, or null without a contract's terms. */
export function energyPriceBuildUp(
  prices: EnergyPriceDay,
  hour: EnergyPriceHour,
  words: EnergyWords,
  locale: string,
  basis: PriceBasis | 'market' = 'allIn',
): EnergyPriceBuildUp | null {
  if (!prices.terms || hour.market === null) return null
  const copy = words.prices
  const { terms } = prices
  const amounts = energyPriceParts(hour.market, terms)
  const positive = (['market', 'markup', 'tax', 'vat'] as const).reduce(
    (total, key) => total + Math.max(0, amounts[key]),
    0,
  )
  const part = (key: 'market' | 'markup' | 'tax' | 'vat', label: string) => ({
    key,
    label,
    excluded:
      (key === 'vat' && basis !== 'allIn') ||
      (key === 'tax' && basis === 'bare'),
    value: formatEnergyPrice(amounts[key], locale, 5),
    share: positive > 0 ? Math.max(0, amounts[key]) / positive : 0,
  })
  const parts = [
    part(
      'market',
      fmt(copy.partMarket, {
        provider: ENERGY_PRICE_PROVIDER_NAMES[prices.provider],
      }),
    ),
    part(
      'markup',
      terms.supplierName
        ? fmt(copy.partMarkupSupplier, { supplier: terms.supplierName })
        : copy.partMarkup,
    ),
    part('tax', copy.partTax),
    part(
      'vat',
      fmt(copy.partVat, {
        percent: new Intl.NumberFormat(locale).format(terms.vatPercent),
      }),
    ),
  ]
  const value = (key: string) =>
    parts.find((each) => each.key === key)?.value ?? ''
  return {
    note: basis === 'exVat' || basis === 'bare' ? copy.notCounted[basis] : null,
    title: fmt(copy.buildUp, {
      price: formatEnergyPrice(amounts.total, locale, 3),
    }),
    label: fmt(copy.buildUpLabel, {
      market: value('market'),
      markup: value('markup'),
      tax: value('tax'),
      vat: value('vat'),
    }),
    parts,
  }
}

/** "EnergyZero + Zonneplan", or the provider alone. */
export function energyPriceSourceName(
  view: Pick<EnergyPriceView, 'provider' | 'today' | 'tomorrow'>,
  words: EnergyWords,
): string {
  const provider = ENERGY_PRICE_PROVIDER_NAMES[view.provider]
  const supplier = (view.today ?? view.tomorrow)?.terms?.supplierName
  return supplier
    ? fmt(words.prices.sourceWithSupplier, { provider, supplier })
    : provider
}

/** Home's line under the cards: whose prices, and what is in them. */
export function energyPriceFootnote(
  prices: EnergyPriceDay,
  words: EnergyWords,
): string {
  const copy = words.home
  const provider = ENERGY_PRICE_PROVIDER_NAMES[prices.provider]
  if (prices.basis === 'market') return fmt(copy.footnoteMarket, { provider })
  if (!prices.terms) return fmt(copy.footnoteAccount, { provider })
  return prices.terms.supplierName
    ? fmt(copy.footnoteAllIn, { provider, supplier: prices.terms.supplierName })
    : fmt(copy.footnoteAllInNoSupplier, { provider })
}

/** Why a day shows market prices instead of what the Group pays. */
export function energyPriceBasisNote(
  view: Pick<EnergyPriceView, 'contract'>,
  prices: EnergyPriceDay,
  words: EnergyWords,
): string | null {
  if (prices.basis === 'allIn') return null
  return view.contract?.kind === 'fixed'
    ? words.prices.noteFixed
    : words.prices.noteNoContract
}

/** What is wrong with the prices, whatever the stored status says of it. */
export function energyPriceProblem(
  view: EnergyPriceView,
  now: number,
): EnergyPriceProblem | null {
  if (view.status !== 'ok') {
    return (
      readEnergyPriceProblem(view.lastError ?? undefined) ??
      (view.status === 'needsKey' ? 'keyRejected' : 'unreachable')
    )
  }
  // A key just saved: the first answer is on its way.
  if (energyPriceNeedsKey(view.provider) && view.lastFetchedAt === null) {
    return null
  }
  return !view.today || (!view.tomorrow && energyTomorrowDue(now))
    ? 'late'
    : null
}

/** The price source's state in one line, and whether it needs attention. */
export function energyPriceStateLine(
  view: EnergyPriceView,
  now: number,
  words: EnergyWords,
  locale: string,
): { text: string; problem: boolean } {
  const copy = words.prices
  const provider = ENERGY_PRICE_PROVIDER_NAMES[view.provider]
  const problem = energyPriceProblem(view, now)
  const when =
    view.lastFetchedAt === null
      ? null
      : formatEnergyMoment(view.lastFetchedAt, now, locale)
  if (problem) {
    const said = fmt(copy.problems[problem], { provider })
    return {
      text: when
        ? fmt(copy.stateProblem, { problem: said, when })
        : fmt(copy.stateProblemNever, { problem: said }),
      problem: true,
    }
  }
  return {
    text:
      when === null
        ? fmt(copy.stateFetching, { provider })
        : fmt(view.tomorrow ? copy.stateTomorrow : copy.stateFetched, {
            provider,
            when,
          }),
    problem: false,
  }
}

/** Tomorrow's tab before its prices are in. */
export function energyTomorrowLine(now: number, words: EnergyWords): string {
  if (energyTomorrowDue(now)) return words.prices.tomorrowLate
  const { hour, minute } = ENERGY_PRICES_EXPECTED
  return fmt(words.prices.tomorrowExpected, {
    time: `${hour}:${String(minute).padStart(2, '0')}`,
  })
}

/**
 * The cheapest-hours push (APP-499): the Member's block of the day's cheapest
 * hours and, when they asked for it, the hours the market price is below zero.
 * Null when the day has no such block. Rendered by the server in the
 * Language of the phone it goes to.
 */
export function energyCheapestPushMessage(
  prices: Pick<EnergyPriceDay, 'day' | 'hours'>,
  setting: EnergyCheapestPush,
  words: EnergyWords,
  locale: string,
): { title: string; body: string } | null {
  const copy = words.cheapestPush
  const block = cheapestEnergyBlock(prices.hours, setting.blockHours)
  if (!block) return null
  const parts = [
    fmt(copy.body, { price: formatEnergyPrice(block.average, locale) }),
  ]
  const below = setting.includeNegative
    ? negativeEnergyWindows(prices.hours, null)
    : []
  if (below.length > 0) {
    const windows = below
      .map((window) => {
        const range = windowOf(window, prices.day, locale)
        return `${range.from}–${range.to}`
      })
      .join(', ')
    parts.push(fmt(copy.bodyNegative, { windows }))
  }
  parts.push(copy.tap)
  return {
    title: fmt(copy.title, windowOf(block, prices.day, locale)),
    body: parts.join(' '),
  }
}
