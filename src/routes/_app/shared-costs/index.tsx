import { createFileRoute } from '@tanstack/react-router'
import { PotsPage } from '../../../components/shared-costs/PotsPage'
import { SharedCostsError } from '../../../components/shared-costs/SharedCostsError'

export const Route = createFileRoute('/_app/shared-costs/')({
  errorComponent: SharedCostsError,
  component: PotsPage,
})
