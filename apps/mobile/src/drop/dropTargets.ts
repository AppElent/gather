/**
 * Where a Drop is allowed to go, and which destination goes on top.
 *
 * A Drop arrives from the phone's share sheet with no Group and no Module, and
 * it stays that way until a person names one (ADR-0028). This file is the list
 * of names they can pick from.
 *
 * ## The registry that cannot be forgotten
 *
 * `DROP_TARGETS` is an exhaustive record keyed by `ModuleId`, so a Module that
 * accepts nothing has to declare an empty list and **adding a Module is a
 * compile error until somebody answers the question**. `QUICK_ACTIONS` is
 * keyed the same way.
 *
 * It is a separate list from `QUICK_ACTIONS` even though the two describe
 * neighbouring things — the Add tab's capture verbs, and the destinations a
 * Drop can be aimed at. A Module may take a Drop and offer no verb, or the
 * other way round.
 *
 * ## Ranking
 *
 * `DROP_ORDER` is the declared order per payload kind — the only place a kind
 * is named, so a target cannot claim to accept something the sheet never offers
 * it for. A host rule from `@gather/core/drop-rules` may move one destination
 * to the top and **may never take one off the list**: a stale rule costs one
 * tap, never a dead end.
 *
 * ## Routes
 *
 * Every target carries its route, and `useDropCommit` asks it rather than
 * building an address of its own. It is a function rather than a path because
 * most destinations are only addressable once the write has happened — the
 * note that was just made, the list that was just picked — and the two that
 * write nothing yet are addressed by what the Drop hands their screen.
 */
import { type DropKind, dropHostPreference } from '@gather/core/drop-rules'
import type { ModuleIconName, ModuleId } from '@gather/core/modules'
import type { TastingKind } from '@gather/core/tastings'
import type { Href } from 'expo-router'

import { moduleHref } from '../modules/moduleDestination'

export type DropTargetId =
  | 'recipe-import'
  | 'recipe-new-photo'
  | 'recipe-photo'
  | 'note-new'
  | 'note-append'
  | 'task-new'
  | 'grocery-line'
  | 'baby-memory'
  | 'cheese-photo'
  | 'wine-photo'
  | 'beer-photo'

/**
 * What stage two of the chooser asks for, if anything.
 *
 * `none` means confirming finishes the Drop. Everything else means one more
 * question — which note, which list, which recipe, which cheese — and that
 * stage is allowed to load, because by then a person has committed.
 */
export type DropPick =
  | 'none'
  | 'note'
  | 'task-list'
  | 'grocery-list'
  | 'recipe'
  | 'tasting-subject'

/**
 * What a route needs to name where the Drop went.
 *
 * Most targets name the record the Drop landed on — a note, a list, a recipe,
 * a subject, a Child. The two recipe targets write nothing yet, so their
 * screens are handed the Drop itself: the link to import, or the photo that is
 * already uploaded (ADR-0010) and the local file it was prepared from.
 */
interface DropRouteParamsById {
  'recipe-import': { link: string }
  'recipe-new-photo': { photoId: string; photoUri: string }
}

export type DropRouteParams<Id extends DropTargetId = DropTargetId> =
  Id extends keyof DropRouteParamsById ? DropRouteParamsById[Id] : { id: string }

interface DropTargetFields {
  module: ModuleId
  icon: ModuleIconName
  picks: DropPick
  /** Only a tasting target: which Kind stage two lists subjects from. */
  tastingKind?: TastingKind
  /**
   * The destination screen still has work to do, and can fail at it, so the
   * Drop stays pending until that screen saves — and the chooser stays under
   * it, so Back is somewhere else to put the Drop. That screen clears the Drop
   * when it saves (`useDrop().clear`), as the chooser does for every other
   * target. Only the importer: it reads the page on its own screen.
   */
  keepsDrop?: true
}

export type DropTarget = {
  [Id in DropTargetId]: DropTargetFields & {
    id: Id
    /** Where the person is standing once the Drop is finished. */
    route: (params: DropRouteParams<Id>) => Href
  }
}[DropTargetId]

