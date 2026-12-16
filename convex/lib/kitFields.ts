import { v } from 'convex/values'
import { groceryUnitValidator } from './groceryFields'

export const kitItemFields = {
  groupId: v.id('groups'),
  name: v.string(),
  unit: groceryUnitValidator,
  targetMilli: v.number(),
  revision: v.number(),
  shortageId: v.optional(v.string()),
  listedShortageId: v.optional(v.string()),
}
export const kitContents = {
  quantityMilli: v.number(),
  place: v.optional(v.string()),
  labelDay: v.optional(v.string()),
  dateKind: v.union(
    v.literal('bestBefore'),
    v.literal('useBy'),
    v.literal('unknown'),
    v.literal('none'),
  ),
}
export const kitBatchFields = {
  groupId: v.id('groups'),
  itemId: v.id('kitItems'),
  revision: v.number(),
  ...kitContents,
}
export const kitReceipt = {
  itemId: v.id('kitItems'),
  batchId: v.optional(v.id('kitBatches')),
  taskId: v.optional(v.id('tasks')),
  revision: v.number(),
}
