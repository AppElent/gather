/**
 * The receipt on a pot's expense (APP-326, artboards B1–B2): one photo, from
 * the camera or the library, and "Read receipt", which asks the AI once (one
 * request against the daily cap) for the amount, the date and the shop.
 *
 * What it read opens as suggestions in a sheet, each with a tick. Nothing
 * reaches the form until the Member taps "Use these", and only what is ticked
 * does; "Fill in myself" closes it untouched. The expense is saved as any
 * other, so the Member can still change every field before Save.
 */

import { useAction, useMutation } from 'convex/react'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { PhotoField } from '../../components/PhotoField'
import { api, type Id } from '../../convex/api'
import { useConvexToken } from '../../convex/ClerkConvexAuth'
import { fmt } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, TYPE } from '../../theme/tokens'
import { CheckRow } from './potUi'
import {
  type ReceiptField,
  type ReceiptReading,
  receiptFields,
} from './potView'
import { Card, Notice, PrimaryButton, useMoneyTokens } from './ui'
import { useFinances } from './useFinances'

type Answer =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'read'; reading: ReceiptReading; left: number }
  | { kind: 'failed'; message: string }

export function PotReceipt({
  expenseId,
  saved,
  value,
  onChange,
  onBusyChange,
  onUse,
  disabled,
}: {
  /** The expense being edited; none while adding one. */
  expenseId?: Id<'potExpenses'>
  /**
   * The saved receipt, when the expense has one. Its address is private to the
   * Group (`/pots/receipt`), so it is asked for with the caller's token. Its
   * file id never reaches the phone; `version` changes when it is replaced.
   */
  saved: { url: string; version: number } | null
  /** `undefined` until changed, an id once picked, `null` once taken off. */
  value: string | null | undefined
  onChange: (storageId: string | null) => void
  onBusyChange: (busy: boolean) => void
  /** Fill the ticked suggestions into the form. */
  onUse: (reading: ReceiptReading, ticked: ReadonlySet<ReceiptField>) => void
  disabled?: boolean
}) {
  const tokens = useMoneyTokens()
  const token = useConvexToken()
  const { groupSlug, format, text } = useFinances()
  const words = text.pots.receipt
  const generateUploadUrl = useMutation(api.pots.generateUploadUrl)
  const readReceipt = useAction(api.pots.readReceipt)
  const [answer, setAnswer] = useState<Answer>({ kind: 'idle' })
  const [ticked, setTicked] = useState<Set<ReceiptField>>(new Set())
  const [uploading, setUploading] = useState(false)

  // A new upload is read by its file id; the saved receipt by its expense.
  const target =
    typeof value === 'string'
      ? { storageId: value as Id<'_storage'> }
      : value === undefined && saved && expenseId
        ? { expenseId }
        : null

  async function read() {
    if (!target) return
    setAnswer({ kind: 'reading' })
    try {
      const result = await readReceipt({ groupSlug, ...target })
      if (result.status === 'read') {
        const reading = {
          amountCents: result.amountCents,
          date: result.date,
          shop: result.shop,
        }
        setTicked(new Set(receiptFields(reading)))
        setAnswer({
          kind: 'read',
          reading,
          left: Math.max(0, result.limit - result.used),
        })
      } else if (result.status === 'limit') {
        setAnswer({
          kind: 'failed',
          message: fmt(words.limit, { limit: result.limit }),
        })
      } else {
        setAnswer({ kind: 'failed', message: words.unreadable })
      }
    } catch {
      setAnswer({ kind: 'failed', message: words.unreadable })
    }
  }

  function toggle(field: ReceiptField) {
    setTicked((current) => {
      const next = new Set(current)
      if (next.has(field)) next.delete(field)
      else next.add(field)
      return next
    })
  }

  const Sparkle = UI_ICONS.Spark
  const reading = answer.kind === 'reading'
  const canRead = Boolean(target) && !uploading && !disabled && !reading

  const rows =
    answer.kind === 'read'
      ? receiptFields(answer.reading).map((field) => ({
          field,
          label: words[field],
          value:
            field === 'amount'
              ? format.money(answer.reading.amountCents ?? 0)
              : field === 'date'
                ? format.date(answer.reading.date ?? '')
                : (answer.reading.shop ?? ''),
        }))
      : []

  return (
    <View style={styles.wrap}>
      <PhotoField
        photoUrl={saved && token ? saved.url : null}
        photoRequest={
          saved && token
            ? {
                headers: { Authorization: `Bearer ${token}` },
                // A replaced receipt keeps the expense's address, not its version.
                cacheKey: `pot-receipt:${expenseId}:${saved.version}`,
              }
            : undefined
        }
        value={value}
        onChange={(next) => {
          setAnswer({ kind: 'idle' })
          onChange(next)
        }}
        onBusyChange={(busy) => {
          setUploading(busy)
          onBusyChange(busy)
        }}
        generateUploadUrl={() => generateUploadUrl({})}
        preset="receiptPhoto"
        group="money"
        // A reading that lands after the photo changed would suggest another
        // receipt's figures, so the photo stays put until it answers.
        disabled={disabled || reading}
        testID="pot-receipt"
        labels={{
          heading: words.heading,
          take: words.take,
          choose: words.choose,
          replace: words.replace,
          remove: words.remove,
          uploading: words.uploading,
          denied: words.denied,
          failed: words.failed,
          alt: words.alt,
        }}
      />
      {target ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.read}
          accessibilityState={{ disabled: !canRead, busy: reading }}
          disabled={!canRead}
          onPress={read}
          testID="pot-receipt-read"
          style={({ pressed }) => [
            styles.read,
            { backgroundColor: tokens.surface2 },
            pressed && { opacity: 0.7 },
            !canRead && { opacity: 0.5 },
          ]}
        >
          <Sparkle size={16} color={tokens.accentText} />
          <Text style={[styles.readLabel, { color: tokens.accentText }]}>
            {reading ? words.reading : words.read}
          </Text>
        </Pressable>
      ) : null}
      {answer.kind === 'failed' ? <Notice>{answer.message}</Notice> : null}

      {answer.kind === 'read' ? (
        <NativeSheet
          title={words.sheetTitle}
          subtitle={words.sheetSub}
          onClose={() => setAnswer({ kind: 'idle' })}
          footer={
            <View style={styles.footer}>
              <PrimaryButton
                label={words.useThese}
                disabled={ticked.size === 0}
                onPress={() => {
                  onUse(answer.reading, ticked)
                  setAnswer({ kind: 'idle' })
                }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setAnswer({ kind: 'idle' })}
                testID="pot-receipt-fill-myself"
                style={styles.secondary}
              >
                <Text style={[styles.secondaryLabel, { color: tokens.accentText }]}>
                  {words.fillMyself}
                </Text>
              </Pressable>
            </View>
          }
        >
          <Card>
            {rows.map((row, index) => (
              <CheckRow
                key={row.field}
                label={row.value}
                sub={row.label}
                checked={ticked.has(row.field)}
                onToggle={() => toggle(row.field)}
                toggleLabel={fmt(words.use, { what: row.label })}
                last={index === rows.length - 1}
              />
            ))}
          </Card>
          <Text style={[styles.note, { color: tokens.muted }]}>
            {fmt(words.note, { left: answer.left })}
          </Text>
        </NativeSheet>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  read: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
  },
  readLabel: { ...TYPE.bodyStrong },
  footer: { gap: 4 },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  secondaryLabel: { ...TYPE.bodyStrong },
  note: { ...TYPE.footnote, paddingHorizontal: 4, marginTop: 8 },
})