const RECIPES: DropTarget[] = [
  {
    // No new Convex function and no second reader: a Drop aimed at Recipes is
    // an Import exactly as GLOSSARY.md already defines one, and it opens the
    // importer with the link already in it.
    id: 'recipe-import',
    module: 'recipes',
    icon: 'ChefHat',
    picks: 'none',
    keepsDrop: true,
    route: ({ link }) => moduleHref('/all/recipes/import', { link }),
  },
  {
    id: 'recipe-new-photo',
    module: 'recipes',
    icon: 'ChefHat',
    picks: 'none',
    route: ({ photoId, photoUri }) =>
      moduleHref('/all/recipes/new', { photoId, photoUri }),
  },
  {
    id: 'recipe-photo',
    module: 'recipes',
    icon: 'ChefHat',
    picks: 'recipe',
    route: ({ id }) => moduleHref('/all/recipes/recipe', { recipeId: id }),
  },
]

const noteRoute = ({ id }: { id: string }): Href =>
  ({ pathname: '/all/notes/[noteId]', params: { noteId: id } }) as Href

const NOTES: DropTarget[] = [
  {
    id: 'note-new',
    module: 'notes',
    icon: 'NotebookPen',
    picks: 'none',
    route: noteRoute,
  },
  {
    id: 'note-append',
    module: 'notes',
    icon: 'NotebookPen',
    picks: 'note',
    route: noteRoute,
  },
]

const TASKS: DropTarget[] = [
  {
    id: 'task-new',
    module: 'tasks',
    icon: 'ListChecks',
    // A task with nowhere to live is a task nobody sees again, so the list is
    // asked for rather than defaulted.
    picks: 'task-list',
    route: ({ id }) =>
      ({ pathname: '/all/tasks/[listId]', params: { listId: id } }) as Href,
  },
]

const GROCERIES: DropTarget[] = [
  {
    // Still the shortest path when the Group has one grocery list: it is the
    // destination and nothing is asked. With several, one per store
    // (APP-313), stage two asks which, and only then.
    id: 'grocery-line',
    module: 'groceries',
    icon: 'ShoppingCart',
    picks: 'grocery-list',
    route: ({ id }) => moduleHref('/all/groceries', { listId: id }),
  },
]

/**
 * Whether confirming stage one opens stage two before anything is written.
 *
 * A grocery line does not: the commit itself finds out whether the Group has
 * more than one grocery list, and only then is stage two the next screen.
 */
export function asksBeforeCommit(target: DropTarget): boolean {
  return target.picks !== 'none' && target.picks !== 'grocery-list'
}

const BABY_LOG: DropTarget[] = [
  {
    id: 'baby-memory',
    module: 'baby-log',
    icon: 'Baby',
    picks: 'none',
    route: () => moduleHref('/all/baby-log/timeline'),
  },
]

function tastingPhoto(
  id: 'cheese-photo' | 'wine-photo' | 'beer-photo',
  module: ModuleId,
  icon: ModuleIconName,
  kind: TastingKind,
): DropTarget {
  return {
    id,
    module,
    icon,
    picks: 'tasting-subject',
    tastingKind: kind,
    route: ({ id: subjectId }) =>
      moduleHref(`/all/tasting/${kind}/subject`, { subjectId }),
  }
}

/**
 * Every Module, and what it takes.
 *
 * The empty lists are the point. A Module with nothing to say still has to say
 * it, which is what stops the destination list quietly falling behind the app.
 */
export const DROP_TARGETS = {
  recipes: RECIPES,
  // Planning a dinner means choosing a day as well as a recipe, which is a
  // screen rather than a destination. A recipe Drop reaches the planner the
  // ordinary way, once it is a recipe.
  'meal-planner': [],
  groceries: GROCERIES,
  // Money is shared and entered by hand on purpose (ADR-0025).
  'recurring-costs': [],
  'shared-costs': [],
  'savings-goals': [],
  tasks: TASKS,
  'baby-log': BABY_LOG,
  // An event needs a date and a time, and no share sheet carries either.
  calendar: [],
  notes: NOTES,
  // A card is a number and a store; no share sheet carries both. Scanning is
  // the phone's capture verb for it (APP-142).
  'loyalty-cards': [],
  // A meter reading is typed against the previous one (APP-494); a photo of
  // the meter is not a reading until somebody types it.
  emergencyKit: [],
  // A shared link or text is no chore; chores lists take them in Tasks.
  chores: [],
  energy: [],
  cheeses: [tastingPhoto('cheese-photo', 'cheeses', 'Grape', 'cheese')],
  wines: [tastingPhoto('wine-photo', 'wines', 'Wine', 'wine')],
  beers: [tastingPhoto('beer-photo', 'beers', 'Beer', 'beer')],
} as const satisfies Record<ModuleId, readonly DropTarget[]>

