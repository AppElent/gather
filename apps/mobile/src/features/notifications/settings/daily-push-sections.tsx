/**
 * Avondoverzicht and Eten vanavond in Settings → Notifications (APP-1261,
 * designs/notifications/daily-pushes_final.md, screens 1–4 and 12): one
 * section per Group, two switches, and a Time row under a switch that is on.
 *
 * The time is a wall time in the Group's zone, kept as minutes after
 * midnight. The wheel turns per minute (the installed picker has no minute
 * interval), so each step is snapped to the quarter before it is saved.
 * Turning a switch off keeps its time. A muted Group's rows are dimmed and
 * cannot be changed; its footer says how to get them.
 */
import {
  DAILY_PUSH_FALLBACK_ZONE,
  DAILY_PUSH_KINDS,
  type DailyPushKind,
  type DailyPushSetting,
  dailyPushOrDefault,
  snapToQuarter,
} from '@gather/core/daily-pushes'
import { timeZonePlace } from '@gather/core/time-zones'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Fragment, useState } from 'react'
import { StyleSheet, Switch, Text, View } from 'react-native'
import { DateTimeChip, DateTimeWheel } from '../../../components/DateTimeField'
import { api, type Id } from '../../../convex/api'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, useI18n } from '../../../i18n'
import { TYPE, useTokens } from '../../../theme/tokens'
import { InsetList, InsetRow } from '../../../ui/inset-list'
import { SectionLabel } from '../../../ui/section-label'

type Settings = NonNullable<
  FunctionReturnType<typeof api.notifications.settings>
>

/** A wall time as the picker takes it: today's date, the device's zone. */
function asDate(minutes: number): Date {
  const date = new Date()
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return date
}

export function DailyPushSections({
  settings,
  onFailed,
}: {
  settings: Settings | undefined
  onFailed: () => void
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  const text = t.notifications.dailyPush
  const { groups } = useGroup()
  const [open, setOpen] = useState<{
    groupId: Id<'groups'>
    kind: DailyPushKind
  } | null>(null)

  const setDailyPush = useMutation(
    api.notifications.setDailyPush,
  ).withOptimisticUpdate((store, { groupSlug, kind, enabled, minutes }) => {
    const current = store.getQuery(api.notifications.settings, {})
    const group = groups.find((g) => g.slug === groupSlug)
    if (!current || !group) return
    store.setQuery(
      api.notifications.settings,
      {},
      {
        ...current,
        dailyPushes: current.dailyPushes.map((entry) =>
          entry.groupId === group._id
            ? { ...entry, offered: true, [kind]: { enabled, minutes } }
            : entry,
        ),
      },
    )
  })

  const muted = new Set<Id<'groups'>>(settings?.mutedGroupIds ?? [])

  return groups.map((group) => {
    const stored = settings?.dailyPushes.find((d) => d.groupId === group._id)
    const isMuted = muted.has(group._id)
    const locked = !settings || isMuted
    const setting = (kind: DailyPushKind): DailyPushSetting =>
      dailyPushOrDefault(kind, stored?.[kind])
    const save = (kind: DailyPushKind, next: DailyPushSetting) => {
      setDailyPush({ groupSlug: group.slug, kind, ...next }).catch(onFailed)
    }
    const footer = isMuted
      ? [fmt(text.footer.muted, { group: group.name })]
      : [
          fmt(text.footer.base, { group: group.name }),
          ...DAILY_PUSH_KINDS.filter((kind) => setting(kind).enabled).map(
            (kind) => text.footer[kind],
          ),
        ]
    if (group.timeZone && group.timeZone !== DAILY_PUSH_FALLBACK_ZONE)
      footer.push(
        fmt(text.footer.zone, {
          zone: timeZonePlace(group.timeZone, t.shell.groups.timeZone.places),
        }),
      )
    const picking = open?.groupId === group._id ? open.kind : null

    return (
      <View key={group._id} style={styles.section}>
        <SectionLabel>{group.name}</SectionLabel>
        <View style={isMuted ? styles.dimmed : undefined}>
          <InsetList testID={`daily-push-${group.slug}`}>
            {DAILY_PUSH_KINDS.flatMap((kind) => {
              const { enabled, minutes } = setting(kind)
              const rows = [
                <InsetRow
                  key={kind}
                  title={text[kind]}
                  subtitle={text[`${kind}Hint`]}
                  accessibilityRole="none"
                  trailing={
                    <Switch
                      testID={`daily-push-${group.slug}-${kind}`}
                      value={enabled}
                      disabled={locked}
                      accessibilityLabel={fmt(text.switchLabel, {
                        group: group.name,
                        kind: text[kind],
                      })}
                      onValueChange={(on) => {
                        if (!on && picking === kind) setOpen(null)
                        save(kind, { enabled: on, minutes })
                      }}
                      trackColor={{ false: tokens.surface2 }}
                    />
                  }
                />,
              ]
              if (enabled)
                rows.push(
                  <InsetRow
                    key={`${kind}-time`}
                    title={text.time}
                    accessibilityRole="none"
                    trailing={
                      <DateTimeChip
                        testID={`daily-push-${group.slug}-${kind}-time`}
                        mode="time"
                        value={asDate(minutes)}
                        open={picking === kind}
                        disabled={locked}
                        accessibilityLabel={fmt(text.switchLabel, {
                          group: group.name,
                          kind: text[kind],
                        })}
                        onPress={() =>
                          setOpen(
                            picking === kind
                              ? null
                              : { groupId: group._id, kind },
                          )
                        }
                      />
                    }
                  />,
                )
              return rows
            })}
          </InsetList>
        </View>
        {DAILY_PUSH_KINDS.map((kind) =>
          picking === kind && !locked ? (
            <Fragment key={kind}>
              <DateTimeWheel
                mode="time"
                value={asDate(setting(kind).minutes)}
                onClose={() => setOpen(null)}
                onChange={(next) => {
                  const minutes = snapToQuarter(
                    next.getHours() * 60 + next.getMinutes(),
                  )
                  if (minutes !== setting(kind).minutes)
                    save(kind, { enabled: true, minutes })
                }}
              />
            </Fragment>
          ) : null,
        )}
        <Text style={[styles.footnote, { color: tokens.muted }]}>
          {footer.join(' ')}
        </Text>
      </View>
    )
  })
}

const styles = StyleSheet.create({
  section: { gap: 7 },
  dimmed: { opacity: 0.45 },
  footnote: { ...TYPE.footnote, paddingHorizontal: 4 },
})
