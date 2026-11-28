import { useLocalSearchParams } from 'expo-router'
import { SamplePreview } from '../src/preview/SamplePreview'

/** Development builds only: see `src/preview/SamplePreview.tsx`. */
export default function Preview() {
  const params = useLocalSearchParams<{ screen?: string; lang?: string; theme?: string }>()
  return <SamplePreview {...params} />
}
