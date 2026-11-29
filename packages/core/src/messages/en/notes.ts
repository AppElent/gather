import type { NoteRefusalCode } from '../../refusals'

export const notes = {
  title: 'Notes',
  newNote: 'New note',
  search: 'Search notes',
  pinned: 'Pinned',
  recent: 'Recent',
  empty: 'No notes yet.',
  titlePlaceholder: 'Title',
  bodyPlaceholder: 'Start writing',
  pin: 'Pin note',
  unpin: 'Unpin note',
  delete: 'Delete note',
  untitled: 'Untitled note',
  /** A note edited today says so rather than giving the date. */
  today: 'Today',
  showMore: 'Show more notes',
  /** Recently deleted (APP-346): a deleted note is kept 30 days, then purged. */
  deleted: {
    /** The bar after a delete, with its Undo. */
    toast: '“{title}” deleted',
    undo: 'Undo',
    restored: '“{title}” restored',
    title: 'Recently deleted',
    /** The row under the notes list. */
    count: {
      one: '{count} note · kept 30 days',
      other: '{count} notes · kept 30 days',
    },
    /** More are deleted than the list shows. */
    countMore: '{count}+ notes · kept 30 days',
    intro:
      'Notes stay here for 30 days, then they are gone for good. Everyone in {group} sees them.',
    daysLeft: { one: '{count} day left', other: '{count} days left' },
    byYou: 'Deleted by you · {left}',
    byName: 'Deleted by {name} · {left}',
    /** The account that deleted it no longer exists. */
    bySomeone: 'Deleted · {left}',
    /** The row's action sheet: who deleted it, and when. */
    onDayByYou: 'Deleted by you on {date}.',
    onDayByName: 'Deleted by {name} on {date}.',
    onDay: 'Deleted on {date}.',
    restore: 'Restore',
    deleteForGood: 'Delete for good',
    deleteForGoodTitle: 'Delete “{title}” for good?',
    /** Empties the whole list, after a confirmation. */
    empty: 'Empty',
    emptyLabel: 'Empty Recently deleted',
    emptyTitle: 'Empty Recently deleted?',
    emptyBody: {
      one: 'The note is deleted for good. This cannot be undone.',
      other: 'All {count} notes are deleted for good. This cannot be undone.',
    },
    emptyBodyMore:
      'All {count}+ notes are deleted for good. This cannot be undone.',
    none: 'Nothing was deleted in the last 30 days.',
    failed: 'That did not work. Try again.',
  },
  /** The web's list and editor (APP-351). */
  web: {
    /** The large title of one note's own page. */
    note: 'Note',
    summary: { one: '{count} note', other: '{count} notes' },
    /** The summary while older notes are not loaded yet. */
    summaryMore: '{count}+ notes',
    summaryPinned: '{count} pinned',
    editedBy: 'Edited by {name} · {when}',
    editedByYou: 'Edited by you · {when}',
    edited: 'Edited · {when}',
    saved: 'Saved',
    notSaved: 'Not saved',
    notSavedBody: 'Your text is still here. {reason}',
    emptyBody: 'Keep what the household looks up again: the wifi code, what to pack.',
    pickTitle: 'Pick a note',
    pickBody: 'It opens here. Typing saves.',
    notFoundBody: 'This note was deleted, or it belongs to another group.',
    backToNotes: 'Back to Notes',
    unsavedText: 'Your text that was not saved',
    discard: 'Discard text',
    searchHint: 'Type at least two letters.',
    searchNone: 'No notes found',
    clearSearch: 'Clear search',
    loadErrorTitle: 'Notes could not be loaded',
    loadErrorBody: 'Check your connection and try again.',
    createFailed: 'The note could not be created. Try again.',
    /** Another Member saved while this person typed (APP-994), as on the phone. */
    conflict: {
      title: 'This note changed',
      changedBy:
        '{name} changed it while you were writing. Nothing was overwritten.',
      changedBySomeone:
        'Someone else changed it while you were writing. Nothing was overwritten.',
      /** This person's own save from another device or tab (APP-996). */
      changedByYou:
        'You changed it on another device while you were writing here. Nothing was overwritten.',
      theirs: 'Their version',
      mine: 'Your version',
      keepMine: 'Keep mine',
      keepTheirs: 'Keep theirs',
      copyMine: 'Copy mine to a new note',
      copyFailed: 'Your version could not be copied. It is still here. {reason}',
    },
  },
  /** Photos in a note (APP-349, designs/notes I1). */
  photos: {
    /** The format bar's button, and a photo's name when it has no caption. */
    photo: 'Photo',
    take: 'Take photo',
    choose: 'Choose from library',
    uploading: 'Uploading…',
    failed: 'The photo could not be added. Try again.',
    denied: 'Allow Gather to use your camera or photos in Settings to add one.',
    /** A photo line whose photo is gone, or not loaded yet. */
    unavailable: 'Photo not available',
    open: 'Open photo',
    delete: 'Delete photo',
    deleteTitle: 'Delete this photo?',
    deleteBody: 'It is deleted from the note for everyone in the group.',
    close: 'Close',
  },
  /** How much of the room a nearly full note uses: "98,500 of 100,000 characters". */
  length: '{count} of {max} characters',
  /** A refused write, keyed by the kind on the wire; the number is `NOTE_MAX_CHARS`. */
  refusals: {
    'notes:too-long':
      'A note can hold 100,000 characters, title included. Shorten it to save.',
    'notes:too-many-photos':
      'A note can hold 20 photos. Delete one to add another.',
  } satisfies Record<`notes:${NoteRefusalCode}`, string>,
}
