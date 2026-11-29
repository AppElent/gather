/**
 * Writes a Saved scenario as a closed pot (APP-328, ADR-0048).
 *
 * The arithmetic is `potFromSavedSplit` in core: payments become expenses with
 * the frozen `owed` as their parts, and the frozen `transfers` become recorded
 * settlements. Every row carries the scenario's own author and moment, so the
 * pot reads as having been made when the split was saved.
 *
 * The scenario keeps its row and gets `potId`, which is what makes the
 * migration idempotent and lets installed phones still list it until the OTA
 * that drops `SplitScreen` (docs/migrations/README.md).
 */

import { dayIn } from '@gather/core/civil-date'
import { potFromSavedSplit } from '@gather/core/finance'
import type { WithoutSystemFields } from 'convex/server'
import { ConvexError } from 'convex/values'
import type { Doc, Id, TableNames } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/**
 * The one check worth making on a frozen result: it has to hand out exactly
 * what was paid. A scenario whose allocation does not add up is one that
 * invents or loses money every time anybody reads it.
 */
export function requireBalanced(args: {
  payments: { amountCents: number }[]
  owed: { amountCents: number }[]
  totalCents: number
}) {
  const paid = args.payments.reduce((sum, p) => sum + p.amountCents, 0)
  const owed = args.owed.reduce((sum, o) => sum + o.amountCents, 0)
  if (paid !== args.totalCents || owed !== args.totalCents)
    throw new ConvexError('A saved split has to add up to what was paid')
}

type Party = { userId?: string; name: string }

/** Whether a saved split's payments, owed and transfers net to zero for all. */
export function savedSplitSettles(scenario: {
  payments: { party: Party; amountCents: number }[]
  owed: { party: Party; amountCents: number }[]
  transfers: { from: Party; to: Party; amountCents: number }[]
}) {
  const net = new Map<string, number>()
  const add = (party: Party, cents: number) => {
    const key = party.userId ?? `name:${party.name}`
    net.set(key, (net.get(key) ?? 0) + cents)
  }
  for (const p of scenario.payments) add(p.party, p.amountCents)
  for (const o of scenario.owed) add(o.party, -o.amountCents)
  for (const t of scenario.transfers) {
    add(t.from, t.amountCents)
    add(t.to, -t.amountCents)
  }
  return [...net.values()].every((cents) => cents === 0)
}

type Track = <T extends TableNames>(id: Id<T>) => Id<T>

/** The closed pot for `scenario`, unless it already has one. */
export async function savedSplitPot(
  ctx: MutationCtx,
  scenario: Doc<'splitScenarios'>,
  track: Track = (id) => id,
): Promise<Id<'expensePots'>> {
  if (scenario.potId !== undefined) return scenario.potId
  const potId = await writeSavedSplitPot(ctx, scenario, track)
  await ctx.db.patch(scenario._id, { potId })
  return potId
}

/** A saved split as its closed pot; nothing is written to `splitScenarios`. */
export async function writeSavedSplitPot(
  ctx: MutationCtx,
  scenario: WithoutSystemFields<Doc<'splitScenarios'>>,
  track: Track = (id) => id,
): Promise<Id<'expensePots'>> {
  const group = await ctx.db.get(scenario.groupId)
  const author = await ctx.db.get(scenario.createdByUserId)
  const at = scenario.createdAt
  const by = {
    userId: scenario.createdByUserId,
    name: author?.name ?? scenario.payments[0]?.party.name ?? '',
  }
  const plan = potFromSavedSplit(scenario)

  const potId = track(
    await ctx.db.insert('expensePots', {
      groupId: scenario.groupId,
      name: scenario.name,
      status: 'closed',
      closedAt: at,
      createdBy: scenario.createdByUserId,
      createdAt: at,
    }),
  )
  const base = { groupId: scenario.groupId, potId }
  const participantIds: Id<'potParticipants'>[] = []
  for (const [order, party] of plan.participants.entries()) {
    participantIds.push(
      track(
        await ctx.db.insert('potParticipants', {
          ...base,
          party: {
            ...(party.userId !== undefined
              ? { userId: party.userId as Id<'users'> }
              : {}),
            name: party.name,
          },
          order,
        }),
      ),
    )
  }
  const date = dayIn(group?.timeZone)(at)
  for (const expense of plan.expenses) {
    track(
      await ctx.db.insert('potExpenses', {
        ...base,
        description: expense.label?.trim() || scenario.name,
        amountCents: expense.amountCents,
        date,
        paidBy: participantIds[expense.payer],
        category: 'other',
        split: {
          mode: expense.mode,
          parts: expense.parts.map((part) => ({
            participantId: participantIds[part.participant],
            owedCents: part.owedCents,
          })),
        },
        createdBy: scenario.createdByUserId,
        updatedBy: scenario.createdByUserId,
        updatedAt: at,
      }),
    )
  }
  for (const settlement of plan.settlements) {
    track(
      await ctx.db.insert('potSettlements', {
        ...base,
        from: participantIds[settlement.from],
        to: participantIds[settlement.to],
        amountCents: settlement.amountCents,
        createdBy: scenario.createdByUserId,
        createdAt: at,
      }),
    )
  }
  for (const kind of ['potCreated', 'closed'] as const) {
    track(
      await ctx.db.insert('potHistory', {
        ...base,
        at,
        by,
        kind,
        summary: scenario.name,
      }),
    )
  }
  return potId
}
