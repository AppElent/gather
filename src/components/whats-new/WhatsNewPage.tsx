import {
  listedReleases,
  runningRelease,
  WHATS_NEW_PAGE,
  type WhatsNewFeed,
} from '@gather/core/whats-new'
import { ExternalLink } from 'lucide-react'
import { useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { SectionLabel } from '../app/InsetList'
import { ReleaseUpdates, useReleaseName } from './ReleaseUpdates'
import { useWhatsNew, WEB_READER } from './useWhatsNew'

/** Gather's releases from appelent.nl's feed, newest first (APP-1956). */
export function WhatsNewPage() {
  const { messages, locale } = useI18n()
  const words = messages.whatsNew
  const state = useWhatsNew()

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <Breadcrumbs
        trail={[
          { label: messages.settings.title, link: linkTo('settings') },
          { label: words.title },
        ]}
      />
      <h1 className="m-0 font-rounded text-large-title font-bold">
        {words.title}
      </h1>
      {state.status === 'loading' ? (
        <p className="m-0 text-subhead text-[var(--muted)]">
          {messages.common.errors.loading}
        </p>
      ) : state.status === 'failed' ? (
        <div className="grid gap-1 rounded-[var(--radius-card)] bg-[var(--surface)] px-4 py-3.5">
          <p className="m-0 text-body font-semibold">{words.unavailableTitle}</p>
          <p className="m-0 text-subhead text-[var(--muted)]">
            {words.unavailable}
          </p>
          <PageLink href={WHATS_NEW_PAGE[locale]} label={words.open} />
        </div>
      ) : (
        <Releases feed={state.feed} />
      )}
    </div>
  )
}

function Releases({ feed }: { feed: WhatsNewFeed }) {
  const { messages, locale } = useI18n()
  const words = messages.whatsNew
  const releaseName = useReleaseName()
  const running = runningRelease(feed, WEB_READER)
  const releases = listedReleases(feed, WEB_READER)
  return (
    <>
      {releases.length === 0 ? (
        <p className="m-0 text-subhead text-[var(--muted)]">{words.empty}</p>
      ) : null}
      {releases.map((release) => (
        <section key={release.id} aria-labelledby={`release-${release.id}`}>
          <SectionLabel id={`release-${release.id}`}>
            {releaseName(release)}
            {release === running ? ` · ${words.current}` : ''}
          </SectionLabel>
          <div className="rounded-[var(--radius-card)] bg-[var(--surface)] p-4">
            <ReleaseUpdates release={release} />
          </div>
        </section>
      ))}
      <PageLink href={feed.page[locale]} label={words.everything} />
    </>
  )
}

function PageLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 text-subhead font-semibold text-[var(--accent-text)]"
    >
      {label}
      <ExternalLink className="size-4" strokeWidth={2.2} aria-hidden="true" />
    </a>
  )
}
