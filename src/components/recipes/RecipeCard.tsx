import { RecipeThumbnail } from './RecipeThumbnail'

export type RecipeViewMode = 'grid' | 'banner' | 'compact'

export interface RecipeCardData {
  title: string
  rating?: number
  tags: string[]
  imageUrl: string | null
  /** The cooking time, already written out ("45 min"); absent without one. */
  time?: string | null
}

interface RecipeCardProps {
  recipe: RecipeCardData
  mode: RecipeViewMode
}

/** Stars, time and tags on one line, each left out when the recipe has none. */
function Facts({
  recipe,
  withTags = true,
  className,
}: {
  recipe: RecipeCardData
  withTags?: boolean
  className: string
}) {
  const parts = [
    recipe.rating != null ? '★'.repeat(recipe.rating) : null,
    recipe.time ?? null,
    withTags && recipe.tags.length > 0 ? recipe.tags.join(', ') : null,
  ].filter((part): part is string => Boolean(part))
  if (parts.length === 0) return null
  return <p className={`m-0 ${className}`}>{parts.join(' · ')}</p>
}

export function RecipeCard({ recipe, mode }: RecipeCardProps) {
  if (mode === 'banner') {
    // A photo carries white text on a scrim. The letter needs neither: it is
    // already a quiet ground, so the title reads in ink below it.
    return recipe.imageUrl ? (
      <div className="relative h-56 overflow-hidden rounded-[var(--radius-card)]">
        <RecipeThumbnail
          src={recipe.imageUrl}
          title={recipe.title}
          className="absolute inset-0 h-full w-full"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-3 text-white">
          <p className="m-0 font-medium">{recipe.title}</p>
          <Facts recipe={recipe} withTags={false} className="text-footnote" />
        </div>
      </div>
    ) : (
      <div className="relative h-56 overflow-hidden rounded-[var(--radius-card)]">
        <RecipeThumbnail
          title={recipe.title}
          className="absolute inset-0 h-full w-full"
          tileSize="l"
        />
        <div className="absolute inset-x-0 bottom-0 p-3 text-[var(--ink)]">
          <p className="m-0 font-medium">{recipe.title}</p>
          <Facts recipe={recipe} withTags={false} className="text-footnote" />
        </div>
      </div>
    )
  }

  if (mode === 'compact') {
    return (
      <div className="flex items-center gap-3 rounded-[var(--radius-card)] bg-[var(--surface)] p-2">
        <RecipeThumbnail
          src={recipe.imageUrl}
          title={recipe.title}
          className="h-16 w-16 flex-shrink-0"
        />
        <div>
          <p className="m-0 font-medium">{recipe.title}</p>
          <Facts
            recipe={recipe}
            className="mt-1 text-footnote text-[var(--muted)]"
          />
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-[var(--radius-card)] bg-[var(--surface)] p-4">
      <RecipeThumbnail
        src={recipe.imageUrl}
        title={recipe.title}
        className="mb-3 h-32 w-full"
        tileSize="l"
      />
      <p className="m-0 font-medium">{recipe.title}</p>
      <Facts recipe={recipe} className="mt-1 text-footnote text-[var(--muted)]" />
    </div>
  )
}
