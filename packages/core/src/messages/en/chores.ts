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
  refusals: {
    'not-chores-list': 'Turns are for chores lists.',
    'turns-need-repeat': 'Make the chore repeat to take turns at it.',
  },
}
