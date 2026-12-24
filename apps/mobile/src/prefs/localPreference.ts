/**
 * Where the phone remembers the three things it must know before it can draw a
 * frame: which Group it was in, how it should look, and what language to speak.
 *
 * **Local, and synchronous.** Local because none of the three is service data —
 * the retained Group is this phone's memory rather than a property of the
 * Member (ADR-0002/ADR-0015), and appearance and language are settings a person
 * must still be able to change when Gather cannot be reached at all (#159,
 * user story 21). Synchronous because the first frame after a cold start has to
 * be the right one: an awaited read means a frame in the wrong Group, or a
 * flash of light before the dark somebody chose.
 *
 * `expo-sqlite/kv-store` is the one store, chosen in #140 for exactly that
 * property. One mechanism, three keys, rather than a persistence library per
 * preference.
 *
 * Best-effort in both directions: a store that will not open is a phone that
 * forgets a preference, which is a fallback, not an error. Every reader here
 * treats `null` as "never chosen", so forgetting lands on the same defaults a
 * fresh install has.
 *
 * The `try` blocks cover reading and writing, not the import. `expo-sqlite` is
 * a native module, so a client whose native side predates it throws on load and
 * there is no handler that could catch that — **the dev client has to be
 * rebuilt for this dependency**, exactly as it did for `expo-secure-store`.
 */
import type { cookStateKey } from '@gather/core/recipe-cooking'
import Storage from 'expo-sqlite/kv-store'

/**
 * Namespaced so that the store stays legible in a debugger and a future key
 * cannot collide with a library's.
 */
export const PREFERENCE_KEYS = {
  group: 'gather:group:retained',
  appearance: 'gather:appearance',
  locale: 'gather:locale',
  recentRecords: 'gather:search:recent-records',
  priceBasis: 'gather:energy:price-basis',
  allView: 'gather:all:view',
  /** The smart lists hidden from the Tasks index on this phone (APP-301). */
  hiddenSmartLists: 'gather:tasks:hidden-smart-lists',
  pushRegistration: 'gather:push:registration',
  pushRelease: 'gather:push:release',
  pushExplained: 'gather:push:explained',
  /** The Loyalty card on screen when Gather was left (APP-443). */
  openLoyaltyCard: 'gather:loyalty-cards:open-card',
  /** The watch install `watch.pair` names for this phone (APP-658). */
  watchInstallId: 'gather:watch:install-id',
  /** The account that pressed Ontkoppelen on this phone (APP-658). */
  watchOptedOut: 'gather:watch:opted-out',
  /** When this phone last put each list on Mijn lijst at AH (APP-1185). */
  ahLastPush: 'gather:ah:last-push',
  /** The release What's new last showed after an update (APP-1956). */
  whatsNewSeen: 'gather:whats-new:seen',
  /** The Group whose snapshot the iPhone widgets draw (APP-1256). */
  widgetsGroup: 'gather:widgets:group',
} as const

/**
 * The Child a Group's Baby log opens on — one key per Group, because a Member
 * of two households has a different Child in mind in each (ADR-0022).
 *
 * A function rather than a fourth constant: the key depends on which Group is
 * being asked about, and inventing a second store for the one preference that
 * is parameterised would cost exactly what having one store buys.
 */
export function babyChildKey(groupSlug: string) {
  return `gather:baby:child:${groupSlug}` as const
}

/**
 * How one person has arranged the All screen, in one Group.
 *
 * Per Group for the same reason `babyChildKey` is: a Pin answers "what do I
 * reach for first *here*" (ADR-0005), and a Member of two households reaches
 * for different things in each. One key holding one JSON blob rather than four
 * keys, so a rearrangement is a single atomic write and a single read on the
 * frame that draws the screen.
 *
 * The view - list or grid - is deliberately *not* in here. It is a property of
 * this phone rather than of a household, so it lives in `allView` above and is
 * the same in every Group.
 */
export function allArrangementKey(groupSlug: string) {
  return `gather:all:arrangement:${groupSlug}` as const
}

/**
 * The grocery list last used on this phone, in one Group: the one last opened
 * in Groceries or picked in its store pill (APP-313), or the one a recipe last
 * went to (APP-312). Groceries and the add-to-groceries sheet both open on it.
 */
export function lastGroceryListKey(groupSlug: string) {
  return `gather:groceries:last-list:${groupSlug}` as const
}

/**
 * The chores list last opened in Chores on this phone (APP-1089), per Group.
 */
export function lastChoresListKey(groupSlug: string) {
  return `gather:chores:last-list:${groupSlug}` as const
}

/**
 * What the AI read in a recipe's ingredients, so opening the sheet again
 * costs no AI call (APP-312). Keyed by the recipe; the value names the
 * ingredients it was read from, so an edited recipe reads afresh.
 */
export function recipeGroceryLinesKey(recipeId: string) {
  return `gather:groceries:recipe-lines:${recipeId}` as const
}

export type PreferenceKey =
  | (typeof PREFERENCE_KEYS)[keyof typeof PREFERENCE_KEYS]
  | ReturnType<typeof babyChildKey>
  | ReturnType<typeof allArrangementKey>
  | ReturnType<typeof lastGroceryListKey>
  | ReturnType<typeof lastChoresListKey>
  | ReturnType<typeof recipeGroceryLinesKey>
  /** A recipe's check-offs, servings and timers on this phone (APP-1257). */
  | ReturnType<typeof cookStateKey>

/** What was stored under this key, or null if nothing readable was. */
export function readPreference(key: PreferenceKey): string | null {
  try {
    return Storage.getItemSync(key)
  } catch {
    return null
  }
}

export function writePreference(key: PreferenceKey, value: string) {
  try {
    Storage.setItemSync(key, value)
  } catch {
    // ignore — the next launch falls back to this preference's default
  }
}

export function clearPreference(key: PreferenceKey) {
  try {
    Storage.removeItemSync(key)
  } catch {
    // ignore — every reader validates what it gets back anyway
  }
}
