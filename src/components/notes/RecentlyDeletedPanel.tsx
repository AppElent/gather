import { NOTE_FEW_DAYS_LEFT, noteDaysLeft } from '@gather/core/notes'
import type { ReactNode } from 'react'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, type Messages, plural, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import type { ConfirmRequest } from '../app/ConfirmAction'
import { EmptyState } from '../app/EmptyState'
import { InsetList, InsetRow } from '../app/InsetList'
import { ListLoadingState } from '../app/ListDetailLayout'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { useMediaQuery } from '../app/useMediaQuery'
import type { Notice } from './UndoNotice'
import { type DeletedNoteRow, useDeletedNotes, useNoteActions } from './useNotes'

/**
 * Recently deleted on the web (APP-346, artboard D4): the same list as the
 * phone's, with Restore and Delete for good on each row, and Empty for all of
 * them. It is the Group's: every Member sees it and can restore.
 */
export function RecentlyDeletedPanel({
  confirm,
  say,
  back,
}: {
  confirm: (request: ConfirmRequest) => void
  say: (notice: Notice) => void
  /** Back to the list, below `lg`, where the panel takes the page. */
  back: ReactNode
}) {
  const { locale, messages } = useI18n()
  const words = messages.notes.deleted
  const { name: groupName } = useRequiredCurrentGroup()
  const deleted = useDeletedNotes()
  const actions = useNoteActions()
  const errorText = useErrorMessage()
  const now = Date.now()
  const titleOf = (note: DeletedNoteRow) =>
    note.title.trim() || messages.notes.untitled
  const count = deleted?.notes.length ?? 0
  // Tailwind's `sm`: from here a row fits its title, line and both buttons.
  const roomy = useMediaQuery('(min-width: 640px)')

  const restore = async (note: DeletedNoteRow) => {
    try {
      await actions.restore(note._id)
      say({ message: fmt(words.restored, { title: titleOf(note) }) })
    } catch (caught) {
      say({ message: errorText(caught, words.failed), failed: true })
    }
  }

  return (
    <div className="grid gap-4 p-5 lg:px-8 lg:py-7">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 font-rounded text-title-2 font-bold text-[var(--ink)]">
          {words.title}
        </h2>
        {count > 0 ? (
          <button
            type="button"
            aria-label={words.emptyLabel}
            className={buttonClass.danger}
            onClick={() =>
              confirm({
                title: words.emptyTitle,
                body: deleted?.more
                  ? fmt(words.emptyBodyMore, { count })
                  : plural(locale, count, words.emptyBody),
                confirmLabel: words.emptyLabel,
                run: () => actions.emptyDeleted(),
              })
            }
          >
            {words.empty}
          </button>
        ) : null}
      </div>
      <p className="m-0 text-subhead text-[var(--muted)]">
        {fmt(words.intro, { group: groupName })}
      </p>
      {deleted === undefined ? (
        <ListLoadingState label={messages.common.errors.loading} sections={1} />
      ) : count === 0 ? (
        <EmptyState kind="nothing-yet" title={words.none} />
      ) : (
        <InsetList label={words.title}>
          {deleted.notes.map((note) => {
            const left = noteDaysLeft(note.deletedAt, now)
            const buttons = (
            <span
              className={
                roomy ? 'flex shrink-0 gap-1' : 'mt-2 flex flex-wrap gap-1'
              }
            >
              <button
                type="button"
                aria-label={`${words.restore}: ${titleOf(note)}`}
                className={buttonClass.small}
                onClick={() => void restore(note)}
              >
                {words.restore}
              </button>
              <button
                type="button"
                aria-label={`${words.deleteForGood}: ${titleOf(note)}`}
                // `!`: `small` sets ink, and the stylesheet's order
                // would keep it.
                className={`${buttonClass.small} text-[var(--danger)]!`}
                onClick={() =>
                  confirm({
                    title: fmt(words.deleteForGoodTitle, {
                      title: titleOf(note),
                    }),
                    body: messages.notes.deleted.emptyBody.one,
                    confirmLabel: words.deleteForGood,
                    run: () => actions.deleteForGood(note._id),
                  })
                }
              >
                {words.deleteForGood}
              </button>
            </span>
            )
            // A narrow panel puts the buttons under the line, so the title
            // keeps the row's width.
            return (
              <InsetRow
                key={note._id}
                title={
                  <span className="block truncate font-semibold">
                    {titleOf(note)}
                  </span>
                }
                footnote={deletedLine(note, left, messages, locale)}
                footnoteTone={left < NOTE_FEW_DAYS_LEFT ? 'danger' : 'muted'}
                controls={roomy ? buttons : undefined}
              >
                {roomy ? null : buttons}
              </InsetRow>
            )
          })}
        </InsetList>
      )}
    </div>
  )
}

/** "12 notes · kept 30 days", or "200+ notes …" when the list is cut. */
export function deletedCount(
  deleted: { notes: unknown[]; more: boolean },
  messages: Messages,
  locale: string,
): string {
  const words = messages.notes.deleted
  const count = deleted.notes.length
  return deleted.more
    ? fmt(words.countMore, { count })
    : plural(locale, count, words.count)
}

/** "Deleted by Anne · 12 days left". */
export function deletedLine(
  note: Pick<DeletedNoteRow, 'deletedByMe' | 'deletedByName'>,
  daysLeft: number,
  messages: Messages,
  locale: string,
): string {
  const words = messages.notes.deleted
  const left = plural(locale, daysLeft, words.daysLeft)
  if (note.deletedByMe) return fmt(words.byYou, { left })
  if (note.deletedByName)
    return fmt(words.byName, { name: note.deletedByName, left })
  return fmt(words.bySomeone, { left })
}
