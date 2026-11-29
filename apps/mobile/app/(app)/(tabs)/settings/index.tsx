/**
 * The Settings tab: a grouped list, with a field above it.
 *
 * The list is the platform's own shape, and it is the one that survives being
 * added to — a new setting is a new row, and the person reading it already
 * knows how the screen works. What a growing list loses is the person who knows
 * the word and not the group, which is what the field is for. It is the escape
 * hatch rather than the front door: a query replaces the whole list, identity
 * card included, with flat results that each name the group they came from.
 *
 * The profile is the card at the top, and it goes to Account like every other
 * row goes somewhere.
 *
 * The rows are drawn from `settings/sections.ts` rather than written here, so
 * the field searches exactly what the screen shows.
 */
import { useUser } from '@clerk/expo'
import Constants from 'expo-constants'
import { router, Stack } from 'expo-router'
import * as Updates from 'expo-updates'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { getWatchState } from '../../../../modules/watch-connectivity'
import { SearchField } from '../../../../src/components/SearchField'
import { openWebPage } from '../../../../src/feedback/openWebPage'
import { useGroup } from '../../../../src/group/GroupProvider'
import { fmt, useI18n } from '../../../../src/i18n'
import { moduleShown } from '../../../../src/modules/buildModules'
import { openProblemReport } from '../../../../src/observability/init'
import { showAlert } from '../../../../src/observability/native-presentation'
import { environmentFromChannel } from '../../../../src/observability/options'
import { openAccountPortal } from '../../../../src/settings/account-portal'
import { buildInfoLine } from '../../../../src/settings/build-info'
import { identityInitial } from '../../../../src/settings/identity'
import {
  type SettingsEntry,
  type SettingsSectionId,
  searchSettings,
  settingsSections,
} from '../../../../src/settings/sections'
import { useAppearance } from '../../../../src/theme/appearance'
import type { Glyph } from '../../../../src/theme/glyph'
import { UI_ICONS } from '../../../../src/theme/icons'
import { RADIUS, TYPE, useTokens } from '../../../../src/theme/tokens'
import { washScreenOptions } from '../../../../src/ui/screen-header'

/** Decorative, and only ever next to the group's own title. */
const SECTION_ICONS = {
  account: UI_ICONS.User,
  phone: UI_ICONS.Smartphone,
  modules: UI_ICONS.Grid,
  about: UI_ICONS.Info,
  labs: UI_ICONS.FlaskConical,
} satisfies Record<SettingsSectionId, Glyph>

export default function Settings() {
  const tokens = useTokens()
  const insets = useSafeAreaInsets()
  const { t, locale } = useI18n()
  const { preference } = useAppearance()
  const [query, setQuery] = useState('')

  const { group } = useGroup()
  const { user } = useUser()
  const email = user?.primaryEmailAddress?.emailAddress ?? ''
  const sections = settingsSections(
    t,
    {
      appearance: preference,
      locale,
      groupName: group.name,
      accountName: user?.fullName?.trim() ?? '',
      accountEmail: email,
    },
    // The one place that decides a production build has no prototypes to link
    // to. `settingsSections` takes it as a parameter so the list stays testable
    // both ways from a plain Node runtime.
    __DEV__,
    moduleShown,
    getWatchState().supported,
  )
  const searching = query.trim().length > 0
  const hits = searchSettings(sections, query)

  return (
    <ScrollView
      // The native large title, as on Home: the system draws it and collapses
      // it inline on scroll, so the screen never paints its own (APP-610).
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: tokens.ground }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + 24 },
      ]}
    >
      <Stack.Screen options={washScreenOptions(t.settings.title)} />

      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder={t.settings.search.placeholder}
        clearAccessibilityLabel={t.search.clear}
        style={styles.search}
      />

      {searching ? (
        hits.length === 0 ? (
          <Text style={[styles.empty, { color: tokens.muted }]}>
            {fmt(t.settings.search.empty, { query: query.trim() })}
          </Text>
        ) : (
          <View
            style={[
              styles.card,
              { backgroundColor: tokens.surface, borderColor: tokens.hair },
            ]}
          >
            {hits.map(({ section, entry }, index) => (
              <Row
                key={entry.id}
                entry={entry}
                first={index === 0}
                within={section.title}
              />
            ))}
          </View>
        )
      ) : (
        <>
          <Identity />
          {sections.map((section) => {
            const Glyph = SECTION_ICONS[section.id]
            return (
              <View key={section.id} style={styles.group}>
                <View style={styles.groupHeader}>
                  <Glyph
                    size={15}
                    color={tokens.muted}
                    strokeWidth={2}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                  />
                  <Text style={[styles.groupTitle, { color: tokens.muted }]}>
                    {section.title.toUpperCase()}
                  </Text>
                </View>
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: tokens.surface,
                      borderColor: tokens.hair,
                    },
                  ]}
                >
                  {section.entries.map((entry, index) => (
                    <Row key={entry.id} entry={entry} first={index === 0} />
                  ))}
                </View>
                {section.footer ? (
                  <Text style={[styles.groupFooter, { color: tokens.muted }]}>
                    {section.footer}
                  </Text>
                ) : null}
              </View>
            )
          })}
          <BuildInfoLine />
        </>
      )}
    </ScrollView>
  )
}

/**
 * Which version, build and over-the-air update this phone runs. It is a
 * caption rather than a row: nothing here can be changed, and it is what you
 * read out when something looks wrong.
 *
 * `EXPO_PUBLIC_GIT_SHA` is read by static dot access because Metro substitutes
 * it textually at publish time (see `observability/init.ts`).
 */
