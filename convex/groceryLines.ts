/**
 * Lines from a recipe (and later the week menu, APP-321) onto a grocery list
 * (APP-312, `designs/groceries/README.md` section 5).
 *
 * The phone reads each line with the local parser first (`@gather/core`
 * `readIngredientLine`) and keeps what it read; `read` is the AI fallback for
 * the lines it could not, one call against the person's daily cap. `add`
 * merges the lines into the open items already on the list (same name,
 * compatible unit: the amounts add up) and adds the rest, each carrying the
 * source as its note. The server never parses titles itself, so the phone
 * stays the one place a line becomes an amount (APP-309).
 */

import {
  GROCERY_ADD_LINES_MAX,
  type GroceryAddLine,
  type GroceryAisle,
  groceryLineText,
  isGroceryQuantity,
  mealDish,
  mealSharesNote,
  pendingItemId,
  planGroceryAddsWithShares,
  roundGroceryQuantity,
  sameMeal,
} from '@gather/core/groceries'
import { ConvexError, type Infer, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import {
  action,
  type MutationCtx,
  mutation,
  query,
} from './_generated/server'
import { DAILY_AI_CALLS } from './lib/aiUsage'
import { anthropicApiKey } from './lib/anthropic'
import {
  askAiOnce,
  isGroceryList,
  recentHistory,
  recentListItems,
  recogniseGroceryTitle,
} from './lib/groceryCategories'
import {
  groceryAisleValidator,
  groceryMealShareValidator,
  groceryUnitValidator,
} from './lib/groceryFields'
import {
  AI_LINE_LENGTH_MAX,
  AI_LINES_MAX,
  readGroceryLinesWithAi,
} from './lib/groceryLinesAi'
import { requireInGroup } from './lib/groupAccess'
import { followMadeNote, noteEditedByHand } from './lib/mealGroceries'
import { requireIdentity } from './lib/sharing'

const aiReadLineValidator = v.object({
  name: v.string(),
  quantity: v.optional(v.number()),
  unit: v.optional(groceryUnitValidator),
})

const readResultValidator = v.union(
  v.object({
    status: v.literal('read'),
    used: v.number(),
    limit: v.number(),
    lines: v.array(v.union(aiReadLineValidator, v.null())),
  }),
  v.object({ status: v.literal('limit'), limit: v.number() }),
  v.object({ status: v.literal('unavailable') }),
)

/**
 * The lines the local parser could not read, read by the AI in one call that
 * counts against the person's daily cap. Over the cap, or without an answer,
 * nothing is read and the phone adds those lines as plain text.
 */
export const read = action({
  args: { lines: v.array(v.string()) },
  returns: readResultValidator,
  // Annotated: an action that runs an internal function would otherwise infer
  // its type from the generated api that includes it.
  handler: async (ctx, args): Promise<Infer<typeof readResultValidator>> => {
    const identity = await requireIdentity(ctx)
    const lines = args.lines
      .slice(0, AI_LINES_MAX)
      .map((line) => line.trim().slice(0, AI_LINE_LENGTH_MAX))
    if (lines.length === 0 || lines.some((line) => !line))
      throw new ConvexError('Nothing to read')
    const apiKey = anthropicApiKey()
    if (!apiKey) return { status: 'unavailable' as const }
    const used: number | null = await ctx.runMutation(internal.aiUsage.takeCounted, {
      clerkId: identity.subject,
    })
    if (used === null) return { status: 'limit' as const, limit: DAILY_AI_CALLS }
    const answer = await readGroceryLinesWithAi(lines, apiKey)
    if (!answer) return { status: 'unavailable' as const }
    return { status: 'read' as const, used, limit: DAILY_AI_CALLS, lines: answer }
  },
})

/** Titles one `aisles` call may ask about: a week of lines, with room. */
const AISLE_TITLES_MAX = 200
/** Longest title `aisles` reads; the rest is cut, as `add` refuses a longer one. */
const AISLE_TITLE_LENGTH_MAX = 500

/**
 * The aisle each title would get if it were added to this grocery list now:
 * `recogniseGroceryTitle`, the one `add` and the list use, so the Group's own
 * choices and the list's history win over the bundled dictionary (APP-423).
 * The week sheet groups its rows by it. Answers by position; a title nothing
 * knows is `other`. Reads only, so it asks the AI nothing and counts nothing.
 */
export const aisles = query({
  args: {
    groupSlug: v.string(),
    listId: v.id('taskLists'),
    titles: v.array(v.string()),
  },
  returns: v.array(groceryAisleValidator),
  handler: async (ctx, args) => {
    // Refuse before reading anything: the list and the Group are not looked up
    // for a question that is too big.
    if (args.titles.length > AISLE_TITLES_MAX)
      throw new ConvexError('Too many titles at once')
    const {
      group,
      doc: list,
    } = await requireInGroup(ctx, args.groupSlug, args.listId, 'List not found')
    if (!isGroceryList(group, list))
      throw new ConvexError('This is not a grocery list')
    // Cut up front and ask each distinct title once; answers go back by
    // position, so a repeated title costs one lookup.
    const titles = args.titles.map((title) => title.slice(0, AISLE_TITLE_LENGTH_MAX))
    const history = recentHistory(await recentListItems(ctx, args.listId))
    const aisleOf = new Map<string, GroceryAisle>()
    for (const title of titles)
      if (!aisleOf.has(title))
        aisleOf.set(
          title,
          (await recogniseGroceryTitle(ctx, group._id, title, history)).aisle,
        )
    return titles.map((title) => aisleOf.get(title) ?? 'other')
  },
})

/** Lines one add may carry: a long recipe, or a week of them. */
const ADD_LINES_MAX = GROCERY_ADD_LINES_MAX
/** A source label ("Shakshuka met feta") as the list's meta shows it. */
const SOURCE_LENGTH_MAX = 120

/**
 * Put lines on a grocery list: each merges into the open item with the same
 * name whose amount it adds up with, or is added at the end with its aisle.
 * A new item carries `source` as its note, and so does a merged one that had
 * none, so the list says which recipe it is for.
 */
export const add = mutation({
  args: {
    groupSlug: v.string(),
    listId: v.id('taskLists'),
    source: v.optional(v.string()),
    lines: v.array(
      v.object({
        title: v.string(),
        quantity: v.optional(v.number()),
        unit: v.optional(groceryUnitValidator),
        /**
         * The week menu (APP-321): bring the list up to this amount rather
         * than add it, so a second run for the same week adds only what is
         * missing (`planGroceryAdds`).
         */
        topUp: v.optional(v.boolean()),
        /** This line's own source ("Shakshuka di, Tacos do"), over `source`. */
        source: v.optional(v.string()),
        /**
         * The planned meals it is for and how much each asks (APP-1990): the
         * item keeps them, so a meal taken off the plan can offer its share back
         * (APP-2021).
         * A meal of another Group, or one gone, is left out.
         */
        meals: v.optional(v.array(groceryMealShareValidator)),
      }),
    ),
    /**
     * Only record which meals want items already on the list (a sheet closed
     * with nothing to add, APP-2020): a line the list no longer covers (taken
     * off or checked off meanwhile) is skipped, never added or grown.
     */
    sharesOnly: v.optional(v.boolean()),
  },
  returns: v.object({
    added: v.number(),
    merged: v.number(),
    /** Top-up lines the list already had enough of. */
    covered: v.number(),
  }),
  handler: async (ctx, args) => {
    const {
      user,
      group,
      doc: list,
    } = await requireInGroup(ctx, args.groupSlug, args.listId, 'List not found')
    if (list.provider !== 'local') throw new ConvexError('This list is read-only')
    if (!isGroceryList(group, list))
      throw new ConvexError('This is not a grocery list')
    if (args.lines.length > ADD_LINES_MAX)
      throw new ConvexError('Too many lines at once')
    const checked: Array<CheckedLine & { meals?: MealShare[] }> = await Promise.all(
      args.lines.map(async (line) => ({
        ...checkedLine(line),
        ...(line.meals
          ? { meals: await groupMealShares(ctx, group._id, line.meals) }
          : {}),
      })),
    )
    const source = sourceLabel(args.source)

    const items = await ctx.db
      .query('tasks')
      .withIndex('by_list', (q) => q.eq('listId', args.listId))
      .collect()
    const listed = items.map((item) => ({
      id: item._id,
      title: item.title,
      quantity: item.quantity,
      unit: item.unit,
      done: item.done,
      ...(item.mealShares ? { meals: item.mealShares } : {}),
    }))
    // Shares only: the lines the list still covers, planned on their own.
    const first = args.sharesOnly ? planGroceryAddsWithShares(listed, checked).plans : []
    const lines = args.sharesOnly
      ? checked.filter((_, index) => first[index].kind === 'covered')
      : checked
    const { plans, shares } = planGroceryAddsWithShares(listed, lines)

    const recent = recentHistory(await recentListItems(ctx, args.listId))
    const last = await ctx.db
      .query('tasks')
      .withIndex('by_list_and_order', (q) => q.eq('listId', args.listId))
      .order('desc')
      .first()
    let order = last ? last.order + 1 : 0
    const inserted = new Map<string, Id<'tasks'>>()
    let added = 0
    let merged = 0
    let covered = 0
    for (const [index, plan] of plans.entries()) {
      if (args.sharesOnly && plan.kind !== 'covered') continue
      const line = lines[index]
      const note = line.source ?? source
      if (plan.kind === 'covered') {
        covered++
        continue
      }
      if (plan.kind === 'merge') {
        const taskId = inserted.get(plan.into) ?? (plan.into as Id<'tasks'>)
        const task = await ctx.db.get(taskId)
        if (!task) continue
        const writesNote = !line.meals?.length && !!note && !task.notes
        // Newer than what any pending Undo of taking groceries off gives it (APP-2034).
        if (writesNote) await noteEditedByHand(ctx, group._id, taskId)
        await ctx.db.patch(taskId, {
          quantity: plan.to.quantity,
          unit: plan.to.unit,
          // The item and its note stay the person's when no meal asked.
          // The person's own line: their note.
          ...(writesNote ? { notes: note, noteByHand: true } : {}),
          // An amount no meal asked for: the item is partly the person's.
          ...(task.mealMade && !line.meals?.length ? { mealMade: undefined } : {}),
        })
        merged++
        continue
      }
      const grocery = await recogniseGroceryTitle(
        ctx,
        group._id,
        groceryLineText(line.title, line.quantity, line.unit),
        recent,
      )
      const meals = labeledNow(shares.get(pendingItemId(index)) as MealShare[] | undefined)
      const notes = mealSharesNote(meals) ?? note
      const taskId = await ctx.db.insert('tasks', {
        listId: args.listId,
        title: line.title,
        done: false,
        createdBy: user._id,
        order: order++,
        category: grocery.aisle,
        ...(line.quantity !== undefined ? { quantity: line.quantity } : {}),
        ...(line.unit !== undefined ? { unit: line.unit } : {}),
        ...(meals?.length ? { mealShares: meals, mealMade: true } : {}),
        ...(notes ? { notes } : {}),
      })
      await askAiOnce(ctx, group._id, grocery, taskId)
      inserted.set(pendingItemId(index), taskId)
      added++
    }
    // What each item's meals want now, rows of the same meal added up
    // (APP-1990). An item that carries its meals' note gets the new one.
    const before = new Map(items.map((item) => [item._id as string, item]))
    // Shares only: an item only covered lines name, never one a line would grow.
    const coveredBy = new Set(plans.flatMap((plan) => (plan.kind === 'covered' ? [plan.by] : [])))
    for (const [id, given] of shares) {
      const item = before.get(id)
      if (!item) continue
      const meals = labeledNow(given as MealShare[], item.mealShares, item.noteByHandAt)
      if (args.sharesOnly && !coveredBy.has(id)) continue
      const task = await ctx.db.get(item._id)
      if (!task) continue
      // Text the person typed stays theirs, also reading as a label, and
      // so does a note a line of theirs wrote just now (APP-2034).
      const ownNote =
        !task.notes || (task.notes === mealSharesNote(task.mealShares) && !task.noteByHand)
      const notes = ownNote ? mealSharesNote(meals) : undefined
      const writesNote = !!notes && notes !== task.notes
      // The meals' note, written now: no pending Undo brings an older one over it.
      if (writesNote) await followMadeNote(ctx, group, task._id, notes, true)
      await ctx.db.patch(task._id, {
        mealShares: meals as MealShare[],
        ...(writesNote ? { notes, noteByHand: undefined } : {}),
      })
    }
    return { added, merged, covered }
  },
})

type MealShare = Infer<typeof groceryMealShareValidator>

/**
 * `meals` with their labels' history (APP-2034). A share of a meal `had` has
 * no share of yet is added now, and so is its label: a note the person wrote
 * or cleared before keeps it. A meal's share it had keeps its history, also
 * when a new amount takes its place. A label a hand note at `handAt` took
 * off stays off; a meal added after that note may still bring its first one.
 */
function labeledNow(meals: MealShare[], had?: readonly MealShare[], handAt?: number): MealShare[]
function labeledNow(
  meals: MealShare[] | undefined,
  had?: readonly MealShare[],
  handAt?: number,
): MealShare[] | undefined
function labeledNow(
  meals: MealShare[] | undefined,
  had: readonly MealShare[] = [],
  handAt?: number,
): MealShare[] | undefined {
  const now = Date.now()
  return meals?.map((share): MealShare => {
    const { label, labeledAt: _, ...rest } = share
    const before = had.find((each) => sameMeal(each, share))
    // A share without a label needs the time only on an item with a hand note.
    const at = before ? before.labeledAt : label || handAt !== undefined ? now : undefined
    const withAt = at !== undefined ? { labeledAt: at } : {}
    if (!label) return { ...rest, ...withAt }
    if (!before || before.label) return { ...rest, label, ...withAt }
    // Unlabeled since before the person's note: the note took its label off.
    const muted = handAt !== undefined && !(before.labeledAt !== undefined && before.labeledAt >= handAt)
    return muted ? { ...rest, ...withAt } : { ...rest, label, labeledAt: now }
  })
}

/** Shares on one line, at most a week of a Group's meals. */
const LINE_MEALS_MAX = 21

/**
 * A line's meal shares that name a meal of this Group, with a label cut to
 * a note's length: a meal of another Group, or one gone, is no share.
 */
async function groupMealShares(
  ctx: MutationCtx,
  groupId: Id<'groups'>,
  shares: readonly MealShare[],
): Promise<MealShare[]> {
  if (shares.length > LINE_MEALS_MAX) throw new ConvexError('Too many meals on a line')
  const kept: MealShare[] = []
  for (const share of shares) {
    const meal = await ctx.db.get(share.mealId)
    if (!meal || meal.groupId !== groupId) continue
    if (share.quantity !== undefined && !isGroceryQuantity(share.quantity))
      throw new ConvexError('That is not an amount')
    const label = sourceLabel(share.label)
    kept.push({
      mealId: share.mealId,
      // The dish whose ingredients the sheet showed, so a swap can tell its
      // shares apart: a sheet still open on the old dish after a swap labels
      // them with the old dish, not the new one. Without one, the dish the
      // meal holds now (APP-2021).
      dish: share.dish !== undefined && isDish(share.dish) ? share.dish : mealDish(meal),
      ...(label ? { label } : {}),
      ...(share.quantity !== undefined
        ? { quantity: roundGroceryQuantity(share.quantity) }
        : {}),
      ...(share.unit !== undefined ? { unit: share.unit } : {}),
    })
  }
  return kept
}

/** A dish as `mealDish` writes it: `recipe:<id>`, `entry:<id>` or `none`. */
function isDish(dish: string) {
  return dish === 'none' || /^(recipe|entry):[a-z0-9]{1,64}$/.test(dish)
}

function sourceLabel(source: string | undefined) {
  return source?.trim().slice(0, SOURCE_LENGTH_MAX) || undefined
}

type CheckedLine = Omit<GroceryAddLine, 'meals'> & { source?: string }

/** A line as stored: a title, and an amount above zero and bounded. */
function checkedLine(line: CheckedLine): CheckedLine {
  const title = line.title.trim()
  if (!title || title.length > 500) throw new ConvexError('That is not an item')
  if (line.quantity !== undefined && !isGroceryQuantity(line.quantity))
    throw new ConvexError('That is not an amount')
  return {
    title,
    ...(line.quantity !== undefined
      ? { quantity: roundGroceryQuantity(line.quantity) }
      : {}),
    ...(line.unit !== undefined ? { unit: line.unit } : {}),
    ...(line.topUp ? { topUp: true } : {}),
    ...(sourceLabel(line.source) ? { source: sourceLabel(line.source) } : {}),
  }
}
