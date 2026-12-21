/**
 * The sheet after an update: the release this phone now runs, once
 * (APP-1956). Mounted on Home, so it never covers a recipe, a list or
 * sign-in; it waits while the name prompt asks its question.
 */
import { useUser } from '@clerk/expo'
import { shouldAskForName } from '@gather/core/member-names'
import { router, useIsFocused } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { fmt, useI18n } from '../../i18n'
import { SPACE } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { ReleaseUpdates } from './release-updates'
import { useReleaseNotice } from './use-release-notice'

export function ReleaseNoticeSheet() {
  const { t } = useI18n()
  const focused = useIsFocused()
  const { isLoaded, user } = useUser()
  const ready = focused && isLoaded && !shouldAskForName(user)
  const { release, dismiss } = useReleaseNotice(ready)
  if (!release) return null
  const words = t.whatsNew

  return (
    <NativeSheet
      title={
        release.version
          ? fmt(words.noticeTitle, { version: release.version })
          : words.noticeTitleWeb
      }
      onClose={dismiss}
      fill
      maxHeight={0.9}
      footer={
        <View style={styles.actions}>
          <Button testID="whats-new-got-it" label={words.gotIt} onPress={dismiss} />
          <Button
            variant="ghost"
            label={words.allReleases}
            onPress={() => {
              dismiss()
              router.push('/settings/whats-new', { withAnchor: true })
            }}
          />
        </View>
      }
    >
      <ScrollView
        testID="whats-new-notice"
        contentContainerStyle={styles.body}
      >
        <ReleaseUpdates release={release} />
      </ScrollView>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: SPACE[4], paddingBottom: SPACE[4] },
  actions: { gap: SPACE[2] },
})
