---
name: plan-meals-for-a-week
description: Use when the user wants to plan meals in Gather, fill a week's meal plan, or put a recipe or quick meal on a day.
metadata:
  version: "1"
  access: write
---

# Plan meals for a week

1. Pick the Group (`list_groups`) and resolve the week's days in its time zone
   (`get_current_user` gives the server time).
2. Call `list_meal_plan` with `from` the first day and `to` the day after the
   last (at most 31 days). It answers the planned meals per day and slot, the
   `slots` the Group plans, its `quickMeals`, and the `busyEvenings` a
   calendar event makes busy.
3. Call `list_recipes` for the Group's recipes. Use `show_recipe` when the user
   wants to see one.
4. Propose a plan to the user before writing: which recipe or quick meal goes
   in which empty slot. Suggest something quick on a busy evening. Plan only
   the slots the Group plans.
5. For each meal the user agreed to, call `plan_meal` with the `date`, the
   `slot` (breakfast, lunch or dinner), and exactly one of `recipeId` (from
   `list_recipes`) or `quickMealId` (from `list_meal_plan`).

## Rules

- A day has one meal per slot. A taken slot is refused unless you pass
  `replace: true`. Replace only a meal the user asked to replace; where the
  client supports it, Gather asks the user to confirm before it replaces one.
  If the user declines, nothing is saved.
- Leave `servings` out to follow who eats along. Replacing keeps the old meal's
  servings and note unless you pass new ones.
- Give every `plan_meal` call a fresh `idempotencyKey` (a UUID). Reuse a key
  only to retry that same call after an error; the retry answers the first
  meal instead of planning a second one.
- You cannot delete a planned meal. Tell the user to remove it in Gather.
