/**
 * Grocery recognition shared by the phone, the web, Convex and the MCP server:
 * amount and unit from a typed line, and the aisle it belongs in
 * (`designs/groceries/README.md`, "Recognition"; APP-353).
 *
 * The dictionary is generated (`scripts/groceries/build-dictionary.ts`) from
 * Open Food Facts, Open Beauty Facts and Open Products Facts (ODbL), NEVO
 * online 2025/9.0 (RIVM) and a hand-written list. Attribution and licence:
 * `packages/core/src/groceries/data/README.md`.
 */

import { type GroceryName, groceryNameList } from './completions'
import { DICTIONARY_DATA } from './data/dictionary.generated'
import { GROCERY_NAMES_DATA } from './data/names.generated'
import { createGroceryDictionary, type GroceryDictionary } from './dictionary'
import {
  type GroceryAisleContext,
  type ResolvedGroceryLine,
  resolveGroceryLine,
} from './resolve'

export * from './addLines'
export * from './aisles'
export * from './amount'
export * from './completions'
export type { DictionaryHit, DictionaryMatch, GroceryDictionary } from './dictionary'
export * from './habits'
export {
  cleanGroceryName,
  groceryKey,
} from './normalise'
export * from './parse'
export * from './repeat'
export type {
  GroceryAisleContext,
  GroceryAisleSource,
  ResolvedGroceryLine,
} from './resolve'
export * from './retailer'

let bundled: GroceryDictionary | undefined

/** The bundled dictionary, built on first use (a few milliseconds). */
export function groceryDictionary(): GroceryDictionary {
  bundled ??= createGroceryDictionary(DICTIONARY_DATA)
  return bundled
}

/** Amount, unit and aisle of a typed line against the bundled dictionary. */
export function recogniseGroceryLine(
  line: string,
  context: GroceryAisleContext = {},
): ResolvedGroceryLine {
  return resolveGroceryLine(line, groceryDictionary(), context)
}

let names: GroceryName[] | undefined

/** The bundled readable names the composer completes from (APP-311). */
export function groceryNames(): readonly GroceryName[] {
  names ??= groceryNameList(GROCERY_NAMES_DATA)
  return names
}
