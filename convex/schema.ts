import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  babyBarSlotValidator,
  babyEventDataValidator,
  babyEventTypeValidator,
  babySexValidator,
} from './lib/babyEvents'
import {
  calendarColorValidator,
  calendarOverrideValidator,
  calendarPeopleFilterValidator,
  calendarSubscriptionValidator,
  calendarViewValidator,
  eventRepeatValidator,
} from './lib/calendar'
import {
  energyAssetKindValidator,
  energyCarrierValidator,
  energyChannelKindValidator,
  energyContractKindValidator,
  energyFixedTariffsValidator,
  energyOffPeriodValidator,
  energyPriceFeedStatusValidator,
  energyPriceProviderValidator,
  energyPriceScopeValidator,
  energySourceKindValidator,
  energySourceStatusValidator,
  energyTariffValidator,
  energyUnitValidator,
} from './lib/energy'
import {
  buyingCostLinesValidator,
  holdingFields,
  holdingTransactionFields,
  loanPartFields,
  netWorthKindValidator,
  netWorthRowValidator,
  recurringCostFields,
  splitPartyValidator,
  splitScenarioFields,
  transferTaxBandValidator,
} from './lib/finance'
import {
  groceryAisleValidator,
  groceryCacheSourceValidator,
  groceryMealShareValidator,
  groceryRetailerValidator,
  groceryUnitValidator,
} from './lib/groceryFields'
import { groupRoleValidator } from './lib/groupAccess'
import { mealSlotValidator, weekPlanWishValidator } from './lib/kitchen'
import {kitBatchFields,kitItemFields,kitReceipt} from './lib/kitFields'
import {
  barcodeFormatValidator,
  formatConfidenceValidator,
  retailerCategoryValidator,
} from './lib/loyaltyCards'
import { mealPreferencesFields } from './lib/mealPreferences'
import {
  dailyPushValidator,
  energyCheapestPushValidator,
  eventReminderSettingValidator,
  notificationPayloadValidator,
  notificationSwitchesValidator,
  pushLocaleValidator,
  pushPlatformValidator,
} from './lib/notificationFields'
import {
  potCategoryValidator,
  potHistoryKindValidator,
  potSplitValidator,
  potStatusValidator,
} from './lib/pots'
import { recipeFields } from './lib/recipeFields'
import {
  externalProviderValidator,
  providerConfigValidator,
  taskAddedViaValidator,
  taskListColorValidator,
  taskListDisplayValidator,
  taskListIconValidator,
  taskListKindValidator,
  taskPriorityValidator,
  taskProviderValidator,
  taskReminderValidator,
  taskRepeatValidator,
} from './lib/taskFields'
import { taskSectionValidator } from './lib/taskSections'
import {
  tastingAttributesValidator,
  tastingKindValidator,
} from './lib/tastings'

