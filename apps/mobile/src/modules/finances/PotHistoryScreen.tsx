/**
 * A pot's history: who added, changed or deleted what, newest first
 * (APP-324). Every write to a pot leaves one line, so a balance that moved can
 * always be traced to the change that moved it.
 */

import { dayIn } from '@gather/core/civil-date'
import { Stack } from 'expo-router'
import { View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { fmt } from '../../i18n'
import { Card, Notice, Row, ScreenScroll, useMoneyTokens } from './ui'
import { useFinances } from './useFinances'

export function PotHistoryScreen({ potId }: { potId: Id<'expensePots'> }) {
  const tokens = useMoneyTokens()
  const { groupSlug, format, text } = useFinances()
  const words = text.pots
  const { group } = useGroup()
  const dayOf = dayIn(group.timeZone)
  const lines = useQuery(api.pots.history, { groupSlug, potId })

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: words.history }} />
      {lines === undefined ? (
        <View style={{ flex: 1, backgroundColor: tokens.ground }}>
          <LoadingSkeleton rows={6} label={words.loading} />
        </View>
      ) : (
        <ScreenScroll>
          {lines === null ? (
            <Notice>{words.missing}</Notice>
          ) : lines.length === 0 ? (
            <Notice>{words.historyEmpty}</Notice>
          ) : (
            <Card>
              {lines.map((line, index) => (
                <Row
                  key={line._id}
                  // A kind newer than this build reads as its summary alone.
                  label={fmt(words.lines[line.kind] ?? '{what}', {
                    by: line.by,
                    what: line.summary,
                  })}
                  sub={`${format.date(dayOf(line.at))} · ${format.time(line.at)}`}
                  last={index === lines.length - 1}
                />
              ))}
            </Card>
          )}
          <Notice>{words.historyFoot}</Notice>
        </ScreenScroll>
      )}
    </>
  )
}
