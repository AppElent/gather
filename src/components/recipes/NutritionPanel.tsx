import { NUTRIENT_KEYS, type NutritionFacts, type NutritionSource } from '@gather/core/domain'
import { ChevronDown } from 'lucide-react'
import { fmt, useMessages } from '../../lib/i18n'

interface Props {
  nutrition: NutritionFacts
  /** Pre-formatted label shown next to "Nutrition", e.g. "per serving · 4 servings" or "per 100 g". */
  unitLabel?: string
  source?: NutritionSource
}

/**
 * A recipe's nutrition, folded after its steps (APP-1258): cooking comes
 * first, so the panel shows its calories and opens for the rest.
 */
export function NutritionPanel({ nutrition, unitLabel, source }: Props) {
  const messages = useMessages()
  const nutrients = messages.nutrients
  const present = NUTRIENT_KEYS.filter((key) => nutrition[key] !== undefined)
  if (present.length === 0) return null
  return (
    <details className="group rounded-[var(--radius-card)] bg-[var(--surface)]">
      <summary className="flex min-h-[var(--size-row-min)] cursor-pointer list-none items-center gap-3 px-4 [&::-webkit-details-marker]:hidden">
        <h2 className="m-0 flex-1 text-body font-normal">
          {messages.recipes.detail.nutrition}
        </h2>
        {nutrition.calories !== undefined ? (
          <span className="text-subhead text-[var(--muted)] tabular-nums">
            {fmt(messages.recipes.detail.caloriesPerServing, {
              kcal: nutrition.calories,
            })}
          </span>
        ) : null}
        <ChevronDown
          className="size-4 text-[var(--muted)] transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="grid gap-3 px-4 pb-4">
        {unitLabel || source ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-footnote text-[var(--muted)]">
              {unitLabel}
            </span>
            {source && (
              <span className="rounded-[var(--radius-pill)] bg-[var(--surface-2)] px-2.5 py-0.5 text-footnote text-[var(--muted)]">
                {nutrients.sources[source]}
              </span>
            )}
          </div>
        ) : null}
        <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-2 text-subhead sm:grid-cols-4">
          {present.map((key) => (
            <div key={key}>
              <dt className="text-footnote text-[var(--muted)]">{nutrients.labels[key]}</dt>
              <dd className="m-0 font-semibold tabular-nums">{nutrition[key]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </details>
  )
}
