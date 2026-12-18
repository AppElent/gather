/**
 * The invite code of a `/join?code=…` link, held for this tab until the join
 * form on `/groups` takes it (APP-84).
 *
 * `sessionStorage`, because between the link and the form may lie sign-up: full
 * page loads, and a round trip to Apple or Google. Only a well-formed code is
 * kept, and it only ever fills in that form, so a hand-made link can neither
 * send anybody elsewhere nor join on its own.
 */
import { INVITE_CODE } from '@gather/core/groups'

const KEY = 'gather.invite.code'

/** An invalid or missing code clears the last one: the latest link wins. */
export function holdInvite(code: string | null) {
  try {
    if (code && INVITE_CODE.test(code)) sessionStorage.setItem(KEY, code)
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage is blocked: the form opens empty and the code can be typed.
  }
}

export function heldInvite(): string | null {
  try {
    const code = sessionStorage.getItem(KEY)
    return code && INVITE_CODE.test(code) ? code : null
  } catch {
    return null
  }
}

export function clearInvite() {
  holdInvite(null)
}
