/**
 * A week over two months (APP-1313). No query reads more than one month
 * (`convex/lib/energyChannelLimit.ts`), so `energyUsage.week` answers the days
 * a week has in one month, and the phone and the web put the two together.
 */
import { addEnergyCosts, type EnergyCost, energyWeekDays } from './energyUsage'

/** The months an ISO week's days are in: one, or two in order. */
export function energyWeekMonths(week: string): string[] {
  return [...new Set(energyWeekDays(week).map((day) => day.slice(0, 7)))]
}

type CostStatus = 'ok' | 'noData' | 'noContract' | 'noPrices'

interface Totals {
  importKwh: number
  exportKwh: number
  solarKwh: number | null
  gasM3: number | null
  consumptionKwh: number
  solarUnmeasured: boolean
  estimated: boolean
  daysWithData: number
  /** Absent from a server older than APP-1513. */
  usageDays?: number
  firstDay: string | null
  lastDay: string | null
  cost: EnergyCost | null
  costWithoutNet: EnergyCost | null
  costMissingDays: number
  costStatus: CostStatus
}

interface PeriodPart {
  contract: unknown
  netMeteringChoice: boolean
  days: readonly unknown[]
  hours: readonly unknown[]
  totals: Totals
  dataSince: string | null
}

const addNullable = (a: number | null, b: number | null) =>
  a === null ? b : b === null ? a : a + b

const addCosts = (a: EnergyCost | null, b: EnergyCost | null) =>
  a && b ? addEnergyCosts(a, b) : (a ?? b)

/** As the server gives one period: `ok` once any day with usage has a cost. */
function costStatusOf(a: CostStatus, b: CostStatus): CostStatus {
  return (
    (['ok', 'noContract', 'noPrices'] as const).find(
      (status) => a === status || b === status,
    ) ?? 'noData'
  )
}

/** Two parts of one week, in order, as the one period they make up. */
export function mergeEnergyPeriods<T extends PeriodPart>(first: T, second: T): T {
  const a = first.totals
  const b = second.totals
  const totals: Totals = {
    importKwh: a.importKwh + b.importKwh,
    exportKwh: a.exportKwh + b.exportKwh,
    solarKwh: addNullable(a.solarKwh, b.solarKwh),
    gasM3: addNullable(a.gasM3, b.gasM3),
    consumptionKwh: a.consumptionKwh + b.consumptionKwh,
    solarUnmeasured: a.solarUnmeasured || b.solarUnmeasured,
    estimated: a.estimated || b.estimated,
    daysWithData: a.daysWithData + b.daysWithData,
    usageDays:
      a.usageDays === undefined || b.usageDays === undefined
        ? undefined
        : a.usageDays + b.usageDays,
    firstDay: a.firstDay ?? b.firstDay,
    lastDay: b.lastDay ?? a.lastDay,
    cost: addCosts(a.cost, b.cost),
    costWithoutNet: addCosts(a.costWithoutNet, b.costWithoutNet),
    costMissingDays: a.costMissingDays + b.costMissingDays,
    costStatus: costStatusOf(a.costStatus, b.costStatus),
  }
  return {
    ...first,
    contract: second.contract ?? first.contract,
    netMeteringChoice: first.netMeteringChoice || second.netMeteringChoice,
    days: [...first.days, ...second.days],
    hours: [...first.hours, ...second.hours],
    totals: { ...a, ...totals },
    dataSince:
      totals.daysWithData === 0 ? (first.dataSince ?? second.dataSince) : null,
  }
}

/**
 * The questions a period takes, for `energyUsage.day`, `.week` or `.month`:
 * one, or two for a week over two months.
 */
export function energyPeriodRequests(
  kind: 'day' | 'week' | 'month',
  period: string,
): [Record<string, string>, Record<string, string>?] {
  if (kind === 'day') return [{ day: period }]
  if (kind === 'month') return [{ month: period }]
  const [first, second] = energyWeekMonths(period).map((month) => ({
    week: period,
    month,
  }))
  return second ? [first ?? {}, second] : [first ?? {}]
}

/** The answers to {@link energyPeriodRequests} as one; undefined until all are in. */
export function joinEnergyPeriods<T extends PeriodPart>(
  parts: readonly (T | null | undefined)[],
): T | null | undefined {
  if (parts.some((part) => part === undefined)) return undefined
  return parts.reduce<T | null>(
    (whole, part) => (whole && part ? mergeEnergyPeriods(whole, part) : (whole ?? part ?? null)),
    null,
  )
}
