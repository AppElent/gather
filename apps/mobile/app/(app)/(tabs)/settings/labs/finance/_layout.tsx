import { Stack } from 'expo-router'
import { stackBackButton } from '../../../../../../src/ui/stack-back-button'

export default function FinanceLabLayout() {
  return <Stack screenOptions={stackBackButton} />
}
