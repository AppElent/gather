import {
  amsterdamIsoDate,
  isIsoDate,
  isoDateIn,
} from '@gather/core/civil-date'
import { matchesRowFilters } from '@gather/core/search-filters'
import { isTimeZone } from '@gather/core/task-reminders'
import { ConvexError, type Infer, v } from 'convex/values'

import type { Id } from './_generated/dataModel'
import { query } from './_generated/server'
import {
  getMembership,
  isVisibleToGroups,
  requireGroupBySlug,
} from './lib/groupAccess'
import { findNotes, noteExcerpt } from './lib/noteSearch'
import { recipePhotoSigner } from './lib/photoAddresses'
import { indexSearch, normalized } from './lib/searchText'
import { tastingKindValidator } from './lib/tastings'

const RESULT_LIMIT = 30
const GROUP_RECORD_LIMIT = 200
/**
 * At most this many recipes Shared into the Group are searched. They come out
 * of the recipe budget rather than on top of it (the Group's own recipes get
 * what the shares leave), so shares add no recipe documents to the scan; the
 * title index adds up to `GROUP_MATCH_LIMIT` more. Rows, not bytes, are what the
 * budgets bound, and a recipe or note can be large.
 */
const SHARED_RECIPE_LIMIT = 50
/**
 * The most task lists and the most calendars of a Group that are searched,
 * oldest first (APP-786). An explicit bound, not a page size: a Group past it
 * has its newest lists and calendars unsearched. External lists count, since
 * `by_group` cannot tell them apart before they are read.
 *
 * The first `FULL_PARENT_LIMIT` also scan their newest `CHILD_RECORD_LIMIT`
 * rows, as a substring match needs; the rest read only their title index. Per
 * type that is at most 20 x (50 + 50) + 60 x 50 = 5,000 rows, so tasks and
 * events together stay near 10,000 document reads, leaving room for the other
 * types (about 2,500 at most) below Convex's 32,000. That counts rows, not
 * bytes: only a Group with long notes on nearly every match nears 16 MiB.
 * Raising `FULL_PARENT_LIMIT` raises that worst case a lot.
 */
const PARENT_LIMIT = 80
const FULL_PARENT_LIMIT = 20
const CHILD_RECORD_LIMIT = 50
/**
 * How many rows each search index adds to the newest ones read above: the best
 * matches by title however old, per Group for recipes and tastings, and per
 * list or calendar for tasks and events (APP-758). A read budget, not a page
 * size: past this many matches, the least relevant older ones are not read.
 * Who narrows these four index reads themselves, and Status the one on tasks,
 * so rows they rule out use none of it (APP-787). When cannot: search filters
 * are equality only and When is a date range. It filters the rows read, so an
 * old row in the range can be missed behind more than this many better matches
 * outside it.
 */
const GROUP_MATCH_LIMIT = 100
const CHILD_MATCH_LIMIT = 50

const resultTypeValidator = v.union(
  v.literal('recipe'),
  v.literal('task'),
  v.literal('note'),
  v.literal('tasting'),
  v.literal('calendarEvent'),
  v.literal('loyaltyCard'),
)

type ResultType = Infer<typeof resultTypeValidator>

/**
 * What a caller that names no `accepts` gets: the types the first phone
 * releases can open. An installed app routes an unknown type to the calendar
 * event screen, so a type added later reaches only the clients that ask for it.
 */
const ORIGINAL_TYPES: readonly ResultType[] = [
  'recipe',
  'task',
  'note',
  'tasting',
  'calendarEvent',
]

const resultValidator = v.object({
  id: v.string(),
  type: resultTypeValidator,
  title: v.string(),
  tags: v.array(v.string()),
  excerpt: v.string(),
  listName: v.optional(v.string()),
  /**
   * A task's list kind, so the web opens a grocery item at its Groceries
   * address (APP-1262). Older phone builds ignore it.
   */
  listKind: v.optional(v.string()),
  dueDate: v.optional(v.string()),
  dueTime: v.optional(v.string()), // HH:MM (APP-1259)
  kind: v.optional(v.string()),
  calendarName: v.optional(v.string()),
  date: v.optional(v.string()),
  startMinutes: v.optional(v.number()),
  endMinutes: v.optional(v.number()),
  /** A task's state, for the phone's Status filter (APP-613). */
  done: v.optional(v.boolean()),
  /**
   * The Member who added the record, for the phone's Who filter (APP-613).
   * Optional so a row from before a type recorded it still validates.
   */
  createdBy: v.optional(v.string()),
  creationTime: v.number(),
  /**
   * A recipe's photo address, so a result shows the same picture as Recipes
   * (APP-1258). Signed only for the results returned; absent without a photo.
   */
  imageUrl: v.optional(v.string()),
})

