/**
 * Signed in: who the TV reads for, and Sign out. The dashboard follows
 * (APP-641).
 */
import { fmt } from '@gather/core/i18n'
import { useQuery } from 'convex/react'
import { useEffect } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { useTvAuth } from '../auth/TvAuthProvider'
import { TvButton } from '../components/TvButton'
import { api } from '../convex/api'
import { useMessages } from '../i18n'
import { useColors } from '../theme'

export function HomeScreen() {
  const { session } = useTvAuth()
  const messages = useMessages()
  const words = messages.tv.home
  const colors = useColors()
  const scale = useWindowDimensions().width / 100
  const me = useQuery(api.users.me)
  // Null while signed in: the TV was signed out on the phone or the web
  // (APP-1006), or the account is going. Swapping again signs it out.
  useEffect(() => {
    if (me === null) void session.recheck()
  }, [me, session])
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.ground,
        justifyContent: 'center',
        paddingHorizontal: scale * 8,
        gap: scale * 2,
      }}
    >
      <Text style={{ fontSize: scale * 3.6, fontWeight: '700', color: colors.ink }}>
        {messages.shell.publicFrame.brand}
      </Text>
      {me ? (
        <Text style={{ fontSize: scale * 2, color: colors.ink }}>
          {fmt(words.signedInAs, { name: me.name })}
        </Text>
      ) : null}
      <Text style={{ fontSize: scale * 1.6, color: colors.muted }}>{words.readOnly}</Text>
      <TvButton label={words.signOut} onPress={() => void session.signOut()} scale={scale} />
    </View>
  )
}
