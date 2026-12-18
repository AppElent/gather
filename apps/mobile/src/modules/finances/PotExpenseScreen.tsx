/**
 * Adding or changing one expense in a pot: what it was, who paid, and how it
 * splits — equally, by shares, or by exact amounts (APP-324).
 *
 * The split is worked out live as the Member types (`draftResult`), and Save
 * waits until it adds up. The server works it out again on save and freezes
 * it on the expense, so this screen's sums are a preview, never the record.
 *
 * A receipt photo sits under the amount (APP-326, `PotReceipt`); what "Read
 * receipt" suggests fills the fields only once the Member ticks it.
 */

import { localIsoDate, localMidnight } from '@gather/core/civil-date'
import {
  applyReceipt,
  centsToInput,
  type DraftStatus,
  draftResult,
  MAX_POT_SHARES,
  POT_CATEGORIES,
  type PotCategory,
  type PotSplitMode,
  type SplitDraft,
} from '@gather/core/finance'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { DateTimeChip, DateTimeWheel } from '../../components/DateTimeField'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { Segmented } from '../../components/Segmented'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { fmt } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, TABULAR, TYPE } from '../../theme/tokens'
import { POT_CATEGORY_ICONS } from './icons'
import { PotReceipt } from './PotReceipt'
import { CheckRow } from './potUi'
import {
  Card,
  Chip,
  Field,
  Notice,
  PrimaryButton,
  Row,
  ScreenScroll,
  Section,
  useMoneyTokens,
} from './ui'
import { useFinances } from './useFinances'
import { useFinanceWrite } from './useFinanceWrite'

export function PotExpenseScreen({
  potId,
  expenseId,
}: {
  potId: Id<'expensePots'>
  expenseId?: Id<'potExpenses'>
}) {
  const tokens = useMoneyTokens()
  const { groupSlug, text } = useFinances()
  const pot = useQuery(api.pots.get, { groupSlug, potId })

  if (pot === undefined) {
    return (
      <>
        <Stack.Screen
          options={{ headerShown: true, title: text.pots.expense }}
        />
        <View style={{ flex: 1, backgroundColor: tokens.ground }}>
          <LoadingSkeleton rows={6} label={text.pots.loading} />
        </View>
      </>
    )
  }
  const expense = expenseId
    ? pot?.expenses.find((row) => row._id === expenseId)
    : undefined
  if (pot === null || (expenseId && !expense)) {
    return (
      <>
        <Stack.Screen
          options={{ headerShown: true, title: text.pots.expense }}
        />
        <ScreenScroll>
          <Notice>{text.pots.missing}</Notice>
        </ScreenScroll>
      </>
    )
  }
  return <Editor pot={pot} expense={expense} />
}

type Pot = NonNullable<FunctionReturnType<typeof api.pots.get>>
type Expense = Pot['expenses'][number]

