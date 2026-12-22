/**
 * Add to groceries from a recipe (APP-312): the recipe's ingredients, read
 * locally and by the AI where needed, in the source-agnostic sheet with a
 * servings stepper that starts at the recipe's own servings.
 */
import type { GroceryMealShare } from '@gather/core/groceries'
import { multipliedServings } from '@gather/core/recipe-cooking'
import { recipeInitial } from '@gather/core/recipe-look'
import { useMemo, useState } from 'react'
import { fmt, plural, useI18n } from '../../../i18n'
import { UI_ICONS } from '../../../theme/icons'
import { useSheetDraft } from '../../../ui/sheet-drafts'
import { AddToGroceriesSheet } from './add-sheet'
import { useRecipeLines } from './use-recipe-lines'

export function RecipeToGroceriesSheet({
  recipe,
  startServings,
  multiplier,
  meal,
  onClose,
}: {
  recipe: {
    _id: string
    title: string
    ingredients: readonly string[]
    servings?: number
    imageUrl?: string | null
  }
  /** The servings the stepper starts at, when not the recipe's own (a meal's). */
  startServings?: number
  /**
   * ½ or 2, chosen on the page of a recipe that does not say how many it
   * serves (APP-1257): its amounts are scaled and the stepper is not drawn.
   */
  multiplier?: number
  /** The planned meal these groceries are for, so they follow it (APP-1990). */
  meal?: GroceryMealShare
  onClose: () => void
}) {
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.addLines
  const multiplied = recipe.servings ? undefined : multipliedServings(multiplier)
  const { lines: read, aiCount, readingAsText } = useRecipeLines({
    id: recipe._id,
    ingredients: recipe.ingredients,
    servings: recipe.servings ?? multiplied?.written,
  })
  const lines = useMemo(
    () => (meal ? read.map((line) => ({ ...line, meals: [meal] })) : read),
    [read, meal],
  )
  // A share keeps the stepper with the sheet's ticks (APP-622).
  const place = `groceries:recipe:${recipe._id}`
  const draft = useSheetDraft<{ servings: number }>(`${place}:servings`)
  const [servings, setServings] = useState(
    draft.kept?.servings ?? startServings ?? recipe.servings ?? 0,
  )
  const [sending, setSending] = useState(false)
  draft.track({ servings }, { holding: sending })
  // Held with the sheet's own draft: kept again only if the add fails.
  const onSending = (state: 'sending' | 'failed') => {
    setSending(state === 'sending')
    if (state === 'failed') draft.failed()
  }

  return (
    <AddToGroceriesSheet
      place={place}
      onSending={onSending}
      source={{
        title: recipe.title,
        subtitle: recipe.servings
          ? plural(locale, recipe.servings, words.recipeServes)
          : multiplied
            ? fmt(words.recipeTimes, {
                factor: multiplier === 0.5 ? '½×' : `${multiplier}×`,
              })
            : words.recipe,
        glyph: UI_ICONS.BookOpen,
        picture: {
          uri: recipe.imageUrl,
          initial: recipeInitial(recipe.title),
        },
      }}
      lines={lines}
      // A recipe that does not say how many it serves scales only by the
      // multiplier its page chose, with no stepper.
      servings={
        recipe.servings
          ? { value: servings, onChange: setServings }
          : multiplied
            ? { value: multiplied.wanted }
            : undefined
      }
      aiCount={aiCount}
      readingAsText={readingAsText}
      onClose={onClose}
    />
  )
}
