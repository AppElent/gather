import { useLocalSearchParams } from 'expo-router'
import type { Id } from '../../../../../src/convex/api'

import { PotExpenseScreen } from '../../../../../src/modules/finances/PotExpenseScreen'

export default function PotExpense() {
  const { potId, expenseId } = useLocalSearchParams<{
    potId: string
    expenseId?: string
  }>()
  return (
    <PotExpenseScreen
      potId={potId as Id<'expensePots'>}
      expenseId={expenseId as Id<'potExpenses'> | undefined}
    />
  )
}
