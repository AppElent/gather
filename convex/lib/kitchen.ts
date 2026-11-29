import { WEEK_PLAN_WISHES } from '@gather/core/week-plan'
import { v } from 'convex/values'

/** A meal moment (`MEAL_SLOTS` in `@gather/core/meal-planner`). */
export const mealSlotValidator = v.union(
  v.literal('breakfast'),
  v.literal('lunch'),
  v.literal('dinner'),
)

/** A wish chip on Plan mijn week's start sheet. */
export const weekPlanWishValidator = v.union(
  ...WEEK_PLAN_WISHES.map((wish) => v.literal(wish)),
)
