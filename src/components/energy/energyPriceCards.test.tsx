import { amsterdamDayHours } from '@gather/core/energy'
import { energyPriceChart, energyPriceValues } from '@gather/core/energy-present'
import { en } from '@gather/core/messages'
import { describe, expect, test } from 'vitest'
import { renderInGroup } from '../app/testing'
import { PriceBars } from './energyPriceCards'

/** The axis under the price bars stands at each hour's own bar (APP-704). */
describe('PriceBars axis', () => {
  function ticksOn(date: string) {
    const prices = {
      day: date,
      provider: 'energyzero' as const,
      basis: 'market' as const,
      terms: null,
      exportFeeEurPerKwh: null,
      hours: amsterdamDayHours(date).map((start, index) => ({
        start,
        price: 0.1 + index / 100,
        market: 0.1 + index / 100,
      })),
    }
    const chart = energyPriceChart(prices, null, en.energy, 'en')
    if (!chart) throw new Error('no chart')
    const { container } = renderInGroup(
      <PriceBars
        bars={chart.bars}
        ticks={chart.ticks}
        values={energyPriceValues(prices, null, en.energy, 'en')}
        label={chart.sentence}
        height={96}
        highlight
      />,
    )
    return [...container.querySelectorAll<HTMLElement>('[data-tick]')].map(
      (tick) => [tick.dataset.tick, tick.style.left],
    )
  }

  test('on the spring day of 23 hours 06 stands at the sixth bar', () => {
    expect(ticksOn('2026-03-29')).toEqual([
      ['00', ''],
      ['06', `${(5 / 23) * 100}%`],
      ['12', `${(11 / 23) * 100}%`],
      ['18', `${(17 / 23) * 100}%`],
      ['24', ''],
    ])
  })

  test('on an ordinary day they are a quarter apart', () => {
    expect(ticksOn('2026-11-20').map(([, left]) => left)).toEqual([
      '',
      '25%',
      '50%',
      '75%',
      '',
    ])
  })
})
