import { isEnergyWeek } from '@gather/core/energy'
import { createFileRoute } from '@tanstack/react-router'
import {
  EnergyUsagePage,
  type EnergyUsageRange,
} from '../../../components/energy/EnergyUsagePage'

/**
 * `?range=year&year=2025` opens Usage on that year, as the costs page links
 * to it; `?range=week&week=2026-W49` on that week.
 */
export const Route = createFileRoute('/_app/energy/usage')({
  component: UsageRoute,
  validateSearch: (
    search: Record<string, unknown>,
  ): { range?: EnergyUsageRange; year?: number; week?: string } => {
    const range =
      search.range === 'day' ||
      search.range === 'week' ||
      search.range === 'month' ||
      search.range === 'year'
        ? search.range
        : undefined
    const year = Number(search.year)
    const week = typeof search.week === 'string' ? search.week : ''
    return {
      ...(range ? { range } : {}),
      ...(Number.isInteger(year) && year >= 2000 && year <= 2100
        ? { year }
        : {}),
      ...(isEnergyWeek(week) ? { week } : {}),
    }
  },
})

function UsageRoute() {
  const { range, year, week } = Route.useSearch()
  return (
    <EnergyUsagePage initialRange={range} initialYear={year} initialWeek={week} />
  )
}
