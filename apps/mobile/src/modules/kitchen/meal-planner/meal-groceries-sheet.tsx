/**
 * One planned meal onto the grocery list (APP-421): the meal sheet's
 * "Groceries for this recipe" opens APP-312's add-to-groceries sheet for the
 * meal's Recipe, with the stepper starting at the meal's servings. Its
 * groceries remember the meal (APP-1990), so taking it off the plan offers to
 * take them off the list (APP-2021).
 *
 * The Recipe is loaded by its id, not looked up in the planner's visible week:
 * the meal sheet saves a new date before this opens, so a meal just moved to
 * another week is no longer in that week (APP-435).
 */
import { localMidnight } from '@gather/core/civil-date'
import { mealDish } from '@gather/core/groceries'
import { api, type Id } from '../../../convex/api'
import { useQuery } from '../../../convex/queries'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, useI18n } from '../../../i18n'
import { RecipeToGroceriesSheet } from '../add-to-groceries/recipe-sheet'

export function MealGroceriesSheet({
  recipeId,
  servings,
  meal,
  onClose,
}: {
  recipeId: string
  servings: number
  /** The planned meal the groceries are for. */
  meal: { id: string; title: string; date: string }
  onClose: () => void
}) {
  const { group } = useGroup()
  const { t, locale } = useI18n()
  const recipe = useQuery(api.recipes.get, {
    id: recipeId as Id<'recipes'>,
    groupSlug: group.slug,
  })
  // Loading, or the Recipe was taken away meanwhile: nothing to add yet.
  if (!recipe) return null
  const label = fmt(t.mealPlanner.weekGroceries.fromOne, {
    title: meal.title,
    day: localMidnight(meal.date).toLocaleDateString(locale, {
      weekday: 'short',
    }),
  })
  return (
    <RecipeToGroceriesSheet
      recipe={recipe}
      startServings={servings}
      meal={{ mealId: meal.id as Id<'plannedDinners'>, dish: mealDish({ recipeId: recipe._id }), label }}
      onClose={onClose}
    />
  )
}
