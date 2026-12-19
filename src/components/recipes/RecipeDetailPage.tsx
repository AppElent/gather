import { AI_LIMIT_KIND } from '@gather/core/ai-limit'
import {
  cookFactor,
  findDurations,
  ingredientKey,
  scaleIngredient,
  stepKey,
} from '@gather/core/recipe-cooking'
import { formatRecipeTime } from '@gather/core/recipe-look'
import { Link, useNavigate } from '@tanstack/react-router'
import { useAction, useMutation, useQuery } from 'convex/react'
import { Pencil, Share, ShoppingCart, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { Breadcrumbs, type Crumb } from '../app/Breadcrumbs'
import { buttonClass } from '../app/buttons'
import { useConfirmAction } from '../app/ConfirmAction'
import { Dialog } from '../app/Dialog'
import { InsetList, SectionLabel } from '../app/InsetList'
import { RowMenu } from '../app/RowMenu'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { WashHeader } from '../app/WashHeader'
import { RecipeToGroceriesDialog } from '../groceries/AddToGroceriesDialog'
import {
  CookIngredientRow,
  CookStepRow,
  CookTimerDock,
  MultiplierPicker,
  ServingsStepper,
  WrittenFor,
} from './CookParts'
import { NutritionPanel } from './NutritionPanel'
import { RecipeSharingPanel } from './RecipeSharingPanel'
import { RECIPES_ICON, RecipeThumbnail } from './RecipeThumbnail'
import { useCook } from './useCook'

export interface RecipeDetailPageProps {
  recipeId: string
}

/**
 * One recipe, whole, as read from the Current Group.
 *
 * A recipe that is not visible from this Group comes back as null from
 * `recipes.get` and renders as "not found" — the same answer for a deleted
 * recipe, for one that was never theirs, and for one they can see but only from
 * somewhere else. The page never says whether it exists.
 *
 * It is also the page a cook works from (APP-1257): the servings stepper (or
 * ½× · 1× · 2× for a recipe without servings) scales the ingredients, rows
 * check off where they stand, and a duration in a step starts a timer. All of
 * it is this browser's (`useCook`), kept 12 hours, never written to the
 * recipe; Add to groceries starts at what is chosen here.
 */
export function RecipeDetailPage({ recipeId }: RecipeDetailPageProps) {
  const { slug: groupSlug } = useRequiredCurrentGroup()
  const recipe = useQuery(api.recipes.get, {
    id: recipeId as Id<'recipes'>,
    groupSlug,
  })
  const remove = useMutation(api.recipes.remove)
  const navigate = useNavigate()
  const { confirm, dialog } = useConfirmAction()
  const [error, setError] = useState<string | null>(null)
  const aiConfigured = useQuery(api.recipes.aiConfigured)
  const estimateNutrition = useAction(api.recipeNutrition.estimateNutrition)
  const setNutrition = useMutation(api.recipes.setNutrition)
  const [estimating, setEstimating] = useState(false)
  const [groceriesOpen, setGroceriesOpen] = useState(false)
  const [sharingOpen, setSharingOpen] = useState(false)
  const [addedToList, setAddedToList] = useState<string | null>(null)
  const { locale, messages } = useI18n()
  const errorText = useErrorMessage()
  const { detail, form } = messages.recipes
  const cook = useCook(recipeId, recipe?.title ?? '')
  const number = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
    [locale],
  )

  // Recipes → this recipe. A recipe read from a Group it was only shared into
  // still belongs to that Group's list as far as navigation goes, which is
  // where back has to land.
  const trail: Crumb[] = [
    { label: messages.modules.byId.recipes.label, link: linkTo('recipes') },
    ...(recipe ? [{ label: recipe.title }] : []),
  ]

  if (recipe === undefined)
    return (
      <div className="mx-auto max-w-3xl">
        <Breadcrumbs trail={trail} />
        <p className="text-sm text-[var(--muted)]">
          {messages.common.errors.loading}
        </p>
      </div>
    )
  if (recipe === null)
    return (
      <div className="mx-auto max-w-3xl">
        <Breadcrumbs trail={trail} />
        <p className="text-sm text-[var(--muted)]">{detail.notFound}</p>
      </div>
    )

  const servings = recipe.servings
    ? (cook.state.servings ?? recipe.servings)
    : undefined
  const factor = cookFactor(recipe.servings, cook.state)

  const confirmDelete = () =>
    confirm({
      title: detail.deleteTitle,
      body: fmt(detail.deleteBody, { title: recipe.title }),
      confirmLabel: messages.common.actions.delete,
      errorFallback: detail.deleteFailed,
      run: async () => {
        await remove({ id: recipe._id })
        await navigate(linkTo('recipes'))
      },
    })

  const time = formatRecipeTime(recipe.prepMinutes, messages.recipes.list.time)
  const servingsLabel = recipe.servings
    ? plural(locale, recipe.servings, detail.servingCount)
    : null
  const sourceHost = recipe.sourceUrl ? hostOf(recipe.sourceUrl) : null

  return (
    <article className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
      <Breadcrumbs trail={trail} className="-mb-2" backInHeader />
      <WashHeader
        group="kitchen"
        icon={RECIPES_ICON}
        title={recipe.title}
        // With a photo the photo below is the picture and the tile stays the
        // Module's; without one the header carries the recipe's letter.
        tile={
          recipe.imageUrl ? undefined : (
            <RecipeThumbnail
              title={recipe.title}
              tileSize="l"
              onWash
              className="size-[var(--size-tile-l)] rounded-[var(--radius-tile-l)]!"
            />
          )
        }
        summary={{
          count:
            recipe.rating != null
              ? plural(locale, recipe.rating, messages.recipes.rating.stars)
              : plural(locale, recipe.ingredients.length, detail.ingredientCount),
          // Who to ask about it. Resolved by `recipes.get`, and absent once that
          // person's row has gone.
          scope: recipe.addedByName
            ? fmt(detail.addedBy, { name: recipe.addedByName })
            : undefined,
        }}
        back={{
          label: messages.modules.byId.recipes.label,
          link: linkTo('recipes'),
        }}
        extra={
          <>
            {recipe.ingredients.length > 0 ? (
              <button
                type="button"
                aria-label={messages.tasks.grocery.addLines.title}
                onClick={() => setGroceriesOpen(true)}
                className={`${buttonClass.onWash} max-lg:w-[var(--size-control-min)] max-lg:px-0`}
              >
                <ShoppingCart className="size-[18px]" aria-hidden="true" />
                <span className="hidden lg:inline">
                  {messages.tasks.grocery.addLines.title}
                </span>
              </button>
            ) : null}
            {/* Moving, sharing and deleting follow the home Group, as Edit
                does: a Group the recipe was only shared into reads it. */}
            {recipe.canEdit ? (
              <RowMenu
                item={recipe.title}
                alwaysVisible
                actions={[
                  {
                    id: 'move-or-share',
                    label: detail.moveOrShare,
                    icon: <Share className="size-4" aria-hidden="true" />,
                    onSelect: () => setSharingOpen(true),
                  },
                  {
                    id: 'delete',
                    label: messages.common.actions.delete,
                    icon: <Trash2 className="size-4" aria-hidden="true" />,
                    danger: true,
                    onSelect: confirmDelete,
                  },
                ]}
              />
            ) : null}
          </>
        }
        // A recipe reaches a Group it was only shared into as something to
        // read: writing follows the home Group. Offering Edit anyway would be
        // an action that can only fail on click.
        primary={
          recipe.canEdit
            ? {
                label: messages.common.actions.edit,
                link: linkTo('editRecipe', { recipeId }),
                icon: <Pencil className="size-[18px]" aria-hidden="true" />,
                iconOnly: true,
              }
            : undefined
        }
      />

      {addedToList ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] bg-[var(--surface)] px-4 py-3 text-subhead text-[var(--ink)]"
        >
          <span>
            {fmt(messages.tasks.grocery.web.addedFromRecipe, {
              list: addedToList,
            })}
          </span>
          <Link {...linkTo('groceries')} className={buttonClass.small}>
            {messages.tasks.grocery.web.viewGroceries}
          </Link>
        </div>
      ) : null}

      {error && (
        <p
          role="alert"
          className="m-0 rounded-[var(--radius-control)] bg-[var(--surface)] px-4 py-3 text-sm font-semibold text-[var(--danger)]"
        >
          {error}
        </p>
      )}

      {/* Cooking first (APP-1258): photo, the facts, ingredients, steps; then
          nutrition, folded, and what the recipe is about. No photo, no
          picture: the header's tile already says what this is. */}
      {recipe.imageUrl ? (
        <img
          src={recipe.imageUrl}
          alt=""
          className="h-64 w-full rounded-[var(--radius-card)] object-cover lg:h-80"
        />
      ) : null}

      {time || servingsLabel || recipe.tags.length > 0 ? (
        <div
          data-testid="recipe-facts"
          className="-my-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-body"
        >
          {time ? <b className="font-semibold tabular-nums">{time}</b> : null}
          {servingsLabel ? (
            <b className="font-semibold tabular-nums">{servingsLabel}</b>
          ) : null}
          {recipe.tags.length > 0 ? (
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {recipe.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-[var(--radius-pill)] bg-[var(--surface-2)] px-3 py-1 text-footnote font-semibold"
                >
                  {tag}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {recipe.ingredients.length > 0 ? (
        <section>
          <SectionLabel
            action={
              recipe.servings ? (
                <ServingsStepper
                  value={servings ?? recipe.servings}
                  onChange={(value) =>
                    cook.setServings(
                      value === recipe.servings ? undefined : value,
                    )
                  }
                />
              ) : (
                <MultiplierPicker
                  value={cook.state.multiplier ?? 1}
                  onChange={cook.setMultiplier}
                />
              )
            }
          >
            {form.ingredients}
          </SectionLabel>
          {recipe.servings && servings && servings !== recipe.servings ? (
            <WrittenFor
              servings={recipe.servings}
              onReset={() => cook.setServings(undefined)}
            />
          ) : null}
          <InsetList>
            {recipe.ingredients.map((ingredient, index) => (
              <CookIngredientRow
                key={index}
                testId={`cook-ingredient-${index}`}
                text={scaleIngredient(ingredient, factor, locale, (value) =>
                  number.format(value),
                )}
                done={cook.state.done.includes(ingredientKey(index))}
                onToggle={() => cook.toggle(ingredientKey(index))}
              />
            ))}
          </InsetList>
        </section>
      ) : null}

      {recipe.steps.length > 0 ? (
        <section>
          <SectionLabel>{form.steps}</SectionLabel>
          <InsetList>
            {recipe.steps.map((step, index) => {
              const stepNumber = index + 1
              return (
                <CookStepRow
                  key={index}
                  number={stepNumber}
                  text={step}
                  done={cook.state.done.includes(stepKey(index))}
                  durations={findDurations(step)}
                  timer={cook.state.timers.find(
                    (timer) => timer.step === stepNumber,
                  )}
                  now={cook.now}
                  onToggle={() => cook.toggle(stepKey(index))}
                  onStart={(duration) =>
                    cook.startTimer(stepNumber, duration.label, duration.seconds)
                  }
                  onStop={() => cook.stopTimer(stepNumber)}
                />
              )
            })}
          </InsetList>
        </section>
      ) : null}

      {/*
        Offered to anyone who can change this recipe — which is every Member of
        the Group it lives in, and not only whoever added it. A Group it was
        shared into can read it and no more, so `canEdit` comes back false there
        and the prompt to re-estimate stays out of the way. It sits with the
        nutrition it is about, and does not unfold it.
      */}
      {recipe.nutritionStale && recipe.canEdit && (
        <div className="grid gap-3 rounded-[var(--radius-card)] bg-[var(--surface)] p-4 text-subhead">
          <p className="m-0">{detail.staleNutrition}</p>
          <div className="flex flex-wrap gap-2">
            {aiConfigured && (
              <button
                type="button"
                disabled={estimating}
                className={buttonClass.secondary}
                onClick={async () => {
                  setEstimating(true)
                  setError(null)
                  try {
                    const nutrition = await estimateNutrition({
                      ingredients: recipe.ingredients,
                      servings: recipe.servings,
                    })
                    await setNutrition({
                      id: recipe._id,
                      nutrition,
                      source: 'ai',
                    })
                  } catch (err) {
                    setError(
                      errorText(err, form.estimateFailed, {
                        [AI_LIMIT_KIND]: form.aiLimitReached,
                      }),
                    )
                  } finally {
                    setEstimating(false)
                  }
                }}
              >
                {estimating ? form.estimating : detail.reEstimate}
              </button>
            )}
            <Link
              {...linkTo('editRecipe', { recipeId: recipeId })}
              aria-label={detail.editManually}
              className={`${buttonClass.secondary} max-lg:w-[var(--size-control-min)] max-lg:px-0`}
            >
              <Pencil className="size-4" aria-hidden="true" />
              <span className="hidden lg:inline">{detail.editManually}</span>
            </Link>
          </div>
        </div>
      )}

      {recipe.nutrition && (
        <NutritionPanel
          nutrition={recipe.nutrition}
          unitLabel={
            recipe.servings
              ? fmt(detail.perServingOf, { count: recipe.servings })
              : detail.perServing
          }
          source={recipe.nutritionSource}
        />
      )}

      {recipe.description || recipe.addedByName || sourceHost ? (
        <section>
          <SectionLabel>{detail.about}</SectionLabel>
          <div className="grid gap-2 rounded-[var(--radius-card)] bg-[var(--surface)] px-4 py-3.5">
            {recipe.description ? (
              <p className="m-0 text-body whitespace-pre-line">
                {recipe.description}
              </p>
            ) : null}
            {recipe.addedByName || sourceHost ? (
              <p className="m-0 text-footnote text-[var(--muted)]">
                {recipe.addedByName
                  ? fmt(detail.addedBy, { name: recipe.addedByName })
                  : null}
                {recipe.addedByName && sourceHost ? ' · ' : null}
                {sourceHost && recipe.sourceUrl ? (
                  <a
                    href={recipe.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[var(--accent-text)]"
                  >
                    {sourceHost}
                  </a>
                ) : null}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {groceriesOpen ? (
        <RecipeToGroceriesDialog
          recipe={recipe}
          startServings={servings}
          multiplier={recipe.servings ? undefined : cook.state.multiplier}
          onAdded={(listName) => setAddedToList(listName)}
          onClose={() => setGroceriesOpen(false)}
        />
      ) : null}

      {sharingOpen ? (
        <Dialog
          title={detail.moveOrShareTitle}
          onClose={() => setSharingOpen(false)}
        >
          <RecipeSharingPanel
            recipeId={recipe._id}
            onMoved={() => setSharingOpen(false)}
            homeGroupName={recipe.homeGroupName}
            homeGroupSlug={recipe.homeGroupSlug}
            sharedGroups={recipe.sharedGroups}
          />
        </Dialog>
      ) : null}

      {dialog}
      <CookTimerDock
        timers={cook.state.timers}
        now={cook.now}
        title={recipe.title}
        onStop={cook.stopTimer}
        announcement={cook.announcement}
        alerts={cook.alerts}
        onEnableAlerts={cook.enableAlerts}
        onDeclineAlerts={cook.declineAlerts}
      />
      {/* Room under the last step, so the phone-width dock covers nothing.
          From 768 px the dock is sticky and takes its own room. */}
      {cook.state.timers.length ? (
        <div
          aria-hidden="true"
          className="md:hidden"
          style={{
            height:
              cook.state.timers.length * 60 +
              24 +
              (cook.alerts === 'unsupported' || cook.alerts === 'on' ? 0 : 80),
          }}
        />
      ) : null}
    </article>
  )
}

/** "smulweb.nl" for a source link; null for one that does not parse. */
function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}
