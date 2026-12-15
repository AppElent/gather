import { addDays } from './civilDate'
import type { GroceryUnit } from './groceries/parse'

export function validKitAmount(milli: number, unit: GroceryUnit) {
  return (
    Number.isSafeInteger(milli) &&
    milli >= 0 &&
    milli <= 99_999_000 &&
    (!(unit === 'stuks' || unit === 'blik') || milli % 1000 === 0)
  )
}

/** Parse directly to thousandths so decimal entry and retries are exact. */
export function parseKitAmount(raw: string, unit: GroceryUnit): number | null {
  const match = /^(\d{1,5})(?:[.,](\d{1,3}))?$/.exec(raw.trim())
  if (!match) return null
  const milli =
    Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0'))
  return validKitAmount(milli, unit) ? milli : null
}

export function kitReviewDay(labelDay: string, leadDays: number) {
  return addDays(labelDay, -leadDays)
}

export function kitStock(
  item: { _id: string; groupId: string; targetMilli: number },
  batches: readonly {
    itemId: string
    groupId: string
    quantityMilli: number
  }[],
) {
  const onHandMilli = batches.reduce(
    (total, batch) =>
      batch.itemId === item._id && batch.groupId === item.groupId
        ? total + batch.quantityMilli
        : total,
    0,
  )
  return {
    onHandMilli,
    missingMilli: Math.max(0, item.targetMilli - onHandMilli),
  }
}