export default defineSchema({
  /**
   * The verified Sign in with Apple users (`sub`) Clerk links to an AppElent
   * login, keyed by its Clerk subject (APP-388). Mirrored from Clerk's signed
   * `user.created`/`user.updated` webhook (`convex/http.ts`) so web Apple
   * revocation can bind a code to the caller without a Clerk admin key on
   * Convex. Only logins with an Apple link have a row; `user.deleted` drops
   * it, and deleting Gather's data only keeps it, because the login stays.
   * `clerkUpdatedAt` is the Clerk user's `updated_at`, so an older delivery
   * never overwrites a newer one.
   */
  appleSignInLinks: defineTable({
    clerkId: v.string(),
    appleUserIds: v.array(v.string()),
    clerkUpdatedAt: v.number(),
  }).index('by_clerkId', ['clerkId']),
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    imageUrl: v.optional(v.string()),
    defaultGroupId: v.optional(v.id('groups')),
    // Set the moment somebody asks for their account to be deleted, and only
    // ever cleared by the row itself going. The purge runs across several
    // scheduled steps, so for a few seconds this row still exists while
    // nothing it owns does — and `ensureUser` runs on every app mount and
    // would otherwise hand the account straight back. This is what stops it.
    // Deleting Gather's data only, and the Clerk webhook, also release the
    // row's `clerkId` (`released:<id>`), so the tombstone never blocks the
    // login from starting again (ADR-0050).
    deletedAt: v.optional(v.number()),
    // Where Pins used to live, back when one person had one set of them for
    // every Group at once. They are per Group now and live on the membership
    // row below (ADR-0005); nothing writes this field any more.
    //
    // It is still read, as the seed for a Group somebody has not chosen pins
    // in — which is what lets the change land without a backfill and without
    // anyone signing in to find their navigation reset. The contract half of
    // expand–contract: droppable once every membership carries its own list.
    pinnedModuleIds: v.optional(v.array(v.string())),
    // Which push notifications this person wants, in every Group (APP-298).
    // Absent, or a switch absent inside it, means on; a Group is muted on its
    // membership row below.
    notificationSwitches: v.optional(notificationSwitchesValidator),
    // How long before a timed event this person is reminded, in every Group
    // (APP-333): minutes, or `off`. Absent is 15 minutes
    // (`DEFAULT_EVENT_REMINDER`); an all-day event has none unless set on it.
    eventReminderDefault: v.optional(eventReminderSettingValidator),
  }).index('by_clerkId', ['clerkId']),

  kitItems: defineTable(kitItemFields).index('by_group', ['groupId']),
  kitBatches: defineTable(kitBatchFields)
    .index('by_group', ['groupId'])
    .index('by_group_item', ['groupId', 'itemId'])
    .index('by_group_day', ['groupId', 'labelDay']),
  kitCommands: defineTable({
    groupId: v.id('groups'),
    requestId: v.string(),
    fingerprint: v.string(),
    ...kitReceipt,
  })
    .index('by_group', ['groupId'])
    .index('by_group_request', ['groupId', 'requestId']),
  kitNotices: defineTable({
    groupId: v.id('groups'),
    membershipId: v.id('memberships'),
    batchId: v.id('kitBatches'),
    labelDay: v.string(),
    queuedAt: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_delivery', ['groupId', 'membershipId', 'batchId', 'labelDay'])
    .index('by_member', ['membershipId']),

  groups: defineTable({
    kitLeadDays: v.optional(v.number()),
    name: v.string(),
    inviteCode: v.string(),
    // Globally unique: Group-scoped functions take the Current Group as
    // `groupSlug` and resolve it by this.
    slug: v.string(),
    icon: v.optional(v.string()),
    imageId: v.optional(v.id('_storage')),
    // IANA zone of the Group's calendar "today" (APP-475), validated by
    // `groups.setTimeZone`. Absent: clients use the device's zone.
    timeZone: v.optional(v.string()),
    // The list the Groceries Module opened before a Group could have several
    // grocery lists (APP-313). Installed phones still read it through
    // `kitchen.groceries` and write it through `kitchen.setGroceryList`; a
    // newer phone never reads it: it opens the grocery list last used on it,
    // else the first, and tells `taskLists.create` to keep this pointer
    // (`keepGroceryList`). Contract: drop once the OTA that reads
    // `taskLists.list` alone has reached every installed build
    // (docs/migrations/README.md); `backfillGroceryListKind` ran everywhere.
    groceryListId: v.optional(v.id('taskLists')),
  })
    .index('by_imageId', ['imageId'])
    .index('by_inviteCode', ['inviteCode'])
    .index('by_slug', ['slug']),

  memberships: defineTable({
    kitReminders: v.optional(v.boolean()),
    groupId: v.id('groups'),
    userId: v.id('users'),
    role: groupRoleValidator,
    // The Modules this person keeps in *this* Group's navigation, in their own
    // order (ADR-0005). A membership is already exactly one person in one
    // Group, so the pair needs no table of its own — and a Pin then has the
    // lifetime it should: leave the Group and your choices for it go with the
    // row, instead of outliving your access to the place they described.
    //
    // Still one person's choice and still invisible to the rest of the Group.
    // What changed is that a wine club and a household are different rooms, and
    // the Modules worth reaching first differ between them.
    //
    // Opaque strings, deliberately: the Module catalog is a client concept and
    // this schema must not know it. Absent means "has not chosen in this
    // Group", which falls back to the person's pre-ADR-0005 list and then to
    // the default defined in code; an empty array means "chose to keep none".
    pinnedModuleIds: v.optional(v.array(v.string())),
    hiddenCalendarIds: v.optional(v.array(v.id('calendars'))),
    calendarView: v.optional(calendarViewValidator),
    calendarPeopleFilter: v.optional(calendarPeopleFilterValidator),
    // Whether this person's calendar also shows the Group's planned dinners
    // and its tasks due that day (APP-343). One person's choice in this Group;
    // absent means both off.
    calendarOverlays: v.optional(
      v.object({ meals: v.boolean(), tasks: v.boolean() }),
    ),
    // This person sends themselves no push notifications from this Group
    // (APP-298). One person's choice, like Pins, and it goes with the row.
    notificationsMuted: v.optional(v.boolean()),
    // This person's https payment-request link for the pots of this Group,
    // unless a pot has its own (APP-325). One person's choice, like Pins.
    paymentLink: v.optional(v.string()),
    // The cheapest hours tomorrow, pushed once a day after the prices arrive
    // (APP-499). One person's choice in this Group; absent means off.
    energyCheapestPush: v.optional(energyCheapestPushValidator),
    // Avondoverzicht and Eten vanavond (APP-1261): one person's daily pushes
    // in this Group, each on or off with its time. Absent means off.
    eveningBriefing: v.optional(dailyPushValidator),
    dinnerNudge: v.optional(dailyPushValidator),
    // When this person answered Home's one-time offer of the two in this
    // Group. Absent: not yet offered.
    dailyPushOfferedAt: v.optional(v.number()),
    // When this person hid Home's setup card in this Group (APP-1253).
    // Absent: not hidden. Only they write it, and only for their own row.
    homeSetupDismissedAt: v.optional(v.number()),
  })
    .index('by_user', ['userId'])
    .index('by_group', ['groupId']),

  recipes: defineTable({
    // A recipe belongs to a Group, not to whoever typed it in. `groupId` is the
    // home Group; `sharedGroupIds` are the further Groups it is visible in and
    // never contains `groupId`. `createdByUserId` is attribution — it records
    // who added the recipe and confers no ownership and no access (GLOSSARY.md).
    // All three are required: an optional ownership field is a schema that has
    // stopped saying who owns the row.
    groupId: v.id('groups'),
    sharedGroupIds: v.array(v.id('groups')),
    createdByUserId: v.id('users'),
    ...recipeFields,
    nutritionStale: v.optional(v.boolean()),
  })
    .index('by_imageId', ['imageId'])
    .index('by_group', ['groupId'])
    // Old recipes by title word, as the next three `search_` indexes do for
    // theirs (`search.ts`, APP-758). The creator and `done` narrow the read to
    // the Who and Status filters (APP-787).
    .searchIndex('search_title', {
      searchField: 'title',
      filterFields: ['groupId', 'createdByUserId'],
    }),

  // One row per Group a recipe is Shared into: an index of
  // `recipes.sharedGroupIds`, which stays the source of truth. A Convex index
  // cannot key on membership of an array, so this is how "the recipes shared
  // into this Group" is read without scanning every recipe. Written only by
  // `lib/recipeShares.ts`; `groupId` is the Group shared *into*, not the
  // recipe's home.
  recipeShares: defineTable({
    recipeId: v.id('recipes'),
    groupId: v.id('groups'),
  })
    .index('by_group', ['groupId'])
    .index('by_recipe_group', ['recipeId', 'groupId']),

  taskLists: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    provider: taskProviderValidator,
    providerConfig: v.optional(providerConfigValidator),
    order: v.number(),
    display: v.optional(taskListDisplayValidator),
    // APP-306. Optional, and absent on every list made before them: an absent
    // kind is a plain list, and an absent icon or colour is the kind's own
    // (`taskListFace` in `@gather/core/task-lists`).
    kind: v.optional(taskListKindValidator),
    /**
     * When the list stopped being a grocery list (APP-2045): the Group named
     * another, or none. Its items' meal shares were as they name them then
     * (`leftGroceriesOf`). Cleared when it is a grocery list again. Absent on
     * every other list.
     */
    leftGroceriesAt: v.optional(v.number()),
    icon: v.optional(taskListIconValidator),
    color: v.optional(taskListColorValidator),
    /**
     * When a Member last chose "Clear checked" on a grocery list (APP-310):
     * items checked before it leave the list's Checked section but stay in
     * Recent. Absent until the first clear.
     */
    checkedClearedAt: v.optional(v.number()),
    /**
     * A grocery list's aisle order, the way its store is walked (APP-313).
     * Absent is the default walking order (`GROCERY_AISLES`); a reader goes
     * through `aisleOrder` in `@gather/core/groceries`, which also places an
     * aisle added after the order was saved.
     */
    aisleOrder: v.optional(v.array(groceryAisleValidator)),
    /**
     * The store a grocery list is for ("Winkel", APP-1185); absent is none.
     * Only on a grocery list: `taskLists.setRetailer` refuses it elsewhere.
     */
    retailer: v.optional(groceryRetailerValidator),
    /**
     * A Member switched the "Maybe needed" suggestions off for this grocery
     * list (APP-311). Absent is on.
     */
    suggestionsOff: v.optional(v.boolean()),
    /**
     * Names a Member hid from this list's suggestions for good (APP-311), as
     * `groceryTitleKey`s, at most `HIDDEN_SUGGESTIONS_LIMIT`. Absent is none.
     */
    hiddenSuggestions: v.optional(v.array(v.string())),
    // APP-357. The list's sections in the order they are drawn; absent on
    // every list made before them, which reads as no sections.
    sections: v.optional(v.array(taskSectionValidator)),
  }).index('by_group', ['groupId']),

  // Rows exist only for provider === 'local' lists.
  tasks: defineTable({
    listId: v.id('taskLists'),
    title: v.string(),
    done: v.boolean(),
    dueDate: v.optional(v.string()), // ISO date, YYYY-MM-DD
    // HH:MM on the Group's clock (APP-1259); absent is all-day. Never stored
    // without dueDate.
    dueTime: v.optional(v.string()),
    priority: v.optional(taskPriorityValidator),
    labels: v.optional(v.array(v.string())),
    notes: v.optional(v.string()),
    // A wishlist item's link (http or https only) and price in cents (APP-306).
    url: v.optional(v.string()),
    priceCents: v.optional(v.number()),
    createdBy: v.id('users'),
    order: v.number(),
    /**
     * The aisle of an item on a Group's grocery list (APP-353), set by the
     * server when the item is added and by a Member's correction. Absent on
     * other lists and on items added before recognition existed.
     */
    category: v.optional(groceryAisleValidator),
    /**
     * A grocery item's amount and unit (APP-309): "2 pakken melk" is the
     * title "melk" with 2 `pak`. Only on grocery lists, and absent on items
     * added without an amount and on every item from before amounts: those
     * read as one, with no unit shown.
     */
    quantity: v.optional(v.number()),
    unit: v.optional(groceryUnitValidator),
    /**
     * The planned meals that put some of a grocery item on the list, and how
     * much each asked (APP-1990, `groceryLines.add` from the week menu): a
     * later week tops up only its own meals' shares. Absent on items added
     * any other way and on every item from before.
     */
    mealShares: v.optional(v.array(groceryMealShareValidator)),
    /**
     * Shares of meals that left the dish they were for (taken off the plan,
     * or swapped) while the item stayed as it was, because other meals still
     * want it (APP-2024). They want nothing and are named nowhere; the meal's
     * Undo, or the meal getting that dish back, puts them back in
     * `mealShares`. Only on items without an amount.
     */
    retiredShares: v.optional(v.array(groceryMealShareValidator)),
    /**
     * When an item with meal shares that moved onto list `listId`, no
     * grocery list, left the grocery lists (APP-2045): the Group's newest
     * dinner link then (`leaveBoundary`), or null when that is unknown (it
     * left before this was kept). Its shares were as they name them then.
     * It holds only while the item is on that list and the list's own
     * `leftGroceriesAt` is still `listAt`; else the list's counts
     * (`leftGroceriesOf`). Absent on items that never moved so.
     */
    leftGroceries: v.optional(
      v.object({
        at: v.union(v.number(), v.null()),
        listId: v.id('taskLists'),
        listAt: v.optional(v.number()),
      }),
    ),
    // Put on the list by planned meals and not added to by hand since
    // (APP-1990), so taking groceries off with a meal can tell them apart.
    mealMade: v.optional(v.boolean()),
    /**
     * The person wrote or cleared a grocery item's note by hand (APP-2034):
     * it is theirs, also empty or reading as its meals' own label, so no
     * meal label is written in it, also through taking groceries off and
     * their Undo. Absent everywhere else; a meal writing a note, or a hand
     * edit of the item's name or amount, drops it.
     */
    noteByHand: v.optional(v.boolean()),
    /**
     * When the person last wrote or cleared that note by hand (APP-2034).
     * Kept when a meal writes a note since: a label from before it, put back
     * by an Undo, stays off the note, and so does text from an older Undo. A
     * hand edit of the item's name or amount drops it.
     */
    noteByHandAt: v.optional(v.number()),
    /**
     * When the task was last checked (APP-310); cleared when it is unchecked.
     * Absent on open tasks and on tasks checked before it existed. A grocery
     * list's Recent is its checked items, newest first, read through
     * `by_list_and_done_at`.
     */
    doneAt: v.optional(v.number()),
    /**
     * The one Member responsible for the task (APP-302): a current Member of
     * the list's Group, checked on every write. Leaving the Group clears it
     * (`detachFromGroup`). Absent is nobody, and on every task from before.
     */
    assigneeId: v.optional(v.id('users')),
    /**
     * Present while the assignee has not yet opened a task someone else gave
     * them: who gave it and when. It is the in-app notice beside the push
     * (APP-302); opening the task, a new assignee, or none clears it.
     */
    assignmentNotice: v.optional(
      v.object({ by: v.id('users'), at: v.number() }),
    ),
    /**
     * The Members who take turns at a repeating chore (APP-1089), in turn
     * order: completing an occurrence gives the task to the next of them
     * (`nextTurn` in `@gather/core/chores`). Only on chores lists. Members
     * who left the Group stay listed and are skipped. Absent is no turns,
     * and on every task from before; an installed app from before never
     * reads it and sees only the assignee change.
     */
    rotation: v.optional(v.array(v.id('users'))),
    /**
     * How many times the task was given to someone by hand since turns
     * (APP-1089). A completion keeps the count it saw; undo gives a turn
     * back only while the count is the same, so it never takes back a hand
     * assignment. Absent is none.
     */
    handAssignments: v.optional(v.number()),
    /**
     * How many times an occurrence of this repeating task was completed or
     * undone (APP-2204). It only goes up, so `occurrenceOf` names the open
     * occurrence even when an early completion or an undo brings back a due
     * date seen before. Absent is none, as on every task from before.
     */
    round: v.optional(v.number()),
    /**
     * How the task comes back once completed (APP-303). Absent on a task that
     * does not repeat, which is every task from before repeats. A repeating
     * task stays open: completing it moves `dueDate` on and writes a
     * `taskCompletions` row.
     */
    repeat: v.optional(taskRepeatValidator),
    /**
     * A reminder somebody chose (APP-305); a due date alone sets none. Absent
     * on every task without one. Its send is a `scheduledNotifications` row
     * under `taskReminderKey`, kept in step by `lib/taskReminders.ts`.
     */
    reminder: v.optional(taskReminderValidator),
    /**
     * The section of its list the task sits in (APP-357): an id from
     * `taskLists.sections`. Absent, or naming a section the list no longer
     * has, it sits under "No section". Installed apps from before sections
     * never read it and draw the task as before.
     */
    sectionId: v.optional(v.string()),
    /**
     * The task this one is a step of (APP-304): a task on the same list that
     * has no parent itself, so subtasks are one level deep. Absent on every
     * other task, and on every task from before subtasks. A subtask is a
     * whole task (own check, assignee, due date) but never repeats on its own;
     * it reopens when its parent's next occurrence comes. An installed app
     * from before subtasks draws one as an ordinary row of the list.
     */
    parentTaskId: v.optional(v.id('tasks')),
    /**
     * Where a grocery item came from (APP-569): `suggestion` when it was
     * added from Maybe needed. Set once by `tasks.add` and kept through
     * edits and moves; a put-back copy is a new item and has none. Absent on
     * every other item and on every item from before, which show no line.
     */
    addedVia: v.optional(taskAddedViaValidator),
  })
    .index('by_list', ['listId'])
    // The end of a list without reading all of it (APP-368).
    .index('by_list_and_order', ['listId', 'order'])
    // A list's open items without reading what was checked off (APP-314).
    .index('by_list_and_done', ['listId', 'done'])
    // A list's newest checked items without reading the rest (APP-310).
    .index('by_list_and_done_at', ['listId', 'doneAt'])
    // A person's tasks across lists: the leave-Group clean-up, the in-app
    // notice, and later the "Mine" smart list (APP-301).
    .index('by_assignee', ['assigneeId'])
    // A task's subtasks without reading the rest of its list (APP-304).
    .index('by_parent', ['parentTaskId'])
    // A list's tasks due in a window, for the calendar's overlay (APP-343).
    .index('by_list_and_due', ['listId', 'dueDate'])
    .searchIndex('search_title', {
      searchField: 'title',
      filterFields: ['listId', 'done', 'createdBy'],
    }),

  /**
   * One completion of a repeating task (APP-303): who, when, and the due
   * date it moved from and to, so the completion can be undone right after.
   * Carries the task's Group so the Group's deletion and export reach it
   * without walking its lists; deleted with its task.
   */
  taskCompletions: defineTable({
    groupId: v.id('groups'),
    taskId: v.id('tasks'),
    completedBy: v.id('users'),
    completedAt: v.number(),
    /** The completer's calendar day, `YYYY-MM-DD`. */
    completedOn: v.string(),
    previousDueDate: v.optional(v.string()),
    nextDueDate: v.string(),
    /**
     * The subtasks that were checked when this completion reopened them
     * (APP-304), so undoing it checks those again. Absent when none were,
     * and on every completion from before subtasks.
     */
    reopenedSubtaskIds: v.optional(v.array(v.id('tasks'))),
    /**
     * The turn this completion passed on (APP-1089): from whom (`null` was
     * nobody, with the notice they had not opened yet) to whom, so undoing
     * it gives the turn back while nobody has given the chore to someone
     * by hand since (`handAssignments`, the task's count when it was done).
     * Absent when the completion passed no turn, and on every completion
     * from before turns.
     */
    turn: v.optional(
      v.object({
        from: v.union(v.id('users'), v.null()),
        fromNotice: v.optional(
          v.object({ by: v.id('users'), at: v.number() }),
        ),
        to: v.id('users'),
        handAssignments: v.optional(v.number()),
      }),
    ),
  })
    .index('by_task', ['taskId'])
    .index('by_group', ['groupId'])
    // Who did what (APP-2204): a Group's completions in a period.
    .index('by_group_and_completed_on', ['groupId', 'completedOn']),

  /**
   * A Group's own aisle for a grocery name: written when a Member moves an
   * item to another aisle, and it wins over everything else for that Group
   * (APP-353). `name` is the `groceryKey` of the item's name.
   */
  groceryCategoryOverrides: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    aisle: groceryAisleValidator,
    updatedBy: v.id('users'),
    updatedAt: v.number(),
  })
    .index('by_group_and_name', ['groupId', 'name'])
    .index('by_name_and_aisle', ['name', 'aisle']),

  /**
   * The store's product a Group chose for a grocery name, so the choice is
   * made once for every list (APP-1185). `name` is the `groceryKey` of the
   * item's title; at most one row per Group, retailer and name. Price, Bonus
   * and picture are not kept: they go stale.
   */
  groceryRetailerProducts: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    retailer: groceryRetailerValidator,
    /** Albert Heijn's `webshopId`. */
    productId: v.number(),
    /** As they read when the product was chosen. */
    title: v.string(),
    unitSize: v.string(),
    updatedBy: v.id('users'),
    updatedAt: v.number(),
  }).index('by_group_retailer_name', ['groupId', 'retailer', 'name']),

  /**
   * The shared answer for a grocery name the bundled dictionary does not
   * know: asked of a small model once, or agreed by at least three Groups'
   * corrections (APP-353). Holds no Group or person data: the key is the
   * normalised name only. `aisle` is absent while the question is out. Rows
   * nothing backs any more are pruned daily (ADR-0049).
   */
  groceryCategoryCache: defineTable({
    name: v.string(),
    aisle: v.optional(groceryAisleValidator),
    source: groceryCacheSourceValidator,
    askedAt: v.number(),
    answeredAt: v.optional(v.number()),
    /**
     * Items added while the question was out, moved when the answer comes
     * in, however late (APP-368). Cleared with the answer.
     */
    waitingTaskIds: v.optional(v.array(v.id('tasks'))),
  }).index('by_name', ['name']),

  /**
   * How many grocery-aisle questions went to the model on a UTC day: the
   * global budget behind the AI fallback, separate from any person's own
   * cap (`lib/aiUsage.ts`), because nobody asked for these calls.
   */
  groceryAiUsage: defineTable({
    /** `YYYY-MM-DD`, UTC. */
    day: v.string(),
    count: v.number(),
  }).index('by_day', ['day']),

  /**
   * The same questions counted per Group (APP-368), so one Group cannot spend
   * the whole day's global budget. Goes with the Group.
   */
  groceryAiGroupUsage: defineTable({
    groupId: v.id('groups'),
    /** `YYYY-MM-DD`, UTC. */
    day: v.string(),
    count: v.number(),
  }).index('by_group_and_day', ['groupId', 'day']),

  notes: defineTable({
    groupId: v.id('groups'),
    title: v.string(),
    body: v.string(),
    pinned: v.optional(v.boolean()),
    createdBy: v.id('users'),
    // Who last changed it. Absent on notes nobody has edited since this was
    // added; the creator is the last editor of those.
    updatedBy: v.optional(v.id('users')),
    updatedAt: v.number(),
    // Title and body, for `search_text`; written by `lib/noteSearch.ts` only,
    // never shown.
    searchText: v.string(),
    // Recently deleted (APP-346): set when a Member deletes the note, cleared
    // when one restores it. A deleted note is hidden from every read but
    // Recently deleted, and purged 30 days later (`notes.purgeExpired`).
    deletedAt: v.optional(v.number()),
    deletedBy: v.optional(v.id('users')),
  })
    .index('by_group', ['groupId'])
    // Newest first, page by page (`notes.listPage`, APP-700).
    .index('by_group_and_updatedAt', ['groupId', 'updatedAt'])
    // Recently deleted, newest first, and the daily purge (APP-346).
    .index('by_group_and_deletedAt', ['groupId', 'deletedAt'])
    // The pinned notes that are not deleted, newest first (APP-761), so
    // `listPage`'s `pinnedOnly` reads only those.
    .index('by_group_and_pinned_and_deletedAt_and_updatedAt', [
      'groupId',
      'pinned',
      'deletedAt',
      'updatedAt',
    ])
    // Title and body together (APP-701).
    .searchIndex('search_text', {
      searchField: 'searchText',
      filterFields: ['groupId'],
    }),

  /**
   * A photo in a note (APP-349), under the stored-files contract. The body
   * shows it as `![caption](note-image:<id>)`; a save that takes that line out
   * deletes the row and its file, and so does destroying the note.
   */
  noteImages: defineTable({
    groupId: v.id('groups'),
    noteId: v.id('notes'),
    storageId: v.id('_storage'),
    width: v.number(),
    height: v.number(),
    createdBy: v.id('users'),
  })
    .index('by_note', ['noteId'])
    .index('by_group', ['groupId'])
    .index('by_storageId', ['storageId']),

  mealEntries: defineTable({
    groupId: v.id('groups'),
    title: v.string(),
    prepMinutes: v.optional(v.number()),
    createdBy: v.id('users'),
  }).index('by_group', ['groupId']),

  // Planned meals (ADR-0027). The table keeps its first name: renaming it
  // would be a copy migration with nothing to gain. At most one row per
  // Group, date and slot.
  plannedDinners: defineTable({
    groupId: v.id('groups'),
    date: v.string(),
    slot: mealSlotValidator,
    recipeId: v.optional(v.id('recipes')),
    mealEntryId: v.optional(v.id('mealEntries')),
    title: v.string(),
    prepMinutes: v.optional(v.number()),
    // Absent: as many as eat along.
    servings: v.optional(v.number()),
    note: v.optional(v.string()),
    // Absent: the Group's default eaters for that evening.
    eaterIds: v.optional(v.array(v.id('users'))),
  })
    .index('by_group', ['groupId'])
    .index('by_group_date', ['groupId', 'date']),

  // Undo's provenance (APP-2025): Undo of taking a planned meal off puts it
  // back as a new row, and a grocery item an Undo puts back is a new row too.
  // A link from each old row to its new one lets a later Undo, whose snapshot
  // still names the old row, find where it lives now, however often it came
  // back in between. Its own tables, because the rows in between are deleted
  // and their links with them would be. Bookkeeping only: never shown. A
  // dinner's links stay while the Group does: an item off the grocery lists
  // for weeks still finds its dinners when it comes back. An item's links go
  // a week on, a few at a time as new ones are made, long after any Undo
  // they could serve. A link from a row to itself records that Undo gave it
  // another dish in place (APP-2027): a swap undone after its Recipe went;
  // one from and to the same dish, the dish such a row held as it went.
  plannedDinnerRestores: defineTable({
    groupId: v.id('groups'),
    from: v.id('plannedDinners'),
    to: v.id('plannedDinners'),
    /** The dish `from` held, and the one `to` holds: shares of that dish take the new one. */
    fromDish: v.optional(v.string()),
    toDish: v.string(),
  })
    .index('by_group', ['groupId'])
    .index('by_group_from', ['groupId', 'from']),
  groceryRestores: defineTable({
    groupId: v.id('groups'),
    from: v.id('tasks'),
    to: v.id('tasks'),
    /**
     * The aisle and note the put-back gave `to`, while `to` is the row it
     * made: a later Undo of `from` may bring the row's last ones while the
     * person left these as they were.
     */
    made: v.optional(
      v.object({
        category: v.optional(groceryAisleValidator),
        notes: v.optional(v.string()),
        /** When the row they came from had each set: its Undo's `aisleAt` and `noteAt`. */
        aisleAt: v.optional(v.number()),
        noteAt: v.optional(v.number()),
      }),
    ),
  })
    .index('by_group', ['groupId'])
    .index('by_group_from', ['groupId', 'from'])
    .index('by_group_to', ['groupId', 'to']),
  // One Undo of taking groceries off with a meal, not yet used: what
  // `takeOff` took names it, and putting it back uses it up, so a snapshot
  // puts back once however often it is sent. Editing the item by hand uses
  // it up too: it is the person's now.
  groceryUndos: defineTable({
    groupId: v.id('groups'),
    /** The item it took from, and the list it was on: an item is the list's. */
    taskId: v.id('tasks'),
    listId: v.id('taskLists'),
    /**
     * When the item's aisle, and its note, were set, as near as is known: on
     * a put-back that still has the one it was given, that one's time; absent,
     * this Undo's own. Of two Undos of one item, the later one's is its latest.
     */
    aisleAt: v.optional(v.number()),
    noteAt: v.optional(v.number()),
    /** The item's note was the person's (`tasks.noteByHand`, APP-2034). */
    noteByHand: v.optional(v.boolean()),
    /** When the person last wrote or cleared it (`tasks.noteByHandAt`). */
    noteByHandAt: v.optional(v.number()),
    /**
     * Rows the person edited by hand while this Undo landed on another row:
     * theirs, so it never lands on them, also once they are unchecked.
     */
    passOver: v.optional(v.array(v.id('tasks'))),
    /**
     * The reminder an item it deleted had (APP-2131): kept here, not in the
     * app's snapshot, so an Undo only ever queues the reminder its recipient
     * chose. Cleared when that Member leaves the Group.
     */
    reminder: v.optional(taskReminderValidator),
  })
    .index('by_group', ['groupId'])
    .index('by_task', ['taskId']),

  // How one Group eats ("Eetvoorkeuren", APP-318): one row per Group, made on
  // its first change. Every preference is optional and absent means the
  // default, which `resolveMealPreferences` (@gather/core/meal-preferences)
  // fills, so a Group without a row reads the defaults. Group content: every
  // Member may read and change it.
  mealPreferences: defineTable({
    groupId: v.id('groups'),
    ...mealPreferencesFields,
    updatedBy: v.id('users'),
    updatedAt: v.number(),
  }).index('by_group', ['groupId']),

  // A proposal from Plan mijn week (APP-319): one row per proposed meal, per
  // Group and week, until a Member accepts it (it becomes a `plannedDinners`
  // row), discards the week's proposal, or it expires after 24 hours. Its own
  // table, not a flag on Planned meals, so phones from before APP-319 never
  // draw a proposal as a real meal. Group content: every Member sees and acts
  // on it. `createdBy` is attribution only. Exactly one of `recipeId` and
  // `quickMeal` is set; `mealEntryId` when the quick meal is one the Group
  // has. `reason` is the model's line; `source` says which planner chose it:
  // the model (`ai`), the rules for a slot the model left open (`rules`), or
  // the rules because the model was not reachable (`fallback`). `wishes` and
  // `wish` are what the start sheet asked for, on every row, so Ander voorstel
  // keeps them for every Member (APP-679); absent when nothing was asked.
  mealPlanDrafts: defineTable({
    groupId: v.id('groups'),
    /** Monday of the week, `YYYY-MM-DD`. */
    weekStart: v.string(),
    date: v.string(),
    slot: mealSlotValidator,
    recipeId: v.optional(v.id('recipes')),
    quickMeal: v.optional(v.string()),
    mealEntryId: v.optional(v.id('mealEntries')),
    prepMinutes: v.optional(v.number()),
    reason: v.optional(v.string()),
    source: v.union(v.literal('ai'), v.literal('rules'), v.literal('fallback')),
    wishes: v.optional(v.array(weekPlanWishValidator)),
    wish: v.optional(v.string()),
    createdBy: v.id('users'),
    expiresAt: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_group_week', ['groupId', 'weekStart'])
    .index('by_expires', ['expiresAt']),

  // The Pantry before it folded into Groceries as In stock (APP-314). Kept,
  // unread by current phones, while installed apps still call `kitchen.*`
  // pantry functions; `maintenance:migratePantryToStaples` copies it into
  // `groceryStaples`. Dropped in the contract step after the next OTA.
  pantryEntries: defineTable({
    groupId: v.id('groups'),
    title: v.string(),
    quantity: v.optional(v.string()),
    createdBy: v.id('users'),
  }).index('by_group', ['groupId']),

  /**
   * What a household always wants in the house (APP-314, Groceries "In
   * stock"): each staple is in stock or running low. Running low puts it on
   * the Group's grocery list; checking it off there puts it back in stock.
   * `key` is the `groceryTitleKey` of `name`, so "Melk" and "2 pak melk" are
   * one staple; at most one row per Group and key.
   */
  groceryStaples: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    key: v.string(),
    aisle: groceryAisleValidator,
    low: v.boolean(),
    /** A pantry entry's free quantity ("2 pakken"), kept from the migration. */
    note: v.optional(v.string()),
    createdBy: v.id('users'),
    /**
     * The Members, other than its maker, who added it again since (APP-681):
     * the maker's undo leaves a staple somebody else keeps. Each is here once,
     * and goes when they leave the Group (`detachFromGroup`).
     */
    keptBy: v.optional(v.array(v.id('users'))),
  })
    .index('by_group', ['groupId'])
    .index('by_group_and_key', ['groupId', 'key']),

  calendars: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    // APP-332: a subscription is a read-only calendar Gather fills from an
    // iCal link, whose URL is in `calendarFeeds`.
    source: v.union(v.literal('local'), v.literal('subscription')),
    createdBy: v.id('users'),
    color: v.optional(calendarColorValidator),
    // A subscription's last refresh, shown as "Updated 14:02" or "Couldn't
    // update · last 09:00". `lastError` is set while the latest one failed.
    subscription: v.optional(calendarSubscriptionValidator),
  }).index('by_group', ['groupId']),

  /**
   * Where a subscribed calendar is fetched from (APP-332). Server-only: the URL
   * can be a secret address (a Google "secret address in iCal format"), so no
   * public function returns it, only `feedHint`'s end of it.
   */
  calendarFeeds: defineTable({
    calendarId: v.id('calendars'),
    url: v.string(),
    etag: v.optional(v.string()),
    lastModified: v.optional(v.string()),
    // The last refresh started, so a Retry or pull-to-refresh does not run
    // again while one is under way.
    lastAttemptAt: v.optional(v.number()),
  }).index('by_calendar', ['calendarId']),

  calendarEvents: defineTable({
    calendarId: v.id('calendars'),
    title: v.string(),
    date: v.string(),
    startMinutes: v.optional(v.number()),
    endMinutes: v.optional(v.number()),
    createdBy: v.id('users'),
    allDay: v.optional(v.boolean()),
    assigneeIds: v.optional(v.array(v.id('users'))),
    location: v.optional(v.string()),
    notes: v.optional(v.string()),
    revision: v.optional(v.number()),
    // The last day (APP-331); absent is the same day as `date`. A night shift
    // is `date` Thu, `startMinutes` 1320, `endDate` Fri, `endMinutes` 360.
    // Installed phones before this read only `date` and see the first day.
    endDate: v.optional(v.string()),
    // How it repeats (APP-330); absent does not. Occurrences are worked out
    // per window (`lib/calendar.ts`); only exceptions are stored.
    repeat: v.optional(eventRepeatValidator),
    // APP-332: an imported event's ICS `UID`, and the zone its times came in
    // (a timed one is stored on the Group's clock).
    externalUid: v.optional(v.string()),
    sourceTimeZone: v.optional(v.string()),
  })
    .index('by_calendar', ['calendarId'])
    .index('by_calendar_date', ['calendarId', 'date'])
    // Multi-day events by their last day, so a window finds the ones that
    // started before it and run into it.
    .index('by_calendar_end', ['calendarId', 'endDate'])
    // The repeating ones, which a window reads whatever their first date.
    .index('by_calendar_repeat', ['calendarId', 'repeat.unit'])
    .searchIndex('search_title', {
      searchField: 'title',
      filterFields: ['calendarId', 'createdBy'],
    }),

  /**
   * One occurrence of a repeating event that differs from its series
   * (APP-330): cancelled ("delete this event only") or edited ("this event
   * only"), keyed by the date it originally fell on. It goes with its event.
   * `groupId` is the event's calendar's Group, so the Group cascade and the
   * export reach it by index, as `taskCompletions` are.
   */
  calendarEventExceptions: defineTable({
    groupId: v.id('groups'),
    eventId: v.id('calendarEvents'),
    occurrenceDate: v.string(),
    cancelled: v.optional(v.boolean()),
    override: v.optional(calendarOverrideValidator),
  })
    .index('by_event_date', ['eventId', 'occurrenceDate'])
    .index('by_group', ['groupId']),

  /**
   * One person's own reminder for one event (APP-333): minutes before it, or
   * `off`, in place of their default (`users.eventReminderDefault`). For a
   * repeating event it is the series', and only the next occurrence is
   * scheduled (`lib/eventReminders.ts`).
   *
   * **Personal** (ADR-0003): a `userId` and no `groupId`; the Group is the
   * event's. It goes with the event, with the person's account, and when
   * they leave the event's Group. The export writes the person's own.
   */
  calendarEventReminders: defineTable({
    eventId: v.id('calendarEvents'),
    userId: v.id('users'),
    minutes: eventReminderSettingValidator,
  })
    .index('by_event_user', ['eventId', 'userId'])
    .index('by_user', ['userId']),

  integrationConnections: defineTable({
    groupId: v.id('groups'),
    provider: externalProviderValidator,
    accessToken: v.string(), // server-only; never returned by a public function
    accountLabel: v.string(), // Notion workspace name / 'Todoist'
    connectedBy: v.id('users'),
    /**
     * The OAuth scopes Gather asked for when this token was granted (APP-753).
     * Absent on a connection made before Gather recorded them: a Todoist one
     * of those reads and writes but may not delete until it is reconnected.
     */
    scopes: v.optional(v.array(v.string())),
  })
    .index('by_group_provider', ['groupId', 'provider'])
    /** Account deletion finds what a person connected, in any Group (APP-1775). */
    .index('by_connected_by', ['connectedBy']),

  /**
   * How many AI calls a person has made on a UTC day — the one counter behind
   * every action that reaches Anthropic (`lib/aiUsage.ts`).
   *
   * **Personal** in the sense of ADR-0003: the cap is on the person, whichever
   * Group they were in when they asked, so there is a `userId` here and no
   * `groupId`. Account deletion removes these rows (`cascade.finishAccount`).
   *
   * Old days are never read again; nothing sweeps them because a row per
   * person per day they used AI is too small to be worth a job.
   */
  aiUsage: defineTable({
    userId: v.id('users'),
    /** `YYYY-MM-DD`, UTC. */
    day: v.string(),
    count: v.number(),
  }).index('by_user_and_day', ['userId', 'day']),

  /**
   * The answer to a create a connected app already made: an idempotency key
   * and the row it created (`lib/idempotency.ts`, ADR-0046). An agent retries a
   * write it lost the answer to; replaying the key returns the same row instead
   * of a second one.
   *
   * **Personal**: keys belong to the caller, whichever Group the row went to,
   * so there is a `userId` and no `groupId`. Account deletion removes these rows
   * (`cascade.finishAccount`); the export leaves them out as bookkeeping.
   */
  idempotencyKeys: defineTable({
    userId: v.id('users'),
    key: v.string(),
    /** The table the create wrote to; a key reused for another table is refused. */
    table: v.string(),
    docId: v.string(),
  }).index('by_user_and_key', ['userId', 'key']),

  /**
   * A phone that may receive this person's push notifications: its Expo push
   * token (APP-298, `notifications.ts`).
   *
   * **Personal**: a `userId` and no `groupId`. A token is one app install, so
   * it belongs to one row; registering it again under another account moves
   * it. It goes on sign-out (the phone releases it), when its session ends, on account
   * deletion (`cascade.finishAccount`), and when Expo reports the install
   * gone (`DeviceNotRegistered`). The export leaves it out as bookkeeping.
   *
   * `locale` is the phone's Language, which is a setting on the phone and not
   * on the account, so each phone is told in its own language. `sessionId` is
   * the Clerk session the phone registered under: a sign-out releases the row
   * by it, and a row whose session has ended is forgotten.
   */
  pushDevices: defineTable({
    userId: v.id('users'),
    token: v.string(),
    platform: pushPlatformValidator,
    locale: pushLocaleValidator,
    sessionId: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index('by_user', ['userId'])
    .index('by_token', ['token']),

  /**
   * An Apple Watch paired with a Group: one key, which reads and changes that
   * Group as the Member who made it (APP-653, `watch.ts`,
   * `docs/contracts/watch-api.md`).
   *
   * `keyHash` is the SHA-256 of the key; the key itself is returned once and
   * never stored. `installId` is the watch app's own id, so pairing the same
   * watch again replaces its row. `sessionId` is the Clerk session of the phone
   * that paired it, and the row goes when that session ends. Without
   * `groceryListId` the watch opens the Group's own grocery list.
   * `lastSeenAt` is written at most hourly.
   *
   * There is no `revokedAt`: revoking deletes the row. Deleting the Group,
   * leaving it and deleting the account do too. The export leaves it out as
   * bookkeeping.
   */
  watchDevices: defineTable({
    userId: v.id('users'),
    groupId: v.id('groups'),
    keyHash: v.string(),
    installId: v.string(),
    sessionId: v.optional(v.string()),
    groceryListId: v.optional(v.id('taskLists')),
    createdAt: v.number(),
    lastSeenAt: v.optional(v.number()),
  })
    .index('by_key_hash', ['keyHash'])
    .index('by_user', ['userId'])
    .index('by_user_and_install', ['userId', 'installId'])
    .index('by_group', ['groupId']),

  /**
   * A Gather TV signed in to a Member's account (APP-1006, ADR-0053,
   * `tvGrants.ts`, `designs/tv/APP-1006-data-model.md`). Personal, no
   * `groupId`: a TV reads every Group its Member is in.
   *
   * `keyHash` is the SHA-256 of the TV key, which `POST /tv/v1/token` returns
   * once on the first swap and never stores. Every later swap sends the key,
   * and every TV token names this row in its `grant` claim, which
   * `getGatedIdentity` checks on each call. `name` is the TV's own name (at
   * most 60 characters). `lastSeenAt` is the last swap, written at most every
   * ten minutes. At most ten per Member.
   *
   * There is no `revokedAt`: signing a TV out deletes the row, and so does
   * deleting the account. The export leaves it out as bookkeeping.
   */
  tvGrants: defineTable({
    userId: v.id('users'),
    keyHash: v.string(),
    name: v.string(),
    createdAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index('by_key_hash', ['keyHash'])
    .index('by_user', ['userId']),

  /**
   * A push notification waiting for its time, keyed by the caller's
   * `dedupeKey` (APP-298, `lib/notifications.ts`). One row per (person, key):
   * scheduling the key again replaces the job, and `generation` makes a job
   * that was already running when it was replaced send nothing, so one record
   * never sends twice.
   *
   * **Personal**: a `userId` and no top-level `groupId`; the Group is inside
   * the payload and checked when it sends. Account deletion removes these rows
   * (`cascade.finishAccount`); the export leaves them out as bookkeeping.
   */
  scheduledNotifications: defineTable({
    userId: v.id('users'),
    dedupeKey: v.string(),
    at: v.number(),
    payload: notificationPayloadValidator,
    // Absent only inside the transaction that inserts the row.
    jobId: v.optional(v.id('_scheduled_functions')),
    generation: v.number(),
  })
    .index('by_user_and_key', ['userId', 'dedupeKey'])
    // A deleted Group's queued sends, found without reading everybody's.
    .index('by_group', ['payload.groupId']),

  babies: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    birthDate: v.string(), // ISO YYYY-MM-DD
    sex: v.optional(babySexValidator),
    photoId: v.optional(v.id('_storage')),
    // Which event types this child's log *refuses* — everything else is
    // offered by the quick-log buttons and the type picker (ADR-0022). Absent
    // or empty means nothing has been turned off.
    //
    // The refusals and not the acceptances, because a list of acceptances
    // cannot distinguish "they said no" from "this did not exist when they
    // were asked", and so silently withholds every type added after a
    // household made its choice. See `trackedEventTypes` in @gather/core.
    //
    // Never a filter on what is read. Turning a type off shrinks the offer and
    // leaves every logged event visible and editable, because a preference must
    // not be able to hide a record somebody is showing a doctor.
    untrackedTypes: v.optional(v.array(babyEventTypeValidator)),
    // Where each of those buttons sits on the log bar, and whether the two
    // shortcuts that are not events — a to-do, a question — are on it at all.
    // Never a second copy of `untrackedTypes`: an entry here that is no longer
    // tracked is dropped on read and a tracked type missing from here is
    // appended, so the two cannot disagree. Absent means the arrangement
    // nobody has changed yet, which is why this needs no backfill either.
    barOrder: v.optional(v.array(babyBarSlotValidator)),
    // The to-do and questions cards are just local taskLists, reusing the Tasks
    // module instead of parallel concepts. `babies.create` resolves both — a
    // list the caller picked, or a new one named after the child — and
    // ensureAuxLists still fills them in for children created before it did.
    taskListId: v.optional(v.id('taskLists')),
    questionsListId: v.optional(v.id('taskLists')),
    // Whether the card points at a list that has a life of its own. A list the
    // child was given dies with the child; a list somebody *chose* survives it,
    // the same way a shared recipe is un-shared rather than deleted. Absent
    // means the child was given the list, which is true of every row created
    // before anyone could choose.
    taskListChosen: v.optional(v.boolean()),
    questionsListChosen: v.optional(v.boolean()),
    order: v.number(),
  })
    .index('by_photoId', ['photoId'])
    .index('by_group', ['groupId']),

  babyEvents: defineTable({
    babyId: v.id('babies'),
    type: babyEventTypeValidator,
    // One photo, on the event rather than inside `data`: a Memory is the type
    // that needs it today, but a rash on a Note and a red book page on a
    // Growth are the same field, and putting it in the per-type payload would
    // mean adding it three times. Registered in `lib/storedFiles.ts` so the
    // blob goes when the last row lets go of it.
    photoId: v.optional(v.id('_storage')),
    timestamp: v.number(), // epoch ms, when the event occurred
    endTimestamp: v.optional(v.number()), // sleep/feeding session duration
    notes: v.optional(v.string()),
    loggedBy: v.id('users'),
    data: babyEventDataValidator,
  })
    .index('by_photoId', ['photoId'])
    .index('by_baby', ['babyId'])
    .index('by_baby_type', ['babyId', 'type']),

  // -- Finances -----------------------------------------------------------
  //
  // Every figure below is one a Member typed (ADR-0025). Nothing here is read
  // from a bank, a property register or a broker, and money is always a whole
  // number of cents.
  //
  // Finance content is Group-scoped and never shared into a second Group, so
  // these tables carry `groupId` alone rather than the `sharedGroupIds` pair
  // Recipes needs (ADR-0003).

  // The container for what a home costs. Entered by hand, and it may be one
  // the Group is only considering rather than one they own.
  houses: defineTable({
    groupId: v.id('groups'),
    createdByUserId: v.id('users'),
    name: v.string(),
    // What the Group last said it is worth, and when they said it. Both
    // optional: adding a house asks for a name and nothing else.
    valueCents: v.optional(v.number()),
    valueAsOf: v.optional(v.string()), // YYYY-MM-DD
    boughtOn: v.optional(v.string()), // YYYY-MM-DD
    order: v.number(),
  }).index('by_group', ['groupId']),

  // One or more per House. A record the Group edits in place; asking "what if"
  // duplicates it rather than changing it (ADR-0025).
  mortgageCalculations: defineTable({
    groupId: v.id('groups'),
    houseId: v.id('houses'),
    createdByUserId: v.id('users'),
    updatedByUserId: v.id('users'),
    updatedAt: v.number(),
    name: v.string(),
    order: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_house', ['houseId']),

  // A mortgage is not one loan. Each part is priced on its own and the
  // calculation's totals are their sum; extra repayments and the optional
  // early-repayment charge belong to the part whose interest they change.
  loanParts: defineTable({
    groupId: v.id('groups'),
    calculationId: v.id('mortgageCalculations'),
    ...loanPartFields,
    order: v.number(),
  })
    .index('by_group', ['groupId'])
    .index('by_calculation', ['calculationId']),

  // One per House. A purchase nobody has made yet is simply a House the Group
  // does not own.
  homeBuyingCosts: defineTable({
    groupId: v.id('groups'),
    houseId: v.id('houses'),
    updatedByUserId: v.id('users'),
    purchasePriceCents: v.number(),
    ownMoneyCents: v.number(),
    mortgageCents: v.number(),
    mortgageRatePercent: v.number(),
    mortgageTermMonths: v.number(),
    transferTaxBand: transferTaxBandValidator,
    // Stored beside the band because rates change by act of parliament: the
    // band is what the Member chose, the percent is what applied when they did.
    transferTaxPercent: v.number(),
    lines: v.optional(buyingCostLinesValidator),
    nhgPercent: v.optional(v.number()),
  })
    .index('by_group', ['groupId'])
    .index('by_house', ['houseId']),

  // What the household pays over and over. No due dates, no payment status and
  // no renewals: the totals are the product.
  recurringCosts: defineTable({
    groupId: v.id('groups'),
    createdByUserId: v.id('users'),
    ...recurringCostFields,
    order: v.number(),
    // Book it into a pot (APP-327): on the 1st of every month it falls due, a
    // job posts an automatic expense there, paid by this participant and split
    // by `split`. Unlinking clears it; what was posted stays.
    potLink: v.optional(
      v.object({
        potId: v.id('expensePots'),
        payerParticipantId: v.id('potParticipants'),
        // The month it was linked in (`YYYY-MM`): it posts from the month after.
        since: v.string(),
      }),
    ),
  }).index('by_group', ['groupId']),

  savingsGoals: defineTable({
    groupId: v.id('groups'),
    createdByUserId: v.id('users'),
    name: v.string(),
    targetCents: v.number(),
    targetDate: v.string(), // YYYY-MM-DD
    // Entered by hand; there is no account to read it from.
    savedCents: v.number(),
    monthlyCents: v.optional(v.number()),
    updatedByUserId: v.id('users'),
    updatedAt: v.number(),
    order: v.number(),
  }).index('by_group', ['groupId']),

  // A Shared costs result somebody chose to keep. Immutable: changing one
  // duplicates it instead.
  splitScenarios: defineTable({
    groupId: v.id('groups'),
    createdByUserId: v.id('users'),
    createdAt: v.number(),
    ...splitScenarioFields,
    // The closed pot this split became (APP-328). Set once; the row stays
    // until installed phones stop listing saved splits (docs/migrations).
    potId: v.optional(v.id('expensePots')),
  }).index('by_group', ['groupId']),

  // Shared costs: expense pots with a running balance per participant
  // (ADR-0048, APP-324). Balances are derived from the expenses, never stored.
  expensePots: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    // Closing needs every balance at zero (APP-325).
    status: potStatusValidator,
    closedAt: v.optional(v.number()),
    createdBy: v.id('users'),
    createdAt: v.number(),
  }).index('by_group_status', ['groupId', 'status']),

  // A Member (with `userId`) or a guest (name only). The name is a snapshot,
  // so a Member who leaves the Group still reads correctly.
  potParticipants: defineTable({
    groupId: v.id('groups'),
    potId: v.id('expensePots'),
    party: splitPartyValidator,
    order: v.number(),
    // An https Tikkie or bank payment-request link for this pot (APP-325).
    // Gather only opens it; it never moves money.
    paymentLink: v.optional(v.string()),
  })
    .index('by_pot', ['potId'])
    .index('by_group', ['groupId']),

  potExpenses: defineTable({
    groupId: v.id('groups'),
    potId: v.id('expensePots'),
    description: v.string(),
    amountCents: v.number(),
    date: v.string(), // YYYY-MM-DD
    paidBy: v.id('potParticipants'),
    category: potCategoryValidator,
    // Frozen on save; the parts add up to `amountCents`.
    split: potSplitValidator,
    // Posted by the monthly job from a linked recurring cost (APP-327), for
    // `month` (YYYY-MM). It edits and deletes like any other expense.
    recurring: v.optional(
      v.object({ costId: v.id('recurringCosts'), month: v.string() }),
    ),
    // A photo of the receipt (APP-326), prepared under the `receiptPhoto` preset.
    receipt: v.optional(v.object({ storageId: v.id('_storage') })),
    createdBy: v.id('users'),
    updatedBy: v.id('users'),
    updatedAt: v.number(),
  })
    .index('by_pot_date', ['potId', 'date'])
    .index('by_group', ['groupId'])
    // At most one post per cost per month.
    .index('by_recurring_month', ['recurring.costId', 'recurring.month'])
    .index('by_receipt_storageId', ['receipt.storageId']),

  // One recorded payment between two participants of a pot: `from` paid `to`
  // (APP-325). Balances count it; undo deletes the row.
  potSettlements: defineTable({
    groupId: v.id('groups'),
    potId: v.id('expensePots'),
    from: v.id('potParticipants'),
    to: v.id('potParticipants'),
    amountCents: v.number(),
    createdBy: v.id('users'),
    createdAt: v.number(),
  })
    .index('by_pot', ['potId'])
    .index('by_group', ['groupId']),

  // Who changed what in a pot. `by` and `summary` are frozen, so an old line
  // stays readable after the Member or the expense is gone.
  potHistory: defineTable({
    groupId: v.id('groups'),
    potId: v.id('expensePots'),
    at: v.number(),
    by: splitPartyValidator,
    kind: potHistoryKindValidator,
    summary: v.string(),
  })
    .index('by_pot_at', ['potId', 'at'])
    .index('by_group', ['groupId']),

  // Listed stocks and ETFs only (ADR-0026).
  holdings: defineTable({
    groupId: v.id('groups'),
    createdByUserId: v.id('users'),
    ...holdingFields,
    lastPriceAt: v.optional(v.number()),
    order: v.number(),
  }).index('by_group', ['groupId']),

  holdingTransactions: defineTable({
    groupId: v.id('groups'),
    holdingId: v.id('holdings'),
    createdByUserId: v.id('users'),
    ...holdingTransactionFields,
  })
    .index('by_group', ['groupId'])
    .index('by_holding', ['holdingId']),

  // What the household owns and owes, apart from the rows Net worth derives.
  netWorthEntries: defineTable({
    groupId: v.id('groups'),
    createdByUserId: v.id('users'),
    kind: netWorthKindValidator,
    label: v.string(),
    amountCents: v.number(),
    order: v.number(),
  }).index('by_group', ['groupId']),

  // Only ever explicit, and never edited afterwards. A snapshot freezes the
  // derived rows too, including the moment the prices came from.
  netWorthSnapshots: defineTable({
    groupId: v.id('groups'),
    takenByUserId: v.id('users'),
    takenOn: v.string(), // YYYY-MM-DD
    takenAt: v.number(),
    rows: v.array(netWorthRowValidator),
    assetsCents: v.number(),
    liabilitiesCents: v.number(),
    netCents: v.number(),
  }).index('by_group', ['groupId']),
  /**
   * A thing a household has tasted — a cheese, a bottle, a beer (ADR-0024).
   *
   * **Group-scoped and one table for three Kinds.** `kind` is the
   * discriminator and `attributes` holds whatever that Kind's spec declares
   * (`@gather/core/tastings`), so a fourth Kind is a row in that table rather
   * than a fourth pair of tables here. The schema deliberately does not know
   * what a wine is; `checkedAttributes` enforces the spec on every write.
   *
   * **A subject comes into being because somebody logged against it**, never
   * as a separate first step — which is why there is no "add a cheese" screen
   * and why a subject with no Tastings only exists between two writes of one
   * transaction.
   *
   * No `sharedGroupIds`, unlike a recipe: a subject without its Tastings is a
   * name anybody could type, and with them it would carry other people's
   * Attribution across a boundary (#199, No Share, no Move).
   */
  tastingSubjects: defineTable({
    groupId: v.id('groups'),
    kind: tastingKindValidator,
    /** Content. Never translated — Comté is Comté (ADR-0011, story 30). */
    name: v.string(),
    /** The Kind spec's `subjectFields`. Facts, which do not change per tasting. */
    attributes: tastingAttributesValidator,
    /** The label, so you can recognise the bottle in a shop. Optional always. */
    photoId: v.optional(v.id('_storage')),
    /**
     * Provenance: which `tastingCatalog` entry this was materialised from.
     *
     * Nothing in a Group ever *points at* a catalog row — choosing one copies
     * it (ADR-0024). This is what makes materialising idempotent, so tasting
     * Gouda twice yields one Gouda, and it is why a hand-typed "Gouda" (which
     * carries no key) can sit beside the catalog's one without either being
     * a duplicate of the other.
     */
    catalogKey: v.optional(v.string()),
    /** Attribution only. Confers no ownership and no access (GLOSSARY.md). */
    createdByUserId: v.id('users'),
  })
    .index('by_photoId', ['photoId'])
    .index('by_group', ['groupId'])
    .index('by_group_kind', ['groupId', 'kind'])
    // Materialising a catalog entry asks exactly this question, on every log.
    .index('by_group_kind_catalogKey', ['groupId', 'kind', 'catalogKey'])
    .searchIndex('search_name', {
      searchField: 'name',
      filterFields: ['groupId', 'kind', 'createdByUserId'],
    }),

  /**
   * One person's tasting of one subject, on one day.
   *
   * Tasting the same thing again **adds a row** rather than overwriting the
   * last one, and two Members of a wine club genuinely disagree — which is the
   * whole reason this is not a `rating` column on the subject.
   *
   * `groupId` is denormalized off the subject so the Group's activity stream
   * can read its Tastings in one indexed query instead of fanning out over
   * every subject. The two can never disagree: a Tasting is only ever created
   * against a subject already resolved in that Group, and nothing moves either.
   */
  tastings: defineTable({
    subjectId: v.id('tastingSubjects'),
    groupId: v.id('groups'),
    /** 1–5 in half steps, one scale for every Kind. See `TASTING_RATING`. */
    rating: v.number(),
    /**
     * The day it was tasted, `YYYY-MM-DD`, defaulting to today — deliberately
     * distinct from `_creationTime`, so logging Saturday's dinner on Monday
     * records Saturday (story 12). The activity stream orders by when it was
     * *logged*, which is the other one.
     */
    tastedAt: v.string(),
    /** The Kind spec's `tastingFields`. Impressions, and the notes. */
    attributes: tastingAttributesValidator,
    /**
     * Whose opinion this is. Unlike everywhere else in the schema, this one
     * *does* confer something: only the author may edit their own Tasting,
     * because editing somebody's score puts words in their mouth under their
     * name. Deleting is ordinary tidying and anyone in the Group may do it.
     */
    createdByUserId: v.id('users'),
  })
    .index('by_subject', ['subjectId'])
    .index('by_group', ['groupId']),

  /**
   * The shipped list of well-known things, as a **picker** (ADR-0024).
   *
   * A `tastingCatalog` row is a *suggestion*, not a referenced fact. Choosing
   * one copies it into the Group as that Group's own subject and the catalog
   * row is then irrelevant to it forever — retiring an entry cannot orphan
   * anything, and a household editing "its" Comté is editing its own row.
   *
   * Reconciled by `seedKey` under ADR-0004 like every other seeded table, and
   * read-only through every public function. Cheese ships entries; wine and
   * beer deliberately ship none.
   */
  tastingCatalog: defineTable({
    seedKey: v.string(),
    kind: tastingKindValidator,
    name: v.string(),
    attributes: tastingAttributesValidator,
  })
    .index('by_kind', ['kind'])
    .index('by_seedKey', ['seedKey']),

  /**
   * A store or loyalty card the Group keeps (APP-141). Group-scoped and shared
   * by every Member (APP-140 decision 1); `holder` says whose card it is, as
   * free text, because a card belongs to a person who may not be a Member.
   *
   * A card picked from the Retailer catalog is a copy, not a reference
   * (ADR-0043, after ADR-0024): name, brand colour, domain and barcode format
   * are written onto the card and `catalogKey` stays only as Provenance —
   * safe to dangle, never read back. Unlike a tasting subject, two cards may
   * share a `catalogKey`: two people in one household can both have a
   * Bonuskaart.
   */
  loyaltyCards: defineTable({
    groupId: v.id('groups'),
    /** Content, as the store writes itself. Never translated. */
    storeName: v.string(),
    catalogKey: v.optional(v.string()),
    /**
     * `#rrggbb`: copied from the Catalog, or the colour the form chose (its
     * default included) for a store typed by hand.
     */
    brandColor: v.optional(v.string()),
    /** The store's primary domain, for a logo later. */
    domain: v.optional(v.string()),
    /** What the till scans, already normalized for `barcodeFormat`. */
    cardNumber: v.string(),
    barcodeFormat: barcodeFormatValidator,
    holder: v.optional(v.string()),
    note: v.optional(v.string()),
    frontPhotoId: v.optional(v.id('_storage')),
    backPhotoId: v.optional(v.id('_storage')),
    /** Set by `markUsed` when the card is shown; absent until then. */
    lastUsedAt: v.optional(v.number()),
    /**
     * The Group's own arrangement (APP-440): one order per Group, written
     * only by `reorder`. Absent until someone reorders, and on a card added
     * since, which `compareLoyaltyCards` puts on top.
     */
    order: v.optional(v.number()),
    /** Attribution only. Confers no ownership and no access (GLOSSARY.md). */
    createdByUserId: v.id('users'),
  })
    .index('by_frontPhotoId', ['frontPhotoId'])
    .index('by_backPhotoId', ['backPhotoId'])
    .index('by_group', ['groupId']),

  // -- Energy (APP-491, ADR-0051) -------------------------------------------
  //
  // Nine tables, as approved in `designs/energy/APP-491-data-model.md`.
  // Everything is Group-scoped except market prices, which are the same for
  // every Group. Money totals are cents; prices per kWh or m³ are euros as a
  // decimal, because cents are too coarse there. Gather only reads a source;
  // it never controls a device.
  //
  // Every Group-scoped table also has `by_group`, which the model does not
  // list: the Group cascade and the data export reach a Group's rows by it,
  // as they do for every other table with a `groupId`.

  /** An address the Group measures: "Thuis", "Vakantiehuis". */
  energySites: defineTable({
    groupId: v.id('groups'),
    name: v.string(),
    /** A Finances House. Deleting the House clears it; the site stays. */
    houseId: v.optional(v.id('houses')),
    /** Attribution only. Confers no ownership and no access (GLOSSARY.md). */
    createdByUserId: v.id('users'),
    order: v.number(),
  }).index('by_group', ['groupId']),

  /** What a site's energy costs from `validFrom` on; amounts excl. VAT. */
  energyContracts: defineTable({
    groupId: v.id('groups'),
    siteId: v.id('energySites'),
    validFrom: v.string(), // YYYY-MM-DD
    kind: energyContractKindValidator,
    supplierName: v.optional(v.string()),
    importMarkupEurPerKwh: v.number(),
    /**
     * Export credit minus export charge, signed. Kept while installed phones
     * from before APP-634 read it; every save writes it from the two fields
     * below (docs/migrations/README.md, `energyContracts.exportFeeEurPerKwh`).
     */
    exportFeeEurPerKwh: v.number(),
    /** Terugleververgoeding: what the supplier pays per exported kWh, ≥ 0. */
    exportCreditEurPerKwh: v.optional(v.number()),
    /** Terugleverkosten: what the supplier charges per exported kWh, ≥ 0. */
    exportChargeEurPerKwh: v.optional(v.number()),
    energyTaxEurPerKwh: v.number(),
    gasMarkupEurPerM3: v.optional(v.number()),
    gasTaxEurPerM3: v.optional(v.number()),
    fixedTariffs: v.optional(energyFixedTariffsValidator),
    vatPercent: v.number(),
    /** Standing charges and network costs. */
    monthlyFixedCents: v.number(),
    /** Vermindering energiebelasting. */
    yearlyTaxCreditCents: v.optional(v.number()),
    /** Salderen; treated as off from 2027-01-01. */
    netMetering: v.boolean(),
  })
    .index('by_group', ['groupId'])
    .index('by_site_validFrom', ['siteId', 'validFrom']),

  /** Where a site's readings come from (ADR-0020's cache model). */
  energySources: defineTable({
    groupId: v.id('groups'),
    siteId: v.id('energySites'),
    kind: energySourceKindValidator,
    label: v.string(),
    /** Home Assistant's external URL. */
    baseUrl: v.optional(v.string()),
    /** Token or OAuth refresh token. Server-only: never returned or exported. */
    secret: v.optional(v.string()),
    status: energySourceStatusValidator,
    lastSyncedAt: v.optional(v.number()),
    /** Shown to Members, in words. */
    lastError: v.optional(v.string()),
    connectedByUserId: v.id('users'),
  })
    .index('by_group', ['groupId'])
    .index('by_site', ['siteId'])
    /** Account deletion finds what a person connected, in any Group (APP-1775). */
    .index('by_connected_by', ['connectedByUserId'])
    /**
     * A site's typed-readings source alone, so reading it never subscribes to
     * the Home Assistant source every hourly sync patches (APP-921).
     */
    .index('by_site_kind', ['siteId', 'kind'])
    .index('by_kind_status', ['kind', 'status']),

  /**
   * A HomeWizard meter a phone paired on the home network (APP-498,
   * `designs/energy/APP-579-634-data-model.md`). Its token is in the source's
   * `secret`; this row says where a phone last found it, and when and by whom
   * it was last read. `groupId` as for every Group-scoped table.
   */
  energyHomeWizardDevices: defineTable({
    groupId: v.id('groups'),
    sourceId: v.id('energySources'),
    /** Twelve hex digits, lowercase. */
    serial: v.string(),
    /** "HWE-P1", "HWE-KWH1", "HWE-KWH3", "HWE-BAT". */
    productType: v.string(),
    /** Where a phone last reached it on the home network. */
    lastIp: v.optional(v.string()),
    lastReadAt: v.optional(v.number()),
    /** Attribution only: whose phone read it last. */
    lastReadByUserId: v.optional(v.id('users')),
  })
    .index('by_group', ['groupId'])
    .index('by_source_serial', ['sourceId', 'serial']),

  /** One meter or sensor of a site, supplied by exactly one source. */
  energyChannels: defineTable({
    groupId: v.id('groups'),
    siteId: v.id('energySites'),
    sourceId: v.id('energySources'),
    kind: energyChannelKindValidator,
    /** Split meters only. */
    tariff: v.optional(energyTariffValidator),
    unit: energyUnitValidator,
    /** HA statistic id, Enelogic measuring point, HomeWizard serial. */
    externalRef: v.optional(v.string()),
    /** The solar array or battery it belongs to. */
    assetId: v.optional(v.id('energyAssets')),
    /** A meter swap: the old channel stops, a new one starts. */
    retiredAt: v.optional(v.number()),
    /**
     * Why it is retired (APP-721): a connected source measures it whole
     * (`haCovered`, also when absent) or its meter was replaced
     * (`meterSwap`), which nothing brings back.
     */
    retiredReason: v.optional(
      v.union(v.literal('haCovered'), v.literal('meterSwap')),
    ),
    /** A replaced meter: the channel of the meter that replaced it. */
    replacedByChannelId: v.optional(v.id('energyChannels')),
    /**
     * Each earlier time it was retired and switched on again, oldest first:
     * its hours then stay out of the totals (APP-1009).
     */
    offPeriods: v.optional(v.array(energyOffPeriodValidator)),
    /**
     * Retired because one channel of the same kind took over its sensor's
     * share: two inverters re-pointed to one total (APP-722). From `from`
     * on, an hour the other channel has is counted there, not here. A
     * channel simply switched off has none and keeps all its hours.
     */
    subsumedBy: v.optional(
      v.object({ channelId: v.id('energyChannels'), from: v.number() }),
    ),
  })
    .index('by_group', ['groupId'])
    .index('by_site', ['siteId'])
    .index('by_source', ['sourceId']),

  /** Solar panels or a home battery. */
  energyAssets: defineTable({
    groupId: v.id('groups'),
    siteId: v.id('energySites'),
    kind: energyAssetKindValidator,
    name: v.string(),
    /** Solar only. */
    peakWatt: v.optional(v.number()),
    /** Battery only. */
    capacityKwh: v.optional(v.number()),
    installedOn: v.optional(v.string()), // YYYY-MM-DD
    /** For payback. */
    purchaseCents: v.optional(v.number()),
  })
    .index('by_group', ['groupId'])
    .index('by_site', ['siteId']),

  /** A cumulative meter reading, in the channel's unit. */
  energyReadings: defineTable({
    groupId: v.id('groups'),
    channelId: v.id('energyChannels'),
    at: v.number(),
    value: v.number(),
    /** Set for a reading somebody typed. */
    enteredByUserId: v.optional(v.id('users')),
  })
    .index('by_group', ['groupId'])
    .index('by_channel_at', ['channelId', 'at']),

  /**
   * Usage per UTC hour (state of charge: the average %). About 8,800 rows per
   * channel a year; day and month totals are computed in queries.
   */
  energyIntervals: defineTable({
    groupId: v.id('groups'),
    channelId: v.id('energyChannels'),
    hourStart: v.number(),
    amount: v.number(),
    /** Spread from manual readings. */
    estimated: v.boolean(),
  })
    .index('by_group', ['groupId'])
    .index('by_channel_hour', ['channelId', 'hourStart']),

  /** Where a site's prices come from; bring your own key. */
  energyPriceFeeds: defineTable({
    groupId: v.id('groups'),
    siteId: v.id('energySites'),
    provider: energyPriceProviderValidator,
    scope: energyPriceScopeValidator,
    /** The Member's API key or token. Server-only: never returned or exported. */
    secret: v.optional(v.string()),
    /**
     * Who saved `secret` (APP-1775): their account's deletion removes it. Absent
     * on a key saved before Gather recorded this, which no deletion touches.
     */
    keyEnteredByUserId: v.optional(v.id('users')),
    /** All-in account prices skip the contract's markup and taxes. */
    includesTaxes: v.boolean(),
    status: energyPriceFeedStatusValidator,
    lastFetchedAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  })
    .index('by_group', ['groupId'])
    .index('by_site', ['siteId'])
    .index('by_provider', ['provider'])
    .index('by_key_entered_by', ['keyEnteredByUserId']),

  /**
   * Prices per slot. A market price (no `feedId`) is the same for every Group
   * and belongs to none; an account price belongs to its feed's Group and
   * goes with the feed.
   */
  energyPrices: defineTable({
    /** "energyzero", "entsoe", "tibber". */
    provider: v.string(),
    feedId: v.optional(v.id('energyPriceFeeds')),
    carrier: energyCarrierValidator,
    /** Start of the slot, UTC. */
    start: v.number(),
    /** 15 for electricity, 1440 for gas. */
    minutes: v.number(),
    /** Excl. tax for market feeds. */
    eurPerUnit: v.number(),
  })
    .index('by_provider_carrier_start', ['provider', 'carrier', 'start'])
    .index('by_feed_carrier_start', ['feedId', 'carrier', 'start']),

  /**
   * The Retailer catalog: Dutch stores a card can be picked from (APP-141).
   *
   * Seeded reference data, reconciled by `seedKey` like the tasting Catalog
   * (ADR-0004), and a picker, never a reference (ADR-0043). Fixtures live in
   * `lib/seed/retailerCatalog.ts`.
   */
  retailerCatalog: defineTable({
    seedKey: v.string(),
    name: v.string(),
    aliases: v.array(v.string()),
    category: retailerCategoryValidator,
    brandColor: v.string(),
    domain: v.string(),
    barcodeFormat: barcodeFormatValidator,
    formatConfidence: formatConfidenceValidator,
    numberLength: v.optional(v.number()),
    numberPrefix: v.optional(v.string()),
  }).index('by_seedKey', ['seedKey']),

  // Bookkeeping for the Sample household seed, which wipes and recreates on
  // every run: one row per run, listing exactly the documents that run
  // created so the next one can remove those and nothing else. Deliberately
  // not a marker field on every table — a new module contributes sample data
  // without touching its own schema.
  //
  // The Catalog seed never writes here; it reconciles by `seedKey` instead.
  seedRuns: defineTable({
    label: v.string(),
    createdAt: v.number(),
    // Raw document ids spanning many tables. `db.delete` resolves the table
    // from the id itself, so one flat list is enough and stays open-ended.
    documentIds: v.array(v.string()),
    // Where the owner's default Group pointed before the run took it over,
    // so a reset can put it back instead of leaving the account with no
    // default at all — which breaks Tasks and Baby until they visit Groups.
    restoreDefaultGroup: v.optional(
      v.object({
        userId: v.id('users'),
        groupId: v.optional(v.id('groups')),
      }),
    ),
  }).index('by_label', ['label']),

  // convex/photoAddressKeys.ts (APP-1039): the keys recipe photo addresses
  // are signed with, newest two kept. Nobody's; never exported.
  photoAddressKeys: defineTable({ secret: v.string() }),
})