function BuildInfoLine() {
  const tokens = useTokens()
  const { t } = useI18n()
  const line = buildInfoLine(t.settings.buildInfo, {
    version: Constants.expoConfig?.version ?? '?',
    // The native build number: the manifest's copy can be updated, this cannot.
    build:
      Constants.platform?.ios?.buildNumber ??
      String(Constants.platform?.android?.versionCode ?? '?'),
    updateId: Updates.updateId,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    createdAt: Updates.createdAt,
    sha: process.env.EXPO_PUBLIC_GIT_SHA,
    // A development build reports an empty channel, not null.
    channel: Updates.channel || environmentFromChannel(null, __DEV__),
  })
  return (
    <Text selectable style={[styles.buildInfo, { color: tokens.muted }]}>
      {line}
    </Text>
  )
}

/**
 * Who you are, at the top of the list rather than behind a tab of its own.
 *
 * It names the person and not the Group: Home names the current Group and is
 * the way out of it, in one control, and a second Group line here would be a
 * second place to look for a switch that is not here (ADR-0015).
 */
function Identity() {
  const tokens = useTokens()
  const { isLoaded, user } = useUser()
  const { t } = useI18n()
  const email = user?.primaryEmailAddress?.emailAddress ?? ''
  const name = user?.fullName?.trim() ?? email
  const initial = identityInitial(isLoaded, name, email)
  const ChevronRight = UI_ICONS.ChevronRight
  const User = UI_ICONS.User

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={fmt(t.settings.identity, { name })}
      onPress={() => router.push('/settings/account')}
      style={({ pressed }) => [
        styles.identity,
        { backgroundColor: tokens.surface, borderColor: tokens.hair },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.avatar, { backgroundColor: tokens.surface2 }]}>
        {initial ? (
          <Text style={[styles.initials, { color: tokens.ink }]}>{initial}</Text>
        ) : (
          <User
            size={20}
            color={tokens.muted}
            strokeWidth={1.8}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        )}
      </View>
      <View style={styles.identityText}>
        <Text
          numberOfLines={1}
          selectable
          style={[styles.name, { color: tokens.ink }]}
        >
          {name}
        </Text>
        <Text
          numberOfLines={1}
          selectable
          style={[styles.email, { color: tokens.muted }]}
        >
          {email}
        </Text>
      </View>
      <ChevronRight
        size={20}
        color={tokens.muted}
        strokeWidth={1.8}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  )
}

/**
 * Label, current value, chevron — and no second line, because the grouped list
 * trusts the label and a hint under every row is what turns a list into a
 * document. `within` is the one exception: in a result the group is the only
 * thing that says which setting this is.
 */
function Row({
  entry,
  first,
  within,
}: {
  entry: SettingsEntry
  first: boolean
  within?: string
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  // A row that leaves for a web page says so instead of promising a screen;
  // an action row (Report a problem) promises neither.
  const Trailing = entry.url
    ? UI_ICONS.ExternalLink
    : entry.href
      ? UI_ICONS.ChevronRight
      : null

  return (
    <Pressable
      accessibilityRole={entry.url ? 'link' : 'button'}
      accessibilityLabel={[entry.label, within, entry.value]
        .filter(Boolean)
        .join(', ')}
      onPress={() => {
        if (entry.href) router.push(entry.href)
        else if (entry.id === 'account-portal') void openAccountPortal(t)
        else if (entry.url) void openWebPage(entry.url, t.errors.openPageFailed)
        // Report a problem (APP-439): Sentry's form, or a word on why not.
        else if (!openProblemReport())
          showAlert(t.feedback.report, t.feedback.unavailable)
      }}
      style={({ pressed }) => [
        styles.row,
        !first && {
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tokens.hair,
        },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowLabel, { color: tokens.ink }]}>
          {entry.label}
        </Text>
        {within ? (
          <Text
            numberOfLines={1}
            style={[styles.rowWithin, { color: tokens.muted }]}
          >
            {within}
          </Text>
        ) : null}
      </View>
      {entry.value ? (
        <Text
          numberOfLines={1}
          style={[styles.rowValue, { color: tokens.muted }]}
        >
          {entry.value}
        </Text>
      ) : null}
      {Trailing ? (
        <Trailing
          size={18}
          color={tokens.muted}
          strokeWidth={1.8}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  search: { marginTop: 8, marginBottom: 16 },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    padding: 12,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { ...TYPE.title2 },
  identityText: { flex: 1, gap: 2 },
  name: { ...TYPE.bodyStrong, letterSpacing: -0.3 },
  email: { ...TYPE.footnote },
  group: { marginTop: 22 },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    marginBottom: 7,
  },
  groupTitle: { ...TYPE.footnoteStrong, letterSpacing: 0.8 },
  groupFooter: { ...TYPE.footnote, paddingHorizontal: 4 },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingVertical: 4,
  },
  rowText: { flex: 1, gap: 1 },
  rowLabel: { ...TYPE.body },
  rowWithin: { ...TYPE.footnote },
  rowValue: { ...TYPE.subhead, maxWidth: 150 },
  buildInfo: { ...TYPE.footnote, marginTop: 22, textAlign: 'center' },
  empty: { ...TYPE.subhead, paddingVertical: 24, textAlign: 'center' },
  pressed: { opacity: 0.6 },
})
