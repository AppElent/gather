/**
 * Lines from somewhere else onto a grocery list (APP-312,
 * `designs/groceries/README.md` section 5): a recipe's ingredients today, the
 * week menu's later (APP-321). Source-agnostic on purpose: the input is lines
 * with an amount, a unit, the servings they are for and a source label.
 *
 * - `readIngredientLine`: an ingredient as a recipe writes it ("2 rode
 *   paprika's, in reepjes") read into name and amount with the same parser
 *   the composer uses (`parse.ts`), or null when only the AI can read it.
 * - `scaleGroceryQuantity`: the amount for another number of servings.
 * - `planGroceryAdds`: which lines merge into an item already on the list
 *   (same name, compatible unit: the amounts add up) and which are new. The
 *   phone shows the plan before adding; Convex runs the same plan when it
 *   adds, against the list as it is then.
 */

import {
  GROCERY_QUANTITY_MAX,
  roundGroceryQuantity,
} from './amount'
import { groceryKey } from './normalise'
import { GROCERY_UNITS, type GroceryUnit, parseGroceryLine } from './parse'

/** An amount as an item carries it: either part may be absent. */
export interface GroceryAmount {
  quantity?: number
  unit?: GroceryUnit
}

/** One line to put on a list: what the item will be called, and how much. */
export interface GroceryAddLine extends GroceryAmount {
  title: string
  /**
   * Bring the list up to this amount instead of adding it (the week menu,
   * APP-321): an open item with the same name that already has enough is
   * left as it is, one with less grows to the amount, and a name already on
   * the list never gets a second row. Run it twice and nothing changes.
   * With `meals`, only what those meals already put on the item counts
   * (APP-1990): a second week adds to the first instead of being covered by it.
   */
  topUp?: boolean
  /**
   * The planned meals this line is for, and how much each asks (the week
   * menu, APP-1990). The item remembers them, so a later week tops up only
   * its own meals' shares.
   */
  meals?: readonly GroceryMealShare[]
}

/** The most lines one add takes (`groceryLines.add`). */
export const GROCERY_ADD_LINES_MAX = 100

/** How much of an item one planned meal put on the list (APP-1990). */
export interface GroceryMealShare extends GroceryAmount {
  mealId: string
  /** The meal as the item's note names it ("Pasta puttanesca · Wed"). */
  label?: string
  /**
   * The dish the meal held when it asked (`mealDish`, APP-2021). A swap keeps
   * the meal's id, so a share for another dish is the old dish's. Absent on
   * shares from before: those count for whatever the meal holds.
   */
  dish?: string
}

/** What `readIngredientLine` made of a line it could read. */
export interface ReadIngredient extends GroceryAmount {
  name: string
}

/**
 * Words that measure by eye. A line built on one is not something the local
 * parser can turn into an amount, so it goes to the AI ("een handje
 * basilicum", "1 kopje rijst").
 */
const VAGUE_MEASURES = new Set([
  'hand',
  'handen',
  'handje',
  'handjes',
  'handjevol',
  'handvol',
  'scheut',
  'scheutje',
  'scheutjes',
  'beetje',
  'kopje',
  'kopjes',
  'kop',
  'glas',
  'glaasje',
  'takje',
  'takjes',
  'plukje',
  'klontje',
  'klont',
  'mespunt',
  'mespuntje',
  'stukje',
  'stukjes',
  'paar',
  'wat',
  'cup',
  'cups',
  'handful',
  'splash',
  'dash',
  'drizzle',
  'sprig',
  'sprigs',
  'some',
  'few',
])

/** What a recipe adds after the ingredient that a list does not need. */
const SERVING_HINTS =
  /\s+(?:naar smaak|to taste|optioneel|optional|\(optioneel\)|\(optional\)|voor erbij|for serving|om te serveren)$/i

/**
 * An ingredient as a recipe writes it, read into name and amount, or null
 * when the line needs the AI.
 *
 * Before the composer's parser sees it, the line loses what only a cook
 * needs: a note in brackets ("(400 g)"), the preparation after a comma
 * (", gesnipperd"; "1,5 l" keeps its comma), "naar smaak". "Een ui" is one
 * ui, "1 1/2" is 1.5, and a range buys the most ("2-3 tomaten" is 3).
 */
