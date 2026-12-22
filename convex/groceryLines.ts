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
  type GroceryAddLine,
  type GroceryAisle,
  groceryLineText,
  isGroceryQuantity,
  mealSharesNote,
  mergeMealShares,
  newShares,
  pendingItemId,
  planGroceryAdds,
  roundGroceryQuantity,
  sharesOnto,
} from '@gather/core/groceries'
import { ConvexError, type Infer, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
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
const ADD_LINES_MAX = 100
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
         * item keeps them, so a meal taken off the plan takes its share off.
         * A meal of another Group, or one gone, is left out.
         */
        meals: v.optional(v.array(groceryMealShareValidator)),
      }),
    ),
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
    const lines: Array<CheckedLine & { meals?: MealShare[] }> = await Promise.all(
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
    const plans = planGroceryAdds(
      items.map((item) => ({
        id: item._id,
        title: item.title,
        quantity: item.quantity,
        unit: item.unit,
        done: item.done,
        ...(item.mealShares ? { meals: item.mealShares } : {}),
      })),
      lines,
    )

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
    // Top-up rows of this add for the same item and meals ask together, as
    // in the plan: a recipe naming eggs twice records both rows' eggs.
    const asked = new Map<string, MealShare[]>()
    for (const [index, plan] of plans.entries()) {
      const row = lines[index]
      const target =
        plan.kind === 'covered'
          ? plan.by
          : plan.kind === 'merge'
            ? plan.into
            : pendingItemId(index)
      const askedKey =
        row.topUp && row.meals?.length && target
          ? `${target}|${row.meals.map((meal) => meal.mealId).sort().join(' ')}`
          : null
      const earlier = askedKey ? asked.get(askedKey) : undefined
      const line =
        earlier && row.meals
          ? {
              ...row,
              meals: (mergeMealShares(earlier, row.meals, 'add') ?? row.meals) as MealShare[],
            }
          : row
      if (askedKey && line.meals) asked.set(askedKey, line.meals)
      const note = line.source ?? source
      if (plan.kind === 'covered') {
        covered++
        // These meals' shares say how much they want now, even when the list
        // already had it.
        const task = line.meals?.length
          ? await ctx.db.get(inserted.get(plan.by) ?? (plan.by as Id<'tasks'>))
          : null
        // Only meals new to the item: a share it has stays as it is, so a
        // covered row asking for less never leaves an amount nobody wants.
        const fresh = task
          ? (newShares(task.mealShares, line.meals) as MealShare[])
          : []
        if (task && fresh.length)
          await ctx.db.patch(task._id, sharesPatch(task, { ...line, meals: fresh }, undefined))
        continue
      }
      if (plan.kind === 'merge') {
        const taskId = inserted.get(plan.into) ?? (plan.into as Id<'tasks'>)
        const task = await ctx.db.get(taskId)
        if (!task) continue
        await ctx.db.patch(taskId, {
          quantity: plan.to.quantity,
          unit: plan.to.unit,
          ...sharesPatch(task, line, note),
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
      const taskId = await ctx.db.insert('tasks', {
        listId: args.listId,
        title: line.title,
        done: false,
        createdBy: user._id,
        order: order++,
        category: grocery.aisle,
        ...(line.quantity !== undefined ? { quantity: line.quantity } : {}),
        ...(line.unit !== undefined ? { unit: line.unit } : {}),
        ...(line.meals?.length ? { mealShares: line.meals, mealMade: true } : {}),
        ...((mealSharesNote(line.meals) ?? note)
          ? { notes: mealSharesNote(line.meals) ?? note }
          : {}),
      })
      await askAiOnce(ctx, group._id, grocery, taskId)
      inserted.set(pendingItemId(index), taskId)
      added++
    }
    return { added, merged, covered }
  },
})

type MealShare = Infer<typeof groceryMealShareValidator>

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
      ...(label ? { label } : {}),
      ...(share.quantity !== undefined
        ? { quantity: roundGroceryQuantity(share.quantity) }
        : {}),
      ...(share.unit !== undefined ? { unit: share.unit } : {}),
    })
  }
  return kept
}

/**
 * An item's meal shares once `line` lands on it, and its note: a note the
 * meals wrote follows them, one the person wrote stays.
 */
function sharesPatch(
  task: Doc<'tasks'>,
  line: { topUp?: boolean; meals?: MealShare[] },
  note: string | undefined,
): Partial<Doc<'tasks'>> {
  const mealShares = line.meals?.length
    ? (sharesOnto(
        task.mealShares,
        line.meals,
        line.topUp ? 'replace' : 'add',
      ) as MealShare[] | undefined)
    : undefined
  // No share landed (no meals, or an amountless line on an item typed by
  // hand): the item, its note included, stays the person's.
  if (!mealShares?.length) return note && !task.notes ? { notes: note } : {}
  const ownNote = !task.notes || task.notes === mealSharesNote(task.mealShares)
  const notes = ownNote ? (mealSharesNote(mealShares) ?? note) : undefined
  return {
    mealShares,
    ...(notes && notes !== task.notes ? { notes } : {}),
  }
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
