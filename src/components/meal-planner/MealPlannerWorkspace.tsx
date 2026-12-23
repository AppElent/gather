import { addDays } from '@gather/core/civil-date'
import { offerAfterHandover, offerAfterReplace, type ReplacedMeal } from '@gather/core/groceries'
import type { MealSlot } from '@gather/core/meal-planner'
import { storedWishes } from '@gather/core/week-menu-plan'
import { useQuery } from 'convex/react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useMessages } from '../../lib/i18n'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { type Draft, openDrafts, type WeekData, weekShown } from './data'
import {
  MealGroceriesDialog,
  type PlannedMealRef,
  WeekGroceriesDialog,
} from './GroceriesDialogs'
import type { GroceriesOffMeal } from './GroceriesOffDialog'
import { useMealPlannerNotices } from './MealPlannerNotices'
import { PickDialog } from './PickDialog'
import { PlanDialog } from './PlanDialog'
import { SwapDialog, type SwapTarget } from './SwapDialog'
import { useMealActions } from './useMealActions'

type OpenDialog =
  | {
      kind: 'pick'
      date: string
      slot: MealSlot
      replacing?: Id<'plannedDinners'>
      /** The replaced dish, whose groceries are offered after (APP-2021). */
      offer?: GroceriesOffMeal
      /**
       * From Choose yourself over what Kies left (APP-2023): the dish before
       * Kies, and the dish Kies left (`holds`), for Pick to settle which
       * groceries to offer. Over a proposal there was no dish before Kies.
       */
      handed?: { meal?: GroceriesOffMeal; holds: string }
    }
  /** Plan my week; `only` from "Plan these" (APP-1260). */
  | { kind: 'plan'; only?: string[] }
  | ({ kind: 'swap' } & SwapTarget)
  | { kind: 'groceries' }
  | {
      kind: 'meal-groceries'
      recipeId: Id<'recipes'>
      servings: number
      /** The planned meal the groceries are for (APP-1990). */
      meal: PlannedMealRef
    }

interface Workspace {
  /** The week for a link to the week page: absent for the current one. */
  week: string | undefined
  from: string
  to: string
  today: string
  current: string
  data: WeekData | undefined
  /** Absent while loading. */
  drafts: Draft[] | undefined
  actions: ReturnType<typeof useMealActions>
  open: (dialog: OpenDialog) => void
  /** A dialog covers the page. */
  covered: boolean
}

const WorkspaceContext = createContext<Workspace | null>(null)

export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext)
  if (!workspace) throw new Error('Meal planner workspace is missing')
  return workspace
}

/** The week's data and the dialogs, for the week page and a record's own page. */
export function MealPlannerWorkspace({
  week,
  children,
}: {
  week: string | undefined
  children: ReactNode
}) {
  const group = useRequiredCurrentGroup()
  // A Group switch starts over.
  return (
    <WorkspaceOf key={group.slug} week={week}>
      {children}
    </WorkspaceOf>
  )
}

