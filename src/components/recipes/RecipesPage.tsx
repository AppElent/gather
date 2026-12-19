import { formatRecipeTime } from '@gather/core/recipe-look'
import { Link } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { Search, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { EmptyState } from '../app/EmptyState'
import { InsetList, InsetRow } from '../app/InsetList'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { useIsDesktop } from '../app/useMediaQuery'
import { WashHeader } from '../app/WashHeader'
import { RecipeCard } from './RecipeCard'
import { RECIPES_ICON, RecipeStars, RecipeThumbnail } from './RecipeThumbnail'
import { filterRecipes, recipeTags } from './recipeFilter'
import { useRecipeViewMode } from './useRecipeViewMode'
import { ViewModeToggle } from './ViewModeToggle'

/**
 * The recipe list, whole: exactly what the Current Group can see — its own
 * recipes and the ones shared into it, never the caller's other Groups', so two
 * Members of one Group see one collection. Searching by title and picking
 * tags narrow what is already loaded; neither asks the server again. Tags
 * combine as on the phone (APP-1830): every chosen tag must be carried.
 */
export function RecipesPage() {
  const group = useRequiredCurrentGroup()
  const recipes = useQuery(api.recipes.list, { groupSlug: group.slug })
  const [viewMode, setViewMode] = useRecipeViewMode()
  const { locale, messages } = useI18n()
  const { list } = messages.recipes
  const moduleName = messages.modules.byId.recipes.label
  const [query, setQuery] = useState('')
  const [pickedTags, setPickedTags] = useState<readonly string[]>([])
  const searchRef = useRef<HTMLInputElement>(null)
  const chipsRef = useRef<HTMLFieldSetElement>(null)
  const desktop = useIsDesktop()
  const tags = useMemo(() => recipeTags(recipes ?? []), [recipes])
  // A tag whose last recipe was deleted or retagged stops filtering, and is
  // forgotten so it does not quietly filter again if it comes back.
  const activeTags = useMemo(
    () => pickedTags.filter((name) => tags.includes(name)),
    [pickedTags, tags],
  )
  if (activeTags.length !== pickedTags.length) setPickedTags(activeTags)
  const shown = useMemo(
    () => filterRecipes(recipes ?? [], { query, tags: activeTags }),
    [recipes, query, activeTags],
  )
  const toggleTag = (name: string) =>
    setPickedTags((was) =>
      was.includes(name) ? was.filter((t) => t !== name) : [...was, name],
    )
  // Clear goes away once pressed, so focus moves to the first chip rather
  // than falling back to the page.
  const clearTags = () => {
    setPickedTags([])
    chipsRef.current
      ?.querySelector<HTMLButtonElement>('button[aria-pressed]')
      ?.focus()
  }
  const clearFilters = () => {
    setQuery('')
    setPickedTags([])
  }
  const hasRecipes = Boolean(recipes?.length)

  // Two inset lists side by side on a desktop, as in the approved board; one
  // on anything narrower.
  const columns =
    desktop && shown.length > 1
      ? [
          shown.slice(0, Math.ceil(shown.length / 2)),
          shown.slice(Math.ceil(shown.length / 2)),
        ]
      : [shown]

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4">
      <WashHeader
        group="kitchen"
        icon={RECIPES_ICON}
        title={moduleName}
        summary={
          recipes
            ? {
                // As on the phone: chosen tags say how many of the
                // collection they leave.
                count: activeTags.length
                  ? fmt(plural(locale, recipes.length, list.countOf), {
                      shown: shown.length,
                    })
                  : plural(locale, recipes.length, list.count),
                scope: group.name,
              }
            : undefined
        }
        back={{ label: messages.shell.allModules.title, link: linkTo('all') }}
        onSearch={hasRecipes ? () => searchRef.current?.focus() : undefined}
        primary={{ label: list.add, link: linkTo('newRecipe') }}
      />

      {recipes === undefined ? (
        <InsetList label={messages.common.errors.loading}>
          {[0, 1, 2].map((index) => (
            <li
              key={index}
              className="flex min-h-[72px] items-center gap-3 px-4 [&+li]:border-t-[0.5px] [&+li]:border-[var(--hair)]"
            >
              <span className="size-[46px] animate-pulse rounded-[var(--radius-thumb)] bg-[var(--surface-2)] motion-reduce:animate-none" />
              <span className="h-4 w-40 animate-pulse rounded-[var(--radius-pill)] bg-[var(--surface-2)] motion-reduce:animate-none" />
            </li>
          ))}
        </InsetList>
      ) : !hasRecipes ? (
        <EmptyState
          kind="nothing-yet"
          tile={{ group: 'kitchen', icon: RECIPES_ICON }}
          title={list.emptyTitle}
          body={list.emptyBody}
          action={{ label: list.emptyAction, link: linkTo('newRecipe') }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex min-h-10 min-w-0 flex-1 basis-60 items-center rounded-[var(--radius-pill)] border border-[var(--control-edge)] bg-[var(--surface)] text-[var(--muted)] focus-within:border-[var(--ink)] lg:max-w-[300px]">
              <span className="sr-only">{list.search}</span>
              <Search
                className="pointer-events-none absolute left-3.5 size-4"
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                className="min-h-10 w-full rounded-[var(--radius-pill)] border-0 bg-transparent pr-10 pl-10 text-[16px] text-[var(--ink)] outline-none sm:text-subhead"
                type="search"
                placeholder={list.search}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query ? (
                <button
                  type="button"
                  aria-label={list.clearSearch}
                  className="absolute right-0.5 grid size-9 place-items-center rounded-[var(--radius-pill)] text-[var(--muted)] hover:text-[var(--ink)]"
                  onClick={() => setQuery('')}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              ) : null}
            </label>
            <div className="ml-auto">
              <ViewModeToggle mode={viewMode} onChange={setViewMode} />
            </div>
            {/* Their own line: one that scrolls sideways on a phone, and as many
                as they need from lg. "Clear" leads it once a tag is on, as on
                the phone. */}
            {tags.length > 0 ? (
              <fieldset
                ref={chipsRef}
                className="m-0 flex min-w-0 basis-full items-center gap-2 overflow-x-auto border-0 p-0.5 lg:flex-wrap">
                <legend className="sr-only">{list.tagFilter}</legend>
                {activeTags.length > 0 ? (
                  <button
                    type="button"
                    onClick={clearTags}
                    className="inline-flex min-h-9 shrink-0 items-center rounded-[var(--radius-pill)] px-2 text-subhead font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-2)]"
                  >
                    {list.clearTags}
                  </button>
                ) : null}
                {tags.map((name) => {
                  const on = activeTags.includes(name)
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleTag(name)}
                      className={`inline-flex min-h-9 shrink-0 items-center rounded-[var(--radius-pill)] px-3.5 text-subhead font-semibold ${
                        on
                          ? 'bg-[var(--ink)] text-[var(--on-ink)]'
                          : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      {name}
                    </button>
                  )
                })}
              </fieldset>
            ) : null}
          </div>

          {shown.length === 0 ? (
            <EmptyState
              kind="nothing-found"
              title={list.noResultsTitle}
              body={
                !activeTags.length
                  ? fmt(list.noResultsBody, { query: query.trim() })
                  : query.trim()
                    ? fmt(
                        plural(locale, activeTags.length, list.noResultsTaggedBody),
                        { query: query.trim(), tag: activeTags[0] },
                      )
                    : list.noResultsAllTags
              }
              action={{ label: list.clearFilters, onClick: clearFilters }}
            />
          ) : viewMode === 'compact' ? (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              {columns.map((column) => (
                <InsetList key={column[0]._id}>
                  {column.map((recipe) => (
                    <InsetRow
                      key={recipe._id}
                      title={recipe.title}
                      link={linkTo('recipe', { recipeId: recipe._id })}
                      leading={
                        <RecipeThumbnail
                          src={recipe.imageUrl}
                          title={recipe.title}
                          className="size-[46px] shrink-0"
                        />
                      }
                      footnote={
                        recipe.rating != null ||
                        recipe.prepMinutes ||
                        recipe.tags.length ? (
                          <>
                            <RecipeStars
                              rating={recipe.rating}
                              label={
                                recipe.rating != null
                                  ? plural(
                                      locale,
                                      recipe.rating,
                                      messages.recipes.rating.stars,
                                    )
                                  : undefined
                              }
                            />
                            {/* The empty first part stands for the stars
                                drawn just before, so the separator follows them. */}
                            {[
                              recipe.rating != null ? '' : null,
                              formatRecipeTime(recipe.prepMinutes, list.time),
                              recipe.tags.length
                                ? recipe.tags.join(', ')
                                : null,
                            ]
                              .filter((part) => part != null)
                              .join(' · ')}
                          </>
                        ) : undefined
                      }
                    />
                  ))}
                </InsetList>
              ))}
            </div>
          ) : (
            <div
              className={
                viewMode === 'banner'
                  ? 'grid gap-3 sm:grid-cols-2'
                  : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3'
              }
            >
              {shown.map((r) => (
                <Link
                  key={r._id}
                  {...linkTo('recipe', { recipeId: r._id })}
                  className="block text-[var(--ink)] no-underline transition hover:opacity-90"
                >
                  <RecipeCard
                    recipe={{
                      ...r,
                      time: formatRecipeTime(r.prepMinutes, list.time),
                    }}
                    mode={viewMode}
                  />
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
