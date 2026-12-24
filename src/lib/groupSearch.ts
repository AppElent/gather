/**
 * Content search on the web (APP-1262): the phone's Group search
 * (`api.search.group`), read by ⌘K and the `/search` page.
 *
 * The server owns who may see what; this file only says which types the web
 * can open, where each result lives on the web, and which Module it belongs
 * to, so a row wears that Module's tile and the Module filter can narrow it.
 */

import { localMidnight } from '@gather/core/civil-date'
import type { Messages } from '@gather/core/messages'
import type {
  ModuleGroup,
  ModuleIconName,
  ModuleId,
} from '@gather/core/modules'
import { moduleById, moduleText } from '@gather/core/modules'
import type { StatusFilter, WhenFilter } from '@gather/core/search-filters'
import type { FunctionReturnType } from 'convex/server'
import type { api } from '../../convex/_generated/api'
import { type AppLink, linkTo } from './links'

export type SearchResult = FunctionReturnType<typeof api.search.group>[number]
export type SearchResultType = SearchResult['type']

/** Every type the web opens; the server's default leaves loyalty cards out. */
export const WEB_RESULT_TYPES = [
  'recipe',
  'task',
  'note',
  'tasting',
  'calendarEvent',
  'loyaltyCard',
] as const satisfies readonly SearchResultType[]

/** Searching starts at two characters, as on the server. */
export const MIN_QUERY = 2

/** The Modules the Module filter offers, in the phone's order. */
export const SEARCH_MODULES = [
  'tasks',
  'groceries',
  'notes',
  'recipes',
  'calendar',
  'loyalty-cards',
  'cheeses',
  'wines',
  'beers',
] as const satisfies readonly ModuleId[]

export type SearchModuleId = (typeof SEARCH_MODULES)[number]

export function isSearchModule(value: unknown): value is SearchModuleId {
  return SEARCH_MODULES.some((module) => module === value)
}

const TASTING_MODULE = {
  cheese: 'cheeses',
  wine: 'wines',
  beer: 'beers',
} as const

const isGrocery = (result: SearchResult) =>
  result.type === 'task' && result.listKind === 'groceries'

/** The Module a result belongs to: a task on a grocery list is Groceries'. */
export function resultModule(result: SearchResult): SearchModuleId | null {
  switch (result.type) {
    case 'task':
      return isGrocery(result) ? 'groceries' : 'tasks'
    case 'note':
      return 'notes'
    case 'recipe':
      return 'recipes'
    case 'calendarEvent':
      return 'calendar'
    case 'loyaltyCard':
      return 'loyalty-cards'
    case 'tasting':
      return result.kind && result.kind in TASTING_MODULE
        ? TASTING_MODULE[result.kind as keyof typeof TASTING_MODULE]
        : null
  }
}

/** Where a result opens: its existing web address. */
export function resultLink(result: SearchResult): AppLink | null {
  const id = result.id
  switch (result.type) {
    case 'recipe':
      return linkTo('recipe', { recipeId: id })
    case 'note':
      return linkTo('note', { noteId: id })
    case 'task':
      return isGrocery(result)
        ? linkTo('groceriesItem', { itemId: id })
        : linkTo('task', { taskId: id })
    case 'calendarEvent':
      return linkTo('calendarEvent', { eventId: id })
    case 'loyaltyCard':
      return linkTo('loyaltyCard', { cardId: id })
    case 'tasting':
      switch (result.kind) {
        case 'cheese':
          return linkTo('cheese', { subjectId: id })
        case 'wine':
          return linkTo('wine', { subjectId: id })
        case 'beer':
          return linkTo('beer', { subjectId: id })
        default:
          return null
      }
  }
}

/** The tile a result row wears: its Module's. */
export function resultTile(
  result: SearchResult,
): { group: ModuleGroup; icon: ModuleIconName } | null {
  const id = resultModule(result)
  const module = id ? moduleById(id) : undefined
  return module ? { group: module.group, icon: module.icon } : null
}

/**
 * One line under a result's title: what it is, and where it sits (its list,
 * its calendar and day, its first words).
 */
export function resultContext(
  result: SearchResult,
  messages: Pick<Messages, 'shell' | 'modules'>,
  locale: string,
): string {
  const day = (date: string) =>
    localMidnight(date).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  const types = messages.shell.search.types
  const parts: string[] = []
  switch (result.type) {
    case 'task':
      parts.push(isGrocery(result) ? types.grocery : types.task)
      if (result.listName) parts.push(result.listName)
      if (result.dueDate) parts.push(day(result.dueDate))
      break
    case 'calendarEvent':
      parts.push(types.calendarEvent)
      if (result.calendarName) parts.push(result.calendarName)
      if (result.date) parts.push(day(result.date))
      break
    case 'tasting': {
      const id = resultModule(result)
      const module = id ? moduleById(id) : undefined
      parts.push(module ? moduleText(module, messages).label : types.tasting)
      break
    }
    default:
      parts.push(types[result.type])
      if (result.tags.length > 0) parts.push(result.tags.join(', '))
      else if (result.excerpt) parts.push(result.excerpt)
  }
  return parts.join(' · ')
}

/** The filters the `/search` page keeps in its URL. */
export type SearchPageFilters = {
  module?: SearchModuleId
  who?: string
  when?: WhenFilter
  /** Open or done (APP-2119): only with the Tasks Module, as on the phone. */
  status?: StatusFilter
}

/**
 * The server's arguments for a module: the one type it holds, and for a
 * tasting Module its Kind. Groceries and Tasks share the task type, so the
 * page narrows those by list kind after the rows arrive.
 */
export function moduleArgs(module: SearchModuleId | undefined): {
  accepts: SearchResultType[]
  kind?: 'cheese' | 'wine' | 'beer'
  lists?: 'groceries' | 'tasks'
} {
  switch (module) {
    case undefined:
      return { accepts: [...WEB_RESULT_TYPES] }
    case 'tasks':
    case 'groceries':
      return { accepts: ['task'], lists: module }
    case 'notes':
      return { accepts: ['note'] }
    case 'recipes':
      return { accepts: ['recipe'] }
    case 'calendar':
      return { accepts: ['calendarEvent'] }
    case 'loyalty-cards':
      return { accepts: ['loyaltyCard'] }
    case 'cheeses':
      return { accepts: ['tasting'], kind: 'cheese' }
    case 'wines':
      return { accepts: ['tasting'], kind: 'wine' }
    case 'beers':
      return { accepts: ['tasting'], kind: 'beer' }
  }
}

/** Keeps only the rows of the chosen Module, for the two that share a type. */
export function inModule(
  results: readonly SearchResult[],
  module: SearchModuleId | undefined,
): SearchResult[] {
  return module ? results.filter((r) => resultModule(r) === module) : [...results]
}
