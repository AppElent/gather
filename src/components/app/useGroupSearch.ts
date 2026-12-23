import { todayIn } from '@gather/core/civil-date'
import { useQuery } from 'convex/react'
import { useEffect, useRef, useState } from 'react'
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
  /** Undefined while the first answer for this search is on its way. */
  results: SearchResult[] | undefined
}

/**
 * The Current Group's search for `query` (APP-1262), with the phone's scoping
 * and filters; with no Current Group, nothing. Keeps the last answer on screen while the next one loads, so
 * typing does not flash an empty list.
 */
export function useGroupSearch(
  query: string,
  filters: SearchPageFilters = {},
  delay = 150,
): GroupSearch {
  const { current } = useCurrentGroup()
  const groupSlug = current?.slug
  const timeZone = current?.timeZone
  const settled = useSettled(query.trim(), delay)
  // Outside a Group there is nothing to search.
  const active = groupSlug !== undefined && settled.length >= MIN_QUERY
  const { accepts, kind } = moduleArgs(filters.module)
  const rows = useQuery(
    api.search.group,
    active && groupSlug
      ? {
          groupSlug,
          query: settled,
          accepts,
          ...(kind ? { kind } : {}),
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
  const last = useRef<SearchResult[] | undefined>(undefined)
  if (!active) last.current = undefined
  else if (rows !== undefined) last.current = inModule(rows, filters.module)
  return {
    active: active && query.trim().length >= MIN_QUERY,
    results: last.current,
  }
}
