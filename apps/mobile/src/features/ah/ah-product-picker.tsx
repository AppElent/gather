/**
 * Pick an AH product for a grocery name (screens 6 and 6b of
 * `designs/groceries/naar-ah_final.md`): the best five of AH's search, or
 * plain text. The choice is the Group's, for this name on every list.
 *
 * Two places open it: a row of the Naar AH sheet, as a page inside that sheet,
 * and the item's own screen, where it is a sheet of its own
 * (`AhProductSheet`) that can also stop linking the product.
 */
import {
  type AhListItem,
  type AhProduct,
  ahShoppingItem,
} from '@gather/core/grocery-ah'
import { useConvexConnectionState } from 'convex/react'
import { type ReactNode, useState } from 'react'
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { SearchField } from '../../components/SearchField'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { formatPrice } from '../../modules/tasks/wishlist'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { InsetList, InsetRow, useInsetSeparator } from '../../ui/inset-list'
import { radioProps } from '../../ui/radio-props'
import { SectionLabel } from '../../ui/section-label'
import { isAccessibilityTextSize } from '../../ui/text-scale'
import { type ChosenAhProduct, useChooseAhProduct } from './ah-products'
import { AhThumb } from './ah-thumb'
import { useAhSearch } from './use-ah-search'

/** A product's id, or the item as plain text. */
type Pick = number | 'text'