function Editor({ pot, expense }: { pot: Pot; expense?: Expense }) {
  const tokens = useMoneyTokens()
  const router = useRouter()
  const { groupSlug, format, text, today, locale } = useFinances()
  const words = text.pots
  const add = useMutation(api.pots.addExpense)
  const update = useMutation(api.pots.updateExpense)
  const remove = useMutation(api.pots.removeExpense)
  const { attempt, failure } = useFinanceWrite()

  const ids = pot.participants.map((p) => p._id as string)
  const parts = expense?.split.parts ?? []
  const [amount, setAmount] = useState(
    expense ? centsToInput(expense.amountCents, locale) : '',
  )
  const [description, setDescription] = useState(expense?.description ?? '')
  const [date, setDate] = useState(expense?.date ?? today)
  const [picking, setPicking] = useState(false)
  const [paidBy, setPaidBy] = useState<string>(
    expense?.paidBy ?? pot.myParticipantId ?? ids[0],
  )
  const [category, setCategory] = useState<PotCategory>(
    expense?.category ?? 'groceries',
  )
  const [mode, setMode] = useState<PotSplitMode>(expense?.split.mode ?? 'equal')
  const [included, setIncluded] = useState<Set<string>>(
    () =>
      new Set(expense ? parts.map((part) => part.participantId as string) : ids),
  )
  const [shares, setShares] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      parts.map((part) => [part.participantId, part.shares ?? 1]),
    ),
  )
  const [exact, setExact] = useState<Record<string, string>>(() =>
    expense?.split.mode === 'exact'
      ? Object.fromEntries(
          parts.map((part) => [
            part.participantId,
            centsToInput(part.owedCents, locale),
          ]),
        )
      : {},
  )
  const [choosingPayer, setChoosingPayer] = useState(false)
  /** `undefined` leaves the saved receipt alone; `null` takes it off. */
  const [receiptId, setReceiptId] = useState<string | null | undefined>()
  const [uploading, setUploading] = useState(false)

  const draft: SplitDraft = {
    amount,
    paidBy,
    mode,
    participantIds: ids,
    included,
    shares,
    exact,
  }
  const result = draftResult(draft)
  const canSave = result.canSave && description.trim() !== '' && !uploading
  const names = new Map(pot.participants.map((p) => [p._id as string, p.name]))

  function save() {
    const input = {
      groupSlug,
      description,
      amountCents: result.amountCents,
      date,
      paidBy: paidBy as Id<'potParticipants'>,
      category,
      split: {
        mode,
        parts: result.parts.map((part) => ({
          ...part,
          participantId: part.participantId as Id<'potParticipants'>,
        })),
      },
    }
    const receipt = receiptId as Id<'_storage'> | null | undefined
    attempt(
      () =>
        expense
          ? update({ ...input, expenseId: expense._id, receiptId: receipt })
          : add({ ...input, potId: pot._id, receiptId: receipt ?? undefined }),
      () => router.back(),
    )
  }

  function confirmDelete() {
    if (!expense) return
    confirmDestructive({
      title: fmt(text.errors.confirmDelete, { name: expense.description }),
      message: words.deleteExpenseBody,
      confirm: text.actions.delete,
      cancel: text.actions.cancel,
      onConfirm: () =>
        attempt(
          () => remove({ groupSlug, expenseId: expense._id }),
          () => router.back(),
        ),
    })
  }

  function toggle(id: string) {
    setIncluded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const Minus = UI_ICONS.CircleMinus
  const PlusIcon = UI_ICONS.CirclePlus

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: expense ? words.expense : words.newExpense,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSave }}
              onPress={canSave ? save : undefined}
              hitSlop={10}
            >
              <Text
                style={[
                  styles.save,
                  { color: canSave ? tokens.accentText : tokens.muted },
                ]}
              >
                {text.actions.save}
              </Text>
            </Pressable>
          ),
        }}
      />
      <ScreenScroll>
        {failure}
        <Card padded>
          <Field
            label={words.amount}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            prefix="€"
            autoFocus={!expense}
          />
          <Field
            label={words.description}
            value={description}
            onChangeText={setDescription}
            placeholder={words.descriptionPlaceholder}
          />
        </Card>

        <PotReceipt
          expenseId={expense?._id}
          saved={expense?.receipt ?? null}
          value={receiptId}
          onChange={setReceiptId}
          onBusyChange={setUploading}
          onUse={(reading, ticked) => {
            const filled = applyReceipt(reading, ticked, locale)
            if (filled.amount !== undefined) setAmount(filled.amount)
            if (filled.date !== undefined) setDate(filled.date)
            if (filled.description !== undefined)
              setDescription(filled.description)
            if (filled.category !== undefined) setCategory(filled.category)
          }}
        />

        <Card>
          <View
            style={[
              styles.dateRow,
              {
                borderBottomColor: tokens.hair,
                borderBottomWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            <Text style={[styles.dateLabel, { color: tokens.ink }]}>
              {words.date}
            </Text>
            <DateTimeChip
              mode="date"
              value={localMidnight(date)}
              open={picking}
              onPress={() => setPicking((open) => !open)}
              accessibilityLabel={words.date}
            />
          </View>
          {picking ? (
            <DateTimeWheel
              mode="date"
              value={localMidnight(date)}
              onClose={() => setPicking(false)}
              onChange={(next) => setDate(localIsoDate(next))}
            />
          ) : null}
          <Row
            label={words.paidBy}
            value={names.get(paidBy) ?? ''}
            emphasis
            chevron
            onPress={() => setChoosingPayer((open) => !open)}
            last={!choosingPayer}
          />
          {choosingPayer ? (
            <View style={styles.chips}>
              {pot.participants.map((p) => (
                <Chip
                  key={p._id}
                  label={p.name}
                  selected={paidBy === p._id}
                  onPress={() => {
                    setPaidBy(p._id)
                    setChoosingPayer(false)
                  }}
                />
              ))}
            </View>
          ) : null}
        </Card>

        <Section title={words.category} />
        <View style={styles.chips}>
          {POT_CATEGORIES.map((option) => {
            const Icon = POT_CATEGORY_ICONS[option]
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: category === option }}
                accessibilityLabel={words.categories[option]}
                onPress={() => setCategory(option)}
                style={[
                  styles.category,
                  category === option
                    ? { backgroundColor: tokens.ink }
                    : { backgroundColor: tokens.surface2 },
                ]}
              >
                <Icon
                  size={16}
                  color={category === option ? tokens.ground : tokens.ink}
                  accessibilityElementsHidden
                />
                <Text
                  style={[
                    styles.categoryLabel,
                    { color: category === option ? tokens.ground : tokens.ink },
                  ]}
                >
                  {words.categories[option]}
                </Text>
              </Pressable>
            )
          })}
        </View>

        <Section title={words.split} />
        <Segmented<PotSplitMode>
          options={[
            { value: 'equal', label: words.modes.equal },
            { value: 'shares', label: words.modes.shares },
            { value: 'exact', label: words.modes.exact },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Card>
          {pot.participants.map((p, index) => {
            const id = p._id as string
            const on = included.has(id)
            const owed = result.owed.get(id)
            const count = shares[id] ?? 1
            let trailing = null
            if (on && mode === 'shares') {
              trailing = (
                <View style={styles.stepper}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={fmt(words.fewerShares, {
                      name: p.name,
                    })}
                    disabled={count <= 1}
                    onPress={() =>
                      setShares((current) => ({
                        ...current,
                        [id]: Math.max(1, count - 1),
                      }))
                    }
                    hitSlop={6}
                  >
                    <Minus
                      size={24}
                      color={count <= 1 ? tokens.hair : tokens.muted}
                    />
                  </Pressable>
                  <Text style={[styles.count, { color: tokens.ink }]}>
                    {count}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={fmt(words.moreShares, {
                      name: p.name,
                    })}
                    disabled={count >= MAX_POT_SHARES}
                    onPress={() =>
                      setShares((current) => ({ ...current, [id]: count + 1 }))
                    }
                    hitSlop={6}
                  >
                    <PlusIcon size={24} color={tokens.accentText} />
                  </Pressable>
                </View>
              )
            } else if (on && mode === 'exact') {
              trailing = (
                <TextInput
                  accessibilityLabel={fmt(words.amountFor, { name: p.name })}
                  value={exact[id] ?? ''}
                  onChangeText={(next) =>
                    setExact((current) => ({ ...current, [id]: next }))
                  }
                  keyboardType="decimal-pad"
                  placeholder="0,00"
                  placeholderTextColor={tokens.muted}
                  style={[
                    styles.exact,
                    {
                      color: tokens.ink,
                      backgroundColor: tokens.surface2,
                    },
                  ]}
                />
              )
            }
            return (
              <CheckRow
                key={id}
                label={p.name}
                sub={
                  on && mode !== 'exact' && owed !== undefined
                    ? format.money(owed)
                    : undefined
                }
                checked={on}
                onToggle={() => toggle(id)}
                toggleLabel={fmt(words.include, { name: p.name })}
                trailing={trailing}
                last={index === pot.participants.length - 1}
              />
            )
          })}
        </Card>
        <StatusLine status={result.status} />

        {expense ? (
          <View style={{ marginTop: 20 }}>
            <PrimaryButton label={words.deleteExpense} onPress={confirmDelete} />
          </View>
        ) : null}
      </ScreenScroll>
    </>
  )
}

