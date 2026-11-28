import { useLocalSearchParams } from 'expo-router'
import type { Id } from '../../../../../src/convex/api'

import { PotHistoryScreen } from '../../../../../src/modules/finances/PotHistoryScreen'

export default function PotHistory() {
  const { potId } = useLocalSearchParams<{ potId: string }>()
  return <PotHistoryScreen potId={potId as Id<'expensePots'>} />
}
