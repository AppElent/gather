/**
 * Who did what (APP-2204): how many occurrences of the list's repeating
 * chores each Member completed in the last four weeks, most first. A
 * completion counts for whoever did it, also when it was someone else's
 * turn; `chores.shares` counts them on the server.
 */
import { localMidnight, todayIn } from '@gather/core/civil-date'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../i18n'
import { SIZE, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { AssigneeCoin, useTaskPeople } from '../tasks/assignee'

export function SharesSheet({
  listId,
  onClose,
}: {
  listId: string
  onClose: () => void
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const words = t.chores.shares
  const { group } = useGroup()
  const { byId } = useTaskPeople()
  const shares = useQuery(api.chores.shares, {
    groupSlug: group.slug,
    listId: listId as Id<'taskLists'>,
    today: todayIn(group.timeZone),
  })
  const day = (iso: string) =>
    localMidnight(iso).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
    })

  return (
    <NativeSheet
      title={words.title}
      subtitle={
        shares
          ? fmt(words.period, { from: day(shares.since), to: day(shares.until) })
          : undefined
      }
      onClose={onClose}
      maxHeight={0.9}
    >
      <ScrollView style={styles.scroll}>
        <Text style={[styles.explain, { color: tokens.muted }]}>
          {words.explain}
        </Text>
        {shares === undefined ? (
          <LoadingSkeleton label={words.title} />
        ) : shares === null || shares.total === 0 ? (
          <Text
            testID="shares-none"
            style={[styles.none, { color: tokens.ink }]}
          >
            {words.none}
          </Text>
        ) : (
          shares.shares.map((share, index) => {
            const name = share.name ?? words.someone
            const count = plural(locale, share.count, words.count)
            return (
              <View
                key={share.userId}
                testID={`shares-${share.userId}`}
                accessible
                accessibilityLabel={`${name}, ${count}`}
                style={[
                  styles.row,
                  index < shares.shares.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: tokens.hair,
                  },
                ]}
              >
                <AssigneeCoin initial={byId.get(share.userId)?.initial ?? '?'} />
                <Text style={[styles.name, { color: tokens.ink }]}>{name}</Text>
                <Text style={[styles.count, { color: tokens.muted }]}>
                  {count}
                </Text>
              </View>
            )
          })
        )}
      </ScrollView>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  explain: {
    ...TYPE.footnote,
    paddingHorizontal: SPACE[4],
    paddingBottom: SPACE[3],
  },
  none: {
    ...TYPE.body,
    paddingHorizontal: SPACE[4],
    paddingVertical: SPACE[3],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: SIZE.rowMin,
    paddingHorizontal: SPACE[4],
  },
  name: { ...TYPE.body, flex: 1 },
  count: { ...TYPE.body, fontVariant: ['tabular-nums'] },
})