export function readIngredientLine(line: string): ReadIngredient | null {
  let text = line
    .replace(/\s+/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/,(?!\d).*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  for (let round = 0; round < 2; round++) text = text.replace(SERVING_HINTS, '')
  text = text
    .replace(/^(?:een|a|an)\s+/i, '1 ')
    .replace(/^(\d+)\s+(\d+)\/(\d+)(?=\s)/, (_, whole, top, bottom) =>
      Number(bottom) > 0
        ? String(Number(whole) + Number(top) / Number(bottom))
        : whole,
    )
    .replace(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)(?=\s)/, '$2')
  if (!text) return null

  // "snufje zout", "teentje knoflook": a unit without a number is one of it.
  const firstWord = /^([a-zA-Z]+)\s+(.+)$/.exec(text)
  if (firstWord && !/^\d/.test(text)) {
    const unit = unitWord(firstWord[1])
    if (unit) return named(firstWord[2], 1, unit)
  }

  const parsed = parseGroceryLine(text)
  const name = parsed.name
  if (/\d/.test(name)) return null
  const words = name.toLowerCase().split(' ')
  if (words.some((word) => VAGUE_MEASURES.has(word))) return null
  return named(name, parsed.quantity ?? undefined, parsed.unit ?? undefined)
}

function named(
  name: string,
  quantity: number | undefined,
  unit: GroceryUnit | undefined,
): ReadIngredient | null {
  const trimmed = name.trim()
  if (!trimmed) return null
  if (quantity !== undefined && !(quantity > 0 && quantity <= GROCERY_QUANTITY_MAX))
    return null
  return {
    name: capitalise(trimmed),
    ...(quantity !== undefined
      ? { quantity: roundGroceryQuantity(quantity) }
      : {}),
    ...(unit !== undefined ? { unit } : {}),
  }
}

function unitWord(word: string): GroceryUnit | null {
  // The composer's parser owns the unit words; ask it with a stand-in name.
  const parsed = parseGroceryLine(`1 ${word} x`)
  return parsed.unit
}

/** A list item reads as a name: "tomatenblokjes" is "Tomatenblokjes". */
export function capitalise(name: string): string {
  return name.charAt(0).toLocaleUpperCase() + name.slice(1)
}

/** Grams and millilitres: rounded to a step that grows with the amount. */
const FINE = new Set<GroceryUnit>(['g', 'ml'])
/** Measures that scale in halves: "1,5 el", "0,5 kg"; quarters below one. */
const HALVES = new Set<GroceryUnit>(['kg', 'l', 'cl', 'dl', 'el', 'tl'])

/** 1 g below 50, 5 g below 250, then 25 g: "7 g gist", "120 g", "300 g". */
function fineStep(value: number): number {
  return value < 50 ? 1 : value < 250 ? 5 : 25
}

/**
 * An amount for another number of servings (`factor` = wanted / written).
 * Grams and millilitres round to a step that grows with the amount, spoons
 * and kilos to halves (quarters below one), and anything counted — eggs,
 * tins, packs — rounds up: nobody buys 2.4 tins. Fewer servings never ask
 * for more than the recipe wrote, and the recipe's own servings keep the
 * amount as written.
 */
export function scaleGroceryQuantity(
  quantity: number,
  unit: GroceryUnit | undefined,
  factor: number,
): number {
  if (factor === 1 || !(factor > 0)) return quantity
  const value = quantity * factor
  let scaled: number
  if (unit && FINE.has(unit)) {
    const step = fineStep(value)
    scaled = Math.max(1, Math.round(value / step) * step)
  } else if (unit && HALVES.has(unit)) {
    const parts = value < 1 ? 4 : 2
    scaled = Math.max(0.25, Math.ceil(value * parts - 1e-9) / parts)
  } else scaled = Math.max(1, Math.ceil(value - 1e-9))
  if (factor < 1) scaled = Math.min(scaled, quantity)
  return Math.min(roundGroceryQuantity(scaled), GROCERY_QUANTITY_MAX)
}

/** Units of one measure, as a multiple of its smallest. */
const MEASURES: ReadonlyArray<Partial<Record<GroceryUnit, number>>> = [
  { g: 1, kg: 1000 },
  { ml: 1, cl: 10, dl: 100, l: 1000 },
]

/** A count is no unit or `stuks`: "6 eieren" and "6 stuks eieren" add up. */
function counted(unit: GroceryUnit | undefined): boolean {
  return unit === undefined || unit === 'stuks'
}

/**
 * `line` added to `item`'s amount, in the item's unit; null when the two do
 * not add up (a tin and grams). A line without any amount ("olijfolie") is
 * already covered by the item and changes nothing. An item without an amount
 * is one of it, as the list shows it.
 */
export function addGroceryAmounts(
  item: GroceryAmount,
  line: GroceryAmount,
): GroceryAmount | null {
  if (line.quantity === undefined && line.unit === undefined)
    return {
      ...(item.quantity !== undefined ? { quantity: item.quantity } : {}),
      ...unitOf(item.unit),
    }
  const value = convertedQuantity(item.unit, line)
  if (value === null) return null
  const quantity = Math.min(roundGroceryQuantity((item.quantity ?? 1) + value), GROCERY_QUANTITY_MAX)
  return { quantity, ...unitOf(item.unit) }
}

