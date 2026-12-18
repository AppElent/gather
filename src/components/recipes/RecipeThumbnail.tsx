import { moduleById } from '@gather/core/modules'
import { recipeInitial } from '@gather/core/recipe-look'
import { ModuleTile, type TileSize } from '../app/ModuleTile'

/** The Recipes Module's glyph, from the shared catalogue. */
export const RECIPES_ICON = moduleById('recipes')?.icon ?? 'ChefHat'

/**
 * The picture on a recipe: its photo, or its first letter in the Kitchen
 * group's `text` on its `wash` (APP-1258, `designs/recipes/photos_final.md`).
 * A title with no letter gets the Kitchen tile. On a `wash` ground the letter
 * sits on `surface` instead, so group text never lands on its own wash twice.
 *
 * Always occupies the same box, picture or no picture: a row that collapses
 * to the left when a recipe has no image makes a list harder to read than one
 * with no images at all. Every caller puts it beside the recipe's name,
 * making it decoration rather than a second label for assistive technology.
 */
export function RecipeThumbnail({
  src,
  title,
  className = 'h-11 w-11 shrink-0',
  tileSize = 's',
  onWash = false,
}: {
  src?: string | null
  /** The recipe's title, which the letter comes from. */
  title: string
  /** The box's outer layout and dimensions. */
  className?: string
  /** How large the tile is for a title with no letter. */
  tileSize?: TileSize
  /** True where the box stands on a `wash` ground. */
  onWash?: boolean
}) {
  const initial = src ? null : recipeInitial(title)
  const ground = src
    ? ''
    : initial
      ? onWash
        ? 'bg-[var(--surface)]'
        : 'bg-[var(--kitchen-wash)]'
      : 'bg-[var(--surface-2)]'
  return (
    <span
      aria-hidden="true"
      data-initial={initial ?? undefined}
      className={`flex items-center justify-center overflow-hidden rounded-[var(--radius-thumb)] [container-type:size] ${ground} ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : initial ? (
        <span className="font-rounded text-[min(45cqmin,96px)] leading-none font-bold text-[var(--kitchen-text)] select-none">
          {initial}
        </span>
      ) : (
        <ModuleTile group="kitchen" icon={RECIPES_ICON} size={tileSize} />
      )}
    </span>
  )
}

/**
 * A recipe's rating as five stars, filled up to the rating, in `ink`. The
 * glyphs are hidden; a reader hears the number of stars instead.
 */
export function RecipeStars({
  rating,
  label,
}: {
  rating?: number
  /** "4 stars", already in the reader's language. */
  label?: string
}) {
  if (rating == null) return null
  return (
    <>
      <span
        aria-hidden="true"
        className="tracking-[1px] text-[var(--ink)]"
        data-stars={rating}
      >
        {'★'.repeat(rating)}
        {'☆'.repeat(Math.max(0, 5 - rating))}
      </span>
      {label ? <span className="sr-only">{label}</span> : null}
    </>
  )
}
