/**
 * Which release, if any, Home shows once after an update (APP-1956).
 *
 * It looks once per launch, and only while `ready`: Home is on screen and the
 * name prompt is not asking. The release is marked seen before it shows, so a
 * sheet swiped away does not come back; a phone that cannot store that shows
 * nothing rather than the same sheet on every launch. Offline, or a feed
 * without this version, shows nothing and tries again on the next launch.
 */
import {
  releaseToAnnounce,
  seenReleaseKey,
  type WhatsNewRelease,
} from '@gather/core/whats-new'
import { useEffect, useState } from 'react'

import {
  PREFERENCE_KEYS,
  readPreference,
  writePreference,
} from '../../prefs/localPreference'
import { loadWhatsNew, phoneReader } from './use-whats-new'

let checked = false

/** Test seam: a new launch. */
export function resetReleaseNoticeForTests() {
  checked = false
}

export function useReleaseNotice(ready: boolean) {
  const [release, setRelease] = useState<WhatsNewRelease | null>(null)

  useEffect(() => {
    if (!ready || checked) return
    let live = true
    void loadWhatsNew().then((feed) => {
      if (!live || checked || !feed) return
      checked = true
      const next = releaseToAnnounce(
        feed,
        phoneReader(),
        readPreference(PREFERENCE_KEYS.whatsNewSeen),
      )
      if (!next) return
      const key = seenReleaseKey(next)
      writePreference(PREFERENCE_KEYS.whatsNewSeen, key)
      if (readPreference(PREFERENCE_KEYS.whatsNewSeen) === key) setRelease(next)
    })
    return () => {
      live = false
    }
  }, [ready])

  return { release, dismiss: () => setRelease(null) }
}
