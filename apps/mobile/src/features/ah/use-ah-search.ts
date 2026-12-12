/**
 * AH's products for what the picker's field says, asked once typing pauses.
 * An anonymous AH token, in memory only, so it works on a phone that is not
 * linked. An answer to an older question is dropped.
 */
import {
  type AhListItem,
  type AhSearchResult,
  type AhSearchToken,
  searchAhProducts,
} from '@gather/core/grocery-ah'
import { useEffect, useState } from 'react'

import { useDebouncedQuery } from '../../ui/use-debounced-query'
import { ahInstallationId } from './ah-session-store'
import { ahHosts, fetchAh } from './ah-transport'

const token: AhSearchToken = { current: null }

export type AhSearch =
  /** Nothing typed: nothing asked. */
  { kind: 'idle' } | { kind: 'loading' } | AhSearchResult

export function useAhSearch(
  query: string,
  item: Pick<AhListItem, 'quantity' | 'unit'>,
  online: boolean,
) {
  const typed = query.trim()
  const asked = useDebouncedQuery(typed)
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<{
    asked: string
    attempt: number
    result: AhSearchResult
  } | null>(null)
  const { quantity, unit } = item

  useEffect(() => {
    if (!asked || !online) return
    let live = true
    const ask = async () =>
      searchAhProducts({
        query: asked,
        item: { quantity, unit },
        token,
        installationId: await ahInstallationId(),
        transport: fetchAh,
        hosts: ahHosts(),
      })
    ask()
      .catch((): AhSearchResult => ({ kind: 'failed' }))
      .then((result) => {
        if (live) setAnswer({ asked, attempt, result })
      })
    return () => {
      live = false
    }
  }, [asked, attempt, online, quantity, unit])

  const retry = () => setAttempt((count) => count + 1)
  let search: AhSearch = { kind: 'loading' }
  if (!typed) search = { kind: 'idle' }
  else if (!online) search = { kind: 'offline' }
  // An answer to other words, or from before Retry, is not an answer.
  else if (answer?.asked === typed && answer.attempt === attempt)
    search = answer.result
  return { search, retry }
}