/** Keep fractions until all compatible rows have been counted. */
function convertedQuantity(unit: GroceryUnit | undefined, line: GroceryAmount): number | null {
  const add = line.quantity ?? 1
  if (unit === line.unit || (counted(unit) && counted(line.unit))) return add
  if (unit === undefined || line.unit === undefined) return null
  for (const measure of MEASURES) {
    const into = measure[unit]
    const from = measure[line.unit]
    if (into !== undefined && from !== undefined) return (add * from) / into
  }
  return null
}

function unitOf(unit: GroceryUnit | undefined) {
  return unit === undefined ? {} : { unit }
}

/**
 * A line's meal shares as it goes on the list, adding up to the row's amount:
 * one meal's share is the row's amount, so a retyped amount is what that meal
 * put there; several meals split a retyped amount as they split the original
 * (evenly when their amounts add up with nothing), the last taking what
 * rounding leaves. A row without an amount names the meals without one.
 */
export function sharesOf(
  meals: readonly GroceryMealShare[],
  amount: GroceryAmount,
): GroceryMealShare[] {
  const share = (meal: GroceryMealShare, part: GroceryAmount) => ({
    mealId: meal.mealId,
    ...(meal.dish !== undefined ? { dish: meal.dish } : {}),
    ...(meal.label !== undefined ? { label: meal.label } : {}),
    ...(part.quantity !== undefined ? { quantity: part.quantity } : {}),
    ...(part.unit !== undefined ? { unit: part.unit } : {}),
  })
  if (meals.length === 1) return [share(meals[0], amount)]
  if (amount.quantity === undefined && amount.unit === undefined)
    return meals.map((meal) => share(meal, {}))
  const wanted = amount.quantity ?? 1
  // Each meal's part, in the row's unit when they add up with it, else in
  // the unit of the meals' own first amount: only the proportions count.
  const measured = (meal: GroceryMealShare) =>
    meal.quantity !== undefined || meal.unit !== undefined
  const partsIn = (unit: GroceryAmount['unit']) =>
    meals.map((meal) =>
      measured(meal)
        ? (addGroceryAmounts({ quantity: 0, ...unitOf(unit) }, meal)?.quantity ??
          null)
        : 0,
    )
  const sum = (parts: (number | null)[]) =>
    parts.reduce<number | null>(
      (total, part) => (total === null || part === null ? null : total + part),
      0,
    )
  const inRow = partsIn(amount.unit)
  const rowTotal = sum(inRow)
  if (
    rowTotal !== null &&
    roundGroceryQuantity(rowTotal) === roundGroceryQuantity(wanted)
  )
    return [...meals]
  const first = meals.find(measured)
  let parts = rowTotal !== null ? inRow : partsIn(first?.unit)
  let total = sum(parts)
  // Amounts that add up with nothing: an even split.
  if (total === null || !(total > 0)) {
    parts = meals.map(() => 1)
    total = meals.length
  }
  const portion = (part: number) => roundGroceryQuantity((part * wanted) / (total as number))
  const last = parts.reduce<number>((at, part, index) => (part ? index : at), -1)
  const given = parts.reduce<number>(
    (done, part, index) => (part && index !== last ? done + portion(part) : done),
    0,
  )
  // The last share takes what rounding left, so the shares add up exactly.
  // A part too small to show names its meal without an amount.
  return meals.map((meal, index) => {
    const part = parts[index] ?? 0
    const quantity = !part
      ? 0
      : index === last
        ? roundGroceryQuantity(wanted - given)
        : portion(part)
    return quantity > 0
      ? share(meal, { quantity, ...unitOf(amount.unit) })
      : share(meal, {})
  })
}

/** An item already on the list, as the merge sees it. */
export interface GroceryListItem extends GroceryAddLine {
  id: string
  done: boolean
}

/** What happens to one line when it is added. */
export type GroceryAddPlan =
  | { kind: 'new' }
  | {
      kind: 'merge'
      /** The item it merges into: an id on the list, or `pending:{n}`, the n-th line of this same add. */
      into: string
      from: GroceryAmount
      to: GroceryAmount
    }
  /** A top-up line the list already has enough of: nothing changes. */
  | { kind: 'covered'; by: string; have: GroceryAmount }

/** The id a line that is new in this add goes by until it has a real one. */
export function pendingItemId(lineIndex: number): string {
  return `pending:${lineIndex}`
}

/**
 * For each line in order: the open item with the same name whose amount it
 * adds up with, or new. A line merges into an earlier new line of the same
 * add too, so a recipe that names eggs twice puts them on the list once.
 *
 * A `topUp` line (the week menu) measures itself against an item that was on
 * the list before this add: covered when the item already has as much,
 * otherwise the item grows to what the line asks. Top-up lines for the same
 * item ask together, so "6 eieren" and "4 eieren" want 10. A name already on
 * the list is never added beside it, even when the units do not add up
 * ("2 blik tomaten" covers "400 g tomaten").
 */
