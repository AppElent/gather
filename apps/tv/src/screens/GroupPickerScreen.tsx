/**
 * "Which household?" (APP-647, `designs/tv/tv_final.md`): one card per Group
 * the person is in. Shown after sign-in when there is more than one, and from
 * the dashboard's switcher. The person's name and Sign out sit underneath.
 */
import { fmt } from '@gather/core/i18n'
import { Text, TVFocusGuideView, useWindowDimensions, View } from 'react-native'
import { Focusable } from '../components/Focusable'
import { TvButton } from '../components/TvButton'
import { useMessages } from '../i18n'
import { useColors, useTints } from '../theme'

export interface PickerGroup {
  _id: string
  slug: string
  name: string
}

export function GroupPickerScreen({
  groups,
  current,
  me,
  onChoose,
  onSignOut,
}: {
  groups: readonly PickerGroup[]
  current: string | null
  me: string | null
  onChoose: (slug: string) => void
  onSignOut: () => void
}) {
  const colors = useColors()
  const home = useTints().home
  const messages = useMessages()
  const words = messages.tv.picker
  const width = useWindowDimensions().width
  const u = width / 1920
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.ground,
        paddingHorizontal: 80 * u,
        paddingVertical: 60 * u,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 56 * u,
      }}
    >
      <View style={{ alignItems: 'center', gap: 16 * u }}>
        <Text style={{ fontSize: 76 * u, fontWeight: '700', color: colors.ink }}>
          {words.title}
        </Text>
        <Text style={{ fontSize: 32 * u, color: colors.muted }}>
          {groups.length === 0 ? words.noGroups : words.lede}
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: 48 * u,
          width: 1400 * u,
        }}
      >
        {groups.map((group) => {
          const isCurrent = group.slug === current
          return (
            <Focusable
              key={group._id}
              unit={u}
              restBackground={colors.surface}
              label={isCurrent ? `${group.name}, ${words.current}` : group.name}
              onPress={() => onChoose(group.slug)}
              style={{
                width: (1400 - 2 * 48) / 3 * u,
                height: 300 * u,
                borderRadius: 32 * u,
                padding: 40 * u,
                justifyContent: 'space-between',
              }}
            >
              {(focused) => (
                <>
                  <View
                    style={{
                      width: 88 * u,
                      height: 88 * u,
                      borderRadius: 24 * u,
                      backgroundColor: isCurrent ? home.fill : colors.surface2,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 40 * u,
                        fontWeight: '700',
                        color: isCurrent ? home.on : colors.ink,
                      }}
                    >
                      {group.name.trim().charAt(0).toLocaleUpperCase()}
                    </Text>
                  </View>
                  <View style={{ gap: 6 * u }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 38 * u,
                        fontWeight: '700',
                        color: focused ? colors.onInk : colors.ink,
                      }}
                    >
                      {group.name}
                    </Text>
                    {isCurrent ? (
                      <Text
                        style={{ fontSize: 26 * u, color: focused ? colors.onInk : colors.muted }}
                      >
                        {words.current}
                      </Text>
                    ) : null}
                  </View>
                </>
              )}
            </Focusable>
          )
        })}
      </View>
      <View style={{ alignItems: 'center', gap: 24 * u }}>
        <Text style={{ fontSize: 26 * u, color: colors.muted }}>
          {me ? `${words.foot} ${fmt(messages.tv.home.signedInAs, { name: me })}.` : words.foot}
        </Text>
        <TVFocusGuideView autoFocus style={{ width: 1400 * u, alignItems: 'center' }}>
          <View>
            <TvButton label={messages.tv.home.signOut} onPress={onSignOut} scale={width / 100} />
          </View>
        </TVFocusGuideView>
      </View>
    </View>
  )
}
