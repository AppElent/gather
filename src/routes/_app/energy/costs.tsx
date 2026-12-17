import { isEnergyMonth } from '@gather/core/energy'
import { createFileRoute } from '@tanstack/react-router'
import { EnergyCostsPage } from '../../../components/energy/EnergyCostsPage'

/** `?month=2026-11` opens that month, as the Costs row on Usage links to it. */
export const Route = createFileRoute('/_app/energy/costs')({
  component: CostsRoute,
  validateSearch: (search: Record<string, unknown>): { month?: string } =>
    typeof search.month === 'string' &&
    isEnergyMonth(search.month) &&
    search.month >= '2000-01'
      ? { month: search.month }
      : {},
})

function CostsRoute() {
  const { month } = Route.useSearch()
  return <EnergyCostsPage initialMonth={month} />
}