export function planGroceryAdds(
  items: readonly GroceryListItem[],
  lines: readonly GroceryAddLine[],
): GroceryAddPlan[] {
  return planAdds(items, lines).plans
}

/**
 * `planGroceryAdds`, and the meal shares each item ends up with (APP-1990):
 * by item id, or `pending:{n}` for the n-th line's new item, only the items
 * whose shares this add changed. Rows for the same meal add up per meal.
 */
export function planGroceryAddsWithShares(
  items: readonly GroceryListItem[],
  lines: readonly GroceryAddLine[],
): { plans: GroceryAddPlan[]; shares: Map<string, GroceryMealShare[]> } {
  const { plans, open } = planAdds(items, lines)
  const shares = new Map<string, GroceryMealShare[]>()
  for (const item of open) {
    if (!item.meals || item.meals === item.before) continue
    if (JSON.stringify(item.meals) === JSON.stringify(item.before ?? [])) continue
    shares.set(item.id, item.meals)
  }
  return { plans, shares }
}

function planAdds(
  items: readonly GroceryListItem[],
  lines: readonly GroceryAddLine[],
): { plans: GroceryAddPlan[]; open: OpenItem[] } {
  const open: OpenItem[] = items
    .filter((item) => !item.done)
    // An item is matched by its title as stored: the merge never reads an
    // amount out of a title (APP-309), so "2 pak melk" from before amounts
    // stays as it is and "Melk" is added beside it.
    .map((item) => ({
      id: item.id,
      key: groceryKey(item.title),
      listed: true,
      need: 0,
      asked: new Map(),
      added: new Map(),
      ...amountOf(item),
      ...(item.meals ? { meals: [...item.meals], before: item.meals } : {}),
    }))
  const plans = lines.map((input, index): GroceryAddPlan => {
    // Split unnamed amounts the same way for new rows and later top-ups.
    const line = input.topUp && input.meals?.some(
      (meal) => meal.quantity === undefined && meal.unit === undefined,
    ) ? { ...input, meals: sharesOf(input.meals, input) } : input
    const key = groceryKey(line.title)
    const same = key ? open.filter((item) => item.key === key) : []
    for (const item of same) {
      const plan =
        line.topUp && item.listed ? topUpPlan(item, line, same) : mergePlan(item, line)
      if (plan?.kind === 'covered' && line.meals?.length) {
        // The pick sheet shows how much is on the list across compatible rows.
        let total = item.quantity ?? 1
        for (const other of same) {
          if (other !== item && other.listed)
            total += convertedQuantity(item.unit, other) ?? 0
        }
        if (total > (item.quantity ?? 1)) plan.have.quantity = roundGroceryQuantity(total)
      }
      if (plan) return plan
    }
    const listed = line.topUp && same.find((item) => item.listed)
    if (listed) {
      // Units that do not add up ("400 g" on "2 blik"): the meals still want
      // the item (APP-2023), so taking another meal off keeps it. They claim
      // no part of its amount.
      listed.meals = sharesOnto(
        listed.meals,
        newShares(same.flatMap((row) => row.meals ?? []), unmeasured(line.meals)),
        'add',
      )
      return { kind: 'covered', by: listed.id, have: amountOf(listed) }
    }
    open.push({
      id: pendingItemId(index),
      key,
      listed: false,
      need: 0,
      asked: new Map(),
      added: new Map(),
      ...amountOf(line),
      ...(line.meals ? { meals: [...line.meals] } : {}),
    })
    return { kind: 'new' }
  })
  return { plans, open }
}

/** An open item as the plan sees it, its amount updated as lines land. */
interface OpenItem extends GroceryAmount {
  id: string
  key: string
  /** On the list before this add, rather than a line of it. */
  listed: boolean
  /** What this add's top-up lines ask of it so far, in its unit. */
  need: number
  /** The meals that put some of it on the list, as this add leaves them. */
  meals?: GroceryMealShare[]
  /** Its meal shares from before this add. */
  before?: readonly GroceryMealShare[]
  /** What this add's top-up lines asked per meal so far, in its unit. */
  asked: Map<string, { amount: number; share: GroceryMealShare }>
  /** What this add's lines added on top asked per meal, as shares. */
  added: Map<string, GroceryMealShare>
}

function amountOf(amount: GroceryAmount): GroceryAmount {
  return {
    ...(amount.quantity !== undefined ? { quantity: amount.quantity } : {}),
    ...unitOf(amount.unit),
  }
}