function StatusLine({ status }: { status: DraftStatus }) {
  const tokens = useMoneyTokens()
  const { format, text } = useFinances()
  const words = text.pots
  let line = ''
  let bad = false
  switch (status.kind) {
    case 'addsUp':
      line = fmt(words.addsUp, {
        amount: format.money(status.amountCents),
        count: status.count,
      })
      break
    case 'addsUpExact':
      line = fmt(words.addsUpExact, {
        amount: format.money(status.amountCents),
      })
      break
    case 'notYet':
      line = fmt(words.notYet, { amount: format.money(status.leftCents) })
      bad = true
      break
    case 'tooMuch':
      line = fmt(words.tooMuch, { amount: format.money(status.overCents) })
      bad = true
      break
    case 'chooseSomeone':
      line = words.chooseSomeone
      bad = true
      break
    case 'noAmount':
      return null
  }
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={[styles.status, { color: bad ? tokens.danger : tokens.muted }]}
    >
      {line}
    </Text>
  )
}

const styles = StyleSheet.create({
  save: { ...TYPE.bodyStrong },
  dateRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  dateLabel: { ...TYPE.body },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  category: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
  },
  categoryLabel: { ...TYPE.subhead },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  count: { ...TYPE.bodyStrong, ...TABULAR, minWidth: 18, textAlign: 'center' },
  exact: {
    ...TYPE.body,
    ...TABULAR,
    width: 96,
    textAlign: 'right',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.thumb,
  },
  status: { ...TYPE.footnote, paddingHorizontal: 4, marginTop: 6 },
})
