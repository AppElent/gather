import { createFileRoute } from '@tanstack/react-router'
import { PotPage } from '../../../components/shared-costs/PotPage'
import { SharedCostsError } from '../../../components/shared-costs/SharedCostsError'

export interface PotSearch {
  /** The expense open in the panel: its id, or `new`. */
  expense?: string
}

export const Route = createFileRoute('/_app/shared-costs/$potId')({
  errorComponent: SharedCostsError,
  component: PotRoute,
  validateSearch: (search: Record<string, unknown>): PotSearch =>
    typeof search.expense === 'string' && search.expense
      ? { expense: search.expense }
      : {},
})

function PotRoute() {
  const { potId } = Route.useParams()
  const { expense } = Route.useSearch()
  return <PotPage potId={potId} expenseId={expense} />
}
