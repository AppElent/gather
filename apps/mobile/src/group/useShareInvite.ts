/**
 * Share the Current Group's invite link through the native share sheet
 * (APP-84): the link opens the join form with the code filled in, and the
 * code is in the text for someone who would rather type it.
 *
 * Used by the invite card on the Groups screen and by Home's setup card
 * (APP-1253). The code is its own query (`useInviteCode`), asked for only
 * where one of them is on screen.
 */
import { inviteUrl } from '@gather/core/groups'
import { fmt, useI18n } from '../i18n'
import { APP_LINK_HOST } from '../lib/app-links'
import { shareSheet } from '../observability/presented'
import { useGroup } from './GroupProvider'
import { useInviteCode } from './useInviteCode'

export function useShareInvite() {
  const { t } = useI18n()
  const { group } = useGroup()
  const invite = useInviteCode(group.slug)
  const code = invite.state === 'ready' ? invite.code : undefined

  function share() {
    if (code === undefined) return
    // The sheet's own Cancel is not a failure, and there is nothing to retry
    // when the sheet cannot open, so neither is reported.
    void shareSheet({
      message: fmt(t.shell.groups.invite.shareMessage, {
        group: group.name,
        link: inviteUrl(`https://${APP_LINK_HOST}`, code),
        code,
      }),
    }).catch((error) => console.warn('[gather] share invite failed', error))
  }

  return { invite, code, share }
}
