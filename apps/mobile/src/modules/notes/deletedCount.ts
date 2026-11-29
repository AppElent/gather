import { fmt, type Messages, plural } from '../../i18n'

/**
 * The Recently deleted row's count (APP-346): "12 notes · kept 30 days", or
 * "200+ notes · kept 30 days" when `listDeleted` cut the list.
 */
export function deletedCount(
  deleted: { notes: unknown[]; more: boolean },
  t: Messages,
  locale: string,
): string {
  const words = t.notes.deleted
  const count = deleted.notes.length
  return deleted.more
    ? fmt(words.countMore, { count })
    : plural(locale, count, words.count)
}
