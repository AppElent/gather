import { useAuth } from '@clerk/expo'
import { MenuView } from '@expo/ui/community/menu'
import { localIsoDate, localMidnight } from '@gather/core/civil-date'
import { kitStock } from '@gather/core/emergency-kit'
import { GROCERY_QUANTITY_MAX } from '@gather/core/groceries'
import { type KitRefusalCode, readKitRefusal } from '@gather/core/refusals'
import { useConvexConnectionState, useMutation } from 'convex/react'
import {
  Stack,
  useLocalSearchParams,
  usePreventRemove,
  useRouter,
} from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Switch,
  Text,
  type TextInputInstance,
  View,
} from 'react-native'
import { DateTimeWheel } from '../../components/DateTimeField'
import { api } from '../../convex/api'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import { HeaderIconButton } from '../../ui/header-icon-button'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { usePushPermission } from '../notifications/use-push-permission'
import {
  type Context,
  changedElsewhere,
  type Draft,
  draftKey,
  type Fields,
  freshDraft,
  type Kind,
  keepDraft,
  readDraft,
  submission,
  toSend,
} from './kit-draft'
import {
  KitPage,
  Note,
  type Overview,
  useKitAnnouncement,
  useKitText,
} from './kit-page'

function Picker<T extends string>({
  title,
  options,
  value,
  select,
}: {
  title: string
  options: { id: T; title: string }[]
  value: T | undefined
  select: (id: T) => void
}) {
  const tokens = useTokens()
  const label = options.find((o) => o.id === value)?.title
  return (
    <MenuView
      title={title}
      shouldOpenOnLongPress={false}
      onOpenMenu={() => {
        Keyboard.dismiss()
        haptics.menuOpened()
      }}
      actions={options.map((o) => ({
        ...o,
        state: o.id === value ? ('on' as const) : ('off' as const),
      }))}
      onPressAction={({ nativeEvent }) => {
        const option = options.find((o) => o.id === nativeEvent.event)
        if (option) {
          haptics.selectionChanged()
          select(option.id)
        }
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={[title, label].filter(Boolean).join(', ')}
        style={{
          backgroundColor: tokens.surface,
          borderRadius: RADIUS.card,
          padding: SPACE[4],
          gap: SPACE[3],
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[TYPE.footnoteStrong, { color: tokens.muted }]}>
            {title}
          </Text>
          {label ? (
            <Text style={[TYPE.body, { color: tokens.ink }]}>{label}</Text>
          ) : null}
        </View>
        <UI_ICONS.ChevronsUpDown size={18} color={tokens.muted} />
      </View>
    </MenuView>
  )
}

function Settings({
  draft,
  update,
}: {
  draft: Draft
  update: (fields: Partial<Fields>) => void
}) {
  const { permission, ask } = usePushPermission()
  const { words: w } = useKitText()
  return (
    <>
      <Note>{w.scope}</Note>
      <InsetList>
        <InsetRow
          title={w.notify}
          trailing={
            <Switch
              accessibilityLabel={w.notify}
              value={draft.reminders}
              onValueChange={(reminders) => {
                haptics.selectionChanged()
                update({ reminders })
                if (reminders) void ask('settings')
              }}
            />
          }
        />
      </InsetList>
      {permission === 'denied' ? (
        <>
          <Note>{w.denied}</Note>
          <Button
            variant="secondary"
            label={w.permissions}
            onPress={() => void Linking.openSettings()}
          />
        </>
      ) : permission === 'unavailable' ? (
        <Note>{w.unavailable}</Note>
      ) : null}
    </>
  )
}

function Editor({
  context,
  storageKey,
}: {
  context: Context
  storageKey: string
}) {
  const { group } = useGroup()
  const { words: w, actions, unit, number, amount, day } = useKitText()
  const router = useRouter()
  const tokens = useTokens()
  const save = useMutation(api.emergencyKit.save)
  const settings = useMutation(api.emergencyKit.settings)
  const online = useConvexConnectionState().isWebSocketConnected
  const { data, kind, item, batch, today } = context
  const [initial] = useState(() => freshDraft(context, number, w.water))
  const [restored, setRestored] = useState(() => readDraft(storageKey))
  const [draft, setDraft] = useState(restored ?? initial)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<
    KitRefusalCode | 'failed' | 'storage' | null
  >(null)
  const [calendar, setCalendar] = useState(false)
  const lock = useRef(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const quantity = useRef<TextInputInstance>(null)
  const place = useRef<TextInputInstance>(null)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const conflict = changedElsewhere(context, draft) || problem === 'kitConflict'
  const result = submission(context, draft)
  const create = kind === 'create' || kind === 'water'
  const dated = draft.dateKind === 'bestBefore' || draft.dateKind === 'useBy'
  const contents = kind === 'add' || kind === 'correct'
  const title = {
    create: w.newItem,
    water: w.water,
    target: w.editTarget,
    add: w.add,
    correct: w.correct,
    take: w.move,
    list: w.confirm,
    settings: w.settings,
  }[kind]
  const label = busy
    ? actions.saving
    : draft.sent
      ? actions.retry
      : kind === 'take'
        ? w.take
        : kind === 'list'
          ? w.toList
          : actions.save
  const disabled =
    !online || busy || conflict || !!result.error || (!dirty && !draft.sent)
  const disableGuard = usePreventRemove(dirty || busy, ({ repeat }) => {
    if (lock.current) {
      if (!online) {
        active.current = false
        repeat()
      }
      return
    }
    confirmDestructive({
      title: w.discardTitle,
      cancel: w.keep,
      confirm: w.discard,
      onConfirm: () => {
        if (!keepDraft(storageKey, null)) {
          setProblem('storage')
          return
        }
        disableGuard()
        repeat()
      },
    })
  })
  function update(fields: Partial<Draft>) {
    if (lock.current || draft.sent) return
    const next = { ...draft, ...fields }
    setDraft(next)
    const clean = JSON.stringify(next) === JSON.stringify(initial)
    setProblem(keepDraft(storageKey, clean ? null : next) ? null : 'storage')
  }
  async function submit() {
    if (disabled || lock.current) return
    lock.current = true
    setBusy(true)
    setProblem(null)
    let id = item?._id
    try {
      const scope = { groupSlug: group.slug, expectedGroupId: group._id }
      if (result.settings) await settings({ ...scope, ...result.settings })
      else if (result.command) {
        const sent = toSend(draft, result.command)
        const pending = { ...draft, sent }
        if (!keepDraft(storageKey, pending)) {
          setProblem('storage')
          return
        }
        setDraft(pending)
        id = (await save({ ...scope, ...sent })).itemId
      } else return
      if (!active.current) return
      keepDraft(storageKey, null)
      haptics.itemSaved()
      disableGuard()
      if (id)
        router.dismissTo({
          pathname: '/all/emergency-kit/item',
          params: { itemId: id },
        })
      else router.back()
    } catch (error) {
      if (!active.current) return
      const code = readKitRefusal(error)
      if (code) {
        const next = { ...draft, sent: undefined }
        setDraft(next)
        keepDraft(storageKey, next)
      }
      haptics.actionFailed()
      setProblem(code ?? 'failed')
    } finally {
      lock.current = false
      if (active.current) setBusy(false)
    }
  }
  const validation =
    result.error === 'list' || (!dirty && result.error !== 'passed')
      ? null
      : result.error
  const error = problem ?? validation
  const message =
    error === 'tooMuch' && batch
      ? fmt(w.tooMuch, { amount: amount(batch.quantityMilli, draft.unit) })
      : error === 'kitLimit'
        ? kind === 'list'
          ? fmt(w.kitLimit, { max: number(GROCERY_QUANTITY_MAX * 1000) })
          : w.capacity
        : error
          ? w[error]
          : undefined
  const current = batch
    ? [
        amount(batch.quantityMilli, draft.unit),
        batch.place,
        w[batch.dateKind],
        batch.labelDay && day(batch.labelDay),
      ]
        .filter(Boolean)
        .join(' · ')
    : item
      ? amount(
          kind === 'list'
            ? kitStock(item, data.batches).missingMilli
            : item.targetMilli,
          item.unit,
        )
      : [`${w.lead} ${data.leadDays}`, data.reminders ? w.on : w.off].join(
          ' · ',
        )
  useKitAnnouncement(
    conflict && !busy ? [w.kitConflict, current].join(', ') : undefined,
  )
  if (restored === null) {
    return (
      <>
        <Stack.Screen options={{ title, headerShown: true }} />
        <Note problem>{w.unreadable}</Note>
        <Button
          label={actions.retry}
          onPress={() => {
            const recovered = readDraft(storageKey)
            setRestored(recovered)
            if (recovered) setDraft(recovered)
          }}
        />
        <Button
          variant="secondary"
          label={w.discard}
          onPress={() =>
            confirmDestructive({
              title: w.discardTitle,
              cancel: w.keep,
              confirm: w.discard,
              onConfirm: () => {
                if (keepDraft(storageKey, null)) setRestored(undefined)
              },
            })
          }
        />
      </>
    )
  }
  const amountLabel =
    kind === 'settings'
      ? w.lead
      : [
          create || kind === 'target' ? w.target : w.quantity,
          unit(draft.unit),
        ].join(' · ')
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title,
          headerLargeTitle: false,
          headerLeft: () => (
            <HeaderIconButton
              label={actions.cancel}
              testID="kit-cancel"
              disabled={busy && online}
              onPress={() => router.back()}
            >
              <UI_ICONS.X color={tokens.ink} size={22} />
            </HeaderIconButton>
          ),
          headerRight: () => (
            <HeaderIconButton
              label={label}
              testID="kit-save"
              disabled={disabled}
              onPress={submit}
            >
              {busy ? (
                <ActivityIndicator />
              ) : (
                <UI_ICONS.Check color={tokens.ink} size={22} />
              )}
            </HeaderIconButton>
          ),
        }}
      />
      {item ? (
        <Text style={[TYPE.cardLabel, { color: tokens.ink }]}>
          {[item.name, batch?.place].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      {draft.sent && !busy ? (
        <Note>{w.pending}</Note>
      ) : restored && !busy ? (
        <Note>{w.restored}</Note>
      ) : null}
      {conflict && !busy ? (
        <>
          <Note problem>{w.kitConflict}</Note>
          <Note>{[w.current, current].join(' · ')}</Note>
          <Button
            label={w.check}
            variant="secondary"
            onPress={() =>
              update({
                revision: batch?.revision ?? item?.revision ?? 0,
                shortageId: item?.shortageId,
                expectedLeadDays: data.leadDays,
                expectedReminders: data.reminders,
              })
            }
          />
        </>
      ) : null}
      {message && !conflict ? <Note problem>{message}</Note> : null}
      <View
        pointerEvents={busy || draft.sent ? 'none' : 'auto'}
        style={{ gap: SPACE[3] }}
      >
        {create ? (
          <>
            <Field
              label={w.name}
              autoFocus={kind === 'create' && !draft.sent}
              invalid={error === 'invalidName' || error === 'kitDuplicate'}
              value={draft.name}
              onChangeText={(name) => update({ name })}
              maxLength={100}
              returnKeyType="next"
              onSubmitEditing={() => quantity.current?.focus()}
            />
            <Picker
              title={w.unit}
              value={draft.unit}
              options={(['stuks', 'l', 'kg', 'blik'] as const).map((id) => ({
                id,
                title: unit(id),
              }))}
              select={(unit) => update({ unit })}
            />
          </>
        ) : null}
        {kind === 'take' && batch ? (
          <Note>
            {[
              w.onHand,
              amount(batch.quantityMilli, draft.unit),
              w.onlyKit,
            ].join(' · ')}
          </Note>
        ) : null}
        {kind !== 'list' ? (
          <Field
            invalid={
              error === 'invalidDays' ||
              error === 'tooMuch' ||
              error === 'invalidAmount'
            }
            ref={quantity}
            autoFocus={kind !== 'create' && !draft.sent}
            label={amountLabel}
            keyboardType={kind === 'settings' ? 'number-pad' : 'decimal-pad'}
            value={draft.amount}
            onChangeText={(amount) => update({ amount })}
            returnKeyType={contents ? 'next' : 'done'}
            onNext={contents ? () => place.current?.focus() : undefined}
            onSubmitEditing={() =>
              contents ? place.current?.focus() : submit()
            }
          />
        ) : null}
        {kind === 'settings' ? (
          <Settings draft={draft} update={update} />
        ) : null}
        {contents ? (
          <>
            {kind === 'correct' ? <Note>{w.zero}</Note> : null}
            <Field
              ref={place}
              label={w.place}
              maxLength={100}
              value={draft.place}
              onChangeText={(place) => update({ place })}
              returnKeyType="done"
              onSubmitEditing={Keyboard.dismiss}
            />
            <Picker
              title={w.kind}
              value={draft.dateKind}
              options={(
                ['bestBefore', 'useBy', 'unknown', 'none'] as const
              ).map((id) => ({ id, title: w[id] }))}
              select={(dateKind) => {
                update({ dateKind })
                setCalendar(dateKind === 'bestBefore' || dateKind === 'useBy')
              }}
            />
            {dated ? (
              <>
                <InsetList>
                  <InsetRow
                    title={w.label}
                    subtitle={
                      draft.labelDay ? day(draft.labelDay) : w.missingDate
                    }
                    onPress={() => {
                      Keyboard.dismiss()
                      setCalendar(!calendar)
                    }}
                    chevron
                  />
                </InsetList>
                {calendar ? (
                  <DateTimeWheel
                    mode="date"
                    value={localMidnight(draft.labelDay || today)}
                    onChange={(next) =>
                      update({ labelDay: localIsoDate(next) })
                    }
                    onClose={() => setCalendar(false)}
                  />
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        {kind === 'list' ? (
          <>
            <Note>{[w.missing, current].join(' · ')}</Note>
            <Note>{w.notStock}</Note>
            <Picker
              title={w.list}
              value={draft.listId}
              options={data.lists.map((l) => ({ id: l._id, title: l.name }))}
              select={(listId) => update({ listId })}
            />
          </>
        ) : null}
      </View>
      <Button
        testID="kit-submit"
        group="home"
        label={label}
        busy={busy}
        disabled={disabled}
        onPress={submit}
      />
    </>
  )
}

function Form({
  data,
  today,
  settings,
}: {
  data: Overview
  today: string
  settings: boolean
}) {
  const { userId } = useAuth()
  const { group } = useGroup()
  const { words } = useKitText()
  const params = useLocalSearchParams<{
    kind?: Kind
    itemId?: string
    batchId?: string
  }>()
  const kind = settings ? 'settings' : params.kind
  const item =
    settings || kind === 'create' || kind === 'water'
      ? undefined
      : data.items.find((i) => i._id === params.itemId)
  const batch =
    kind !== 'take' && kind !== 'correct'
      ? undefined
      : data.batches.find(
          (b) => b._id === params.batchId && b.itemId === item?._id,
        )
  if (
    !userId ||
    !kind ||
    ![
      'settings',
      'create',
      'water',
      'add',
      'correct',
      'target',
      'take',
      'list',
    ].includes(kind) ||
    (!settings && kind === 'settings') ||
    (!['settings', 'create', 'water'].includes(kind) && !item) ||
    (['take', 'correct'].includes(kind) && !batch)
  )
    return (
      <>
        <Stack.Screen options={{ title: words.stock, headerShown: true }} />
        <Note problem>{words.kitMissing}</Note>
      </>
    )
  const context = { kind, item, batch, data, today }
  const key = draftKey(userId, group._id, context)
  return <Editor key={key} context={context} storageKey={key} />
}
export function KitEditorScreen() {
  return (
    <KitPage fields>
      {(data, today) => <Form data={data} today={today} settings={false} />}
    </KitPage>
  )
}
export function KitSettingsScreen() {
  return (
    <KitPage fields>
      {(data, today) => <Form data={data} today={today} settings />}
    </KitPage>
  )
}
