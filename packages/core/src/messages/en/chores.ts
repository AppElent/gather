/**
 * The Chores Module (APP-1089): chores lists, room by room, and the turns
 * Members take at a repeating chore.
 */
export const chores = {
  none: 'No chores list yet. A new one starts with chores room by room.',
  newList: 'New chores list',
  switchLabel: 'List: {list}, switch',
  turns: {
    label: 'Turns',
    off: 'Off',
    /** The row's value: whose turn is next after the current one. */
    next: 'Next: {name}',
    sheetTitle: 'Take turns',
    explain:
      'When a turn is done, the chore goes to the next person. Whoever steps in passes it on.',
    needsRepeat: 'Make the chore repeat to take turns at it.',
    full: 'Up to {count} people take turns. Take someone off to add another.',
    stop: 'Stop taking turns',
    /** Said with a Member's row: where they come in the turn order. */
    position: 'Turn {position} of {count}',
  },
  /**
   * Who did what (APP-2204): the repeating chores of the list on screen each
   * Member completed in the last four weeks.
   */
  shares: {
    /** The pill under the summary that opens it. */
    open: 'Who did what',
    title: 'Who did what',
    /** The sheet's subtitle: the four weeks counted, "Nov 23 – Dec 20". */
    period: '{from} – {to}',
    explain:
      'Repeating chores done on this list, counted for whoever did them, also when they covered for someone.',
    none: 'Nobody has done a repeating chore on this list in these four weeks.',
    count: { one: '{count} time', other: '{count} times' },
    /** A completer whose account is gone. */
    someone: 'Someone',
  },
  refusals: {
    'not-chores-list': 'Turns are for chores lists.',
    'turns-need-repeat': 'Make the chore repeat to take turns at it.',
  },
}