function WorkspaceOf({
  week: asked,
  children,
}: {
  week: string | undefined
  children: ReactNode
}) {
  const group = useRequiredCurrentGroup()
  const words = useMessages().mealPlanner
  const { show, offerGroceries, cover } = useMealPlannerNotices()
  const { today, current, from, to } = weekShown(asked, group.timeZone)
  const week = from === current ? undefined : from
  const data = useQuery(api.mealPlan.week, { groupSlug: group.slug, from, to })
  const list = useQuery(api.mealPlanDrafts.list, {
    groupSlug: group.slug,
    weekStart: from,
  })
  const drafts = useMemo(
    () => (data && list ? openDrafts(data, list) : undefined),
    [data, list],
  )
  // The layout asks, not this workspace: a meal's own page is gone by the
  // time its removal is done.
  const actions = useMealActions(from, (meal) => offerGroceries(meal))
  // A dialog belongs to its week: another week has none open.
  const [opened, setOpened] = useState<{
    from: string
    dialog: OpenDialog
  } | null>(null)
  const dialog = opened?.from === from ? opened.dialog : null
  const open = (next: OpenDialog) => setOpened({ from, dialog: next })
  const close = useCallback(() => setOpened(null), [])
  // The layout holds a late groceries prompt until no dialog is open (APP-2021).
  useEffect(() => {
    cover(dialog)
    return () => cover(null)
  }, [dialog, cover])
  /**
   * The old dish's groceries, once another dish holds its place: the one the
   * server says it replaced (APP-2023); `from` let it go.
   */
  const offerAfter = (
    shown: GroceriesOffMeal | undefined,
    dish: string,
    was: ReplacedMeal | null,
    from: OpenDialog,
    undo?: GroceriesOffMeal['undo'],
  ) => {
    const meal = offerAfterReplace(shown, dish, was)
    if (meal) offerGroceries({ ...meal, undo }, from)
  }
  /** The meal shown, or over a proposal the dinner a Kies put there: `was` names its dish. */
  const shownOr = (shown: GroceriesOffMeal | undefined, meal: Id<'plannedDinners'> | undefined) =>
    shown ?? (meal ? { id: meal, dish: '', title: '' } : undefined)

  return (
    <WorkspaceContext
      value={{ week, from, to, today, current, data, drafts, actions, open, covered: dialog !== null }}
    >
      {children}
      {data && dialog?.kind === 'pick' ? (
        <PickDialog
          date={dialog.date}
          slot={dialog.slot}
          replacing={dialog.replacing}
          week={data}
          onClose={close}
          onReplaced={(dish, was) => {
            const { handed } = dialog
            if (!handed?.meal) {
              // Over a proposal: only a member's dish that Pick replaced.
              if (handed && was?.dish === handed.holds) return
              return offerAfter(shownOr(dialog.offer, dialog.replacing), dish, was, dialog)
            }
            const meal = offerAfterHandover(handed.meal, handed.holds, dish, was)
            // Pick's dish is in the slot now: the swap's Undo has nothing left to undo.
            if (meal) offerGroceries({ ...meal, undo: undefined }, dialog)
          }}
          onLeft={() => {
            if (dialog.handed?.meal) offerGroceries(dialog.handed.meal, dialog)
          }}
        />
      ) : null}
      {data && list && dialog?.kind === 'plan' ? (
        <PlanDialog
          key={dialog.only?.join(',') ?? 'week'}
          weekStart={from}
          data={data}
          only={dialog.only}
          stored={storedWishes(list)}
          onClose={close}
          onPlanned={(outcome) => {
            close()
            if (outcome.status === 'empty') show({ message: words.plan.empty })
            // Nothing fitted: the open proposal, if any, stays as it was.
            else if (outcome.count === 0)
              show({ message: words.plan.nothingFits })
          }}
          onChooseYourself={(date, slot) => open({ kind: 'pick', date, slot })}
        />
      ) : null}
      {data && dialog?.kind === 'swap' ? (
        <SwapDialog
          {...dialog}
          data={data}
          onClose={close}
          onChooseYourself={(replacing, replacedBy, was, undo) => {
            // Another dish already took the meal's place: Pick settles which
            // groceries to offer once its own write says what it replaced.
            const handedOffer =
              replacedBy !== undefined
                ? offerAfterReplace(shownOr(dialog.offer, replacing), replacedBy, was ?? null)
                : null
            open({
              kind: 'pick',
              date: dialog.date,
              slot: dialog.slot,
              replacing,
              offer: replacing && !handedOffer ? dialog.offer : undefined,
              ...(replacedBy && (handedOffer || !dialog.offer)
                ? { handed: { meal: handedOffer ? { ...handedOffer, undo } : undefined, holds: replacedBy } }
                : {}),
            })
          }}
          onReplaced={(dish, was, meal, undo) =>
            offerAfter(shownOr(dialog.offer, meal), dish, was, dialog, undo)
          }
        />
      ) : null}
      {data && dialog?.kind === 'groceries' ? (
        <WeekGroceriesDialog data={data} weekStart={from} onClose={close} />
      ) : null}
      {dialog?.kind === 'meal-groceries' ? (
        <MealGroceriesDialog
          recipeId={dialog.recipeId}
          servings={dialog.servings}
          meal={dialog.meal}
          onClose={close}
        />
      ) : null}
    </WorkspaceContext>
  )
}

/** The seven days of the week shown. */
export function useWeekDays(): string[] {
  const { from } = useWorkspace()
  return useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(from, index)),
    [from],
  )
}
