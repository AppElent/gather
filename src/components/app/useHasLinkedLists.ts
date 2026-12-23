import { useQuery } from 'convex/react'
import { api } from '../../../convex/_generated/api'

/**
 * Whether the Group has a Todoist or Notion task list, whose tasks live there
 * and Group search leaves out (APP-1262). False until the lists arrive.
 */
export function useHasLinkedLists(groupSlug: string | undefined): boolean {
  const lists = useQuery(
    api.taskLists.list,
    groupSlug ? { groupSlug } : 'skip',
  )
  return (lists ?? []).some((list) => list.provider !== 'local')
}
