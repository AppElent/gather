/**
 * How a recipe looks wherever it appears, decided once for the phone, the web
 * and the MCP view (APP-1258, `designs/recipes/photos_final.md`).
 *
 * A recipe with a photo shows the photo. One without shows its first letter in
 * the Kitchen group's `text` on its `wash`, so a list of recipes without
 * photos is still told apart at a glance. Nothing is stored: the letter comes
 * from the title, so every client draws the same one.
 */

/**
 * The letter a recipe without a photo shows: the first letter of its title,
 * skipping digits, emoji and punctuation, upper-cased. Dutch "ij" is one
 * letter, so "ijsthee" shows "IJ". Null when the title has no letter, and then
 * the Kitchen tile stands in.
 */
export function recipeInitial(title: string): string | null {
  const match = /\p{L}/u.exec(title)
  if (!match) return null
  const letter = match[0]
  const next = title[match.index + 1]
  if ((letter === 'i' || letter === 'I') && (next === 'j' || next === 'J'))
    return 'IJ'
  // Not toLocaleUpperCase: a Turkish phone would draw "İ" where every
  // other client draws "I".
  return letter.toUpperCase()
}

/** The words a cooking time is written with, from `recipes.list.time`. */
export interface RecipeTimeWords {
  minutes: string
  hours: string
  hoursMinutes: string
}

/**
 * A recipe's cooking time as people say it: "45 min", "1 h 30 min", "3 h".
 * Null when the recipe has none, so callers leave the time out.
 */
export function formatRecipeTime(
  minutes: number | null | undefined,
  words: RecipeTimeWords,
): string | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return null
  const total = Math.round(minutes)
  if (total < 60) return words.minutes.replace('{minutes}', String(total))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  return rest === 0
    ? words.hours.replace('{hours}', String(hours))
    : words.hoursMinutes
        .replace('{hours}', String(hours))
        .replace('{minutes}', String(rest))
}

/**
 * Every tag in a collection, most used first, then alphabetically: the order
 * the phone's tag chips stand in (APP-1258). `hidden` tags (the AI marker)
 * are left out.
 */
export function tagsByUse(
  recipes: readonly { tags: readonly string[] }[],
  hidden: readonly string[] = [],
): string[] {
  const uses = new Map<string, number>()
  for (const recipe of recipes)
    for (const tag of new Set(recipe.tags))
      if (!hidden.includes(tag)) uses.set(tag, (uses.get(tag) ?? 0) + 1)
  return [...uses.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag)
}

/** True when a recipe carries every chosen tag; no tag chosen keeps all. */
export function hasAllTags(
  recipe: { tags: readonly string[] },
  chosen: readonly string[],
): boolean {
  return chosen.every((tag) => recipe.tags.includes(tag))
}
