import { useLocalSearchParams } from 'expo-router'
import { SamplePreview } from '../src/preview/SamplePreview'

/** Development builds only: see `src/preview/SamplePreview.tsx`. */
export default function Preview() {
  const params = useLocalSearchParams<{ screen?: string; lang?: string; theme?: string }>()
  if (!__DEV__) return null
  return <SamplePreview {...params} />
}
