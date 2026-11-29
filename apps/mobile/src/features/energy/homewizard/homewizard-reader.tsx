/**
 * Reads the Group's paired HomeWizard meters while the app is open at home
 * (APP-498): when it comes to the front, and every few minutes while it
 * stays there. Any Member's phone reads; the server keeps the hours. Away
 * from home the meters do not answer, and nothing happens.
 *
 * Renders nothing. Mounted once, next to the other app-wide gates.
 */
import { useMutation } from 'convex/react'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'

import {
  type HomeWizardLocal,
  homeWizardLocal,
} from '../../../../modules/homewizard-local'
import { api } from '../../../convex/api'
import { useQuery } from '../../../convex/queries'
import { useGroup } from '../../../group/GroupProvider'
import { type PairedDevice, readPairedMeters } from './homewizard-client'

/** While the app stays open at home. */
export const HOMEWIZARD_READ_EVERY_MS = 5 * 60_000
/** Coming back to the front within this reads nothing new. */
const MIN_GAP_MS = 60_000

export function HomeWizardReader({
  native = homeWizardLocal,
}: {
  native?: HomeWizardLocal | null
}) {
  const { group } = useGroup()
  // Without the native module (Android, an older build) nothing can read,
  // so the tokens are not asked for.
  const devices = useQuery(
    api.energyHomeWizard.localDevices,
    native ? { groupSlug: group.slug } : 'skip',
  )
  const ingest = useMutation(api.energyHomeWizard.ingestLocal)
  const latest = useRef<PairedDevice[]>([])
  latest.current = devices ?? []
  const paired = (devices?.length ?? 0) > 0
  const slug = group.slug

  useEffect(() => {
    if (!native || !paired) return
    let busy = false
    let last = 0
    const read = async () => {
      if (busy || AppState.currentState !== 'active') return
      if (Date.now() - last < MIN_GAP_MS) return
      busy = true
      last = Date.now()
      try {
        const reads = await readPairedMeters(native, latest.current)
        if (reads.length > 0) await ingest({ groupSlug: slug, devices: reads })
      } catch {
        // Away from home, or the server refused: the next read tries again.
      } finally {
        busy = false
      }
    }
    void read()
    const timer = setInterval(() => void read(), HOMEWIZARD_READ_EVERY_MS)
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read()
    })
    return () => {
      clearInterval(timer)
      app.remove()
    }
  }, [native, paired, slug, ingest])

  return null
}
