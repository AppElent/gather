/**
 * What the task screen's Turns row says (APP-1089): who comes after whoever
 * has the turn now, or Off.
 */
// The rule and words both apps' Turns row share (APP-2204).
export { turnsValue } from '@gather/core/chores'

/**
 * The turn order the Turns sheet shows and sends: only current Members, so a
 * Member who left neither takes a number nor blocks the next change. Before
 * the Members are known, the order as saved.
 */
export function editableRotation(
  saved: readonly string[],
  people: readonly { id: string }[],
): readonly string[] {
  if (people.length === 0) return saved
  const members = new Set(people.map((person) => person.id))
  return saved.filter((id) => members.has(id))
}