export function AhProductPicker({
  item,
  current,
  canUnlink = false,
  onDone,
}: {
  item: AhListItem
  /** What the Group chose before; null for nothing, undefined while unknown. */
  current: ChosenAhProduct | null | undefined
  /** Offers to stop linking the product, from the item's own screen. */
  canUnlink?: boolean
  onDone: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const words = t.tasks.grocery.ah
  const online = useConvexConnectionState().isWebSocketConnected
  const { choose, sendAsText } = useChooseAhProduct()
  const [query, setQuery] = useState(item.title)
  const { search, retry } = useAhSearch(query, item, online)
  const [touched, setTouched] = useState<Pick | null>(null)
  const large = isAccessibilityTextSize(useWindowDimensions().fontScale)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState(false)

  const products = search.kind === 'ok' ? search.products : []
  const offline = search.kind === 'offline'
  const listed = (id: Pick | null | undefined) =>
    id === 'text' || products.some((each) => each.productId === id)
      ? id
      : undefined
  // Until the Member picks: what the Group already chose, else AH's best hit.
  // A pick that other words searched away is none. Without a connection there
  // is only text.
  const picked: Pick | null = offline
    ? 'text'
    : (listed(touched) ??
      listed(current?.productId) ??
      products[0]?.productId ??
      null)
  const product = products.find((each) => each.productId === picked)
  // What AH gets without a product: a weight stays in it ("500 g gehakt").
  const asText = ahShoppingItem({ ...item, productId: undefined }).description
  const ready = picked === 'text' || product !== undefined

  const pick = (next: Pick) => {
    if (next !== picked) haptics.selectionChanged()
    setTouched(next)
  }

  const save = (write: () => Promise<unknown>) => {
    if (busy) return
    // Offline Convex holds the write until it is back; nobody waits for it.
    if (!online) {
      void write().catch(() => haptics.actionFailed())
      onDone()
      return
    }
    setBusy(true)
    setRefused(false)
    write()
      .then(() => {
        haptics.itemSaved()
        onDone()
      })
      .catch(() => {
        haptics.actionFailed()
        setRefused(true)
        setBusy(false)
      })
  }

  const submit = () => {
    if (picked === 'text') {
      if (current === null) onDone()
      else save(() => sendAsText(item.title))
      return
    }
    if (!product) return
    if (product.productId === current?.productId) onDone()
    else save(() => choose(item.title, product))
  }

  // At the accessibility sizes the button ends the list, as in the review.
  const bottom = (
    <View style={styles.bottom}>
      {refused ? (
        <Text
          accessibilityRole="alert"
          style={[TYPE.footnote, { color: tokens.danger }]}
        >
          {t.common.errors.didNotWork}
        </Text>
      ) : null}
      <Button
        testID="ah-picker-choose"
        label={words.choose}
        group="kitchen"
        busy={busy}
        disabled={!ready}
        onPress={submit}
      />
    </View>
  )

  return (
    <View style={styles.page}>
      <ScrollView
        testID="ah-picker"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
        contentContainerStyle={styles.body}
      >
        <SearchField
          testID="ah-picker-search"
          value={query}
          onChangeText={setQuery}
          placeholder={words.pickerTitle}
          clearAccessibilityLabel={words.clearQuery}
        />

        <View style={styles.group}>
          {search.kind === 'idle' ? null : (
            <View style={styles.head}>
              <SectionLabel>{words.pickerTitle}</SectionLabel>
              {products.length > 0 && search.kind === 'ok' ? (
                <Text style={[styles.count, { color: tokens.muted }]}>
                  {fmt(words.pickerCount, {
                    shown: products.length,
                    total: search.total,
                  })}
                </Text>
              ) : null}
            </View>
          )}

          {search.kind === 'loading' ? (
            <View testID="ah-picker-loading" accessibilityLabel={t.common.errors.loading}>
              <InsetList>
                <SkeletonRow width="70%" />
                <SkeletonRow width="60%" />
              </InsetList>
            </View>
          ) : null}

          {products.length > 0 ? (
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={words.pickerTitle}
            >
              <InsetList>
                {products.map((each) => (
                  <ChoiceRow
                    key={each.productId}
                    testID={`ah-product-${each.productId}`}
                    leading={<AhThumb kind="product" uri={each.imageUrl} />}
                    title={each.title}
                    meta={productMeta(each, locale)}
                    tag={each.bonus ? words.bonus : undefined}
                    selected={each.productId === picked}
                    onPress={() => pick(each.productId)}
                  />
                ))}
              </InsetList>
            </View>
          ) : null}

          {search.kind === 'ok' && products.length === 0 ? (
            <InsetList>
              <InsetRow
                testID="ah-picker-none"
                title={fmt(words.noResults, { query: query.trim() })}
                subtitle={words.noResultsSub}
                trailing={
                  <TextAction
                    testID="ah-picker-clear"
                    label={words.clearQuery}
                    onPress={() => setQuery('')}
                  />
                }
              />
            </InsetList>
          ) : null}

          {offline ? (
            <InsetList>
              <InsetRow
                testID="ah-picker-offline"
                title={words.offline}
                subtitle={fmt(words.offlineSub, { name: item.title })}
              />
            </InsetList>
          ) : null}

          {search.kind === 'failed' ? (
            <InsetList>
              <InsetRow
                testID="ah-picker-failed"
                title={words.searchFailed}
                subtitle={fmt(words.searchFailedSub, { name: item.title })}
                trailing={
                  <TextAction
                    testID="ah-picker-retry"
                    label={t.common.actions.retry}
                    onPress={retry}
                  />
                }
              />
            </InsetList>
          ) : null}
        </View>

        <InsetList>
          <ChoiceRow
            testID="ah-picker-text"
            title={words.sendAsText}
            meta={fmt(words.sendAsTextSub, { name: asText })}
            selected={picked === 'text'}
            onPress={() => pick('text')}
          />
        </InsetList>

        <Text style={[styles.foot, { color: tokens.muted }]}>
          {fmt(words.pickerFoot, { name: item.title, group: group.name })}
        </Text>

        {canUnlink && current ? (
          <InsetList>
            <InsetRow
              testID="ah-picker-unlink"
              accessibilityLabel={words.unlinkProduct}
              onPress={() => save(() => sendAsText(item.title))}
            >
              <Text style={[TYPE.body, { color: tokens.danger }]}>
                {words.unlinkProduct}
              </Text>
            </InsetRow>
          </InsetList>
        ) : null}
        {large ? bottom : null}
      </ScrollView>
      {large ? null : bottom}
    </View>
  )
}

/** The picker as its own sheet, opened from an item's screen (screen 10). */
export function AhProductSheet({
  item,
  current,
  onClose,
}: {
  item: AhListItem
  current: ChosenAhProduct | null | undefined
  onClose: () => void
}) {
  return (
    <NativeSheet
      title={item.title}
      onClose={onClose}
      maxHeight={0.92}
      fill
      background="ground"
      cancelBar
    >
      <AhProductPicker item={item} current={current} canUnlink onDone={onClose} />
    </NativeSheet>
  )
}

/** "1 kg · € 3,79", with what AH left out left out. */
function productMeta(product: AhProduct, locale: string): string {
  return [
    product.unitSize,
    product.priceCents === null ? '' : formatPrice(product.priceCents, locale),
  ]
    .filter(Boolean)
    .join(' · ')
}

function ChoiceRow({
  testID,
  leading,
  title,
  meta,
  tag,
  selected,
  onPress,
}: {
  testID: string
  leading?: ReactNode
  title: string
  meta: string
  tag?: string
  selected: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const separator = useInsetSeparator()
  return (
    <Pressable
      testID={testID}
      {...radioProps(selected, t.a11y.radioButton)}
      accessibilityLabel={[title, meta, tag].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: tokens.surface2 },
      ]}
    >
      {leading}
      <View style={[styles.rowContent, separator]}>
        <View style={styles.rowText}>
          <Text style={[TYPE.body, { color: tokens.ink }]}>{title}</Text>
          <View style={styles.meta}>
            {meta ? (
              <Text style={[TYPE.footnote, TABULAR, { color: tokens.muted }]}>
                {meta}
              </Text>
            ) : null}
            {tag ? (
              <View style={[styles.tag, { backgroundColor: tokens.surface2 }]}>
                <Text style={[TYPE.footnoteStrong, { color: tokens.ink }]}>
                  {tag}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <View
          style={[
            styles.radio,
            selected
              ? { borderWidth: 7, borderColor: tokens.accentText }
              : { borderWidth: 2, borderColor: tokens.muted },
          ]}
        />
      </View>
    </Pressable>
  )
}

/** A word that acts at the end of a row: Clear, Try again. */
function TextAction({
  testID,
  label,
  onPress,
}: {
  testID: string
  label: string
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={12}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Text style={[TYPE.bodyStrong, { color: tokens.accentText }]}>{label}</Text>
    </Pressable>
  )
}

function SkeletonRow({ width }: { width: `${number}%` }) {
  const tokens = useTokens()
  const separator = useInsetSeparator()
  const bar = { backgroundColor: tokens.surface2 }
  return (
    <View style={styles.row}>
      <View style={[styles.skeletonThumb, bar]} />
      <View style={[styles.rowContent, separator]}>
        <View style={styles.skeletonText}>
          <View style={[styles.skeletonTitle, bar, { width }]} />
          <View style={[styles.skeletonMeta, bar]} />
        </View>
      </View>
    </View>
  )
}

/** The way back to the list of items, in the sheet's leading slot. */
export function SheetBack({ onPress }: { onPress: () => void }) {
  const tokens = useTokens()
  const { t } = useI18n()
  return (
    <Pressable
      testID="ah-back"
      accessibilityRole="button"
      accessibilityLabel={t.common.actions.back}
      onPress={onPress}
      hitSlop={12}
      style={({ pressed }) => [
        styles.back,
        { backgroundColor: tokens.surface2 },
        pressed && styles.pressed,
      ]}
    >
      <UI_ICONS.ChevronLeft size={18} color={tokens.ink} strokeWidth={2.2} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: SPACE[3] },
  scroll: { flex: 1 },
  body: { gap: SPACE[4], paddingBottom: SPACE[4] },
  group: { gap: SPACE[2] },
  head: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACE[2],
  },
  count: { ...TYPE.footnote, ...TABULAR, paddingHorizontal: SPACE[1] },
  foot: { ...TYPE.footnote, paddingHorizontal: SPACE[1] },
  bottom: { gap: SPACE[2], paddingBottom: SPACE[4] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    paddingLeft: SPACE[4],
  },
  rowContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 62,
    paddingVertical: SPACE[2],
    paddingRight: SPACE[4],
  },
  rowText: { flex: 1, gap: 2 },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE[2],
  },
  tag: {
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[2],
    paddingVertical: 1,
  },
  radio: { width: 22, height: 22, borderRadius: 11 },
  action: { minHeight: 44, justifyContent: 'center' },
  back: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  skeletonThumb: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.thumb,
    borderCurve: 'continuous',
  },
  skeletonText: { flex: 1, gap: SPACE[2] },
  skeletonTitle: { height: 14, borderRadius: RADIUS.pill },
  skeletonMeta: { width: '40%', height: 10, borderRadius: RADIUS.pill },
})
