/**
 * Sign in with the phone (APP-644): a QR code and a user code from Clerk's
 * device grant. The phone signs in and confirms; the TV polls until it may
 * swap the tokens for a read-only Convex one (ADR-0053).
 */
import { fmt } from '@gather/core/i18n'
import Constants from 'expo-constants'
import { useCallback, useEffect, useState } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import {
  type DeviceCode,
  startDeviceAuthorization,
  waitForApproval,
} from '../auth/deviceGrant'
import { useTvAuth } from '../auth/TvAuthProvider'
import { TvButton } from '../components/TvButton'
import { useMessages } from '../i18n'
import { Qr } from '../qr/Qr'
import { useColors } from '../theme'

type State =
  | { kind: 'starting' }
  | { kind: 'waiting'; code: DeviceCode }
  | {
      kind: 'ended'
      reason: 'expired' | 'denied' | 'no-account' | 'too-many-tvs' | 'failed'
    }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function SignInScreen() {
  const { grant, session } = useTvAuth()
  const { signIn: words } = useMessages().tv
  const colors = useColors()
  const { width } = useWindowDimensions()
  const scale = width / 100
  const [state, setState] = useState<State>({ kind: 'starting' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    void attempt
    const abort = new AbortController()
    void (async () => {
      setState({ kind: 'starting' })
      try {
        const code = await startDeviceAuthorization(grant)
        if (abort.signal.aborted) return
        setState({ kind: 'waiting', code })
        const result = await waitForApproval({ ...grant, sleep }, code, abort.signal)
        if (!result || abort.signal.aborted) return
        if (result.kind !== 'approved') {
          setState({ kind: 'ended', reason: result.kind })
          return
        }
        // The name tvOS gives this TV, shown under Devices (APP-1006).
        const signedIn = await session.signIn(result.tokens, Constants.deviceName ?? '')
        if (signedIn !== 'signed-in' && !abort.signal.aborted)
          setState({ kind: 'ended', reason: signedIn })
      } catch {
        if (!abort.signal.aborted) setState({ kind: 'ended', reason: 'failed' })
      }
    })()
    return () => abort.abort()
  }, [grant, session, attempt])

  const newCode = useCallback(() => setAttempt((n) => n + 1), [])

  const steps = [words.stepScan, words.stepConfirm]
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.ground,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: scale * 8,
        gap: scale * 6,
      }}
    >
      <View style={{ flex: 1.1, gap: scale * 2 }}>
        <Text style={{ fontSize: scale * 3.6, fontWeight: '700', color: colors.ink }}>
          {words.title}
        </Text>
        <Text style={{ fontSize: scale * 1.6, lineHeight: scale * 2.3, color: colors.muted }}>
          {words.lede}
        </Text>
        <View style={{ gap: scale * 1.4, marginTop: scale }}>
          {steps.map((step, index) => (
            <View
              key={step}
              style={{ flexDirection: 'row', alignItems: 'center', gap: scale * 1.4 }}
            >
              <View
                style={{
                  width: scale * 3,
                  height: scale * 3,
                  borderRadius: scale * 1.5,
                  backgroundColor: colors.surface2,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: scale * 1.5, fontWeight: '700', color: colors.ink }}>
                  {index + 1}
                </Text>
              </View>
              <Text style={{ fontSize: scale * 1.6, color: colors.ink }}>{step}</Text>
            </View>
          ))}
        </View>
      </View>
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          backgroundColor: colors.surface,
          borderRadius: scale * 2,
          padding: scale * 2.4,
          gap: scale * 1.6,
        }}
      >
        {state.kind === 'waiting' ? (
          <>
            <Qr
              value={state.code.verificationUriComplete}
              size={scale * 22}
              label={words.qrLabel}
            />
            <Text
              style={{
                fontSize: scale * 3.4,
                fontWeight: '700',
                letterSpacing: scale * 3.4 * 0.18,
                color: colors.ink,
              }}
            >
              {state.code.userCode}
            </Text>
            <Text style={{ fontSize: scale * 1.3, color: colors.muted }}>
              {fmt(words.orVisit, { url: displayUrl(state.code.verificationUri) })}
            </Text>
          </>
        ) : state.kind === 'starting' ? (
          <Text style={{ fontSize: scale * 1.6, color: colors.muted, padding: scale * 8 }}>
            {words.starting}
          </Text>
        ) : (
          <View style={{ gap: scale * 2, padding: scale * 4, alignSelf: 'stretch' }}>
            <Text style={{ fontSize: scale * 1.8, color: colors.ink }}>
              {words[ENDED[state.reason]]}
            </Text>
            <TvButton label={words.newCode} onPress={newCode} scale={scale} />
          </View>
        )}
      </View>
    </View>
  )
}

const ENDED = {
  expired: 'expired',
  denied: 'denied',
  'no-account': 'noAccount',
  'too-many-tvs': 'tooManyTvs',
  failed: 'failed',
} as const

/** The address without `https://`, as a person types it. */
function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}
