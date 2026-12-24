import { useEffect } from 'react'
import { useCurrentGroup } from '../app/useCurrentGroup'

/**
 * A link that names a Group, such as the phone's "Manage members on the web"
 * (APP-2119), makes it the Current Group on arrival, so the page shows the
 * Group the person was looking at, not whichever one this browser last had.
 *
 * The id is only a request: it is checked against the person's memberships,
 * as every other way of choosing the Current Group is (ADR-0031), and then
 * taken out of the address, which never holds the Current Group. An id that
 * is not one of theirs is dropped and the page stays on the Current Group.
 *
 * Returns true while the switch is still on its way, so the page can wait
 * rather than show the other Group for a moment.
 */
export function useLinkedGroup(
  requested: string | undefined,
  clear: () => void,
): boolean {
  const { current, groups, setCurrentGroup } = useCurrentGroup()
  const member =
    requested !== undefined &&
    (groups?.some((group) => group._id === requested) ?? false)
  const switching = member && current?._id !== requested

  useEffect(() => {
    if (requested === undefined || groups === undefined) return
    if (switching) setCurrentGroup(requested)
    else clear()
  }, [requested, groups, switching, setCurrentGroup, clear])

  return switching
}
