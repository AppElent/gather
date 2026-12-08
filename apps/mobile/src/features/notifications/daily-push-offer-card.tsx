/**
 * Home's one-time offer of Avondoverzicht and Eten vanavond (APP-1261,
 * designs/notifications/daily-pushes_final.md, screens 5–7, 13 and 14).
 *
 * Shown in the Current Group until the Member answers it there or sets
 * either kind in Settings, and never in a muted Group. Both options start
 * ticked. Turn on saves the ticked kinds at their default times, then asks
 * iOS straight away: the card is the explanation. When iOS says no, the card
 * stays to say so, with the way to iOS Settings. No thanks and the close
 * button answer it without turning anything on. A failed save keeps the card
 * and says so under the buttons.
 *
 * Render it with `key={group._id}`: its state is per Group.
 */

import { minutesToClock } from '@gather/core/civil-date'
import {
  DAILY_PUSH_DEFAULT_MINUTES,
  DAILY_PUSH_KINDS,
  type DailyPushKind,
} from '@gather/core/daily-pushes'
import { useMutation } from 'convex/react'
import { useState } from 'react'
import {
  Linking,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native'
import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { HeaderIconButton } from '../../ui/header-icon-button'
import { ModuleTile, moduleTile } from '../../ui/module-tile'
import { isAccessibilityTextSize } from '../../ui/text-scale'
import { usePushPermission } from './use-push-permission'

const MODULE_OF: Record<DailyPushKind, string> = {
  eveningBriefing: 'calendar',
  dinnerNudge: 'meal-planner',
}

type Phase = 'offer' | 'saving' | 'blocked' | 'closed'

export function DailyPushOfferCard({
  style,
}: {
  /** Around the card, only while it shows. */
  style?: StyleProp<ViewStyle>
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  const text = t.notifications.dailyPush
  const card = text.card
  const { group } = useGroup()
  const { ask } = usePushPermission()
  const large = isAccessibilityTextSize(useWindowDimensions().fontScale)
  const settings = useQuery(api.notifications.settings, {})
  const [ticked, setTicked] = useState<Record<DailyPushKind, boolean>>({
    eveningBriefing: true,
    dinnerNudge: true,
  })
  const [phase, setPhase] = useState<Phase>('offer')
  const [failed, setFailed] = useState(false)
  const [blockedKinds, setBlockedKinds] = useState<DailyPushKind[]>([])

  // The card goes at once: the answer is shown as given while it saves.
  const answer = useMutation(
    api.notifications.answerDailyPushOffer,
  ).withOptimisticUpdate((store, { evening, dinner }) => {
    const current = store.getQuery(api.notifications.settings, {})
    if (!current) return
    const on = (yes: boolean, kind: DailyPushKind) =>
      yes ? { enabled: true, minutes: DAILY_PUSH_DEFAULT_MINUTES[kind] } : null
    store.setQuery(
      api.notifications.settings,
      {},
      {
        ...current,
        dailyPushes: current.dailyPushes.map((entry) =>
          entry.groupId === group._id
            ? {
                ...entry,
                offered: true,
                eveningBriefing:
                  on(evening, 'eveningBriefing') ?? entry.eveningBriefing,
                dinnerNudge: on(dinner, 'dinnerNudge') ?? entry.dinnerNudge,
              }
            : entry,
      ),
      },
    )
  })

  if (phase === 'closed' || !settings) return null
  const entry = settings.dailyPushes.find((d) => d.groupId === group._id)
  const muted = settings.mutedGroupIds.includes(group._id)
  const offering = phase === 'offer' && entry && !entry.offered && !muted
  if (!offering && phase !== 'saving' && phase !== 'blocked') return null

  const chosen = DAILY_PUSH_KINDS.filter((kind) => ticked[kind])

  const decline = () => {
    setFailed(false)
    setPhase('closed')
    answer({ groupSlug: group.slug, evening: false, dinner: false }).catch(
      () => {
        setPhase('offer')
        setFailed(true)
      },
    )
  }

  const turnOn = async () => {
    if (chosen.length === 0) return decline()
    setFailed(false)
    setPhase('saving')
    try {
      await answer({
        groupSlug: group.slug,
        evening: ticked.eveningBriefing,
        dinner: ticked.dinnerNudge,
      })
    } catch {
      setPhase('offer')
      setFailed(true)
      return
    }
    const allowed = await ask('settings')
    if (allowed) setPhase('closed')
    else {
      setBlockedKinds(chosen)
      setPhase('blocked')
    }
  }

  const close = (
    <HeaderIconButton
      testID="daily-push-offer-close"
      label={card.close}
      disabled={phase === 'saving'}
      onPress={phase === 'blocked' ? () => setPhase('closed') : decline}
    >
      <UI_ICONS.X size={18} color={tokens.muted} strokeWidth={2} />
    </HeaderIconButton>
  )

  if (phase === 'blocked') {
    const kinds =
      blockedKinds.length === 2
        ? card.blocked.both
        : card.blocked[blockedKinds[0] ?? 'eveningBriefing']
    return (
      <View style={style}>
      <Card style={styles.card}>
        <View testID="daily-push-offer-blocked" style={styles.head}>
          <View style={styles.headText}>
            <Text style={[styles.title, { color: tokens.ink }]}>
              {card.blocked.title}
            </Text>
            <Text style={[styles.body, { color: tokens.muted }]}>
              {fmt(card.blocked.body, { kinds })}
            </Text>
          </View>
          {close}
        </View>
        <Button
          variant="secondary"
          label={card.blocked.openSettings}
          onPress={() => void Linking.openSettings()}
        />
      </Card>
      </View>
    )
  }

  return (
    <View style={style}>
    <Card style={styles.card}>
      <View testID="daily-push-offer" style={styles.head}>
        <View style={styles.headText}>
          <Text style={[styles.title, { color: tokens.ink }]}>
            {card.title}
          </Text>
          <Text style={[styles.body, { color: tokens.muted }]}>
            {fmt(card.body, { group: group.name })}
          </Text>
        </View>
        {close}
      </View>
      {DAILY_PUSH_KINDS.map((kind) => {
        const tile = moduleTile(MODULE_OF[kind])
        const time = minutesToClock(DAILY_PUSH_DEFAULT_MINUTES[kind])
        const on = ticked[kind]
        return (
          <Pressable
            key={kind}
            testID={`daily-push-offer-${kind}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: phase === 'saving' }}
            accessibilityLabel={fmt(on ? card.selected : card.notSelected, {
              kind: text[kind],
              time,
            })}
            disabled={phase === 'saving'}
            onPress={() => setTicked((now) => ({ ...now, [kind]: !now[kind] }))}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          >
            <View
              style={[
                styles.disc,
                on
                  ? { backgroundColor: tokens.ink, borderColor: tokens.ink }
                  : { borderColor: tokens.hair },
              ]}
            >
              {on ? (
                <UI_ICONS.Check size={14} color={tokens.onInk} strokeWidth={3} />
              ) : null}
            </View>
            {tile && !large ? (
              <ModuleTile group={tile.group} glyph={tile.glyph} size="s" />
            ) : null}
            <View style={styles.optionText}>
              <Text style={[styles.optionName, { color: tokens.ink }]}>
                {text[kind]}
              </Text>
              <Text style={[styles.optionLine, { color: tokens.muted }]}>
                {fmt(card[kind], { time })}
              </Text>
            </View>
          </Pressable>
        )
      })}
      <View style={[styles.buttons, large && styles.stacked]}>
        <Button
          testID="daily-push-offer-turn-on"
          label={card.turnOn}
          busy={phase === 'saving'}
          onPress={() => void turnOn()}
          style={large ? undefined : styles.button}
        />
        <Button
          testID="daily-push-offer-no-thanks"
          variant="ghost"
          label={card.noThanks}
          disabled={phase === 'saving'}
          onPress={decline}
          style={large ? undefined : styles.button}
        />
      </View>
      {failed ? (
        <Text style={[styles.footnote, { color: tokens.danger }]}>
          {card.failed}
        </Text>
      ) : null}
      <Text style={[styles.footnote, { color: tokens.muted }]}>
        {card.footnote}
      </Text>
    </Card>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { paddingVertical: 14, gap: SPACE[3] },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE[2] },
  headText: { flex: 1, gap: 4 },
  title: { ...TYPE.bodyStrong },
  body: { ...TYPE.subhead },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 44,
  },
  pressed: { opacity: 0.6 },
  disc: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: { flex: 1, gap: 2 },
  optionName: { ...TYPE.body },
  optionLine: { ...TYPE.footnote },
  buttons: { flexDirection: 'row', gap: SPACE[2] },
  stacked: { flexDirection: 'column' },
  button: { flex: 1 },
  footnote: { ...TYPE.footnote },
})
