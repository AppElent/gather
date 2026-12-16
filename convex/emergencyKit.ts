import { isIsoDate, isoDateIn } from '@gather/core/civil-date'
import { kitStock, validKitAmount } from '@gather/core/emergency-kit'
import { isGroceryQuantity } from '@gather/core/groceries'
import { type KitRefusalCode, kitRefusal } from '@gather/core/refusals'
import { ConvexError, type Infer, v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import {
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from './_generated/server'
import {
  isGroceryList,
  requireWritableGroceryList,
} from './lib/groceryCategories'
import { groceryUnitValidator } from './lib/groceryFields'
import { type ResolvedGroup, requireGroupBySlug } from './lib/groupAccess'
import {
  kitBatchFields,
  kitContents,
  kitItemFields,
  kitReceipt,
} from './lib/kitFields'
import { syncKitBatch, syncKitGroup } from './lib/kitReminders'
import { prepareTask } from './tasks'

function refuse(code: KitRefusalCode): never {
  throw new ConvexError(kitRefusal(code))
}

// Guard the size of one reactive household snapshot. Never calculate a shortage
// from truncated results, even if another writer is adding a batch concurrently.
const maxItems = 500
const maxBatches = 5000
async function itemsFor(ctx: QueryCtx, groupId: Id<'groups'>) {
  const rows = await ctx.db
    .query('kitItems')
    .withIndex('by_group', (q) => q.eq('groupId', groupId))
    .take(maxItems + 1)
  if (rows.length > maxItems) refuse('kitLimit')
  return rows
}
const address = { groupSlug: v.string(), expectedGroupId: v.id('groups') }

// A renamed household can release its old slug before a queued write arrives.
async function resolveKit(
  ctx: QueryCtx,
  args: { groupSlug: string; expectedGroupId: Id<'groups'> },
) {
  const scope = await requireGroupBySlug(ctx, args.groupSlug)
  if (scope.group._id !== args.expectedGroupId) refuse('kitMissing')
  return scope
}

function withdrawalDay(group: Doc<'groups'>, deviceZone: string) {
  const zone = group.timeZone ?? deviceZone
  if (!zone || zone.length > 100) refuse('kitZone')
  try {
    return isoDateIn(zone)(Date.now())
  } catch {
    refuse('kitZone')
  }
}
export const overview = query({
  args: address,
  returns: v.object({
    items: v.array(
      v.object({
        _id: v.id('kitItems'),
        _creationTime: v.number(),
        ...kitItemFields,
      }),
    ),
    batches: v.array(
      v.object({
        _id: v.id('kitBatches'),
        _creationTime: v.number(),
        ...kitBatchFields,
      }),
    ),
    lists: v.array(v.object({ _id: v.id('taskLists'), name: v.string() })),
    leadDays: v.number(),
    reminders: v.boolean(),
    timeZone: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    const { group, membership } = await resolveKit(ctx, args)
    const groupId = group._id
    const [items, batches, lists] = await Promise.all([
      itemsFor(ctx, groupId),
      ctx.db
        .query('kitBatches')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .take(maxBatches + 1),
      ctx.db
        .query('taskLists')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .take(1000),
    ])
    if (batches.length > maxBatches) refuse('kitLimit')
    return {
      items,
      batches,
      lists: lists
        .filter((l) => l.provider === 'local' && isGroceryList(group, l))
        .map(({ _id, name }) => ({ _id, name })),
      leadDays: group.kitLeadDays ?? 7,
      reminders: membership.kitReminders ?? false,
      timeZone: group.timeZone,
    }
  },
})

const itemId = v.id('kitItems')
const batchId = v.id('kitBatches')
const revision = v.number()
const commandValidator = v.union(
  v.object({
    kind: v.literal('create'),
    name: v.string(),
    unit: groceryUnitValidator,
    targetMilli: v.number(),
  }),
  v.object({
    kind: v.literal('target'),
    itemId,
    revision,
    targetMilli: v.number(),
  }),
  v.object({ kind: v.literal('add'), itemId, ...kitContents }),
  v.object({ kind: v.literal('correct'), batchId, revision, ...kitContents }),
  v.object({
    kind: v.literal('take'),
    deviceZone: v.string(),
    batchId,
    revision,
    quantityMilli: v.number(),
  }),
  v.object({
    kind: v.literal('list'),
    itemId,
    revision,
    shortageId: v.string(),
    listId: v.id('taskLists'),
  }),
)
type Command = Infer<typeof commandValidator>
const receiptValidator = v.object(kitReceipt)
type Receipt = Infer<typeof receiptValidator>

async function fingerprint(command: Command) {
  // Commands have only scalar fields. Retries may serialize them in a different order.
  const text = JSON.stringify(command, Object.keys(command).sort())
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  )
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}

function contents(
  command: Extract<Command, { kind: 'add' | 'correct' }>,
  item: Doc<'kitItems'>,
) {
  const { quantityMilli, dateKind, labelDay } = command
  const place = command.place?.trim() || undefined
  const dated = dateKind === 'bestBefore' || dateKind === 'useBy'
  if (
    !validKitAmount(quantityMilli, item.unit) ||
    (command.kind === 'add' && !quantityMilli) ||
    (place && place.length > 100) ||
    (dated
      ? !labelDay || !isIsoDate(labelDay) || labelDay < '1000-01-01'
      : labelDay !== undefined)
  )
    refuse('kitInvalid')
  return { quantityMilli, dateKind, labelDay, place }
}

async function apply(
  ctx: MutationCtx,
  { user, group }: ResolvedGroup,
  command: Command,
): Promise<Receipt> {
  const groupId = group._id
  if (command.kind === 'create') {
    const { unit, targetMilli } = command
    const name = command.name.trim()
    if (
      !name ||
      name.length > 100 ||
      !validKitAmount(targetMilli, unit) ||
      !targetMilli
    )
      refuse('kitInvalid')
    const items = await itemsFor(ctx, groupId)
    if (items.length >= maxItems) refuse('kitLimit')
    const key = (value: string) =>
      value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
    if (items.some((row) => row.unit === unit && key(row.name) === key(name)))
      refuse('kitDuplicate')
    const itemId = await ctx.db.insert('kitItems', {
      groupId,
      name,
      unit,
      targetMilli,
      revision: 1,
      shortageId: crypto.randomUUID(),
    })
    return { itemId, revision: 1 }
  }
  const batch = 'batchId' in command ? await ctx.db.get(command.batchId) : null
  if ('batchId' in command && batch?.groupId !== groupId) refuse('kitMissing')
  const id = 'itemId' in command ? command.itemId : batch?.itemId
  const item = id ? await ctx.db.get(id) : null
  if (!item || item.groupId !== groupId) refuse('kitMissing')
  if ('revision' in command && command.revision !== (batch ?? item).revision)
    refuse('kitConflict')
  const result: Receipt = { itemId: item._id, revision: item.revision + 1 }
  let targetMilli = item.targetMilli
  if (command.kind === 'target') {
    targetMilli = command.targetMilli
    if (!targetMilli || !validKitAmount(targetMilli, item.unit))
      refuse('kitInvalid')
  } else if (command.kind === 'add') {
    const rows = await ctx.db
      .query('kitBatches')
      .withIndex('by_group', (q) => q.eq('groupId', groupId))
      .take(maxBatches)
    if (rows.length >= maxBatches) refuse('kitLimit')
    result.batchId = await ctx.db.insert('kitBatches', {
      groupId,
      itemId: item._id,
      revision: 1,
      ...contents(command, item),
    })
  } else if (command.kind === 'take' || command.kind === 'correct') {
    if (!batch || batch.quantityMilli === 0) refuse('kitMissing')
    if (
      command.kind === 'take' &&
      (!validKitAmount(command.quantityMilli, item.unit) ||
        !command.quantityMilli ||
        command.quantityMilli > batch.quantityMilli ||
        (batch.labelDay &&
          batch.labelDay < withdrawalDay(group, command.deviceZone)))
    )
      refuse('kitInvalid')
    const change =
      command.kind === 'take'
        ? { quantityMilli: batch.quantityMilli - command.quantityMilli }
        : contents(command, item)
    await ctx.db.patch(batch._id, { ...change, revision: batch.revision + 1 })
    result.batchId = batch._id
  }
  const rows = await ctx.db
    .query('kitBatches')
    .withIndex('by_group_item', (q) =>
      q.eq('groupId', groupId).eq('itemId', item._id),
    )
    .take(maxBatches + 1)
  if (rows.length > maxBatches) refuse('kitLimit')
  const { missingMilli } = kitStock({ ...item, targetMilli }, rows)
  const shortageId = missingMilli
    ? (item.shortageId ?? crypto.randomUUID())
    : undefined
  let listedShortageId = shortageId ? item.listedShortageId : undefined
  if (command.kind === 'list') {
    if (
      !shortageId ||
      shortageId !== command.shortageId ||
      listedShortageId === shortageId
    )
      refuse('kitConflict')
    const list = await ctx.db.get(command.listId)
    if (!list || list.groupId !== groupId) refuse('kitMissing')
    requireWritableGroceryList(group, list)
    const quantity = missingMilli / 1000
    if (!isGroceryQuantity(quantity)) refuse('kitLimit')
    const insert = await prepareTask(
      ctx,
      { group, user, list },
      { listId: list._id, title: item.name, unit: item.unit, quantity },
    )
    result.taskId = await insert()
    listedShortageId = shortageId
  }
  await ctx.db.patch(item._id, {
    revision: result.revision,
    targetMilli,
    shortageId,
    listedShortageId,
  })
  if (result.batchId) await syncKitBatch(ctx, result.batchId)
  return result
}

export const save = mutation({
  args: {
    ...address,
    requestId: v.string(),
    command: commandValidator,
  },
  returns: receiptValidator,
  handler: async (ctx, args): Promise<Receipt> => {
    const { requestId, command } = args
    const scope = await resolveKit(ctx, args)
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId))
      refuse('kitInvalid')
    const groupId = scope.group._id
    const hash = await fingerprint(command)
    const previous = await ctx.db
      .query('kitCommands')
      .withIndex('by_group_request', (q) =>
        q.eq('groupId', groupId).eq('requestId', requestId),
      )
      .unique()
    if (previous) {
      if (previous.fingerprint !== hash) refuse('kitConflict')
      const { itemId, batchId, taskId, revision } = previous
      return { itemId, batchId, taskId, revision }
    }
    const result = await apply(ctx, scope, command)
    await ctx.db.insert('kitCommands', {
      groupId,
      requestId,
      fingerprint: hash,
      ...result,
    })
    return result
  },
})

export const settings = mutation({
  args: {
    ...address,
    leadDays: v.number(),
    reminders: v.boolean(),
    expectedLeadDays: v.number(),
    expectedReminders: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { group, membership } = await resolveKit(ctx, args)
    const { leadDays, reminders } = args
    if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > 365)
      refuse('kitInvalid')
    if (reminders && !group.timeZone) refuse('kitZone')
    const current = group.kitLeadDays ?? 7
    const enabled = membership.kitReminders ?? false
    if (current === leadDays && enabled === reminders) return null
    if (current !== args.expectedLeadDays || enabled !== args.expectedReminders)
      refuse('kitConflict')
    if (current !== leadDays)
      await ctx.db.patch(group._id, { kitLeadDays: leadDays })
    if (enabled !== reminders)
      await ctx.db.patch(membership._id, { kitReminders: reminders })
    await syncKitGroup(ctx, group._id)
    return null
  },
})
