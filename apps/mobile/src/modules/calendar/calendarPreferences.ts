import type { OptimisticLocalStore } from 'convex/browser'
import type { FunctionArgs } from 'convex/server'
import { api } from '../../convex/api'

/**
 * `calendar.setPreferences`' optimistic update (APP-1033): a chosen view shows
 * in `calendar.preferences` at once, and Convex keeps it on top of every
 * server result until that save's own result is in. An earlier save landing
 * late can then never bring back the view it saved, however late the root's
 * effect runs, and a save the server refuses rolls back to the saved view.
 */
export function showChosenView(
  store: OptimisticLocalStore,
  { groupSlug, view }: FunctionArgs<typeof api.calendar.setPreferences>,
) {
  if (view === undefined) return
  const current = store.getQuery(api.calendar.preferences, { groupSlug })
  if (current)
    store.setQuery(api.calendar.preferences, { groupSlug }, { ...current, view })
}
