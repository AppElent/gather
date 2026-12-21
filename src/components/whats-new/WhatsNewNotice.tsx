import { useUser } from '@clerk/react'
import { shouldAskForName } from '@gather/core/member-names'
import {
  releaseToAnnounce,
  seenReleaseKey,
  type WhatsNewRelease,
} from '@gather/core/whats-new'
import { Link, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { fmt, useMessages } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { buttonClass } from '../app/buttons'
import { Dialog } from '../app/Dialog'
import { ReleaseUpdates } from './ReleaseUpdates'
import { loadWhatsNew, readSeen, WEB_READER, writeSeen } from './useWhatsNew'

/**
 * The release the web runs, shown once after it changes (APP-1956). Marked
 * seen as it opens, so a reload does not bring it back. Offline, with storage
 * blocked, on What's new itself or while the name prompt asks its question,
 * it shows nothing.
 */
export function WhatsNewNotice() {
  const words = useMessages().whatsNew
  const { isLoaded, user } = useUser()
  const [release, setRelease] = useState<WhatsNewRelease | null>(null)
  const onListPage = useRouterState({
    select: (state) => state.location.pathname.startsWith('/settings/whats-new'),
  })
  // Until Clerk has the account, it cannot say whether the name prompt asks.
  const naming = !isLoaded || shouldAskForName(user)

  useEffect(() => {
    if (onListPage || naming) return
    let live = true
    void loadWhatsNew().then((feed) => {
      if (!live || !feed) return
      const next = releaseToAnnounce(feed, WEB_READER, readSeen())
      // Not shown at all is better than shown on every page load.
      // Never stacked over a dialog someone is working in; the next load asks again.
      if (!next || document.querySelector('[role="dialog"], [role="alertdialog"]'))
        return
      if (writeSeen(seenReleaseKey(next))) setRelease(next)
    })
    return () => {
      live = false
    }
  }, [onListPage, naming])

  if (!release) return null
  const close = () => setRelease(null)
  const title = release.version
    ? fmt(words.noticeTitle, { version: release.version })
    : words.noticeTitleWeb
  return (
    <Dialog
      title={title}
      onClose={close}
      actions={
        <>
          <Link
            {...linkTo('whatsNew')}
            onClick={close}
            className={buttonClass.secondary}
          >
            {words.allReleases}
          </Link>
          <button type="button" onClick={close} className={buttonClass.primary}>
            {words.gotIt}
          </button>
        </>
      }
    >
      {/* The release scrolls on its own, so the title and buttons stay in view. */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region takes focus so the keyboard can scroll it */}
      <section
        aria-label={title}
        tabIndex={0}
        className="-mx-5 max-h-[60svh] overflow-y-auto px-5 outline-offset-[-2px]"
      >
        <ReleaseUpdates release={release} />
      </section>
    </Dialog>
  )
}
