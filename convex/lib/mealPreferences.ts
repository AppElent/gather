/**
 * Validators for `mealPreferences`, mirroring `@gather/core/meal-preferences`.
 * The literal lists come from core, so a diet or allergen added there is
 * accepted here in the same change.
 */
import {
  ALLERGENS,
  COOKING_MINUTES,
  CUISINES,
  DIETS,
  SMART_SWITCHES,
  WEEKDAYS,
} from '@gather/core/meal-preferences'
import { v } from 'convex/values'

/** A union of the literals in a core list. */
const literals = <T extends string | number>(values: readonly T[]) =>
  v.union(...values.map((value) => v.literal(value)))

export const weekdayValidator = literals(WEEKDAYS)
export const dietValidator = literals(DIETS)
export const allergenValidator = literals(ALLERGENS)
export const cuisineValidator = literals(CUISINES)
export const smartSwitchValidator = literals(SMART_SWITCHES)
export const cookingMinutesValidator = v.union(
  literals(COOKING_MINUTES),
  v.null(),
)

const slotPlanValidator = v.object({
  enabled: v.boolean(),
  days: v.array(weekdayValidator),
})

export const slotsValidator = v.object({
  breakfast: slotPlanValidator,
  lunch: slotPlanValidator,
  dinner: slotPlanValidator,
})

export const smartValidator = v.object({
  useStock: v.boolean(),
  useCalendar: v.boolean(),
  preferHighRated: v.boolean(),
})

/**
 * The preferences a write may set. Each is optional; absent leaves it as it
 * is. `null` clears the two values whose default is "none".
 *
 * Only the single values are here. Every list, a slot's days and switch, one
 * day's cooking time and one smart switch change one item at a time
 * (`mealPreferences.setDiet` and friends, APP-446, APP-573), each reading the
 * row inside its own transaction, so a concurrent edit by another Member is
 * never overwritten by a stale whole value. `update` took those whole values
 * too until every installed phone used the per-item functions (APP-574).
 */
export const mealPreferencesPatchValidator = v.object({
  servingsPerMeal: v.optional(v.union(v.number(), v.null())),
  noRepeatDays: v.optional(v.number()),
  meatFreeNights: v.optional(v.number()),
  weeklyBudgetCents: v.optional(v.union(v.number(), v.null())),
})

/** The stored document's preference columns: as above, without the nulls. */
export const mealPreferencesFields = {
  memberDefaults: v.optional(
    v.array(v.object({ userId: v.id('users'), eatsByDefault: v.boolean() })),
  ),
  servingsPerMeal: v.optional(v.number()),
  slots: v.optional(slotsValidator),
  cookingMinutes: v.optional(v.array(cookingMinutesValidator)),
  diets: v.optional(v.array(dietValidator)),
  allergens: v.optional(v.array(allergenValidator)),
  dislikes: v.optional(v.array(v.string())),
  noRepeatDays: v.optional(v.number()),
  meatFreeNights: v.optional(v.number()),
  fishDays: v.optional(v.array(weekdayValidator)),
  leftoverDays: v.optional(v.array(weekdayValidator)),
  weeklyBudgetCents: v.optional(v.number()),
  cuisines: v.optional(v.array(cuisineValidator)),
  smart: v.optional(smartValidator),
}