function mergePlan(item: OpenItem, line: GroceryAddLine): GroceryAddPlan | null {
  const to = addGroceryAmounts(item, line)
  if (!to) return null
  const from = amountOf(item)
  item.quantity = to.quantity
  item.unit = to.unit
  item.meals = sharesOnto(item.meals, line.meals, 'add')
  for (const meal of line.meals ?? []) {
    const earlier = item.added.get(meal.mealId)
    item.added.set(
      meal.mealId,
      earlier ? (mergeMealShares([earlier], [meal], 'add')?.[0] ?? meal) : meal,
    )
  }
  return { kind: 'merge', into: item.id, from, to }
}

function topUpPlan(
  item: OpenItem,
  line: GroceryAddLine,
  same: readonly OpenItem[],
): GroceryAddPlan | null {
  const have = amountOf(item)
  // A line without an amount ("olijfolie") is covered by the item itself.
  // Its meals still want it (APP-2020): a meal new to an item that meals put
  // there is recorded, so taking another meal off does not take it away.
  if (line.quantity === undefined && line.unit === undefined) {
    item.meals = sharesOnto(item.meals, newShares(same.flatMap((row) => row.meals ?? []), unmeasured(line.meals)), 'add')
    return { kind: 'covered', by: item.id, have }
  }
  // The line's amount in the item's unit: added to nothing.
  const asked = amountIn(item.unit, line)
  if (asked === null) return null
  if (line.meals && line.meals.length > 0) {
    // A previous add can leave one dinner's groceries on several rows.
    // Count only pre-existing shares in units that add up (APP-2039).
    const beside = same.flatMap((other) =>
      other !== item && other.before && convertedQuantity(item.unit, other) !== null
        ? other.before.filter((share) => share.quantity !== undefined || share.unit !== undefined)
        : [],
    )
    const plan = mealTopUp(item, line.meals, have, beside, same)
    if (plan) return plan
  }
  item.need = Math.min(
    roundGroceryQuantity(item.need + asked),
    GROCERY_QUANTITY_MAX,
  )
  const current = item.quantity ?? 1
  if (item.need <= current) return { kind: 'covered', by: item.id, have }
  item.quantity = item.need
  return {
    kind: 'merge',
    into: item.id,
    from: have,
    to: { quantity: item.need, ...unitOf(item.unit) },
  }
}

/**
 * A top-up line for planned meals (APP-1990). Only what each meal put on
 * compatible items before this add covers it: the rest of its amount is another week's,
 * or typed by hand, and stays as it is. Rows of this add for the same meal
 * add up per meal, so a recipe naming eggs twice asks for both, and a week
 * asked again adds nothing. Null when a share does not add up with the
 * item's unit: the line then tops up as one without meals.
 */
function mealTopUp(
  item: OpenItem,
  meals: readonly GroceryMealShare[],
  have: GroceryAmount,
  beside: readonly GroceryMealShare[],
  same: readonly OpenItem[],
): GroceryAddPlan | null {
  const hasAmount = (meal: GroceryMealShare) =>
    meal.quantity !== undefined || meal.unit !== undefined
  const parts = meals.map((meal) => {
    // A half gram on each side is one gram, even on a kilogram row.
    // Keep both subtotals exact until we compare their sum to the request.
    const elsewhere = beside.reduce((total, share) =>
      sameMeal(share, meal) ? total + (convertedQuantity(item.unit, share) ?? 0) : total, 0)
    let held = elsewhere
    for (const share of item.before ?? []) {
      if (!sameMeal(share, meal) || !hasAmount(share)) continue
      const value = convertedQuantity(item.unit, share)
      if (value === null) return { meal, asked: null, elsewhere, held }
      held += value
    }
    return { meal, asked: amountIn(item.unit, meal), elsewhere, held: roundGroceryQuantity(held) }
  })
  const counted = parts.filter(({ meal }) => hasAmount(meal))
  if (counted.some(({ asked }) => asked === null)) return null
  let extra = 0
  const grown: GroceryMealShare[] = []
  const named = parts.filter(({ meal }) => !hasAmount(meal)).map(({ meal }) => meal)
  if (named.length > 0)
    item.meals = sharesOnto(item.meals, newShares(same.flatMap((row) => row.meals ?? []), named), 'add')
  for (const { meal, asked, held, elsewhere } of counted) {
    const key = shareKey(meal)
    const earlier = item.asked.get(key)
    const was = earlier?.amount ?? 0
    const now = roundGroceryQuantity(was + (asked ?? 0))
    const share = earlier
      ? (mergeMealShares([earlier.share], [meal], 'add')?.[0] ?? meal)
      : meal
    item.asked.set(key, { amount: now, share })
    extra += Math.max(0, now - held) - Math.max(0, was - held)
    if (now > held) {
      // Replace only this row's part. The other rows keep their shares.
      if (elsewhere > 0) {
        const { unit: _unit, ...rest } = share
        // Preserve fractional grams or millilitres that would round away
        // in the row's unit when saving this meal's part.
        const part = now - elsewhere
        const fine = item.unit === 'kg' ? 'g' : 'ml'
        const precise = convertedQuantity(fine, { quantity: part, ...unitOf(item.unit) })
        if (precise !== null && precise <= GROCERY_QUANTITY_MAX &&
            Math.abs(roundGroceryQuantity(part) - part) > 1e-9)
          grown.push({ ...rest, quantity: roundGroceryQuantity(precise), unit: fine })
        else grown.push({ ...rest, quantity: roundGroceryQuantity(part), ...unitOf(item.unit) })
      } else grown.push(share)
    }
  }
  // A meal asking more than it had says how much it wants now; a share the
  // item has stays, so asking for less never leaves an amount nobody wants.
  item.meals = sharesOnto(item.meals, withAdded(item, grown), 'replace')
  extra = roundGroceryQuantity(extra)
  if (!(extra > 0)) return { kind: 'covered', by: item.id, have }
  return grow(item, extra, have)
}

