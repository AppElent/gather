/**
 * Which recipes the web list shows once somebody searches or picks tags.
 *
 * It filters what `recipes.list` already returned rather than asking the
 * server again: the query holds the Current Group's whole collection, so a
 * second round trip would buy nothing but a spinner.
 *
 * Tags follow the phone's rule from `@gather/core/recipe-look` (APP-1830):
 * the chips stand most used first (`tagsByUse`), the AI marker is not offered,
 * and several chosen tags keep only the recipes that carry them all
 * (`hasAllTags`). The search reads the title only; the phone has no search
 * field on its list, and the web keeps the list in the order it arrives.
 */
import { AI_RECIPE_TAG } from '@gather/core/meal-ideas'
import { hasAllTags, tagsByUse } from '@gather/core/recipe-look'

/** As much of a recipe as filtering needs. */
export interface FilterableRecipe {
  title: string
  tags: readonly string[]
}

export interface RecipeFilter {
  /** Matched case-insensitively against the title; blank means no search. */
  query: string
  /** Tags the recipe must all carry; none means every recipe. */
  tags: readonly string[]
}

/** The tags the chips offer, most used first, as on the phone. */
export function recipeTags(recipes: readonly FilterableRecipe[]): string[] {
  return tagsByUse(recipes, [AI_RECIPE_TAG])
}

/** The recipes matching the search and carrying every tag, in given order. */
export function filterRecipes<T extends FilterableRecipe>(
  recipes: readonly T[],
  { query, tags }: RecipeFilter,
): T[] {
  const needle = query.trim().toLocaleLowerCase()
  return recipes.filter(
    (recipe) =>
      (!needle || recipe.title.toLocaleLowerCase().includes(needle)) &&
      hasAllTags(recipe, tags),
  )
}
