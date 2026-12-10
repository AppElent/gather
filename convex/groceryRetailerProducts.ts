/**
 * The store product a Group chose for a grocery name (APP-1185,
 * `designs/groceries/APP-1091-data-model.md`): "melk" is this milk at Albert
 * Heijn, on every list of the Group. Group content: any Member reads and
 * changes it. The store's login never comes here; it stays on the phone.
 */
import { groceryKey } from '@gather/core/groceries'
import { ConvexError, v } from 'convex/values'
import type { Id } from './_generated/dataModel'
import { mutation, type QueryCtx, query } from './_generated/server'
import { groceryRetailerValidator } from './lib/groceryFields'
import { requireGroupBySlug } from './lib/groupAccess'

/** Most names one `get` looks up; a longer list gets its first ones. */
export const RETAILER_PRODUCT_NAMES_MAX = 500
const NAME_MAX = 200
const TITLE_MAX = 300
const UNIT_SIZE_MAX = 100

type Retailer = typeof groceryRetailerValidator.type

async function rowOf(
  ctx: QueryCtx,
  groupId: Id<'groups'>,
  retailer: Retailer,
  name: string,
) {
  return await ctx.db
    .query('groceryRetailerProducts')
    .withIndex('by_group_retailer_name', (q) =>
      q.eq('groupId', groupId).eq('retailer', retailer).eq('name', name),
    )
    .unique()
}

/**
 * The Group's chosen products for these item titles, one answer per name that
 * has one. `name` is the `groceryKey`, which the phone matches its items by.
 */
export const get = query({
  args: {
    groupSlug: v.string(),
    retailer: groceryRetailerValidator,
    titles: v.array(v.string()),
  },
  returns: v.array(
    v.object({
      name: v.string(),
      productId: v.number(),
      title: v.string(),
      unitSize: v.string(),
      /** Who chose it; null for an account that is gone. */
      chosenBy: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const names = [...new Set(args.titles.map(groceryKey))]
      .filter(Boolean)
      .slice(0, RETAILER_PRODUCT_NAMES_MAX)
    const rows = await Promise.all(
      names.map((name) => rowOf(ctx, group._id, args.retailer, name)),
    )
    const people = new Map<Id<'users'>, string | null>()
    const products = []
    for (const row of rows) {
      if (!row) continue
      if (!people.has(row.updatedBy))
        people.set(
          row.updatedBy,
          (await ctx.db.get(row.updatedBy))?.name ?? null,
        )
      products.push({
        name: row.name,
        productId: row.productId,
        title: row.title,
        unitSize: row.unitSize,
        chosenBy: people.get(row.updatedBy) ?? null,
      })
    }
    return products
  },
})

/** Choose a product for an item's name, over any earlier choice. */
export const set = mutation({
  args: {
    groupSlug: v.string(),
    retailer: groceryRetailerValidator,
    /** The item's title; its `groceryKey` is what is kept. */
    itemTitle: v.string(),
    productId: v.number(),
    title: v.string(),
    unitSize: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const name = groceryKey(args.itemTitle)
    const title = args.title.trim()
    const unitSize = args.unitSize.trim()
    if (
      !name ||
      name.length > NAME_MAX ||
      !title ||
      title.length > TITLE_MAX ||
      unitSize.length > UNIT_SIZE_MAX ||
      !Number.isSafeInteger(args.productId) ||
      args.productId <= 0
    )
      throw new ConvexError('That is not a product')
    const chosen = {
      productId: args.productId,
      title,
      unitSize,
      updatedBy: user._id,
      updatedAt: Date.now(),
    }
    const row = await rowOf(ctx, group._id, args.retailer, name)
    if (row) await ctx.db.patch(row._id, chosen)
    else
      await ctx.db.insert('groceryRetailerProducts', {
        groupId: group._id,
        retailer: args.retailer,
        name,
        ...chosen,
      })
    return null
  },
})

/** Back to plain text for an item's name. Nothing chosen is fine. */
export const remove = mutation({
  args: {
    groupSlug: v.string(),
    retailer: groceryRetailerValidator,
    itemTitle: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const row = await rowOf(
      ctx,
      group._id,
      args.retailer,
      groceryKey(args.itemTitle),
    )
    if (row) await ctx.db.delete(row._id)
    return null
  },
})
