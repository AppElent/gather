import { useLocalSearchParams } from 'expo-router'
import type { Id } from '../../../../../src/convex/api'

import { PotScreen } from '../../../../../src/modules/finances/PotScreen'

export default function Pot() {
  const { potId } = useLocalSearchParams<{ potId: string }>()
  return <PotScreen potId={potId as Id<'expensePots'>} />
}
