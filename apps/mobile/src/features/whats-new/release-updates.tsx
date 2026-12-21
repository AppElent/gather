import {
  type WhatsNewItem,
  type WhatsNewRelease,
  type WhatsNewScreenshot,
  whatsNewDateLabel,
} from '@gather/core/whats-new'
import { Image } from 'expo-image'
import { StyleSheet, Text, View } from 'react-native'

import { fmt, type Locale, useI18n } from '../../i18n'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'

/** "Version 1.1.0", or "On the web" for a web-only release. */
export function useReleaseName() {
  const { t } = useI18n()
  return (release: WhatsNewRelease) =>
    release.version
      ? fmt(t.whatsNew.version, { version: release.version })
      : t.whatsNew.webRelease
}

/**
 * A release's updates, newest first, each under its date in the app's
 * language, as are the notes and the screenshots' descriptions.
 */
export function ReleaseUpdates({ release }: { release: WhatsNewRelease }) {
  const { t, locale } = useI18n()
  const tokens = useTokens()
  return (
    <View style={styles.updates}>
      {release.updates.map((update, i) => (
        <View
          key={i}
          style={[
            styles.update,
            i > 0 && {
              paddingTop: SPACE[4],
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: tokens.hair,
            },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={[styles.date, { color: tokens.muted }]}
          >
            {whatsNewDateLabel(update.date, locale)}
          </Text>
          {update.new.map((item, j) => (
            <NewItem key={j} item={item} locale={locale} />
          ))}
          {update.fixed.length > 0 ? (
            <View style={styles.item}>
              <Text style={[styles.title, { color: tokens.ink }]}>
                {t.whatsNew.fixed}
              </Text>
              {update.fixed.map((line, k) => (
                <View key={k} style={styles.bullet}>
                  <Text
                    importantForAccessibility="no"
                    accessibilityElementsHidden
                    style={[styles.body, { color: tokens.muted }]}
                  >
                    •
                  </Text>
                  <Text style={[styles.body, styles.bulletText, { color: tokens.muted }]}>
                    {line[locale]}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ))}
    </View>
  )
}

function NewItem({ item, locale }: { item: WhatsNewItem; locale: Locale }) {
  const tokens = useTokens()
  return (
    <View style={styles.item}>
      <Text style={[styles.title, { color: tokens.ink }]}>
        {item.title[locale]}
      </Text>
      <Text style={[styles.body, { color: tokens.muted }]}>
        {item.body[locale]}
      </Text>
      {item.screenshots.length > 0 ? (
        <View style={styles.shots}>
          {item.screenshots.map((shot) => (
            <Screenshot key={shot.url} shot={shot} locale={locale} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

/** Laid out at the feed's aspect ratio before it loads, never past its width. */
function Screenshot({
  shot,
  locale,
}: {
  shot: WhatsNewScreenshot
  locale: Locale
}) {
  const tokens = useTokens()
  return (
    <Image
      source={{ uri: shot.url }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={shot.alt[locale]}
      contentFit="contain"
      style={[
        styles.shot,
        {
          aspectRatio: shot.width / shot.height,
          maxWidth: shot.width,
          backgroundColor: tokens.surface2,
        },
      ]}
    />
  )
}

const styles = StyleSheet.create({
  updates: { gap: SPACE[4] },
  update: { gap: SPACE[4] },
  date: { ...TYPE.footnoteStrong },
  item: { gap: SPACE[1] },
  title: { ...TYPE.bodyStrong },
  body: { ...TYPE.subhead },
  shots: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE[2],
    marginTop: SPACE[2],
  },
  shot: { flex: 1, borderRadius: RADIUS.thumb },
  bullet: { flexDirection: 'row', gap: SPACE[2] },
  bulletText: { flex: 1 },
})