/**
 * Top-up shares as they replace a meal's share, with what lines of this add
 * put on top for the same meal kept: a top-up says what the meal wants, and
 * an added row was asked for besides, so asking again stays covered.
 */
function withAdded(
  item: OpenItem,
  shares: readonly GroceryMealShare[],
): GroceryMealShare[] {
  return shares.map((share) => {
    const added = item.added.get(share.mealId)
    return added ? (mergeMealShares([share], [added], 'add')?.[0] ?? share) : share
  })
}

/** The item grown by `extra` in its unit, as a merge. */
function grow(item: OpenItem, extra: number, have: GroceryAmount): GroceryAddPlan {
  const quantity = Math.min(
    roundGroceryQuantity((item.quantity ?? 1) + extra),
    GROCERY_QUANTITY_MAX,
  )
  item.quantity = quantity
  return {
    kind: 'merge',
    into: item.id,
    from: have,
    to: { quantity, ...unitOf(item.unit) },
  }
}

/** `amount` in `unit`, added to nothing; null when the two do not add up. */
function amountIn(
  unit: GroceryUnit | undefined,
  amount: GroceryAmount,
): number | null {
  if (amount.quantity === undefined && amount.unit === undefined) return 0
  const sum = addGroceryAmounts({ quantity: 0, ...unitOf(unit) }, amount)
  return sum?.quantity ?? null
}

/** Meal shares added up in `unit`; null when one does not add up with it. */
function sharesIn(
  unit: GroceryUnit | undefined,
  shares: readonly GroceryAmount[],
): number | null {
  let total = 0
  for (const share of shares) {
    const value = amountIn(unit, share)
    if (value === null) return null
    total += value
  }
  return roundGroceryQuantity(total)
}

/**
 * An item's meal shares after a line for `incoming` lands on it. A top-up
 * (`replace`) says how much each meal wants in all; a line added on top
 * (`add`) adds to what the meal had, where the amounts add up.
 */
export function mergeMealShares(
  existing: readonly GroceryMealShare[] | undefined,
  incoming: readonly GroceryMealShare[] | undefined,
  mode: 'replace' | 'add',
): GroceryMealShare[] | undefined {
  if (!incoming || incoming.length === 0)
    return existing ? [...existing] : undefined
  const pending = [...incoming]
  const kept = (existing ?? []).flatMap((share) => {
    const at = pending.findIndex((next) => sameMeal(share, next))
    // Another dish of a swapped meal keeps its own share: the old dish's
    // groceries stay its own until the person takes them off (APP-2021).
    if (at === -1) return [share]
    if (mode === 'replace') return []
    const [next] = pending.splice(at, 1)
    const dish = next.dish ?? share.dish
    const withDish = dish !== undefined ? { dish } : {}
    // An occurrence without an amount adds nothing to a measured share, and a
    // measured one takes the place of a share without an amount.
    const measured = (each: GroceryAmount) =>
      each.quantity !== undefined || each.unit !== undefined
    if (!measured(next)) return [{ ...share, ...withDish }]
    if (!measured(share)) return [{ ...next, mealId: share.mealId, ...withDish }]
    const sum = addGroceryAmounts(share, next)
    return [
      { ...(sum ? { ...share, ...amountOf(sum) } : next), mealId: share.mealId, ...withDish },
    ]
  })
  return [...kept, ...pending]
}

/**
 * `mergeMealShares` for a line landing on an item that is already there. A
 * line without an amount adds nothing to an item, so on an item no meal put
 * there (typed by hand) it records no share: taking that meal off later must
 * not take the person's item with it.
 */
export function sharesOnto(
  existing: readonly GroceryMealShare[] | undefined,
  incoming: readonly GroceryMealShare[] | undefined,
  mode: 'replace' | 'add',
): GroceryMealShare[] | undefined {
  const unmeasured = (incoming ?? []).every(
    (share) => share.quantity === undefined && share.unit === undefined,
  )
  if (unmeasured && (existing?.length ?? 0) === 0)
    return existing ? [...existing] : undefined
  return mergeMealShares(existing, incoming, mode)
}

