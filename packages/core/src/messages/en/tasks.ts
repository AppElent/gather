import type { GroceryAisle, GroceryUnit } from '../../groceries'
import type {
  TaskListColor,
  TaskListIcon,
  TaskListKind,
  TaskStarterKey,
  TaskStarterKind,
  TaskStarterSectionKey,
} from '../../taskLists'

/**
 * The Tasks module's own words.
 *
 * A task's title, a list's name, and the labels a household invents are
 * content. So is anything linked from Notion or Todoist — those rows belong
 * to the other app; Gather reads Notion, and reads and writes Todoist.
 */
export const tasks = {
  /** The summary under a task screen's large title. */
  count: {
    open: { one: '{count} open', other: '{count} open' },
    lists: { one: '{count} list', other: '{count} lists' },
  },

  /** The Tasks index, the composer and the task screen, on both apps (APP-308). */
  index: {
    today: 'Today',
    todayEmpty: 'Nothing due today.',
    lists: 'Lists',
    /** The count on the right of a list's row. */
    open: '{count} open',
    openOne: '1 open',
    allDone: 'All done',
    /** The badge on a list Gather did not create. */
    linked: 'Linked',
    /** A linked list's count, when its provider did not answer. */
    notLoaded: 'Not loaded',
  },

  /** The Add tab's "Add a task": a title, a list, and a save. */
  quickAdd: {
    /** Above the lists it can go on. Only lists Gather can write to. */
    list: 'On the list',
    save: 'Add task',
    noList: 'This group has no list Gather can add a task to yet.',
    failed: 'That task could not be added. Try again.',
    /** APP-307: under the field; dates and the rest are read as typed. */
    hint: 'Dates, repeats, @Member and #label are recognised',
    /** Adds the task and opens it, for what the line cannot say. */
    moreDetails: 'More details',
    /** A recognised part's ×, for VoiceOver: "Remove Tomorrow, Thu 19 Nov". */
    remove: 'Remove {part}',
    /** The list chip, for VoiceOver. */
    listChip: 'List: {list}, change',
    /** A typed time is the task's reminder; the task went in without it. */
    reminderFailed: 'The task was added, but not its reminder.',
  },

  /** A list's sections (APP-357): the ⋯ menu's Sections sheet and the hold menu. */
  sections: {
    title: 'Sections',
    /** The heading over tasks in no section, on a list that has sections. */
    none: 'No section',
    add: 'Add section',
    newPlaceholder: 'New section',
    empty: 'Nothing in this section yet.',
    moveToSection: 'Move to section…',
    rename: 'Rename',
    moveUp: 'Move up',
    moveDown: 'Move down',
    delete: 'Delete section',
    /** The ellipsis on a row of the Sections sheet. */
    options: 'Options for {name}',
    deleteTitle: 'Delete the section “{name}”?',
    deleteBody: 'Its tasks stay on the list, under No section.',
    hint: 'Move a task between sections with Reorder, or with Move to section in its hold menu.',
    sheetEmpty: 'No sections yet. A section groups tasks, like Kitchen or Clothes.',
  },

  task: {
    titlePlaceholder: 'What needs doing?',
    due: 'Due date',
    priority: 'Priority',
    labels: 'Labels',
    list: 'List',
    notes: 'Notes',
    notesPlaceholder: 'Anything worth writing down',
    /** The value shown on a row nobody has set. */
    unset: 'None',
    /** Back is done — the screen says so once, rather than growing a button. */
    autosaved: 'Changes are kept as you make them. Back is done.',
    delete: 'Delete task',
    /** The shortcuts above the month grid. */
    today: 'Today',
    tomorrow: 'Tomorrow',
    weekend: 'This weekend',
    clear: 'No date',
    /** Keyed by the schema's 1–4, so a fifth priority is a type error. */
    priorities: {
      1: 'Urgent',
      2: 'High',
      3: 'Normal',
      4: 'Low',
    },
    /** The label editor's field. */
    addLabel: 'Add a label',
    /**
     * The label sheet's two groups. There is no label table behind them: a
     * label exists because a task carries the word, so "used in this Group"
     * is a query over the tasks and empties itself when the last one lets go.
     */
    labelsOnTask: 'On this task',
    labelsInGroup: 'Used in this Group',
    labelsNone: 'No labels yet.',
    /** Read out on the cross inside a label that is on the task. */
    removeLabel: 'Remove {label}',
    /** The hold menu on a label nobody has put on this task yet. */
    renameLabelEverywhere: 'Rename everywhere',
    removeLabelEverywhere: 'Remove from every task',
    /** The field, while it is renaming a label rather than adding one. */
    renamingLabel: 'Rename {label} to',
    /** Announced on the calendar's month arrows. */
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    overdue: 'Overdue',
    /**
     * The Reminder row and its sheet (APP-305). A due date alone sets no
     * reminder; one is chosen, and it goes to the person who chose it.
     */
    reminder: 'Reminder',
    /** The row's value: `{day}` is Today, Tomorrow, a weekday or a date. */
    reminderAt: '{day} {time}',
    /**
     * A task's optional due time (APP-1259), shown once it has a due date.
     * A time alone sets no reminder.
     */
    dueTime: {
      label: 'Time',
      add: 'Add time',
      clear: 'No time',
    },
    reminderSheet: {
      /** First option on a timed task: the reminder on its own minute. */
      atDue: 'At due time ({time})',
      dueDay: 'On the day at 9:00',
      eveningBefore: 'The evening before at 19:00',
      remove: 'No reminder',
      footnote: 'The reminder goes to you, as a notification on your phone.',
      /** On a reminder another Member set, which setting one takes over. */
      someoneElse:
        'Another member set this reminder, and it goes to them. Setting one here makes it yours.',
      passed: 'That time has passed. Pick a later one.',
      failed: 'The reminder could not be set. Try again.',
    },
  },

  /** The web's own words (APP-308): the index, the list page and the panel. */
  web: {
    parent: 'Tasks',
    loading: 'Loading tasks',
    loadErrorTitle: 'Tasks could not be loaded',
    loadErrorBody: 'Check your connection and try again.',
    listMissingTitle: 'List not found',
    listMissingBody: 'It was deleted, or it is in another group.',
    missingTitle: 'Task not found',
    missingBody: 'It was deleted, or it is in another group.',
    deletedTitle: 'This task was deleted',
    toTasks: 'Back to Tasks',
    toList: 'Back to the list',
    taskTitle: 'Task',
    emptyListTitle: 'Nothing on this list yet',
    emptyListBody: 'Type the first task above. Dates, repeats and @Member are read as you type.',
    emptySection: 'Nothing in this section yet.',
    scope: {
      household: 'whole household',
      linked: 'kept in {provider}',
    },
    add: {
      label: 'New task',
      primary: 'Add task',
      placeholder: 'New task, like “Wash windows every month @Sam”',
      placeholderLinked: 'New task, like “Wash windows tomorrow #house”',
      shortcut: 'Press N to add a task',
      recognised: 'Recognised',
    },
    ring: {
      complete: 'Complete {task}',
      reopen: 'Mark {task} as not done',
    },
    row: {
      noDate: 'No date',
      assignee: 'Assigned to {name}',
      subtasks: '{done} of {total} subtasks',
    },
    menu: {
      open: 'Open',
      move: 'Move to list…',
      section: 'Move to section…',
      duplicate: 'Duplicate',
      delete: 'Delete',
      moveUp: 'Move up',
      moveDown: 'Move down',
      openSource: 'Open in {provider}',
    },
    deleteTitle: 'Delete “{title}”?',
    deleteBody: 'This cannot be undone.',
    duplicateTitle: '{title} (copy)',
    duplicated: 'Duplicated.',
    moved: 'Moved to {list}.',
    deleted: '“{title}” deleted.',
    failed: 'That could not be saved. Try again.',
    listMenu: {
      label: 'List options',
      display: 'Show on each row',
      dueDates: 'Due dates',
      priority: 'Priority',
      labels: 'Labels',
      rename: 'Rename list',
      appearance: 'Colour and icon',
      sections: 'Sections',
      refresh: 'Refresh',
      delete: 'Delete list',
      unlink: 'Remove linked list',
    },
    unlinkTitle: 'Remove “{name}” from Gather?',
    unlinkBody: 'The list and its tasks stay in {provider}.',
    unlinkConfirm: 'Remove',
    panel: {
      label: 'Task',
      title: 'Task title',
      fields: 'Details',
      list: 'List',
      when: 'When',
      repeat: 'Repeat',
      who: 'Who',
      reminder: 'Reminder',
      priority: 'Priority',
      labels: 'Labels',
      section: 'Section',
      subtasksCount: 'Subtasks · {done} of {total}',
      subtasks: 'Subtasks',
      addSubtask: 'Subtask',
      note: 'Note',
      noteEmpty: 'Add a note',
      reminderFootnote: 'Reminders arrive on the phone.',
      addedBy: 'Added by {name} · {when}',
      added: 'Added {when}',
      pickDate: 'Pick a date',
      pickTime: 'Time',
      setReminder: 'Set reminder',
      history: 'Done before',
      saveFailed: 'Not saved. Try again.',
      openSource: 'Open in {provider}',
      fieldValue: '{label}, {value}',
    },
    newLabel: 'New label',
    addLabel: 'Add',
    addLinked: 'Or link a list',
    linkedFootnote:
      'Linked lists (Notion, Todoist) show the link icon on a grey tile.',
    syncing: 'Loading from {provider}…',
    readOnly: 'This list lives in {provider}. Gather can read it, but not change it.',
  },

  page: {
    addList: 'Add list',
    emptyTitle: 'No lists yet',
    emptyBody: 'Create a local list, or link one from Notion or Todoist.',
    emptyAction: 'Add your first list',
    deleteListTitle: 'Delete the list “{name}”?',
    deleteListBody: 'Its tasks go with it, for everyone in this group.',
    deleteListConfirm: 'Delete list',
    deleteListFailed: 'Could not delete that list.',
  },

  row: {
    toggle: 'Toggle {task}',
    openInSource: 'Open {task} in its source app',
  },
  external: {
    refresh: 'Refresh {name}',
    loadFailed: 'Could not load this list.',
    reconnect: 'The {provider} connection needs to be reconnected.',
    goToSettings: 'Go to group settings',
    empty: 'No open tasks in this {provider} list.',
  },

  /**
   * Writing to a linked list (APP-448). The provider takes a change first, so
   * each of these means nothing changed in Gather.
   */
  linkedWrite: {
    failedTitle: 'Not saved in {provider}',
    failed: {
      offline:
        'You are offline, so nothing was changed. Refresh the list once you are back online.',
      reconnect:
        'Gather is not allowed to change this list. Reconnect {provider} in the group’s settings on the web, then refresh the list. Nothing was changed.',
      'not-found':
        'This task is not in the {provider} list any more. The list is loading again.',
      'not-assignable':
        'This person is not in this {provider} project, or uses another email address there. Nothing was changed.',
      'reconnect-to-delete':
        'This {provider} connection may not delete tasks yet. Reconnect {provider} in the group’s settings on the web; everything else keeps working. Nothing was deleted.',
      stale:
        'This list is not up to date with {provider}. Refresh it, then try again.',
      failed:
        '{provider} did not confirm this change. Check the list before you try again.',
    },
    /** Deleting a linked task, which deletes it in its provider (APP-753). */
    delete: {
      body: 'It is deleted in {provider} too. This cannot be undone.',
      bodyOne:
        'It is deleted in {provider} too, with its subtask. This cannot be undone.',
      bodyMany:
        'It is deleted in {provider} too, with its {count} subtasks. This cannot be undone.',
      /** A connection made before Gather asked to delete. */
      reconnectTitle: 'Reconnect {provider} to delete',
      reconnectBody:
        'Gather now asks {provider} for permission to delete tasks. This connection is older, so it can read and change tasks but not delete them. Reconnect {provider} in the group’s settings on the web. Your lists keep working until then.',
    },
    /** A task going under another one on its list, and back out. */
    moveUnder: 'Move under a task…',
    parentTask: 'Parent task',
    topLevel: 'Not under a task',
    noParents: 'There is no task on this list it can go under.',
    addSubtask: 'Add a subtask to {task}',
    /** Moving a task to another list, within its source (APP-821). */
    moveTo: {
      with: '{title}, with {count} subtasks',
      withOne: '{title}, with 1 subtask',
      other: 'Other source',
      otherWeb: 'Other source (not possible)',
      notPossible: '{list}, not possible: other source',
      goesAlong:
        'Subtasks, comments, repeat and reminders move with it. Its section does not: it lands in the new list without a section.',
      stays:
        'A task stays in the source it lives in. It cannot move to a Gather or Notion list.',
      staysLocal: 'A task stays in the source it lives in. It cannot move to a linked list.',
      explained:
        'A task moves within the same {provider} account; subtasks, comments and repeat go with it, its section does not. A task stays in the source it lives in.',
      moved: 'Moved to {list}',
    },
  },

  addList: {
    title: 'Add a list',
    mirror: '{provider} — read-only mirror',
    linked: '{provider} — kept there, edited from both',
    connectFirst: 'Connect {provider} first…',
    listName: 'List name',
    create: 'Create',
    failed: 'Something went wrong — try again.',
    pickNotion: 'Pick the Notion database to mirror:',
    pickTodoist: 'Pick the Todoist project to link:',
    nothingFoundNotion:
      'Nothing found — make sure the connection has access to at least one database.',
    nothingFoundTodoist:
      'Nothing found — make sure the connection has access to at least one project.',
  },

  notionMapping: {
    intro:
      'Map this database’s properties so gather knows how to read it. A status property counts as done when it is named Done, Complete, or Completed.',
    notMapped: 'Not mapped',
    titleProperty: 'Title property',
    doneProperty: 'Done property (checkbox or status)',
    dueDateProperty: 'Due date property',
    priorityProperty: 'Priority property (select named 1–4 or P1–P4)',
    labelsProperty: 'Labels property',
    create: 'Create linked list',
  },
  /**
   * The New list sheet (APP-306). Its kinds, icons and colours are keys in
   * `@gather/core/task-lists`; these are their words.
   */
  newList: {
    title: 'New list',
    create: 'Create',
    nameLabel: 'List name',
    kind: 'List type',
    color: 'Colour',
    icon: 'Icon',
    /** The icon that comes with the chosen type, always first in the row. */
    kindIcon: 'Icon of the type',
    failed: 'That list could not be made. Try again.',
    /**
     * The switch under the name, for a type with sample items (APP-2234): on
     * for the Group's first list of that type, off for another.
     */
    samples: {
      chores: 'Start with sample chores',
      packing: 'Start with sample items',
    } satisfies Record<TaskStarterKind, string>,
    /** Under that switch when it is off: what Create makes. */
    startsEmpty: '{name} starts empty.',
  },

  /**
   * Subtasks, one level deep (APP-304; `designs/tasks` §4 item 3): the task
   * screen's section, a parent's progress in lists, and the question when a
   * task with open subtasks is completed.
   */
  subtasks: {
    title: 'Subtasks',
    /** A parent's progress, on its row and beside the section heading. */
    progress: '{done} of {total}',
    add: 'Add subtask',
    footnote:
      'When the task repeats, its subtasks reopen. Completing the task with open subtasks asks whether to complete them too.',
    askTitle: 'Complete the subtasks too?',
    askBody: '{count} subtasks of “{title}” are still open.',
    askBodyOne: 'One subtask of “{title}” is still open.',
    completeAll: 'Complete all',
    onlyThis: 'Only this',
    /** Read out on a smart list's subtask row: what it is a step of. */
    stepOf: 'Step of {title}',
    failed: 'That subtask could not be added. Try again.',
    /** Under the delete confirm of a task with subtasks. */
    deleteBody: 'Its {count} subtasks are deleted too. This cannot be undone.',
    deleteBodyOne: 'Its subtask is deleted too. This cannot be undone.',
  },

  /** A packing list: checked items stay in place, and can all be reset. */
  packing: {
    progress: '{done} of {total}',
    packed: 'packed',
    uncheckAll: 'Uncheck all',
    uncheckAllHint: 'For the next trip. The items stay.',
    undo: 'Undo',
    /** Read out after Uncheck all, beside the Undo button. */
    uncheckedAll: 'Everything is unchecked.',
  },

  /** A wishlist item's link and price (APP-306). */
  wishlist: {
    link: 'Link',
    linkPlaceholder: 'Paste a link',
    price: 'Price',
    pricePlaceholder: '0.00',
    openLink: 'Open link',
    invalidLink: 'That is not a web address.',
  },

  /**
   * A grocery item's amount and aisle (APP-309; `designs/groceries/README.md`,
   * "Recognition" and "Item sheet"). Unit ids are Dutch and fixed; these are
   * the words they are shown in.
   */
  grocery: {
    amount: 'Amount',
    decrease: 'Less',
    increase: 'More',
    clearAmount: 'No amount',
    unit: 'Unit',
    aisle: 'Aisle',
    /** An item's aisle chosen on its screen did not save (APP-621). */
    aisleFailed: 'Could not move it to {aisle}. Try again.',
    /** An item's own screen says item, not task (APP-387). */
    itemPlaceholder: 'What do you need?',
    deleteItem: 'Delete item',
    /**
     * The Labels sheet on a grocery item (APP-557). A label is shared by every
     * task and item in the Group, so removing one everywhere names no kind.
     */
    labelsOnItem: 'On this item',
    removeLabelEverywhere: 'Remove everywhere',
    // The list in aisle sections, the Checked row and Recent (APP-310;
    // `designs/groceries/README.md` sections 1 and 4).
    /** Read out for an aisle section's heading: the aisle and its count. */
    aisleSection: { one: '{aisle}, {count} item', other: '{aisle}, {count} items' },
    checked: 'Checked',
    /** On the Checked row: every checked item back onto the list. */
    putBackAll: 'Put back',
    putBackAllLabel: {
      one: 'Put {count} checked item back on the list',
      other: 'Put all {count} checked items back on the list',
    },
    putBackDone: {
      one: '{count} item is back on the list.',
      other: '{count} items are back on the list.',
    },
    clearChecked: 'Clear checked',
    cleared: {
      one: '{count} checked item cleared. It stays in Recent.',
      other: '{count} checked items cleared. They stay in Recent.',
    },
    undo: 'Undo',
    /**
     * Coming back later (APP-987; `designs/groceries/waiting-repeats_final.md`):
     * the repeating items that wait off the list for their next date.
     */
    waiting: {
      title: 'Coming back later',
      tomorrow: 'Back tomorrow',
      on: 'Back on {date}',
      /** The item's own card, which names tomorrow's day too. */
      tomorrowOn: 'Back tomorrow, {date}',
      /** A row's meta: when, then how it repeats. */
      meta: '{when} · {repeat}',
      /** Read out for a row. */
      row: '{name}, {when}, {repeat}',
      /** The item's card, under its title. */
      repeats: 'Repeats {repeat}.',
      checkedBy: 'Checked by {name} on {date}.',
      bringBack: 'Put on the list now',
      bringBackItem: 'Put {name} on the list now',
      stop: 'Stop repeating',
      open: 'Open',
      broughtBack: '{name} is back on the list',
      stopped: '{name} no longer repeats',
      footnote:
        'Repeating items wait here until their next time. Plus puts them on the list now.',
    },
    /**
     * Several grocery lists, one per store, each with its own aisle order
     * (APP-313; `designs/groceries/README.md` section 6).
     */
    lists: {
      title: 'Grocery lists',
      /** The store pill under the list's summary, read out. */
      switchLabel: 'List: {list}, switch',
      customOrder: 'Custom aisle order',
      defaultOrder: 'Default order',
      count: { one: '{count} item', other: '{count} items' },
      aisleOrderOf: 'Aisle order of {list}',
      newList: 'New grocery list',
      footnote:
        'Each list has its own aisle order. Moving an item keeps its amount and aisle.',
      /** The Groceries Module with no grocery list yet. */
      none: 'No grocery list yet. Make one, or use one of your lists.',
    },
    aisleOrder: {
      title: 'Aisle order',
      /** The list's ⋯ menu entry. */
      menu: 'Aisle order',
      section: '{list} · the way you walk the store',
      up: 'Move {aisle} up',
      down: 'Move {aisle} down',
      footnote:
        'Drag an aisle, or use the arrows. Aisles without items are hidden in the list.',
      save: 'Save',
      restore: 'Restore default order',
      failed: 'The aisle order could not be saved. Try again.',
    },
    /**
     * "Maybe needed" and the composer's autocomplete (APP-311;
     * `designs/groceries/README.md`, section 1 item 2 and section 2).
     */
    suggestions: {
      title: 'Maybe needed',
      /** The strip's aside: the only visible hint of press and hold. */
      hint: 'Press and hold to hide',
      /** Read out for a card: the name and why. */
      add: 'Add {name} to the list. {why}',
      added: '{name} is on the list.',
      hide: 'Hide',
      hidden: '{name} will not be suggested again.',
      /** The list's menu. */
      turnOff: 'Turn off suggestions',
      turnOn: 'Turn on suggestions',
      off: 'Suggestions are off for this list.',
      on: 'Suggestions are on for this list.',
      /** How often it is bought, mid-sentence. */
      cadence: {
        day: 'every day',
        days: 'every {count} days',
        week: 'every week',
        weeks: 'every {count} weeks',
        month: 'every month',
        months: 'every {count} months',
      },
      /** When it was last bought. */
      ago: {
        today: 'today',
        yesterday: 'yesterday',
        days: { one: '{count} day ago', other: '{count} days ago' },
      },
      /** A card's footnote: "Every week · 8 days ago". */
      why: '{cadence} · {ago}',
      /** Autocomplete rows' footnotes. */
      often: 'Often bought · {cadence}',
      history: 'Your history',
      dictionary: 'Known product',
      /** Appended to a row's footnote when the name is already open. */
      onList: 'already on the list',
      onListAmount: 'already on the list ({amount})',
      /** Read out for an autocomplete row. */
      pick: 'Add {name}',
      /**
       * The strip's aside when a due name is open on another grocery list,
       * and so not suggested here (APP-568).
       */
      elsewhere: '{name} is already on {list}',
      /**
       * An item's meta line when it was added from the strip (APP-569), with
       * the adder's name when another Member added it.
       */
      origin: 'From Maybe needed',
      originBy: 'From Maybe needed · {name}',
      /** The list's ⋯ menu row and its sheet (APP-568). */
      hiddenList: {
        menu: 'Hidden suggestions',
        count: { one: '{count} name', other: '{count} names' },
        title: 'Hidden suggestions',
        intro: 'Gather no longer suggests these names on the {list} list.',
        showAgain: 'Show again',
        showAgainName: 'Show {name} again',
        showAll: 'Show all again',
        footer: 'For this list only. To hide one, press and hold a suggestion.',
        allShown: 'Every name can be suggested again.',
      },
    },
    /** The undo of Clear checked, refused: the list was cleared since (APP-403). */
    undoSuperseded: 'The list was cleared again since. Nothing was undone.',
    /**
     * Shopping mode (APP-315, designs/groceries section 8): large rows in
     * aisle order, the screen kept on, one tap to check.
     */
    shopping: {
      /** The list's action-row pill that starts it. */
      start: 'Shop',
      title: 'Shopping',
      progress: '{done} of {total}',
      progressLabel: '{done} of {total} checked',
      awake: '{list} · screen stays on until you are done',
      checked: '{name} checked',
      finish: 'Done shopping',
      empty: 'Nothing left to buy on this list.',
      /** The trip's end (APP-1255): the last open item checked. */
      allDone: 'All done',
      /** Under All done, when Shopping mode timed the trip. */
      trip: {
        one: '{count} item in {minutes} min',
        other: '{count} items in {minutes} min',
      },
    },
    /**
     * Groceries without signal on the phone (APP-1255, ADR-0057): the notice
     * over a grocery list and the offline fallback.
     */
    offline: {
      /** Without signal; `{count}` changes wait in the outbox. */
      banner: {
        zero: 'Offline',
        one: 'Offline · {count} change waiting',
        other: 'Offline · {count} changes waiting',
      },
      /** An item added or put back without signal, on its row. */
      waiting: 'Waiting to sync',
      /** Changes the server refused once the signal was back. */
      notApplied: {
        one: '{count} change not applied',
        other: '{count} changes not applied',
      },
      /** Why, per item. */
      reason: {
        removed: '{name} was removed',
        'list-gone': 'the list of {name} is gone',
        'not-a-member': 'you are no longer in this household',
        'key-reused': '{name} could not be saved',
        failed: '{name} could not be saved',
      },
      /**
       * The same, over any other phone screen when the outbox drains
       * (APP-2128); `{text}` is the notApplied line with its reasons.
       */
      elsewhere: 'Groceries: {text}',
      dismiss: 'Dismiss',
      /** The offline fallback's add field. */
      addPlaceholder: 'Add an item',
      add: 'Add',
      checkedSection: 'Checked',
      recentSection: 'Bought before',
      putBack: 'Put {name} back on the list',
      emptyList: 'Nothing on this list.',
    },
    recent: {
      title: 'Recent',
      count: { one: '{count} item', other: '{count} items' },
      weeks: { one: 'last week', other: 'last {count} weeks' },
      hint: 'Tap plus to put it back on the list',
      today: 'Today',
      /** A Recent row's meta: the amount it had last time. */
      last: 'Last {amount}',
      onList: 'On the list',
      putBack: 'Put {name} back on the list',
      footnote: 'Recent keeps the last 100 checked items of this household.',
      empty: 'Nothing checked yet. What you check off on the grocery list shows up here.',
    },
    /**
     * A recipe's ingredients (and later the week menu's) onto the list:
     * the add-to-groceries sheet (APP-312, designs/groceries section 5).
     */
    addLines: {
      title: 'Add to groceries',
      /** The grocery list's menu entry. */
      fromRecipe: 'From recipe or week menu',
      /** The week menu row in that entry's chooser (APP-421). */
      weekMenu: 'Week menu',
      recipe: 'Recipe',
      recipeServes: {
        one: 'Recipe · serves {count}',
        other: 'Recipe · serves {count}',
      },
      /** A recipe without servings, scaled on its page (APP-1257). */
      recipeTimes: 'Recipe · {factor}',
      servings: 'Servings',
      fewer: 'Fewer servings',
      more: 'More servings',
      toList: 'To list',
      noList: 'No grocery list yet',
      ingredients: 'Ingredients',
      merge: 'Already on the list: {from}, becomes {to}',
      alreadyOn: 'Already on the list',
      covered: 'Already on the list: {amount}',
      inStock: 'In stock at home',
      inStockAdding: 'In stock, adding anyway',
      inStockShort: 'in stock',
      inStockShortAdding: 'in stock, adding anyway',
      readWithAi: 'Read with AI · {used} of your {limit} today',
      readWithAiEarlier: 'Read with AI earlier',
      reading: 'Reading with AI…',
      readingAsText: 'Reading with AI… · added as text if you add now',
      asText: 'Added as text',
      add: { one: 'Add {count} to the list', other: 'Add {count} to the list' },
      footnote:
        'Merged with what is already there. The list shows which recipe each item is for.',
      edit: 'Edit',
      editTitle: 'Edit item',
      editLabel: 'Ingredient',
      failed: 'These could not be added. Try again.',
    },
    /**
     * Groceries' In stock (APP-314, APP-316): the staples a household keeps,
     * in stock or running low.
     */
    inStock: {
      title: 'In stock',
      running: { one: '{count} running low', other: '{count} running low' },
      staples: { one: '{count} staple', other: '{count} staples' },
      sub: 'What you always want in the house',
      onList: 'On {list}',
      noList: 'No grocery list yet',
      inStock: 'In stock',
      low: 'Running low',
      toLow: '{name}: in stock, switch to running low',
      toInStock: '{name}: running low, switch to in stock',
      add: 'Add a staple',
      addPlaceholder: 'e.g. Olive oil',
      empty: 'No staples yet. Add items you always want in the house.',
      removeTitle: 'Remove “{name}” from In stock?',
      removeBody:
        'It will no longer be tracked as a staple. Anything on the grocery list stays there.',
      footnote:
        'Check off a staple on the list and it is back in stock here. Recipe and week menu start in-stock items unticked.',
    },
    /** Web Groceries (APP-316): toolbar, inline add, panel and item editor. */
    web: {
      summaryItemsOn: {
        one: '{count} item on {list}',
        other: '{count} items on {list}',
      },
      summaryScope: 'whole household',
      addLabel: 'Add item',
      addPlaceholder: 'Add an item, e.g. 2 milk',
      addHint: 'Amount and aisle filled in from what you type. Enter adds.',
      recognisedLabel: 'Recognised:',
      enterAdds: 'Enter adds',
      hideSuggestionHint: 'The cross hides a suggestion for good',
      stopSuggesting: 'Stop suggesting {name}',
      checkItem: 'Check {name}',
      uncheckItem: 'Put {name} back on the list',
      moveToList: 'Move to list',
      moveToListTitle: 'Move “{name}” to list',
      fromRecipe: 'From a recipe',
      panelLabel: 'Recent and In stock',
      recentIntro: 'Plus puts it back on the list with its last amount.',
      itemTitle: 'Item',
      itemName: 'Name',
      itemList: 'List',
      itemNote: 'Note',
      itemNotePlaceholder: 'e.g. semi-skimmed, organic',
      aisleRememberHint: 'The group remembers your choice for {name}.',
      stapleLabel: 'Staple',
      stapleHint: 'Track in In stock',
      noUnit: 'None',
      addedBy: 'Added by {name} on {date}',
      addedOn: 'Added on {date}',
      itemDeleted: 'This item was deleted.',
      itemNotFound: 'Item not found.',
      unsavedTitle: 'Discard changes?',
      unsavedBody: 'You have unsaved changes to this item.',
      discard: 'Discard',
      keepEditing: 'Keep editing',
      deleteConfirmTitle: 'Delete “{name}”?',
      deleteConfirmBody: 'This cannot be undone.',
      clearCheckedTitle: 'Clear checked items?',
      clearCheckedBody: 'Checked items leave the list and stay in Recent.',
      emptyTitle: '{list} is empty',
      emptyBody:
        'Type what you need above, or pull the ingredients from a recipe.',
      noListTitle: 'No grocery list yet',
      noListBody: 'Create a grocery list to start adding items by aisle.',
      loadErrorTitle: 'Groceries could not load',
      loadErrorBody: 'Check your connection and try again.',
      newListPlaceholder: 'e.g. Supermarket, Market',
      chooseRecipeEmpty: 'No recipes with ingredients yet.',
      putBackItem: 'Put back',
      readOnlyList: 'This linked list is read-only in Gather.',
      addedFromRecipe: 'Added to {list}.',
      viewGroceries: 'Open groceries',
      panelTabsLabel: 'Groceries panel',
      invalidAmount: 'Enter a positive amount.',
      /** The connection dropped: the list on screen may be old (APP-1990). */
      notLive: {
        title: 'Not live',
        body: 'This is the list as it was at {time}. It catches up by itself when the connection is back.',
        retry: 'Try now',
      },
    },
    aisles: {
      produce: 'Fruit and vegetables',
      bakery: 'Bread and bakery',
      dairy: 'Dairy and eggs',
      cheese_deli: 'Cheese and deli',
      meat_fish: 'Meat and fish',
      pasta_world: 'Pasta, rice and world food',
      tins_sauces: 'Tins and sauces',
      breakfast: 'Breakfast and spreads',
      snacks: 'Biscuits, sweets and crisps',
      frozen: 'Frozen',
      drinks: 'Drinks',
      care_baby: 'Toiletries and baby',
      household: 'Household',
      other: 'Other',
    } satisfies Record<GroceryAisle, string>,
    units: {
      stuks: { one: 'piece', other: 'pieces' },
      pak: { one: 'pack', other: 'packs' },
      fles: { one: 'bottle', other: 'bottles' },
      pot: { one: 'jar', other: 'jars' },
      zak: { one: 'bag', other: 'bags' },
      tros: { one: 'bunch', other: 'bunches' },
      bos: { one: 'bunch', other: 'bunches' },
      blik: { one: 'tin', other: 'tins' },
      doos: { one: 'box', other: 'boxes' },
      bak: { one: 'tub', other: 'tubs' },
      krat: { one: 'crate', other: 'crates' },
      rol: { one: 'roll', other: 'rolls' },
      net: { one: 'net', other: 'nets' },
      krop: { one: 'head', other: 'heads' },
      stronk: { one: 'head', other: 'heads' },
      tube: { one: 'tube', other: 'tubes' },
      reep: { one: 'bar', other: 'bars' },
      plak: { one: 'slice', other: 'slices' },
      bol: { one: 'bulb', other: 'bulbs' },
      teentje: { one: 'clove', other: 'cloves' },
      el: { one: 'tbsp', other: 'tbsp' },
      tl: { one: 'tsp', other: 'tsp' },
      snuf: { one: 'pinch', other: 'pinches' },
      g: { one: 'g', other: 'g' },
      kg: { one: 'kg', other: 'kg' },
      ml: { one: 'ml', other: 'ml' },
      cl: { one: 'cl', other: 'cl' },
      dl: { one: 'dl', other: 'dl' },
      l: { one: 'l', other: 'l' },
    } satisfies Record<GroceryUnit, { one: string; other: string }>,
    /**
     * Naar AH (APP-1092; `designs/groceries/naar-ah_final.md`, Copy): the
     * list onto Mijn lijst in the AH app. AH is words only.
     */
    ah: {
      push: 'To AH',
      pushLabel: 'Put the list on My list in the AH app',
      linked: 'Linked',
      linkedSince: 'On this phone since {date}',
      linkedHere: 'Linked · this phone',
      lastPush: {
        one: 'Put on My list · {when} · {count} item',
        other: 'Put on My list · {when} · {count} items',
      },
      store: 'Store',
      storeNone: 'None',
      storeFooter: 'With store Albert Heijn the list gets the To AH button.',
      account: 'Your AH account',
      link: 'Link your AH account',
      linkSub: 'Put lists on My list in the AH app',
      accountFooter:
        'Only for you and only on this phone. Nobody else in {group} sees your AH account.',
      explainTitle: 'Groceries to My list',
      explainBody:
        'Log in to Albert Heijn. After that, one tap puts your list on My list in the AH app, and the hand scanner loads it after your Bonus card.',
      factLogin: "You log in on AH's site. Gather does not see your password.",
      factPhone:
        'The link stays on this phone. None of it goes to Gather or your household.',
      notAh:
        'This is not an Albert Heijn feature. It can stop working without warning.',
      login: 'Log in to AH',
      loginTrouble: "Can't log in?",
      loginFailed: 'AH did not accept the login. Try again.',
      loginDismissed:
        'The login did not come back to Gather. Is the AH app on this phone? Then choose "Can\'t log in?".',
      loginNoCode:
        'AH sent no login code back. Try again, or choose "Can\'t log in?".',
      loginRefused:
        'AH refused the login code (error {status}). A code only works briefly: log in again.',
      loginOffline: 'No connection to AH. Check your internet and try again.',
      pasteTitle: 'Log in on your computer',
      pasteStep1:
        'Send the login link to your computer and open it in Chrome. Open DevTools (⌥⌘I, or F12) and turn on "Preserve log" in Network.',
      pasteStep2:
        'Log in. Copy the address that starts with appie://login-exit?code=: from the Console ("Failed to launch …"), or from the Location header of the last redirect in Network.',
      pasteStep3: 'Paste it below and tap Link within a minute.',
      pasteShare: 'Send the login link',
      loginUnavailable: 'AH cannot be reached right now (error {status}). Try again shortly.',
      pasteField: 'Link',
      pasteInvalid: 'This link is not from AH or has expired. Log in again.',
      pasteSubmit: 'Link',
      pushSubmit: { one: 'Put {count} on My list', other: 'Put {count} on My list' },
      reviewSummary: {
        one: '{count} item to My list · {products} with a product · {texts} as text',
        other:
          '{count} items to My list · {products} with a product · {texts} as text',
      },
      existing: 'Already on My list',
      existingKeep: 'Keep existing items',
      existingEmpty: 'Empty My list first',
      reading: 'Checking My list…',
      emptying: 'Emptying My list…',
      emptyTitle: 'Empty My list?',
      emptyBody: {
        one: '{count} item on My list will be removed. This cannot be undone.',
        other: '{count} items on My list will be removed. This cannot be undone.',
      },
      emptyConfirm: 'Empty and send',
      emptyFailTitle: 'My list could not be emptied.',
      emptyFailBody:
        'Nothing was sent. Check in the AH app what is still on My list. Your list in Gather has not changed.',
      asText: 'As text',
      pickProduct: 'Choose product',
      rowLabel: '{name}, quantity {quantity}, {product}',
      pushFoot:
        'Not an Albert Heijn feature; it can stop working. Checked items are not sent.',
      pushing: 'Sending…',
      pushingPart: 'Sending… {done} of {count}',
      doneTitle: {
        one: '{count} item is on My list',
        other: '{count} items are on My list',
      },
      doneBody:
        'In the store, scan your Bonus card; the hand scanner loads My list.',
      doneKept: 'What was already on My list is still there.',
      doneEmptied: {
        one: '{count} item was removed from My list first.',
        other: '{count} items were removed from My list first.',
      },
      openApp: 'Open the AH app',
      failTitle: 'AH did not accept the list.',
      failBody:
        'This is not an Albert Heijn feature, and AH changed something or cannot be reached right now. Your list in Gather has not changed.',
      partial: '{done} of {count} are on My list.',
      fallbackTitle: 'Get it on My list anyway',
      openProducts: {
        one: 'Open {count} product in the AH app',
        other: 'Open {count} products in the AH app',
      },
      openProductsSub: 'Through an AH link, without logging in to Gather',
      openPart: 'Open part {part} of {parts}',
      copyText: {
        one: 'Copy {count} item as text',
        other: 'Copy {count} items as text',
      },
      copied: {
        one: '{count} item copied',
        other: '{count} items copied',
      },
      retryTitle: 'Or try again',
      relogin: 'Log in to AH again',
      reloginSub: 'AH asked you to log in again',
      unlinkedTitle: 'Link your AH account first',
      unlinkedBody: {
        one: 'Then {count} item goes to My list at once, even without a product.',
        other:
          'Then all {count} items go to My list at once, including those without a product.',
      },
      withoutLink: 'Or without linking',
      pickerTitle: 'AH products',
      pickerCount: '{shown} of {total}',
      sendAsText: 'Send as text',
      sendAsTextSub: '"{name}" goes on My list as text',
      choose: 'Choose this product',
      pickerFoot:
        'Prices and Bonus are current and may differ in your store. Your choice applies to {name} across {group}.',
      bonus: 'Bonus',
      noResults: 'No AH product for "{query}"',
      noResultsSub: 'Check the spelling or search for a shorter name.',
      offline: 'No connection',
      offlineSub:
        'Search works again when you are online. Until then {name} is sent as text.',
      searchFailed: 'Cannot search AH products right now',
      searchFailedSub:
        'AH gave no answer Gather can read. Until then {name} is sent as text.',
      clearQuery: 'Clear',
      itemProduct: 'AH product',
      itemProductNone: 'Not chosen yet',
      itemProductBy: '{product} · chosen by {name}',
      itemProductFoot:
        'To AH sends {quantity} × {title}. A weight or volume becomes 1 × the product.',
      unlinkProduct: 'Stop linking',
      unlink: 'Unlink',
      /** VoiceOver on the Unlink row: what it unlinks. */
      unlinkLabel: 'Unlink AH account',
      unlinkTitle: 'Unlink AH account?',
      unlinkBody:
        'Gather forgets your AH login on this phone. My list in the AH app and your chosen products stay.',
      nothing: 'Nothing to send',
      nothingSub: 'Every item is checked. Add something or put an item back.',
    },
  },

  /**
   * The one Member responsible for a task (APP-302): the Who row, the coin a
   * row shows, and the in-app notice for a task someone else gave you.
   */
  assignee: {
    who: 'Who',
    nobody: 'Nobody',
    /** The coin's label for VoiceOver. */
    assignedTo: 'Assigned to {name}',
    /** A Member who has since left, or an account that is gone. */
    someone: 'Someone',
    /** Why the Who row is off on a list (`assigneeUnavailable`). */
    unavailable: {
      readOnly:
        'Assign this task in {provider}. Gather cannot do that right now.',
      notShared:
        'Only a shared {provider} project has people to give a task to.',
      noMembers:
        'Nobody in this group is recognised in this {provider} project. Gather matches people by email address.',
      unsupported: '{provider} lists have no field for who does a task.',
    },
    /** Tasks someone else gave you that you have not opened yet. */
    notice: {
      title: 'New for you',
      gaveYou: '{name} gave you a task',
    },
    refusals: {
      'assignee-not-member': 'That person is not in this group any more.',
      'not-due-time': 'That is not a time of day.',
      'due-time-without-date': 'A time needs a due date.',
    },
  },

  /**
   * The smart lists on the Tasks index (APP-301): views across every list,
   * by the rules in `@gather/core/smart-lists`. Keyed by `SmartListId`.
   */
  smart: {
    section: 'Smart lists',
    /** Tasks settings: how many of them the index shows. */
    shown: { one: '{count} smart list shown', other: '{count} smart lists shown' },
    lists: {
      today: { title: 'Today', subtitle: 'Due today or overdue' },
      mine: { title: 'My tasks', subtitle: 'Assigned to you' },
      upcoming: { title: 'Upcoming', subtitle: 'Next 7 days' },
      unassigned: {
        title: 'Unassigned',
        subtitle: 'Nobody has picked these up',
      },
    },
    /** A smart list's summary: how many, from where. */
    count: { one: '{count} task', other: '{count} tasks' },
    /** What an empty smart list says. Today's is `todayEmpty`. */
    empty: {
      today: 'Nothing due today.',
      mine: 'Nothing is assigned to you.',
      upcoming: 'Nothing due in the next 7 days.',
      unassigned: 'Every task has someone.',
    },
    /** Under a smart list's count: its rows come from every list. */
    fromAll: 'From all lists',
    /** The Today section's aside when any task is late. */
    overdueCount: '{count} overdue',
    overdue: 'Overdue',
    yesterday: 'yesterday',
    /** Upcoming's day headings; `{date}` is the weekday and date. */
    days: {
      overdue: 'Overdue',
      today: 'Today · {date}',
      tomorrow: 'Tomorrow · {date}',
    },
  },

  /** The ⋯ menu's appearance entry and its sheet. */
  appearance: {
    title: 'Colour and icon',
  },

  kinds: {
    plain: {
      title: 'Plain list',
      description: 'Empty, for anything',
      defaultName: 'New list',
      startsWith: 'Starts empty.',
    },
    chores: {
      title: 'Chores',
      description: 'Jobs around the house',
      defaultName: 'Household',
      startsWith:
        'Starts with 8 sample chores in Kitchen, Bathroom and Everywhere. Remove any of them.',
    },
    packing: {
      title: 'Packing list',
      description: 'Tick off, then reset for next time',
      defaultName: 'Trip',
      startsWith:
        'Starts with 18 sample items in Clothes, Toiletries and Kids. Remove any of them.',
    },
    groceries: {
      title: 'Groceries',
      description: 'By aisle, with recipes and amounts',
      defaultName: 'Groceries',
      startsWith: 'Opens the grocery settings next.',
    },
    wishlist: {
      title: 'Wishlist',
      description: 'With a link and price per item',
      defaultName: 'Wishlist',
      startsWith: 'Starts empty. Each item gets a link and a price.',
    },
  } satisfies Record<TaskListKind, unknown>,

  icons: {
    list: 'List',
    sparkles: 'Sparkles',
    suitcase: 'Suitcase',
    cart: 'Shopping cart',
    gift: 'Gift',
    house: 'House',
    papers: 'Papers',
  } satisfies Record<TaskListIcon, string>,

  colors: {
    home: 'Amber',
    kitchen: 'Teal',
    tasting: 'Plum',
    money: 'Blue',
  } satisfies Record<TaskListColor, string>,

  /**
   * A repeating task (APP-303): the Repeat row and sheet, the summary on a
   * row, and the completion history. Shared with the web (APP-308).
   */
  repeat: {
    title: 'Repeat',
    done: 'Done',
    /** The segmented control at the top of the sheet. */
    modes: {
      none: 'Never',
      fixed: 'Fixed schedule',
      afterDone: 'After done',
    },
    every: 'Every',
    on: 'On',
    afterDone: 'After done',
    /** The unit picker's words, after the count. */
    units: {
      day: { one: 'day', other: 'days' },
      week: { one: 'week', other: 'weeks' },
      month: { one: 'month', other: 'months' },
      year: { one: 'year', other: 'years' },
    },
    decrease: 'Fewer',
    increase: 'More',
    /** A monthly or yearly rule follows the task's date. */
    onMonthDay: 'On day {day}',
    onDate: 'On {date}',
    followsDate: 'Change the date to move it.',
    lastDayHint: 'In months without day {day}, it falls on the last day.',
    /** The row's value, and the line under a task's title. */
    summary: {
      never: 'Never',
      every: {
        day: { one: 'Every day', other: 'Every {count} days' },
        week: { one: 'Every week', other: 'Every {count} weeks' },
        month: { one: 'Every month', other: 'Every {count} months' },
        year: { one: 'Every year', other: 'Every {count} years' },
      },
      afterDone: {
        day: { one: '1 day after done', other: '{count} days after done' },
        week: { one: '1 week after done', other: '{count} weeks after done' },
        month: {
          one: '1 month after done',
          other: '{count} months after done',
        },
      },
      onDays: '{every}, {days}',
      onMonthDay: '{every} on day {day}',
      onDate: '{every} on {date}',
    },
    /** The preview card. */
    next: 'Next',
    nextAfter: 'After {date}: {dates}',
    nextIfDoneToday: 'If done today: {date}',
    nextNever: 'Does not come back',
    pickDay: 'Pick at least one day',
    footnote:
      'One occurrence is open at a time. Miss it and it stays overdue; no copies pile up. Subtasks reopen.',
    footnoteNever: 'A date alone sets no reminder and no repeat.',
    /** A linked list's task: its repeat lives in the other app. */
    linked:
      'This list lives in {provider}. Gather shows how a task repeats; set or change it in {provider}.',
    /** After completing a repeating task. */
    completed: 'Done. Next: {date}',
    undo: 'Undo',
    undoFailed: 'That could not be undone.',
    /** The history on the task screen. */
    history: 'Done before',
    historyEntry: '{name}, {when}',
    someone: 'Someone',
  },

  /** What a template's starter items are called once they are on a list. */
  starters: {
    bins: 'Put the bins out',
    fridge: 'Clean out the fridge',
    dishwasher: 'Descale the dishwasher',
    bathroom: 'Clean the bathroom',
    towels: 'Wash the towels',
    plants: 'Water the plants',
    vacuum: 'Vacuum',
    windows: 'Clean the windows',
    rainJackets: 'Rain jackets',
    walkingShoes: 'Walking shoes',
    jumpers: 'Jumpers',
    swimwear: 'Swimwear',
    underwear: 'Underwear',
    socks: 'Socks',
    pyjamas: 'Pyjamas',
    toothbrushes: 'Toothbrushes',
    toothpaste: 'Toothpaste',
    sunscreen: 'Sunscreen',
    medicines: 'Medicines',
    deodorant: 'Deodorant',
    shampoo: 'Shampoo',
    nappies: 'Nappies',
    cuddlyToy: 'Cuddly toy',
    travelCot: 'Travel cot',
    travelToys: 'Toys for the journey',
    snacks: 'Snacks',
  } satisfies Record<TaskStarterKey, string>,

  /** The sections a template's starter items arrive in (APP-357). */
  starterSections: {
    kitchen: 'Kitchen',
    bathroom: 'Bathroom',
    everywhere: 'Everywhere',
    clothes: 'Clothes',
    toiletries: 'Toiletries',
    kids: 'Kids',
  } satisfies Record<TaskStarterSectionKey, string>,
}