/** The rows of several reads, each once. */
function distinct<T extends { _id: string }>(...reads: T[][]): T[] {
  return [...new Map(reads.flat().map((row) => [row._id, row])).values()]
}

type SearchResult = Infer<typeof resultValidator> & { rank: number }

function matchRank(title: string, supportingText: string[], needle: string) {
  const primary = normalized(title)
  if (primary === needle) return 0
  if (primary.startsWith(needle)) return 1
  if (primary.includes(needle)) return 2
  return supportingText.some((value) => normalized(value).includes(needle))
    ? 3
    : null
}

/**
 * A title the search indexes match on words that are not next to each other
 * (`titleMatches`) ranks with a match in the supporting text, as a note's does.
 */
function matched(
  result: Omit<SearchResult, 'rank'>,
  supportingText: string[],
  needle: string,
  titleMatches: (title: string) => boolean = () => false,
): SearchResult | null {
  const rank =
    matchRank(result.title, supportingText, needle) ??
    (titleMatches(result.title) ? 3 : null)
  return rank === null ? null : { ...result, rank }
}

/**
 * The first, deliberately curated Group search. It normalizes all selected
 * records in one authorization-aware query so the phone never combines module
 * lists or learns about data it could not otherwise read.
 *
 * Notes come from their search index and their newest records (APP-348,
 * `lib/noteSearch.ts`). So do recipes, tastings, tasks and calendar events, by
 * title only (APP-758): the newest rows are matched on any substring, tags and
 * notes included, and older ones by whole word or last-word prefix. Every row
 * of the task lists and calendars past the 20th is matched that way (APP-786). Loyalty
 * cards, Shared-in recipes, lists and calendars are only scanned (the first
 * `PARENT_LIMIT` of each, APP-786). The fan-out
 * is globally bounded below Convex's read limit. That is a safety boundary, not
 * pagination.
 */
