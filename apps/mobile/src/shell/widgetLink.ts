/**
 * A tap on a Home Screen or Lock Screen widget (APP-1256).
 *
 * A widget opens `<scheme>://widget/g/<slug>/…`: the same `/g/<slug>/…`
 * address a push notification carries (`notificationPath` in core), behind a
 * `widget` host so it is never mistaken for an old Group link (APP-81). It
 * takes the notification's road: the link is held in `pendingGroupLink`, and
 * `/open-notification` checks the slug against the person's own Groups,
 * switches to it first and opens the record. Nothing in it is trusted beyond
 * what `notificationLink` accepts; any other widget address opens `/`, and the
 * current Group stays as it was.
 */
import { notificationLink } from '@gather/core/notifications'

import { linkAfterSheets } from './linkAfterSheets'
import { type PendingGroupLink, rememberGroupLink } from './pendingGroupLink'

const WIDGET_HOST = /^(?:[a-z][a-z0-9+.-]*:)?\/*widget(?:[/?#]|$)/i
const WIDGET_LINK = /^(?:[a-z][a-z0-9+.-]*:)?\/*widget(\/g\/[^?#]*)$/i

const HANDOFF = '/open-notification'

/** Whether the system link came from a widget, valid or not. */
export function isWidgetLink(path: string): boolean {
  return WIDGET_HOST.test(path)
}

/** The Group and record a widget link names, or null for any other link. */
export function widgetGroupLink(path: string): PendingGroupLink | null {
  const match = WIDGET_LINK.exec(path)
  return match?.[1] ? notificationLink({ url: match[1] }) : null
}

/**
 * Where the router goes for a widget's link: the handoff, once the sheets in
 * front have closed (APP-747). The link is held only when the handoff opens,
 * so one that a newer arrival replaced is not followed later.
 */
export function openWidgetLink(
  link: PendingGroupLink,
  initial: boolean,
): string | Promise<string | null> {
  if (initial) {
    rememberGroupLink(link)
    return HANDOFF
  }
  const address = linkAfterSheets(HANDOFF)
  if (typeof address === 'string') {
    rememberGroupLink(link)
    return address
  }
  return address.then((go) => {
    if (go) rememberGroupLink(link)
    return go
  })
}
