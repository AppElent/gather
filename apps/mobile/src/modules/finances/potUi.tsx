/**
 * The shapes only a pot draws: a row a Member ticks to include someone, a
 * balance bar either side of a centre line (APP-324), and a transfer with its
 * buttons (APP-325).
 */

import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { UI_ICONS } from '../../theme/icons'
import { TABULAR, TYPE } from '../../theme/tokens'
import { useMoneyTokens } from './ui'

/** A participant the Member can include or leave out, with a control on the right. */
export function CheckRow({
  label,
  sub,
  checked,
  onToggle,
  toggleLabel,
  trailing,
  last = false,
}: {
  label: string
  sub?: string
  checked: boolean
  onToggle: () => void
  /** Spoken for the tick: "Include Anne". */
  toggleLabel: string
  trailing?: ReactNode
  last?: boolean
}) {
  const tokens = useMoneyTokens()
  const Check = UI_ICONS.Check
  return (
    <View
      style={[
        styles.row,
        !last && {
          borderBottomColor: tokens.hair,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={toggleLabel}
        onPress={onToggle}
        hitSlop={8}
        style={styles.toggle}
      >
        <View
          style={[
            styles.circle,
            checked
              ? { backgroundColor: tokens.accent, borderColor: tokens.accent }
              : { borderColor: tokens.hair },
          ]}
        >
          {checked ? (
            <Check size={14} color={tokens.onAccent} strokeWidth={3} />
          ) : null}
        </View>
        <View style={styles.text}>
          <Text
            style={[styles.label, { color: checked ? tokens.ink : tokens.muted }]}
          >
            {label}
          </Text>
          {sub ? (
            <Text style={[styles.sub, { color: tokens.muted }]}>{sub}</Text>
          ) : null}
        </View>
      </Pressable>
      {trailing}
    </View>
  )
}

/**
 * One participant's balance: a bar growing right of the centre for what they
 * are owed, left for what they owe, scaled to the largest in the pot.
 */
export function BalanceRow({
  name,
  amount,
  cents,
  largestCents,
  spoken,
  last = false,
}: {
  name: string
  amount: string
  cents: number
  largestCents: number
  spoken: string
  last?: boolean
}) {
  const tokens = useMoneyTokens()
  const share = largestCents > 0 ? Math.abs(cents) / largestCents : 0
  const width = `${Math.round(share * 100)}%` as const
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={[
        styles.balance,
        !last && {
          borderBottomColor: tokens.hair,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <Text style={[styles.name, { color: tokens.ink }]} numberOfLines={1}>
        {name}
      </Text>
      <View style={styles.track}>
        <View style={[styles.half, styles.left]}>
          {cents < 0 ? (
            <View
              style={[styles.bar, { width, backgroundColor: tokens.danger }]}
            />
          ) : null}
        </View>
        <View style={[styles.centre, { backgroundColor: tokens.hair }]} />
        <View style={styles.half}>
          {cents > 0 ? (
            <View
              style={[styles.bar, { width, backgroundColor: tokens.accent }]}
            />
          ) : null}
        </View>
      </View>
      <Text
        style={[
          styles.amount,
          { color: cents < 0 ? tokens.danger : tokens.ink },
        ]}
      >
        {amount}
      </Text>
    </View>
  )
}

/**
 * One transfer: "Bram → Anne", the amount, an optional line under it, and its
 * buttons on a line of their own so long names never squeeze them.
 */
export function TransferRow({
  label,
  amount,
  sub,
  muted = false,
  actions,
  spoken,
  last = false,
}: {
  label: string
  amount: string
  sub?: string
  muted?: boolean
  actions?: ReactNode
  /** The row read as one sentence; its buttons stay their own focus stops. */
  spoken: string
  last?: boolean
}) {
  const tokens = useMoneyTokens()
  return (
    <View
      style={[
        styles.transfer,
        !last && {
          borderBottomColor: tokens.hair,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View accessible accessibilityLabel={spoken} style={styles.transferTop}>
        <View style={styles.text}>
          <Text
            style={[styles.label, { color: muted ? tokens.muted : tokens.ink }]}
          >
            {label}
          </Text>
          {sub ? (
            <Text style={[styles.sub, { color: tokens.muted }]}>{sub}</Text>
          ) : null}
        </View>
        <Text
          style={[
            styles.transferAmount,
            { color: muted ? tokens.muted : tokens.ink },
          ]}
        >
          {amount}
        </Text>
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  )
}

/** A small button inside a transfer row: filled for Pay, quiet otherwise. */
export function TransferButton({
  label,
  spoken,
  onPress,
  filled = false,
  disabled = false,
}: {
  label: string
  spoken: string
  onPress: () => void
  filled?: boolean
  disabled?: boolean
}) {
  const tokens = useMoneyTokens()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        filled
          ? { backgroundColor: tokens.accent }
          : { backgroundColor: tokens.surface2 },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text
        style={[
          styles.buttonLabel,
          { color: filled ? tokens.onAccent : tokens.accentText },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  transfer: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  transferTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  transferAmount: { ...TYPE.bodyStrong, ...TABULAR },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  button: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: { ...TYPE.subhead, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  toggle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  circle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
  label: { ...TYPE.body },
  sub: { ...TYPE.footnote },
  balance: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  name: { ...TYPE.body, width: 104 },
  track: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 10 },
  half: { flex: 1, height: 8, flexDirection: 'row' },
  left: { justifyContent: 'flex-end' },
  centre: { width: 1, height: 18 },
  bar: { height: 8, borderRadius: 4 },
  amount: { ...TYPE.subhead, ...TABULAR, width: 84, textAlign: 'right' },
})