export const group = query({
  args: {
    groupSlug: v.string(),
    query: v.string(),
    /** The result types this client can open; absent means the original five. */
    accepts: v.optional(v.array(resultTypeValidator)),
    /**
     * One tasting Kind, when the search is narrowed to that tasting Module
     * (APP-613): Wines reads wines, so beers and cheeses cannot crowd it out.
     */
    kind: v.optional(tastingKindValidator),
    /**
     * The filters, applied before the 30 rows are taken (APP-633) by the
     * phone's own rules (`@gather/core/search-filters`). Optional: a client
     * from before them filters the rows it gets.
     */
    createdBy: v.optional(v.string()),
    when: v.optional(
      v.union(
        v.literal('today'),
        v.literal('week'),
        v.literal('month'),
        v.literal('earlier'),
      ),
    ),
    status: v.optional(v.union(v.literal('open'), v.literal('done'))),
    /**
     * Only grocery lists, or only the others, for the web's Groceries and
     * Tasks filters (APP-1262): read before the 30 rows are taken, so one
     * cannot crowd the other out.
     */
    lists: v.optional(v.union(v.literal('groceries'), v.literal('tasks'))),
    /**
     * The reader's civil date and IANA zone, which only `when` uses. Absent,
     * the zone is the Netherlands' and the date is today there.
     */
    today: v.optional(v.string()),
    timeZone: v.optional(v.string()),
  },
  returns: v.array(resultValidator),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    if (args.today !== undefined && !isIsoDate(args.today))
      throw new ConvexError('Invalid date')
    if (args.timeZone !== undefined && !isTimeZone(args.timeZone))
      throw new ConvexError('Invalid time zone')
    const needle = normalized(args.query)
    if (needle.length < 2) return []
    const { search, matches } = indexSearch(args.query)
    const searchable = search !== ''
    const accepts = new Set<ResultType>(args.accepts ?? ORIGINAL_TYPES)

    // Only the tables a type the caller asked for lives in are read, newest
    // first, so the bound drops the oldest records rather than the newest.
    const groupId = group._id
    const none = Promise.resolve([])

    // Who, as the index reads take it: a Member of this Group. Anything else,
    // a malformed id or a former Member's included, leaves the index reads as
    // they are, and the row filter below returns only rows with that creator.
    const whoId = args.createdBy
      ? ctx.db.normalizeId('users', args.createdBy)
      : null
    const creator =
      whoId && (await getMembership(ctx, groupId, whoId)) ? whoId : null

    // Share rows are small; read first so the Group's own recipes can take
    // whatever of the recipe budget the shares leave.
    const shares = accepts.has('recipe')
      ? await ctx.db
          .query('recipeShares')
          .withIndex('by_group', (q) => q.eq('groupId', groupId))
          .order('desc')
          .take(SHARED_RECIPE_LIMIT)
      : []
    const sharedIds = [...new Set(shares.map((share) => share.recipeId))]

    const [
      recentRecipes,
      recipeMatches,
      notes,
      recentSubjects,
      subjectMatches,
      calendars,
      taskLists,
      loyaltyCards,
    ] = await Promise.all([
      accepts.has('recipe')
        ? ctx.db
            .query('recipes')
            .withIndex('by_group', (q) => q.eq('groupId', groupId))
            .order('desc')
            .take(GROUP_RECORD_LIMIT - sharedIds.length)
        : none,
      accepts.has('recipe') && searchable
        ? ctx.db
            .query('recipes')
            .withSearchIndex('search_title', (q) => {
              const inGroup = q.search('title', search).eq('groupId', groupId)
              return creator ? inGroup.eq('createdByUserId', creator) : inGroup
            })
            .take(GROUP_MATCH_LIMIT)
        : none,
      accepts.has('note')
        ? findNotes(ctx, groupId, args.query)
        : none,
      accepts.has('tasting')
        ? args.kind
          ? ctx.db
              .query('tastingSubjects')
              .withIndex('by_group_kind', (q) =>
                q.eq('groupId', groupId).eq('kind', args.kind!),
              )
              .order('desc')
              .take(GROUP_RECORD_LIMIT)
          : ctx.db
              .query('tastingSubjects')
              .withIndex('by_group', (q) => q.eq('groupId', groupId))
              .order('desc')
              .take(GROUP_RECORD_LIMIT)
        : none,
      accepts.has('tasting') && searchable
        ? ctx.db
            .query('tastingSubjects')
            .withSearchIndex('search_name', (q) => {
              const inGroup = q.search('name', search).eq('groupId', groupId)
              const ofKind = args.kind ? inGroup.eq('kind', args.kind) : inGroup
              return creator ? ofKind.eq('createdByUserId', creator) : ofKind
            })
            .take(GROUP_MATCH_LIMIT)
        : none,
      accepts.has('calendarEvent')
        ? ctx.db
            .query('calendars')
            .withIndex('by_group', (q) => q.eq('groupId', groupId))
            .take(PARENT_LIMIT)
        : none,
      accepts.has('task')
        ? ctx.db
            .query('taskLists')
            .withIndex('by_group', (q) => q.eq('groupId', groupId))
            .take(PARENT_LIMIT)
        : none,
      accepts.has('loyaltyCard')
        ? ctx.db
            .query('loyaltyCards')
            .withIndex('by_group', (q) => q.eq('groupId', groupId))
            .order('desc')
            .take(GROUP_RECORD_LIMIT)
        : none,
    ])

    // Recipes Shared into the Group are in its collection too
    // (`lib/recipeShares.ts`). Each share row is re-checked against the recipe
    // it names, so one that lags `sharedGroupIds` never shows a recipe the
    // Group cannot see.
    const sharedIn = (await Promise.all(sharedIds.map((id) => ctx.db.get(id)))).filter(
      (recipe): recipe is NonNullable<typeof recipe> =>
        recipe !== null &&
        recipe.groupId !== groupId &&
        isVisibleToGroups(recipe, [groupId]),
    )

    const recipes = distinct(recentRecipes, recipeMatches)
    const subjects = distinct(recentSubjects, subjectMatches)

    const localLists = taskLists.filter(
      (list) =>
        list.provider === 'local' &&
        (args.lists === undefined ||
          (list.kind === 'groceries') === (args.lists === 'groceries')),
    )
    const [tasksByList, eventsByCalendar] = await Promise.all([
      Promise.all(
        localLists.map(async (list, position) => {
          const [recent, found] = await Promise.all([
            position < FULL_PARENT_LIMIT
              ? ctx.db
                  .query('tasks')
                  .withIndex('by_list', (q) => q.eq('listId', list._id))
                  .order('desc')
                  .take(CHILD_RECORD_LIMIT)
              : none,
            searchable
              ? ctx.db
                  .query('tasks')
                  .withSearchIndex('search_title', (q) => {
                    const inList = q.search('title', search).eq('listId', list._id)
                    const byWho = creator ? inList.eq('createdBy', creator) : inList
                    return args.status
                      ? byWho.eq('done', args.status === 'done')
                      : byWho
                  })
                  .take(CHILD_MATCH_LIMIT)
              : none,
          ])
          return { list, tasks: distinct(recent, found) }
        }),
      ),
      Promise.all(
        calendars.map(async (calendar, position) => {
          const [recent, found] = await Promise.all([
            position < FULL_PARENT_LIMIT
              ? ctx.db
                  .query('calendarEvents')
                  .withIndex('by_calendar', (q) =>
                    q.eq('calendarId', calendar._id),
                  )
                  .order('desc')
                  .take(CHILD_RECORD_LIMIT)
              : none,
            searchable
              ? ctx.db
                  .query('calendarEvents')
                  .withSearchIndex('search_title', (q) => {
                    const inCalendar = q
                      .search('title', search)
                      .eq('calendarId', calendar._id)
                    return creator ? inCalendar.eq('createdBy', creator) : inCalendar
                  })
                  .take(CHILD_MATCH_LIMIT)
              : none,
          ])
          return { calendar, events: distinct(recent, found) }
        }),
      ),
    ])

    const results: SearchResult[] = [
      ...[...recipes, ...sharedIn].flatMap((recipe) => {
        const found = matched(
          {
            id: recipe._id,
            type: 'recipe',
            title: recipe.title,
            tags: recipe.tags,
            excerpt: '',
            createdBy: recipe.createdByUserId,
            creationTime: recipe._creationTime,
          },
          recipe.tags,
          needle,
          matches,
        )
        return found ? [found] : []
      }),
      // Already matches: the rank only orders them, and words that are not
      // next to each other rank with a match in the body.
      ...notes.map((note): SearchResult => ({
        id: note._id,
        type: 'note',
        title: note.title,
        tags: [],
        excerpt: noteExcerpt(note.body),
        createdBy: note.createdBy,
        creationTime: note._creationTime,
        rank: matchRank(note.title, [], needle) ?? 3,
      })),
      ...subjects.flatMap((subject) => {
        const found = matched(
          {
            id: subject._id,
            type: 'tasting',
            title: subject.name,
            tags: [],
            excerpt: '',
            kind: subject.kind,
            createdBy: subject.createdByUserId,
            creationTime: subject._creationTime,
          },
          [],
          needle,
          matches,
        )
        return found ? [found] : []
      }),
      ...tasksByList.flatMap(({ list, tasks }) =>
        tasks.flatMap((task) => {
          const found = matched(
            {
              id: task._id,
              type: 'task',
              title: task.title,
              tags: [],
              excerpt: '',
              listName: list.name,
              ...(list.kind ? { listKind: list.kind } : {}),
              dueDate: task.dueDate,
              ...(task.dueTime ? { dueTime: task.dueTime } : {}),
              done: task.done,
              createdBy: task.createdBy,
              creationTime: task._creationTime,
            },
            [task.notes ?? '', list.name],
            needle,
            matches,
          )
          return found ? [found] : []
        }),
      ),
      ...eventsByCalendar.flatMap(({ calendar, events }) =>
        events.flatMap((event) => {
          const found = matched(
            {
              id: event._id,
              type: 'calendarEvent',
              title: event.title,
              tags: [],
              excerpt: '',
              calendarName: calendar.name,
              date: event.date,
              startMinutes: event.startMinutes,
              endMinutes: event.endMinutes,
              createdBy: event.createdBy,
              creationTime: event._creationTime,
            },
            [calendar.name],
            needle,
            matches,
          )
          return found ? [found] : []
        }),
      ),
      // Found by its store and by whose card it is ("Sam's Bonuskaart").
      ...loyaltyCards.flatMap((card) => {
        const found = matched(
          {
            id: card._id,
            type: 'loyaltyCard',
            title: card.storeName,
            tags: [],
            excerpt: card.holder ?? '',
            createdBy: card.createdByUserId,
            creationTime: card._creationTime,
          },
          [card.holder ?? ''],
          needle,
        )
        return found ? [found] : []
      }),
    ]

    const zone = args.timeZone ?? group.timeZone
    let dayAt: (at: number) => string = amsterdamIsoDate
    if (args.when && zone !== undefined) {
      try {
        dayAt = isoDateIn(zone)
      } catch {
        // A stored Group zone this runtime cannot parse: keep the Dutch day.
      }
    }
    // The clock is read only when needed: it would make the result uncacheable.
    const today = args.today ?? (args.when ? dayAt(Date.now()) : '')
    const calendar = { today, dayAt }
    const filters = {
      who: args.createdBy,
      when: args.when,
      status: args.status,
    }

    const shown = results
      .filter(
        (result) =>
          accepts.has(result.type) &&
          matchesRowFilters(result, filters, calendar),
      )
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          b.creationTime - a.creationTime ||
          a.title.localeCompare(b.title),
      )
      .slice(0, RESULT_LIMIT)

    const photos = new Map<string, Id<'_storage'>>()
    for (const recipe of [...recipes, ...sharedIn])
      if (recipe.imageId) photos.set(recipe._id, recipe.imageId)
    const sign = photos.size ? await recipePhotoSigner(ctx) : null
    return Promise.all(
      shown.map(async ({ rank: _rank, ...result }) => {
        const imageId = result.type === 'recipe' ? photos.get(result.id) : null
        const imageUrl = imageId && sign ? await sign(imageId) : null
        return imageUrl ? { ...result, imageUrl } : result
      }),
    )
  },
})
