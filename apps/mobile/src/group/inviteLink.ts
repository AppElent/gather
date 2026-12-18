/**
 * The invite code a `/join` link brought, on its way to the join form
 * (APP-84).
 *
 * Held here rather than passed as a route param, because the form has two
 * homes: the Groups screen, and the no-Group state that `GroupProvider` draws
 * instead of every route. Whichever is on screen takes it, once, so the form
 * is not filled in again on the next visit. Taking it only fills the field in:
 * joining is always the person's own tap.
 */
type Listener = () => void

let held: string | null = null
let shownWithoutGroup = false
const listeners = new Set<Listener>()

/** An empty code still opens the form: the link carried no valid one. */
export function holdInviteCode(code: string) {
  held = code
  for (const listener of listeners) listener()
}

/** The code held since the last take, or null; clears it. */
export function takeInviteCode(): string | null {
  const code = held
  held = null
  return code
}

/** The no-Group state filled its form in from the link. */
export function markInviteWithoutGroup() {
  shownWithoutGroup = true
}

/** Whether the link's invite was already shown without a Group; clears it. */
export function takeInviteWithoutGroup(): boolean {
  const shown = shownWithoutGroup
  shownWithoutGroup = false
  return shown
}

/** On sign-out: an invite is for the account that opened it. */
export function forgetInvite() {
  held = null
  shownWithoutGroup = false
}

export function onInviteCode(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
