import { describe, expect, test } from 'vitest'
import {
  energyPeriodRequests,
  energyWeekMonths,
  joinEnergyPeriods,
} from './energyUsageWeek'

const COST = {
  importCents: 100,
  exportCents: -10,
  gasCents: 0,
  fixedCents: 20,
  creditCents: 0,
  totalCents: 110,
}

function part(changes: Record<string, unknown> = {}) {
  return {
    contract: null as string | null,
    netMeteringChoice: false,
    days: [1],
    hours: [],
    dataSince: null as string | null,
    totals: {
      importKwh: 5,
      exportKwh: 1,
      solarKwh: null as number | null,
      gasM3: null as number | null,
      consumptionKwh: 6,
      solarUnmeasured: false,
      estimated: false,
      daysWithData: 1,
      firstDay: '2026-11-30' as string | null,
      lastDay: '2026-11-30' as string | null,
      cost: COST as typeof COST | null,
      costWithoutNet: COST as typeof COST | null,
      costMissingDays: 0,
      costStatus: 'ok' as 'ok' | 'noData' | 'noContract' | 'noPrices',
      ...changes,
    },
  }
}

describe('a week over two months', () => {
  test('is asked for once per month, any other period once', () => {
    expect(energyWeekMonths('2026-W49')).toEqual(['2026-11', '2026-12'])
    expect(energyPeriodRequests('week', '2026-W49')).toEqual([
      { week: '2026-W49', month: '2026-11' },
      { week: '2026-W49', month: '2026-12' },
    ])
    expect(energyPeriodRequests('week', '2026-W50')).toEqual([
      { week: '2026-W50', month: '2026-12' },
    ])
    expect(energyPeriodRequests('day', '2026-12-09')).toEqual([{ day: '2026-12-09' }])
    expect(energyPeriodRequests('month', '2026-12')).toEqual([{ month: '2026-12' }])
  })

  test('adds up its two parts', () => {
    const second = {
      ...part({
        gasM3: 2,
        estimated: true,
        solarUnmeasured: true,
        firstDay: '2026-12-01',
        lastDay: '2026-12-02',
        daysWithData: 2,
        costStatus: 'noPrices',
        costMissingDays: 2,
        cost: null,
      }),
      contract: 'december',
      days: [2, 3],
    }
    const week = joinEnergyPeriods([part(), second])
    expect(week).toMatchObject({ contract: 'december', days: [1, 2, 3] })
    expect(week?.totals).toMatchObject({
      importKwh: 10,
      consumptionKwh: 12,
      solarKwh: null,
      gasM3: 2,
      estimated: true,
      solarUnmeasured: true,
      daysWithData: 3,
      firstDay: '2026-11-30',
      lastDay: '2026-12-02',
      cost: COST,
      costMissingDays: 2,
      costStatus: 'ok',
    })
    expect(week?.totals.costWithoutNet?.totalCents).toBe(220)
  })

  test('says where the data starts only when neither part has any', () => {
    const empty = {
      ...part({ daysWithData: 0, firstDay: null, lastDay: null, costStatus: 'noData' }),
      dataSince: '2027-01-01',
    }
    expect(joinEnergyPeriods([empty, empty])?.dataSince).toBe('2027-01-01')
    expect(joinEnergyPeriods([empty, empty])?.totals.costStatus).toBe('noData')
    expect(joinEnergyPeriods([empty, part()])?.dataSince).toBeNull()
  })

  test('waits for both parts', () => {
    expect(joinEnergyPeriods([part(), undefined])).toBeUndefined()
    expect(joinEnergyPeriods([null, null])).toBeNull()
  })
})
