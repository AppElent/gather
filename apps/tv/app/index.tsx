import { ConvexProvider, ConvexReactClient, useQuery } from 'convex/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { api } from '../../../convex/_generated/api'
import { CLIENT_ID, type DeviceCode, pollForToken, startDeviceAuthorization } from '../src/clerkDevice'
import { Qr } from '../src/Qr'

const convex = new ConvexReactClient(process.env.EXPO_PUBLIC_CONVEX_URL ?? '')
const STANDIN = process.env.EXPO_PUBLIC_TV_STANDIN_TOKEN ?? ''

export default function Home() {
  const [token, setToken] = useState<string | null>(STANDIN || null)
  if (!token) return <SignIn onToken={setToken} />
  return (
    <ConvexProvider client={convex}>
      <Dashboard token={token} />
    </ConvexProvider>
  )
}

function SignIn({ onToken }: { onToken: (t: string) => void }) {
  const [code, setCode] = useState<DeviceCode | null>(null)
  const [msg, setMsg] = useState(CLIENT_ID ? 'Requesting code…' : 'No EXPO_PUBLIC_TV_CLERK_CLIENT_ID set')
  useEffect(() => {
    if (!CLIENT_ID) return
    const signal = { cancelled: false }
    ;(async () => {
      try {
        const c = await startDeviceAuthorization('openid profile email offline_access gather:read')
        setCode(c)
        setMsg('Waiting for approval on your phone…')
        const t = await pollForToken(c, signal)
        console.log('TOKEN_RESPONSE_KEYS', Object.keys(t).join(','), 'expires_in', t.expires_in, 'scope', t.scope)
        onToken(t.access_token)
      } catch (e) {
        setMsg(String(e))
      }
    })()
    return () => { signal.cancelled = true }
  }, [onToken])
  return (
    <View style={s.root}>
      <Text style={s.title}>Sign in to Gather</Text>
      {code ? (
        <>
          <Qr value={code.verification_uri_complete ?? code.verification_uri} />
          <Text style={s.label}>{code.verification_uri}</Text>
          <Text style={s.code}>{code.user_code}</Text>
        </>
      ) : null}
      <Text style={s.label}>{msg}</Text>
    </View>
  )
}

function Dashboard({ token }: { token: string }) {
  const tokenRef = useRef(token)
  tokenRef.current = token
  useMemo(() => convex.setAuth(async () => tokenRef.current), [])
  const meals = useQuery(api.mealPlan.week, { groupSlug: 'willow-street', from: '2026-11-23', to: '2026-11-29' })
  const [focus, setFocus] = useState('none')
  const [result, setResult] = useState('—')
  const tryWrite = async () => {
    try {
      await convex.mutation(api.mealPlan.plan, {
        groupSlug: 'willow-street', date: '2026-11-30', slot: 'dinner', idempotencyKey: `tv-${Date.now()}`,
      })
      setResult('mutation ACCEPTED')
    } catch (e) {
      setResult(`mutation REFUSED: ${(e as { data?: string }).data ?? (e as Error).message}`)
    }
  }
  return (
    <View style={s.root}>
      <Text style={s.title}>Willow Street — this week</Text>
      {meals === undefined ? <Text style={s.label}>Loading…</Text> : null}
      {meals?.meals.map((m) => (
        <Text key={m._id} style={s.label}>{m.date} {m.slot}: {m.title}</Text>
      ))}
      <View style={s.row}>
        {[['A', 'Refresh'], ['B', 'Try to plan a meal']].map(([id, label]) => (
          <Pressable
            key={id}
            hasTVPreferredFocus={id === 'A'}
            isTVSelectable
            focusable
            onPress={id === 'B' ? tryWrite : () => setResult('refresh')}
            onFocus={() => setFocus(id)}
            onBlur={() => setFocus((f) => (f === id ? 'none' : f))}
            style={[s.btn, focus === id && s.focused]}
          >
            <Text style={s.label}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.label}>Focus: {focus} | {result}</Text>
    </View>
  )
}

const s = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28, backgroundColor: '#101820' },
  title: { color: 'white', fontSize: 56 },
  row: { flexDirection: 'row', gap: 40 },
  btn: { padding: 28, borderRadius: 16, backgroundColor: '#2a3a4a' },
  focused: { backgroundColor: '#3d8bff', transform: [{ scale: 1.1 }] },
  label: { color: 'white', fontSize: 32 },
  code: { color: '#ffd166', fontSize: 72, letterSpacing: 8 },
})