/** Shares without their amounts: a line without one claims none (APP-2020). */
function unmeasured(
  shares: readonly GroceryMealShare[] | undefined,
): GroceryMealShare[] | undefined {
  return shares?.map(({ mealId, dish, label }) => ({
    mealId,
    ...(dish !== undefined ? { dish } : {}),
    ...(label !== undefined ? { label } : {}),
  }))
}

/** The shares in `incoming` for meals `existing` has no share of yet. */
export function newShares(
  existing: readonly GroceryMealShare[] | undefined,
  incoming: readonly GroceryMealShare[] | undefined,
): GroceryMealShare[] {
  return (incoming ?? []).filter(
    (share) =>
      !(existing ?? []).some((each) => sameMeal(each, share)),
  )
}

/**
 * Two shares for one meal and one dish. A meal swapped for another dish keeps
 * its id, so its old dish's share and the new one's are two shares (APP-2021).
 * A share from before dishes were recorded matches either.
 */
export function sameMeal(a: GroceryMealShare, b: GroceryMealShare): boolean {
  return (
    a.mealId === b.mealId &&
    (a.dish === undefined || b.dish === undefined || a.dish === b.dish)
  )
}

/** The key a share is counted under in one add: its meal and dish. */
function shareKey(share: GroceryMealShare): string {
  return `${share.mealId}|${share.dish ?? ''}`
}

/**
 * The dish a planned meal holds, as a share records it (APP-2021): its
 * Recipe, its quick meal, or neither (a snapshot whose link went).
 */
export function mealDish(meal: {
  recipeId?: string | null
  mealEntryId?: string | null
}): string {
  if (meal.recipeId) return `recipe:${meal.recipeId}`
  if (meal.mealEntryId) return `entry:${meal.mealEntryId}`
  return 'none'
}

/** What a write over a planned meal replaced, as the server reports it (APP-2023). */
export interface ReplacedMeal {
  dish: string
  title: string
}

/**
 * Whether a write over what Kies left found it still there (`previous` is
 * that dish): then what the slot held before the first Kies is still what
 * the writes replaced. Otherwise a member's swap came in between, and
 * `previous` is (APP-2023).
 */
export function replacedOwn(
  previous:
    | { recipeId?: string | null; mealEntryId?: string | null }
    | null
    | undefined,
  chosen: { recipeId?: string | null; mealEntryId?: string | null } | null | undefined,
): boolean {
  return !!previous && !!chosen && mealDish(previous) === mealDish(chosen)
}

/** A replaced meal's snapshot (`mealIdeas.choose`'s `previous`) as its dish and title. */
export function replacedMeal(
  previous:
    | { title: string; recipeId?: string | null; mealEntryId?: string | null }
    | null
    | undefined,
): ReplacedMeal | null {
  return previous ? { dish: mealDish(previous), title: previous.title } : null
}

/**
 * The dinner whose groceries to offer once `dish` holds its place (APP-2023):
 * `shown` (the planner's meal, for its id and Undo) as the dish the server
 * says the write replaced. Null when nothing was shown, the write replaced
 * nothing (the slot was empty by then: another member removed the meal), or
 * the dish did not change.
 */
export function offerAfterReplace<Meal extends { dish: string; title: string }>(
  shown: Meal | undefined,
  dish: string,
  was: ReplacedMeal | null,
): Meal | null {
  if (!shown || !was) return null
  return was.dish !== dish ? { ...shown, dish: was.dish, title: was.title } : null
}

/**
 * After Pick that Choose yourself opened over what Kies left (`holds`, its
 * dish), with `handed` the dish before the first Kies (APP-2023). Pick's
 * write found the Kies dish still there: `handed`'s groceries are the ones
 * to offer. Otherwise a member's swap came between, and `was` is.
 */
export function offerAfterHandover<Meal extends { dish: string; title: string }>(
  handed: Meal,
  holds: string,
  dish: string,
  was: ReplacedMeal | null,
): Meal | null {
  if (was && was.dish === holds) return handed.dish !== dish ? handed : null
  return offerAfterReplace(handed, dish, was)
}

/**
 * Whether `share` is what meal `mealId` asked for while it held `dish`. A
 * share from before dishes were recorded counts for any dish.
 */
export function isShareOf(
  share: GroceryMealShare,
  mealId: string,
  dish: string,
): boolean {
  return share.mealId === mealId && (share.dish === undefined || share.dish === dish)
}

/**
 * What taking one meal's groceries off does to an item (APP-2021): `delete`
 * when nothing else wants it, otherwise `keep` with its amount after and the
 * shares left.
 */
