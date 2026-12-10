/**
 * The front door: words plus a tinted strip.
 *
 * The pitch leads, in the same two sentences the web's About page uses, and the
 * catalogue confirms it underneath as a band of tinted chips. The claim is
 * "every Module, one Group"; every Module's name in its group's tint is that
 * claim rather than an illustration of it.
 *
 * The chips are not tappable and are not meant to look it. There is nothing
 * behind them until you are signed in, and a tile that invites a tap it cannot
 * honour is a worse first impression than a tile that plainly does not.
 *
 * The accent here is ink, not a tint (ADR-0017): the front door belongs to no
 * Module, and a teal Sign in would be claiming you had already arrived
 * somewhere.
 *
 * The buttons stay at the bottom while the words scroll behind them. At the
 * accessibility text sizes they would fill the screen and leave no room for the
 * words, so there they scroll along, after the catalogue (APP-1466).
 */
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { CatalogueStrip } from '../../src/components/Catalogue'
import { WelcomeActions } from '../../src/components/WelcomeActions'
import { useI18n } from '../../src/i18n'
import { TYPE, useTokens } from '../../src/theme/tokens'
import { isAccessibilityTextSize } from '../../src/ui/text-scale'
import { useHideSplash } from '../../src/useHideSplash'

export default function Welcome() {
  const tokens = useTokens()
  const { t } = useI18n()
  const onLayout = useHideSplash()
  const actionsScroll = isAccessibilityTextSize(
    useWindowDimensions().fontScale,
  )

  return (
    <SafeAreaView
      onLayout={onLayout}
      style={[styles.flex, { backgroundColor: tokens.ground }]}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.pitch}>
          <Text style={[styles.brand, { color: tokens.ink }]}>{t.brand}</Text>
          <Text style={[styles.tagline, { color: tokens.muted }]}>
            {t.welcome.tagline}
          </Text>

          <Text
            accessibilityRole="header"
            style={[styles.title, { color: tokens.ink }]}
          >
            {t.welcome.title}
          </Text>
          <Text style={[styles.subtitle, { color: tokens.muted }]}>
            {t.welcome.subtitle}
          </Text>
        </View>

        <View style={styles.catalogue}>
          <Text style={[styles.eyebrow, { color: tokens.muted }]}>
            {t.welcome.catalogueHeading}
          </Text>
          <CatalogueStrip />
        </View>

        {actionsScroll ? <WelcomeActions /> : null}
      </ScrollView>

      {actionsScroll ? null : (
        <View style={styles.actions}>
          <WelcomeActions />
        </View>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    // Slack collects above the pitch, not between the pitch and the actions:
    // the words and the catalogue are one block, and the buttons answer them.
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 28,
    gap: 30,
  },
  pitch: { gap: 6 },
  brand: { ...TYPE.title2, letterSpacing: -0.8 },
  tagline: { ...TYPE.subhead, marginBottom: 18 },
  title: {
    ...TYPE.title2,
    letterSpacing: -0.5,
  },
  subtitle: { ...TYPE.subhead, marginTop: 6 },
  catalogue: { gap: 12 },
  // Sentence case, as written: section labels are never uppercased.
  eyebrow: { ...TYPE.footnoteStrong },
  actions: { paddingHorizontal: 24, paddingBottom: 12 },
})