/**
 * The declared order per payload kind, and the only place a kind is named.
 *
 * Order is the ranking a Drop gets when no host rule has anything to say about
 * it, which is most of the time: a link is usually a recipe, text is usually a
 * note, and a photo is usually the baby.
 */
export const DROP_ORDER = {
  url: ['recipe-import', 'note-new', 'note-append', 'task-new', 'grocery-line'],
  text: ['note-new', 'note-append', 'task-new', 'grocery-line'],
  image: [
    'baby-memory',
    // A photo kept with a note: a receipt, a whiteboard, the wifi sticker.
    'note-new',
    'note-append',
    'recipe-new-photo',
    'recipe-photo',
    'cheese-photo',
    'wine-photo',
    'beer-photo',
  ],
} as const satisfies Record<DropKind, readonly DropTargetId[]>

/**
 * Where lines picked out of a note can go (APP-350): the text destinations
 * that write one row per line into a list. Not the Notes targets, since the
 * lines are in a note already. Groceries first, as designs/notes L2 draws it.
 */
export const NOTE_LINE_ORDER = ['grocery-line', 'task-new'] as const satisfies
  readonly (typeof DROP_ORDER.text)[number][]

export type NoteLineTarget = Extract<
  DropTarget,
  { id: (typeof NOTE_LINE_ORDER)[number] }
>

/** The note-line destinations this build shows, in `NOTE_LINE_ORDER`. */
export function targetsForNoteLines(
  shown: (moduleId: ModuleId) => boolean = () => true,
): NoteLineTarget[] {
  return NOTE_LINE_ORDER.map(
    (id) => dropTargetById(id) as NoteLineTarget,
  ).filter((target) => shown(target.module))
}

const BY_ID: Record<string, DropTarget> = Object.fromEntries(
  Object.values(DROP_TARGETS as Record<string, readonly DropTarget[]>).flatMap(
    (targets) => targets.map((target) => [target.id, target] as const),
  ),
)

export function dropTargetById(id: DropTargetId): DropTarget {
  const target = BY_ID[id]
  if (!target) throw new Error(`Unknown drop target: ${id}`)
  return target
}

export type RankedDropTarget = DropTarget & {
  /** The one the chooser opens with already selected. Exactly one is true. */
  preselected: boolean
}

export interface DropDecisionInput {
  kind: DropKind
  /** The link's host, for a `url` Drop. Ignored for anything else. */
  host?: string | null
  /**
   * Whether this build shows a Module (`modules/moduleVisibility.ts`). A
   * destination in a Module the store build hides is not offered at all.
   */
  shown?: (moduleId: ModuleId) => boolean
}

/**
 * The destinations a Drop can be aimed at, best guess first.
 *
 * Never returns fewer destinations because of a host: the rule chooses which
 * one is preselected and nothing else. That is the guarantee the test asserts
 * directly, because it is the one a later change is most likely to break
 * without noticing.
 */
export function targetsForDrop({
  kind,
  host,
  shown = () => true,
}: DropDecisionInput): RankedDropTarget[] {
  const declared = DROP_ORDER[kind]
    .map((id) => dropTargetById(id))
    .filter((target) => shown(target.module))
  // A host says nothing about a photo or a paragraph of text — only a link has
  // one, and reading a stale one off anything else would rank by accident.
  const preference = kind === 'url' ? dropHostPreference(host ?? null) : null
  const preselectedId =
    (preference &&
      declared.find((target) => target.module === preference)?.id) ??
    declared[0]?.id

  return declared.map((target) => ({
    ...target,
    preselected: target.id === preselectedId,
  }))
}
