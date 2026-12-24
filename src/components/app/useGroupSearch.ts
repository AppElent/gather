import { todayIn } from '@gather/core/civil-date'
import { useQuery } from 'convex/react'
import { useEffect, useMemo, useState } from 'react'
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
  /**
   * While a changed search is on its way, the rows of the one before it, for
   * this same Group (APP-2119), so a page can keep them on screen, faded,
   * instead of flashing empty. Undefined for a first search, once the new
   * answer is in, and whenever `results` is set.
   */
  previous: SearchResult[] | undefined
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
          ...(filters.status ? { status: filters.status } : {}),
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
  const active = groupSlug !== undefined && typed.length >= MIN_QUERY
  const results = useMemo(
    () =>
      settledOnTyped && rows !== undefined
        ? inModule(rows, filters.module)
        : undefined,
    [settledOnTyped, rows, filters.module],
  )
  // The last answer, and whose it was: never shown for another Group, and
  // forgotten once the field is too short to search.
  const [last, setLast] = useState<{
    group: string | undefined
    rows: SearchResult[]
  } | null>(null)
  if (results !== undefined && last?.rows !== results)
    setLast({ group: groupSlug, rows: results })
  if (!active && last !== null) setLast(null)
  return {
    active,
    results,
    previous:
      active && results === undefined && last?.group === groupSlug
        ? last?.rows
        : undefined,
  }
}
