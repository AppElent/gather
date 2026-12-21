/**
 * Settings › What's new: every release the feed lists for this phone, newest
 * first, then a link to the full page on appelent.nl (APP-1956).
 */
import {
  listedReleases,
  runningRelease,
  WHATS_NEW_PAGE,
  type WhatsNewFeed,
} from '@gather/core/whats-new'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { openWebPage } from '../../feedback/openWebPage'
import { useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { SectionLabel } from '../../ui/section-label'
import { ReleaseUpdates, useReleaseName } from './release-updates'
import { phoneReader, useWhatsNew } from './use-whats-new'

export function WhatsNewScreen() {
  const { t, locale } = useI18n()
  const tokens = useTokens()
  const insets = useSafeAreaInsets()
  const state = useWhatsNew()
  const words = t.whatsNew

  return (
    <ScrollView
      testID="whats-new-screen"
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: tokens.ground }}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + SPACE[6] },
      ]}
    >
      {state.status === 'loading' ? (
        <LoadingSkeleton rows={3} label={t.common.errors.loading} />
      ) : state.status === 'failed' ? (
        <View style={[styles.card, { backgroundColor: tokens.surface }]}>
          <Text style={[styles.heading, { color: tokens.ink }]}>
            {words.unavailableTitle}
          </Text>
          <Text style={[styles.note, { color: tokens.muted }]}>
            {words.unavailable}
          </Text>
          <Button
            variant="secondary"
            label={words.open}
            onPress={() =>
              void openWebPage(WHATS_NEW_PAGE[locale], t.errors.openPageFailed)
            }
          />
        </View>
      ) : (
        <Releases feed={state.feed} />
      )}
    </ScrollView>
  )
}

function Releases({ feed }: { feed: WhatsNewFeed }) {
  const { t, locale } = useI18n()
  const tokens = useTokens()
  const releaseName = useReleaseName()
  const reader = phoneReader()
  const running = runningRelease(feed, reader)
  const releases = listedReleases(feed, reader)
  const External = UI_ICONS.ExternalLink

  return (
    <>
      {releases.length === 0 ? (
        <Text style={[styles.note, { color: tokens.muted }]}>
          {t.whatsNew.empty}
        </Text>
      ) : null}
      {releases.map((release) => (
        <View key={release.id} style={styles.group}>
          <SectionLabel>
            {release === running
              ? `${releaseName(release)} · ${t.whatsNew.current}`
              : releaseName(release)}
          </SectionLabel>
          <View style={[styles.card, { backgroundColor: tokens.surface }]}>
            <ReleaseUpdates release={release} />
          </View>
        </View>
      ))}
      <InsetList>
        <InsetRow
          title={t.whatsNew.everything}
          accessibilityRole="link"
          trailing={
            <External
              size={18}
              color={tokens.muted}
              strokeWidth={1.8}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          }
          onPress={() =>
            void openWebPage(feed.page[locale], t.errors.openPageFailed)
          }
        />
      </InsetList>
    </>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], paddingTop: SPACE[2], gap: SPACE[5] },
  group: { gap: SPACE[2] },
  card: { borderRadius: RADIUS.card, padding: SPACE[4], gap: SPACE[2] },
  heading: { ...TYPE.bodyStrong },
  note: { ...TYPE.subhead },
})
