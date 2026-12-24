/**
 * Who is in the Current Group, on the Groups screen (APP-1262): each Member's
 * photo or initials, their name, "You" beside your own, and "Admin" for an
 * admin. Read-only: roles change on the web, so the last row opens the web's
 * group settings.
 *
 * `groups.members` is the subscription Home, Tasks and Calendar already read,
 * so somebody joining or leaving shows here as it happens.
 */
import { initialsForPeople } from '@gather/core/calendar'
import { Image } from 'expo-image'
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { useViewer } from '../auth/useViewer'
import { api } from '../convex/api'
import { useQuery } from '../convex/queries'
import { openWebPage } from '../feedback/openWebPage'
import { useI18n } from '../i18n'
import { APP_LINK_HOST } from '../lib/app-links'
import { UI_ICONS } from '../theme/icons'
import { SIZE, TYPE, useTokens } from '../theme/tokens'
import { InsetList, InsetRow } from '../ui/inset-list'
import { useGroup } from './GroupProvider'

/**
 * The web page where an admin changes roles, for this Group: the web makes it
 * its Current Group on arrival, whichever Group it last had (APP-2119).
 */
export function manageMembersUrl(groupId: string): string {
  return `https://${APP_LINK_HOST}/group-settings?group=${encodeURIComponent(groupId)}`
}

export function MembersCard() {
  const tokens = useTokens()
  const { t } = useI18n()
  const text = t.shell.groups.members
  const { group } = useGroup()
  const members = useQuery(api.groups.members, { slug: group.slug })
  const me = useViewer(true)

  const initials = useMemo(
    () =>
      initialsForPeople(
        (members ?? []).map((m) => ({ id: m.userId, name: m.name })),
      ),
    [members],
  )

  return (
    <View style={styles.wrap} testID="members-card">
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: tokens.ink }]}
      >
        {text.title}
      </Text>
      <InsetList>
        {(members ?? []).map((member) => {
          const isMe = me?._id === member.userId
          const badges = [
            isMe ? text.you : null,
            member.role === 'admin' ? text.admin : null,
          ].filter((b): b is string => b !== null)
          return (
            <InsetRow
              key={member.userId}
              testID={`member-${member.userId}`}
              title={member.name}
              subtitle={badges.join(' · ') || undefined}
              accessibilityLabel={[member.name, ...badges].join(', ')}
              leading={
                <Face
                  imageUrl={member.imageUrl}
                  initial={initials.get(member.userId) ?? '?'}
                />
              }
            />
          )
        })}
        <InsetRow
          key="manage"
          testID="manage-members-on-web"
          title={text.manageOnWeb}
          accessibilityRole="link"
          onPress={() =>
            void openWebPage(manageMembersUrl(group._id), t.errors.openPageFailed)
          }
          trailing={
            <UI_ICONS.ExternalLink
              size={17}
              color={tokens.muted}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          }
        />
      </InsetList>
    </View>
  )
}

/** A photo where the Member has one, else their initials. Decorative. */
function Face({
  imageUrl,
  initial,
}: {
  imageUrl: string | undefined
  initial: string
}) {
  const tokens = useTokens()
  if (imageUrl) {
    return (
      <Image
        testID="member-photo"
        source={{ uri: imageUrl }}
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.face, { backgroundColor: tokens.surface2 }]}
      />
    )
  }
  return (
    <View
      testID="member-initials"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.face, { backgroundColor: tokens.surface2 }]}
    >
      <Text
        maxFontSizeMultiplier={1.2}
        numberOfLines={1}
        style={[styles.initial, { color: tokens.ink }]}
      >
        {initial}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  title: { ...TYPE.bodyStrong },
  face: {
    width: SIZE.tileM,
    height: SIZE.tileM,
    borderRadius: SIZE.tileM / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initial: { ...TYPE.footnote, fontWeight: '600' },
})
