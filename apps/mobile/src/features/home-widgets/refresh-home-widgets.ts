/**
 * One refresh of the iPhone widgets' snapshot while Gather is closed
 * (APP-1839), for the Group the widgets already draw (`widgetsGroup`). The
 * background task in `background-refresh.ts` runs it with the real Clerk,
 * Convex and App Group; the tests run it with fakes.
 *
 * It follows the foreground sync (`home-widgets-sync.tsx`): the same read,
 * Group and grocery list, and the same rule that a refusal or a sign-out puts
 * the widgets back to "Open Gather". What it cannot know, it leaves alone: a
 * failed token or call keeps the snapshot it had, which then turns stale.
 */
import { todayIn } from '@gather/core/civil-date'
import type { Locale } from '@gather/core/i18n'

import { homeSnapshot, type WidgetAnswer } from './widget-snapshot'

/** A Group as the background read lists it. */
export interface RefreshGroup {
  slug: string
  name: string
  timeZone?: string
}

export interface RefreshDeps {
  /** The Group the widgets draw, or null when they draw none. */
  widgetsGroup: () => string | null
  /**
   * A Convex token: null when nobody is signed in here. Throws when it cannot
   * be known (Clerk not loaded, no network).
   */
  token: () => Promise<string | null>
  /** `groups.myGroups` as this token's person. */
  myGroups: (token: string) => Promise<RefreshGroup[]>
  /** `widgets.snapshot` as this token's person: null is a refusal. */
  snapshot: (
    token: string,
    args: { groupSlug: string; today: string; groceryListId?: string },
  ) => Promise<WidgetAnswer | null>
  /** The list Groceries last opened on in this Group, on this phone. */
  groceryListId: (slug: string) => string | undefined
  locale: () => Locale
  scheme: string
  now: () => number
  write: (snapshot: object) => Promise<unknown>
  /** Puts every widget back to "Open Gather" (`forget-home-widgets.ts`). */
  forget: () => void
}

/**
 * `written` and `cleared` changed what the widgets show; `nothing` had no
 * Group to refresh or found the app had moved on; `failed` left the snapshot.
 */
export type RefreshOutcome = 'written' | 'cleared' | 'nothing' | 'failed'

export async function refreshHomeWidgets(
  deps: RefreshDeps,
): Promise<RefreshOutcome> {
  const slug = deps.widgetsGroup()
  if (!slug) return 'nothing'

  let token: string | null
  try {
    token = await deps.token()
  } catch {
    return 'failed'
  }
  if (token === null) {
    deps.forget()
    return 'cleared'
  }

  try {
    const groups = await deps.myGroups(token)
    const group = groups.find((candidate) => candidate.slug === slug)
    const answer = group
      ? await deps.snapshot(token, {
          groupSlug: slug,
          today: todayIn(group.timeZone),
          groceryListId: deps.groceryListId(slug),
        })
      : null
    // A Group switch or a sign-out while this was asked has the last word.
    if (deps.widgetsGroup() !== slug) return 'nothing'
    if (!group || !answer) {
      deps.forget()
      return 'cleared'
    }
    await deps.write(
      homeSnapshot({
        answer,
        group,
        groupCount: groups.length,
        locale: deps.locale(),
        scheme: deps.scheme,
        fetchedAt: deps.now(),
      }),
    )
    return 'written'
  } catch {
    return 'failed'
  }
}
