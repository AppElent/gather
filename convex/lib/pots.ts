/**
 * The shapes the expense-pot tables and their functions agree on (ADR-0048,
 * `designs/shared-costs/APP-324-327-data-model.md`).
 *
 * Money is in euro cents (ADR-0040). Balances are never stored: they follow
 * from the expenses, through `potBalances` in `@gather/core/finance`.
 */

import {
  POT_CATEGORIES,
  POT_HISTORY_KINDS,
  POT_SPLIT_MODES,
} from '@gather/core/finance'
import { v } from 'convex/values'
import { literals } from './validators'

export const potCategoryValidator = literals(POT_CATEGORIES)
export const potSplitModeValidator = literals(POT_SPLIT_MODES)

export const potStatusValidator = v.union(
  v.literal('open'),
  v.literal('closed'),
)

/**
 * How an expense splits, frozen on save: every part's `owedCents` is worked
 * out (or, for exact amounts, checked) by the server, and they add up to the
 * expense's amount.
 */
export const potSplitValidator = v.object({
  mode: potSplitModeValidator,
  parts: v.array(
    v.object({
      participantId: v.id('potParticipants'),
      shares: v.optional(v.number()),
      owedCents: v.number(),
    }),
  ),
})

/** The split a client sends: `owedCents` only counts for exact amounts. */
export const potSplitInputValidator = v.object({
  mode: potSplitModeValidator,
  parts: v.array(
    v.object({
      participantId: v.id('potParticipants'),
      shares: v.optional(v.number()),
      owedCents: v.optional(v.number()),
    }),
  ),
})

export const potHistoryKindValidator = literals(POT_HISTORY_KINDS)

/** The fields of an expense a Member types. */
export const potExpenseInputFields = {
  description: v.string(),
  amountCents: v.number(),
  date: v.string(), // YYYY-MM-DD
  paidBy: v.id('potParticipants'),
  category: potCategoryValidator,
  split: potSplitInputValidator,
}
