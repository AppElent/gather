import { todayIn } from '@gather/core/civil-date'
import { useQuery } from 'convex/react'
import { useEffect, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import {
  inModule,
  MIN_QUERY,
  moduleArgs,
  type SearchPageFilters,
  type SearchResult,
} from '../../lib/groupSearch'
import { useCurrentGroup } from './useCurrentGroup'

/** A value that settles `delay` ms after its last change. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

export type GroupSearch = {
  /** False below two characters: nothing is asked. */
  active: boolean
  /**
   * The rows for exactly this Group, query and filters; undefined while their
   * answer is on its way. Rows for anything else are never returned, so an
   * earlier query's or another Group's results cannot be shown or opened.
   */
  results: SearchResult[] | undefined
}

/**
 * The Current Group's search for `query` (APP-1262), with the phone's scoping
 * and filters; with no Current Group, nothing.
 */
export function useGroupSearch(
  query: string,
  filters: SearchPageFilters = {},
  delay = 150,
): GroupSearch {
  const { current } = useCurrentGroup()
  const groupSlug = current?.slug
  const timeZone = current?.timeZone
  const typed = query.trim()
  const settled = useSettled(typed, delay)
  // Outside a Group there is nothing to search.
  const asking = groupSlug !== undefined && settled.length >= MIN_QUERY
  const { accepts, kind, lists } = moduleArgs(filters.module)
  const rows = useQuery(
    api.search.group,
    asking && groupSlug
      ? {
          groupSlug,
          query: settled,
          accepts,
          ...(kind ? { kind } : {}),
          ...(lists ? { lists } : {}),
          ...(filters.who ? { createdBy: filters.who } : {}),
          ...(filters.when
            ? {
                when: filters.when,
                today: todayIn(timeZone),
                ...(timeZone ? { timeZone } : {}),
              }
            : {}),
        }
      : 'skip',
  )
  // Until the field has settled on what is typed now, the rows answer an
  // earlier query: nothing is current yet.
  const settledOnTyped = asking && settled === typed
  return {
    active: groupSlug !== undefined && typed.length >= MIN_QUERY,
    results:
      settledOnTyped && rows !== undefined ? inModule(rows, filters.module) : undefined,
  }
}
