import { GROCERY_AISLES, GROCERY_UNITS } from '@gather/core/groceries'
import { v } from 'convex/values'
import { literals } from './validators'

/** One of the fixed aisles a grocery item can be in (`@gather/core/groceries`). */
export const groceryAisleValidator = literals(GROCERY_AISLES)

/** One of the fixed units a grocery item's amount is in (APP-309). */
export const groceryUnitValidator = literals(GROCERY_UNITS)

/**
 * How much of a grocery item one planned meal put on the list (APP-1990):
 * `@gather/core/groceries`' `GroceryMealShare`, with the meal's id.
 */
export const groceryMealShareValidator = v.object({
  mealId: v.id('plannedDinners'),
  label: v.optional(v.string()),
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
  /** The dish the meal held (`mealDish`, APP-2021); absent on older shares. */
  dish: v.optional(v.string()),
  /**
   * When adding the meal's groceries wrote `label` on the item (APP-2034):
   * a note written or cleared by hand before then still takes it. Absent on
   * older shares, which count as labeled before any such note.
   */
  labeledAt: v.optional(v.number()),
})

/** A store a grocery list can be for (APP-1185): Albert Heijn, for now. */
export const groceryRetailerValidator = v.literal('albert-heijn')

/** A grocery item's whole amount; null is a part it does not have. */
export const groceryAmountValidator = v.object({
  quantity: v.union(v.number(), v.null()),
  unit: v.union(groceryUnitValidator, v.null()),
})

/** Where a shared cached aisle came from: the model, or Groups agreeing. */
export const groceryCacheSourceValidator = v.union(
  v.literal('ai'),
  v.literal('consensus'),
)
