import { createFileRoute } from '@tanstack/react-router'
import { SharedCostsError } from '../../../components/shared-costs/SharedCostsError'
import { SharedCostsPage } from '../../../components/shared-costs/SharedCostsPage'

export const Route = createFileRoute('/_app/shared-costs/split')({
  errorComponent: SharedCostsError,
  component: SharedCostsPage,
})