export type GroceryMealRemoval =
  | { kind: 'delete'; share: GroceryMealShare }
  | {
      kind: 'keep'
      share: GroceryMealShare
      amount: GroceryAmount
      meals: GroceryMealShare[]
    }

/**
 * `item` without what meal `mealId` asked for while it held `dish`, or null
 * when that meal has no share of it. `mealMade` says only meals put the item
 * on the list: such an item goes once no meal is left on it. An item the
 * person added to only shrinks, by the meal's amount, and stays. The amount
 * never drops below what the other meals still ask for, and a share in a unit
 * the item's amount does not add up with takes nothing off. Other meals that
 * still want it without an amount in its unit keep the amount it has: how
 * much they need is not known.
 *
 * `departed` names other shares whose meal is off the plan or holds another
 * dish now (APP-2023): they want nothing any more, so they neither keep the
 * item nor stay on it.
 */
export function withoutMeal(
  item: GroceryListItem,
  mealId: string,
  dish: string,
  mealMade: boolean,
  departed: (share: GroceryMealShare) => boolean = () => false,
): GroceryMealRemoval | null {
  const share = item.meals?.find((meal) => isShareOf(meal, mealId, dish))
  if (!share) return null
  const rest = (item.meals ?? []).filter((meal) => meal !== share)
  const meals = rest.filter((meal) => !departed(meal))
  // A departed meal's amount goes too: its own offer finds the share gone.
  const alsoGone = rest
    .filter((meal) => departed(meal))
    .reduce((sum, meal) => sum + (amountIn(item.unit, meal) ?? 0), 0)
  const amount = amountOf(item)
  const measured = share.quantity !== undefined || share.unit !== undefined
  const taken = measured ? amountIn(item.unit, share) : alsoGone > 0 ? 0 : null
  const left =
    taken === null ? null : roundGroceryQuantity((item.quantity ?? 1) - taken - alsoGone)
  if (mealMade && meals.length === 0 && (!measured || (left !== null && !(left > 0))))
    return { kind: 'delete', share }
  if (left === null || (!mealMade && !(left > 0)))
    return { kind: 'keep', share, amount, meals }
  const others = sharesIn(item.unit, meals) ?? 0
  const quantity = Math.max(left, others)
  // Only meals without an amount in its unit are left: they keep what it has.
  if (!(quantity > 0)) return { kind: 'keep', share, amount, meals }
  return { kind: 'keep', share, amount: { quantity, ...unitOf(item.unit) }, meals }
}

/**
 * What the person sees change when `removal` lands: the item goes, its
 * amount drops to `to`, or nothing they would notice (null).
 */
export function mealRemovalChange(
  item: GroceryAmount,
  removal: GroceryMealRemoval,
): { kind: 'remove' } | { kind: 'less'; to: GroceryAmount } | null {
  if (removal.kind === 'delete') return { kind: 'remove' }
  const to = removal.amount
  if ((to.quantity ?? 1) === (item.quantity ?? 1) && to.unit === item.unit) return null
  return { kind: 'less', to }
}

/** The note an item carries for its meals: "Pasta · Wed, Curry · Thu". */
export function mealSharesNote(
  meals: readonly GroceryMealShare[] | undefined,
): string | undefined {
  const labels = [
    ...new Set((meals ?? []).flatMap((meal) => (meal.label ? [meal.label] : []))),
  ]
  return labels.length > 0 ? labels.join(', ') : undefined
}

/** One line of `combineGroceryLines`: an item, and the lines it came from. */
export interface CombinedGroceryLine extends GroceryAddLine {
  /** Indexes into the lines given, in order. */
  from: number[]
}

/**
 * Lines from several sources as one line per item (the week menu, APP-321):
 * when two recipes name onions, the list is asked for them once. The same
 * name with units that add up merges, by the same rule as `planGroceryAdds`;
 * anything else stays a line of its own. In order of first appearance.
 */
export function combineGroceryLines(
  lines: readonly GroceryAddLine[],
): CombinedGroceryLine[] {
  const plain = lines.map(({ title, quantity, unit }) => ({
    title,
    ...amountOf({ quantity, unit }),
  }))
  const combined = new Map<string, CombinedGroceryLine>()
  planGroceryAdds([], plain).forEach((plan, index) => {
    if (plan.kind === 'merge') {
      const into = combined.get(plan.into)
      if (into) {
        into.from.push(index)
        delete into.quantity
        delete into.unit
        Object.assign(into, amountOf(plan.to))
        return
      }
    }
    combined.set(pendingItemId(index), { ...plain[index], from: [index] })
  })
  return [...combined.values()]
}

/** Whether a value is one of the list's units (an AI answer, a stored cache). */
export function isGroceryUnit(value: unknown): value is GroceryUnit {
  return (
    typeof value === 'string' &&
    (GROCERY_UNITS as readonly string[]).includes(value)
  )
}
