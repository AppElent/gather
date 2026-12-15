import {
  readSupplierRates,
  readSuppliers,
  validSupplierId,
} from '@gather/core/energy'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { action, internalQuery } from './_generated/server'
import { requireGroupBySlug } from './lib/groupAccess'
import { requireIdentity } from './lib/sharing'

export const checkMember = internalQuery({
  args: { groupSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { groupSlug }) => {
    await requireGroupBySlug(ctx, groupSlug)
    return null
  },
})

const failure = v.object({
  problem: v.union(v.literal('invalid'), v.literal('unavailable')),
})
async function lookup<T>(path: string, parse: (data: unknown) => T | null) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch('https://epexprijzen.nl/api/v1/' + path, {
      signal: controller.signal,
      redirect: 'error',
    })
    if (!response.ok) return { problem: 'unavailable' as const }
    const text = await response.text()
    if (text.length > 100000) return { problem: 'invalid' as const }
    try {
      return parse(JSON.parse(text)) ?? { problem: 'invalid' as const }
    } catch {
      return { problem: 'invalid' as const }
    }
  } catch {
    return { problem: 'unavailable' as const }
  } finally {
    clearTimeout(timer)
  }
}

export const list = action({
  args: { groupSlug: v.string() },
  returns: v.union(failure, v.array(v.object({ id: v.string(), name: v.string() }))),
  handler: async (ctx, args) => {
    await requireIdentity(ctx)
    await ctx.runQuery(internal.energySuppliers.checkMember, args)
    return lookup('providers', readSuppliers)
  },
})
export const rates = action({
  args: { groupSlug: v.string(), id: v.string() },
  returns: v.union(
    failure,
    v.object({ coefficient: v.number() }),
    v.object({
      rates: v.object({
        markup: v.number(),
        tax: v.number(),
        publishedMarkup: v.number(),
        publishedTax: v.number(),
      }),
    }),
  ),
  handler: async (ctx, { groupSlug, id }) => {
    await requireIdentity(ctx)
    await ctx.runQuery(internal.energySuppliers.checkMember, { groupSlug })
    if (!validSupplierId(id)) return { problem: 'invalid' as const }
    return lookup('prices/' + id + '/hourly', readSupplierRates)
  },
})
