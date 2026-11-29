import { useLocalSearchParams } from 'expo-router'
import type { Id } from '../../../../../src/convex/api'

import { PotSettleScreen } from '../../../../../src/modules/finances/PotSettleScreen'

export default function PotSettle() {
  const { potId } = useLocalSearchParams<{ potId: string }>()
  return <PotSettleScreen potId={potId as Id<'expensePots'>} />
}
