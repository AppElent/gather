import {
  type WhatsNewRelease,
  type WhatsNewScreenshot,
  whatsNewDateLabel,
} from '@gather/core/whats-new'
import { fmt, type Locale, useI18n } from '../../lib/i18n'

/** "Version 1.1.0", or "On the web" for a web-only release. */
export function useReleaseName() {
  const words = useI18n().messages.whatsNew
  return (release: WhatsNewRelease) =>
    release.version
      ? fmt(words.version, { version: release.version })
      : words.webRelease
}

/**
 * A release's updates, newest first, each under its date in the app's
 * language. The notes are the feed's own words in that language too.
 */
export function ReleaseUpdates({ release }: { release: WhatsNewRelease }) {
  const { locale, messages } = useI18n()
  return (
    <div className="grid grid-cols-1 divide-y divide-[var(--hair)]">
      {release.updates.map((update, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
          key={i}
          className="grid grid-cols-1 gap-4 py-4 first:pt-0 last:pb-0"
        >
          <h3 className="m-0 text-footnote font-semibold text-[var(--muted)]">
            {whatsNewDateLabel(update.date, locale)}
          </h3>
          {update.new.map((item, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
            <div key={j} className="grid grid-cols-1 gap-1">
              <h4 className="m-0 text-body font-semibold">
                {item.title[locale]}
              </h4>
              <p className="m-0 text-subhead text-[var(--muted)]">
                {item.body[locale]}
              </p>
              {item.screenshots.length > 0 ? (
                <div className="mt-2 flex items-start gap-2">
                  {item.screenshots.map((shot) => (
                    <Screenshot key={shot.url} shot={shot} locale={locale} />
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          {update.fixed.length > 0 ? (
            <div className="grid gap-1">
              <h4 className="m-0 text-body font-semibold">
                {messages.whatsNew.fixed}
              </h4>
              <ul className="m-0 grid list-disc gap-1 pl-5 text-subhead text-[var(--muted)]">
                {update.fixed.map((line, k) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: feed entries are positional and never reorder; text may repeat
                  <li key={k}>{line[locale]}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}

/**
 * The feed's width and height reserve the space before the image loads; the
 * image never grows past its own pixel width.
 */
function Screenshot({
  shot,
  locale,
}: {
  shot: WhatsNewScreenshot
  locale: Locale
}) {
  return (
    <img
      src={shot.url}
      width={shot.width}
      height={shot.height}
      alt={shot.alt[locale]}
      loading="lazy"
      decoding="async"
      className="h-auto min-w-0 flex-1 rounded-[var(--radius-control)] bg-[var(--surface-2)]"
      style={{
        aspectRatio: `${shot.width} / ${shot.height}`,
        maxWidth: shot.width,
      }}
    />
  )
}
