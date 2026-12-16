import { kitReviewDay, kitStock } from '@gather/core/emergency-kit'
import { GROCERY_QUANTITY_MAX } from '@gather/core/groceries'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Text, View } from 'react-native'
import { fmt } from '../../i18n'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { InsetAddRow, InsetList, InsetRow } from '../../ui/inset-list'
import { SectionLabel } from '../../ui/section-label'
import {
  type Batch,
  type Item,
  KitPage,
  Note,
  type Overview,
  useKitAnnouncement,
  useKitText,
} from './kit-page'

function reviewOrder(a: Batch, b: Batch) {
  return (
    (a.labelDay ?? 'z').localeCompare(b.labelDay ?? 'z') ||
    a._id.localeCompare(b._id)
  )
}

function useKitRows(data: Overview, today: string) {
  const router = useRouter()
  const { words: w, day, amount } = useKitText()
  const items = new Map(data.items.map((item) => [item._id, item]))
  const batches = data.batches
    .filter((b) => b.quantityMilli > 0)
    .sort(reviewOrder)
  const dated = batches.filter((b) => b.labelDay)
  const undated = batches.filter((b) => b.dateKind === 'unknown')
  const due = dated.filter(
    (b) => b.labelDay && kitReviewDay(b.labelDay, data.leadDays) <= today,
  )
  function edit(kind: string, item?: Item, batch?: Batch) {
    router.push({
      pathname: '/all/emergency-kit/editor',
      params: { kind, itemId: item?._id, batchId: batch?._id },
    })
  }
  function open(item: Item) {
    router.push({
      pathname: '/all/emergency-kit/item',
      params: { itemId: item._id },
    })
  }
  function batchInfo(b: Batch) {
    if (!b.labelDay) return b.dateKind === 'unknown' ? w.missingDate : w.noDate
    return [
      b.labelDay < today ? w.passed : b.labelDay === today ? w.today : null,
      `${w[b.dateKind]} ${day(b.labelDay)}`,
      `${w.from} ${day(kitReviewDay(b.labelDay, data.leadDays))}`,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  function batchRow(b: Batch, withName = true) {
    const item = items.get(b.itemId)
    if (!item) return null
    const passed = Boolean(b.labelDay && b.labelDay < today)
    return (
      <InsetRow
        key={b._id}
        title={[
          withName || !b.place ? item.name : null,
          b.place,
          amount(b.quantityMilli, item.unit),
        ]
          .filter(Boolean)
          .join(' · ')}
        subtitle={batchInfo(b)}
        subtitleTone={passed ? 'danger' : 'muted'}
        chevron
        onPress={() =>
          router.push({
            pathname: '/all/emergency-kit/batch',
            params: { batchId: b._id },
          })
        }
        menu={{
          actions: [
            ...(!passed ? [{ id: 'take', title: w.take }] : []),
            { id: 'correct', title: w.correct },
          ],
          onAction: (id) => edit(id, item, b),
        }}
      />
    )
  }
  function stock(item: Item) {
    const { onHandMilli, missingMilli } = kitStock(item, data.batches)
    return {
      onHand: amount(onHandMilli, item.unit),
      missingMilli,
      detail: [
        `${w.target} ${amount(item.targetMilli, item.unit)}`,
        missingMilli
          ? `${w.missing} ${amount(missingMilli, item.unit)}`
          : w.met,
      ].join(' · '),
    }
  }
  return {
    w,
    items,
    batches,
    dated,
    undated,
    due,
    batchRow,
    batchInfo,
    edit,
    stock,
    open,
  }
}

function Checklist({ data, today }: { data: Overview; today: string }) {
  const router = useRouter()
  const {
    w,
    items,
    batches,
    dated,
    undated,
    due,
    batchRow,
    batchInfo,
    edit,
    stock,
    open,
  } = useKitRows(data, today)
  const first = due[0] ?? dated[0]
  return (
    <>
      {data.items.length === 0 ? (
        <>
          <SectionLabel>{w.empty}</SectionLabel>
          <Note>{w.own}</Note>
          <InsetList>
            <InsetRow
              title={w.water}
              subtitle={w.setTarget}
              chevron
              onPress={() => edit('water')}
            />
            <InsetRow
              title={w.food}
              subtitle={w.choose}
              chevron
              onPress={() => edit('create')}
            />
            <InsetAddRow
              group="home"
              label={w.custom}
              onPress={() => edit('create')}
            />
          </InsetList>
        </>
      ) : (
        <>
          <SectionLabel>{w.review}</SectionLabel>
          <InsetList>
            <InsetRow
              title={due.length ? w.first : w.future}
              subtitle={
                first
                  ? [items.get(first.itemId)?.name, batchInfo(first)].join(
                      ' · ',
                    )
                  : w.noReviews
              }
              chevron
              onPress={() => router.push('/all/emergency-kit/dates')}
            />
            {due.slice(1).map((b) => batchRow(b))}
            {undated.map((b) => batchRow(b))}
          </InsetList>
          <SectionLabel>{w.stock}</SectionLabel>
          <InsetList>
            {data.items.map((item) => {
              const { onHand, detail } = stock(item)
              const equipment = batches.some(
                (b) => b.itemId === item._id && b.dateKind === 'none',
              )
              return (
                <InsetRow
                  key={item._id}
                  title={item.name}
                  subtitle={[
                    `${w.onHand} ${onHand}`,
                    detail,
                    equipment ? w.noDate : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  chevron
                  onPress={() => open(item)}
                  menu={{
                    actions: [
                      { id: 'add', title: w.add },
                      { id: 'target', title: w.editTarget },
                    ],
                    onAction: (id) => edit(id, item),
                  }}
                />
              )
            })}
            <InsetAddRow
              group="home"
              label={w.addItem}
              onPress={() => edit('create')}
            />
          </InsetList>
        </>
      )}
    </>
  )
}
export function KitScreen() {
  return (
    <KitPage root>
      {(data, today) => <Checklist data={data} today={today} />}
    </KitPage>
  )
}

function Dates({ data, today }: { data: Overview; today: string }) {
  const { w, dated, undated, batchRow } = useKitRows(data, today)
  return (
    <>
      <Note>{dated.length ? w.inOrder : w.noReviews}</Note>
      {dated.length ? (
        <InsetList>{dated.map((b) => batchRow(b))}</InsetList>
      ) : null}
      {undated.length ? (
        <>
          <SectionLabel>{w.missingDate}</SectionLabel>
          <InsetList>{undated.map((b) => batchRow(b))}</InsetList>
        </>
      ) : null}
    </>
  )
}
export function KitDatesScreen() {
  const { words } = useKitText()
  return (
    <KitPage title={words.review}>
      {(data, today) => <Dates data={data} today={today} />}
    </KitPage>
  )
}

function Details({
  data,
  today,
  batchPage,
}: {
  data: Overview
  today: string
  batchPage: boolean
}) {
  const { itemId, batchId } = useLocalSearchParams<{
    itemId?: string
    batchId?: string
  }>()
  const { w, batchInfo, open, edit, batches, batchRow, stock } = useKitRows(
    data,
    today,
  )
  const { amount, number } = useKitText()
  const tokens = useTokens()
  const batch = batchPage
    ? data.batches.find((b) => b._id === batchId)
    : undefined
  const item = data.items.find(
    (i) => i._id === (batchPage ? batch?.itemId : itemId),
  )
  const summary = item ? stock(item) : null
  useKitAnnouncement(
    item && summary
      ? [item.name, w.onHand, summary.onHand, summary.detail].join(', ')
      : undefined,
  )
  if (!item || !summary)
    return (
      <>
        <Stack.Screen options={{ title: w.stock, headerShown: true }} />
        <Note problem>{w.kitMissing}</Note>
      </>
    )
  if (batch)
    return (
      <>
        <Stack.Screen
          options={{
            title: batch.place || item.name,
            headerShown: true,
            headerLargeTitle: false,
          }}
        />
        <InsetList>
          <InsetRow
            title={item.name}
            subtitle={amount(batch.quantityMilli, item.unit)}
            chevron
            onPress={() => open(item)}
          />
        </InsetList>
        <Note>{batchInfo(batch)}</Note>
        {batch.quantityMilli === 0 ? (
          <Note>{w.closed}</Note>
        ) : (
          <>
            {!batch.labelDay || batch.labelDay >= today ? (
              <Button
                group="home"
                label={w.take}
                onPress={() => edit('take', item, batch)}
              />
            ) : null}
            <Button
              variant="secondary"
              label={w.correct}
              onPress={() => edit('correct', item, batch)}
            />
          </>
        )}
      </>
    )
  const { onHand, missingMilli, detail } = summary
  const lots = batches.filter((b) => b.itemId === item._id)
  return (
    <>
      <Stack.Screen
        options={{
          title: item.name,
          headerShown: true,
          headerLargeTitle: false,
        }}
      />
      <View
        accessible
        accessibilityLiveRegion="polite"
        style={{ gap: SPACE[1] }}
      >
        <Text style={[TYPE.subhead, { color: tokens.muted }]}>{w.onHand}</Text>
        <Text style={[TYPE.numeralXl, { color: tokens.ink }]}>{onHand}</Text>
        <Note>{detail}</Note>
      </View>
      {missingMilli > 0 ? (
        item.shortageId && item.shortageId === item.listedShortageId ? (
          <Note>{w.listed}</Note>
        ) : missingMilli > GROCERY_QUANTITY_MAX * 1000 ? (
          <Note>
            {fmt(w.kitLimit, { max: number(GROCERY_QUANTITY_MAX * 1000) })}
          </Note>
        ) : data.lists.length ? (
          <Button
            group="home"
            label={w.order}
            onPress={() => edit('list', item)}
          />
        ) : (
          <Note>{w.noList}</Note>
        )
      ) : null}
      <SectionLabel>{w.batches}</SectionLabel>
      {lots.length ? (
        <InsetList>{lots.map((b) => batchRow(b, false))}</InsetList>
      ) : (
        <Note>{w.emptyStock}</Note>
      )}
      <Button group="home" label={w.add} onPress={() => edit('add', item)} />
      <Button
        variant="secondary"
        label={w.editTarget}
        onPress={() => edit('target', item)}
      />
    </>
  )
}
export function KitItemScreen() {
  return (
    <KitPage>
      {(data, today) => <Details data={data} today={today} batchPage={false} />}
    </KitPage>
  )
}
export function KitBatchScreen() {
  return (
    <KitPage>
      {(data, today) => <Details data={data} today={today} batchPage />}
    </KitPage>
  )
}
