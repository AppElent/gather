/**
 * "Also remove 3 groceries?" (APP-2021): after a dinner is taken off the
 * plan or swapped for another dish, the groceries that dish put on the list
 * are listed, all ticked. Only the ticked ones come off: an item only the
 * dish wanted goes, one other dinners or the person also wanted drops to
 * their part. With nothing to offer, the dialog never shows.
 */
import { formatGroceryAmount, type GroceryAmount } from '@gather/core/groceries'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useEffect, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { Dialog } from '../app/Dialog'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import type { PlannedMeal } from './data'

/** The dinner whose groceries are offered: its id, and the dish it held. */
export interface GroceriesOffMeal {
  id: Id<'plannedDinners'>
  dish: string
  title: string
  /**
   * Undo of what let the dish go (the removal, the swap), if it has one: the
   * notice after taking groceries off undoes both (APP-2023).
   */
  undo?: (groceries?: TakenGroceries) => void
}

/** What `takeOff` took, for an Undo to put back. */
export type TakenGroceries = FunctionReturnType<typeof api.mealGroceries.takeOff>['taken']

/** A planned meal as the groceries prompt asks about it. */
export function offerFor(meal: PlannedMeal): GroceriesOffMeal {
  return { id: meal._id, dish: meal.dish, title: meal.title }
}

export function GroceriesOffDialog({
  meal,
  hidden = false,
  onClose,
  onSubmit,
  onDone,
}: {
  meal: GroceriesOffMeal
  /** Another dialog is open: wait beneath it, keeping the person's choices. */
  hidden?: boolean
  onClose: () => void
  /** The person confirmed: an Undo of the meal alone is out of date now. */
  onSubmit?: () => void
  /**
   * After the list changed, or failed to: a message for the notice, and its
   * Undo, which undoes the meal's change and puts the groceries back in one go.
   */
  onDone: (message: string, undo?: () => void) => void
}) {
  const { slug: groupSlug } = useRequiredCurrentGroup()
  const { locale, messages: t } = useI18n()
  const words = t.mealPlanner.groceriesOff
  const args = { groupSlug, mealId: meal.id, dish: meal.dish }
  const offer = useQuery(api.mealGroceries.offer, args)
  const takeOff = useMutation(api.mealGroceries.takeOff)
  const putBack = useMutation(api.mealGroceries.putBack)
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)

  // Nothing of this dish is on the list: nothing to ask.
  const empty = offer !== undefined && offer.length === 0
  useEffect(() => {
    if (empty) onClose()
  }, [empty, onClose])
  if (!offer || empty || hidden) return null

  const chosen = offer.filter((item) => !kept.has(item.taskId))
  const amountText = (amount: GroceryAmount) =>
    formatGroceryAmount(amount.quantity, amount.unit, locale, t.tasks.grocery.units)
  const amountOrOne = (amount: GroceryAmount) => amountText(amount) ?? '1'

  const toggle = (taskId: string) =>
    setKept((current) => {
      const next = new Set(current)
      if (next.has(taskId)) next.delete(taskId)
      else next.add(taskId)
      return next
    })

  const submit = () => {
    if (busy || chosen.length === 0) return
    setBusy(true)
    onSubmit?.()
    takeOff({
      ...args,
      // What the person saw: an item that changed since is left alone.
      items: chosen.map(({ taskId, listId, quantity, unit, change }) => ({
        taskId,
        listId,
        from: { quantity, unit },
        change,
      })),
    })
      .then(({ skipped, taken }) => {
        // The meal's Undo takes the groceries along, so both come back or
        // neither does (APP-2023); without one, only the groceries go back.
        const undo =
          taken.length === 0
            ? meal.undo
            : meal.undo
              ? () => meal.undo?.(taken)
              : () => {
                  putBack({ groupSlug, taken }).catch(() => onDone(words.failed))
                }
        onDone(skipped > 0 ? words.changed : words.done, undo)
      })
      .catch(() => onDone(words.failed, meal.undo))
      .finally(onClose)
  }

  return (
    <Dialog
      title={plural(locale, offer.length, words.title)}
      onClose={onClose}
      actions={
        <div className="flex w-full flex-wrap gap-2 *:flex-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className={buttonClass.secondary}
          >
            {words.keep}
          </button>
          <button
            type="button"
            disabled={busy || chosen.length === 0}
            onClick={submit}
            className={buttonClass.primary}
          >
            {busy ? t.common.actions.working : plural(locale, chosen.length, words.remove)}
          </button>
        </div>
      }
    >
      <p className="m-0 text-subhead text-[var(--muted)]">
        {fmt(words.body, { title: meal.title })}
      </p>
      {/* Capped and scrolling, so the dialog stays short enough to leave
          the meal's Undo notice at the bottom of the screen clear. */}
      <fieldset className="m-0 max-h-[min(45dvh,24rem)] overflow-y-auto rounded-[var(--radius-control)] border-0 bg-[var(--ground)] px-3 py-0">
        <legend className="sr-only">{plural(locale, offer.length, words.title)}</legend>
        {offer.map((item) => {
          const on = !kept.has(item.taskId)
          const change =
            item.change.kind === 'remove'
              ? words.removes
              : fmt(words.less, { from: amountOrOne(item), to: amountOrOne(item.change.to) })
          const amount = item.change.kind === 'remove' ? amountText(item) : null
          return (
            <label
              key={item.taskId}
              className="flex min-h-[var(--size-row-min)] cursor-pointer items-center gap-3 py-2 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
            >
              <input
                type="checkbox"
                checked={on}
                disabled={busy}
                onChange={() => toggle(item.taskId)}
                className="size-5 shrink-0 accent-[var(--accent-text)]"
              />
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-body ${
                    on ? 'font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {item.title}
                </span>
                <span className="block text-footnote text-[var(--muted)]">{change}</span>
              </span>
              {amount ? (
                <span
                  className={`shrink-0 text-subhead font-bold tabular-nums ${
                    on ? 'text-[var(--ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {amount}
                </span>
              ) : null}
            </label>
          )
        })}
      </fieldset>
    </Dialog>
  )
}
