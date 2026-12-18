/**
 * The Naar AH sheet's review (screens 5, 7a and 12 of
 * `designs/groceries/naar-ah_final.md`): every item that will go, by aisle,
 * with the product it goes as, and the button that sends them.
 */
import type { GroceryAisle } from '@gather/core/groceries'
import {
  AH_BATCH_SIZE,
  type AhListItem,
  ahQuantity,
} from '@gather/core/grocery-ah'
import { type RefObject, useState } from 'react'
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'

import { fmt, plural, useI18n } from '../../i18n'
import { SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { SectionLabel } from '../../ui/section-label'
import { isAccessibilityTextSize } from '../../ui/text-scale'
import { AhChoiceRow } from './ah-choice-row'
import { AhFallback } from './ah-fallback'
import { ahProductLine, type ChosenAhProduct } from './ah-products'
import { AhThumb } from './ah-thumb'

/** An item on the list, where it stands in it, and the product it has. */
export interface AhReviewItem extends AhListItem {
  id: string
  aisle: GroceryAisle
  product: ChosenAhProduct | null
}

/** What happens to what is already on Mijn lijst. */
export type AhExisting = 'keep' | 'empty'

/** A run in flight: before it sends, it may read and empty Mijn lijst. */
export interface AhPushing {
  step: 'reading' | 'emptying' | 'sending'
  sent: number
  count: number
}

export function AhReview({
  items,
  loaded,
  online,
  existing,
  onExisting,
  pushing,
  scrolled,
  onPick,
  onPush,
  onCopied,
}: {
  /** In the list's aisle order. */
  items: readonly AhReviewItem[]
  /** Whether the Group's chosen products are known yet. */
  loaded: boolean
  online: boolean
  /** Null once part of the list went: emptying now would remove that part. */
  existing: AhExisting | null
  onExisting: (existing: AhExisting) => void
  pushing: AhPushing | null
  /** Where the list stood, so it opens there again after the picker. */
  scrolled: RefObject<number>
  onPick: (item: AhReviewItem) => void
  onPush: () => void
  onCopied: (message: string) => void
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  const words = t.tasks.grocery.ah
  const [startAt] = useState(() => ({ x: 0, y: scrolled.current }))
  const withProduct = items.filter((item) => item.product).length
  const muted = { color: tokens.muted }
  const large = isAccessibilityTextSize(useWindowDimensions().fontScale)

  const aisles: { aisle: GroceryAisle; items: AhReviewItem[] }[] = []
  for (const item of items) {
    const last = aisles.at(-1)
    if (last?.aisle === item.aisle) last.items.push(item)
    else aisles.push({ aisle: item.aisle, items: [item] })
  }

  const pushingLabel = ({ step, sent, count }: AhPushing) => {
    if (step === 'reading') return words.reading
    if (step === 'emptying') return words.emptying
    return count > AH_BATCH_SIZE
      ? fmt(words.pushingPart, { done: sent, count })
      : words.pushing
  }
  const label = pushing
    ? pushingLabel(pushing)
    : online
      ? plural(locale, items.length, words.pushSubmit)
      : words.offline

  // Pinned under the list, except at the accessibility sizes: there it would
  // fill the sheet and leave the items no room, so it ends the list instead.
  const bottom = (
    <View testID="ah-bottom" style={styles.bottom}>
      <Button
        testID="ah-push"
        label={label}
        group="kitchen"
        busy={pushing !== null}
        disabled={!pushing && (items.length === 0 || !loaded || !online)}
        onPress={onPush}
      />
      <Text style={[TYPE.footnote, styles.foot, muted]}>{words.pushFoot}</Text>
    </View>
  )

  return (
    <View style={styles.page}>
      <ScrollView
        testID="ah-review"
        style={styles.scroll}
        contentContainerStyle={styles.body}
        contentOffset={startAt}
        scrollEventThrottle={64}
        onScroll={(event) => {
          scrolled.current = event.nativeEvent.contentOffset.y
        }}
      >
        {items.length === 0 ? (
          <View style={styles.lines}>
            <Text
              testID="ah-nothing"
              style={[TYPE.bodyStrong, { color: tokens.ink }]}
            >
              {words.nothing}
            </Text>
            <Text style={[TYPE.subhead, muted]}>{words.nothingSub}</Text>
          </View>
        ) : (
          <View style={styles.lines}>
            {loaded ? (
              <Text
                testID="ah-summary"
                style={[TYPE.subhead, { color: tokens.ink }]}
              >
                {plural(locale, items.length, {
                  one: fmt(words.reviewSummary.one, {
                    products: withProduct,
                    texts: items.length - withProduct,
                  }),
                  other: fmt(words.reviewSummary.other, {
                    products: withProduct,
                    texts: items.length - withProduct,
                  }),
                })}
              </Text>
            ) : null}
            <Text style={[TYPE.footnote, muted]}>{words.linkedHere}</Text>
          </View>
        )}

        {!online && !pushing && items.length > 0 ? (
          <AhFallback
            // The link needs the internet too: here it is all text.
            items={items.map(({ title, quantity, unit }) => ({
              title,
              quantity,
              unit,
            }))}
            onCopied={onCopied}
          />
        ) : null}

        <View
          style={[styles.aisles, pushing ? styles.dimmed : null]}
          pointerEvents={pushing ? 'none' : 'auto'}
        >
          {existing && items.length > 0 && (online || pushing) ? (
            <View style={styles.aisle}>
              <SectionLabel>{words.existing}</SectionLabel>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={words.existing}
              >
                <InsetList>
                  <AhChoiceRow
                    testID="ah-keep"
                    title={words.existingKeep}
                    selected={existing === 'keep'}
                    onPress={() => onExisting('keep')}
                  />
                  <AhChoiceRow
                    testID="ah-empty"
                    title={words.existingEmpty}
                    selected={existing === 'empty'}
                    onPress={() => onExisting('empty')}
                  />
                </InsetList>
              </View>
            </View>
          ) : null}
          {aisles.map((each) => (
            <View key={each.aisle} style={styles.aisle}>
              <SectionLabel>{t.tasks.grocery.aisles[each.aisle]}</SectionLabel>
              <InsetList>
                {each.items.map((item) => (
                  <ReviewRow
                    key={item.id}
                    item={item}
                    loaded={loaded}
                    onPress={() => onPick(item)}
                  />
                ))}
              </InsetList>
            </View>
          ))}
        </View>
        {large ? bottom : null}
      </ScrollView>
      {large ? null : bottom}
    </View>
  )
}

function ReviewRow({
  item,
  loaded,
  onPress,
}: {
  item: AhReviewItem
  loaded: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const words = t.tasks.grocery.ah
  const large = isAccessibilityTextSize(useWindowDimensions().fontScale)
  const count = ahQuantity(item)
  const product = item.product ? ahProductLine(item.product) : null
  const muted = { color: tokens.muted }
  const quantity = (
    <Text style={[TYPE.body, TABULAR, { color: tokens.ink }]}>{count}×</Text>
  )
  return (
    <InsetRow
      testID={`ah-item-${item.id}`}
      accessibilityLabel={fmt(words.rowLabel, {
        name: item.title,
        quantity: count,
        product: product ?? words.asText,
      })}
      leading={<AhThumb kind={product ? 'product' : 'text'} />}
      title={item.title}
      trailing={large ? undefined : quantity}
      chevron
      onPress={onPress}
    >
      <Text style={[TYPE.footnote, muted]}>
        {!loaded
          ? ' '
          : (product ?? (
              <>
                {words.asText} ·{' '}
                <Text style={[TYPE.footnoteStrong, { color: tokens.accentText }]}>
                  {words.pickProduct}
                </Text>
              </>
            ))}
      </Text>
      {large ? quantity : null}
    </InsetRow>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: SPACE[3] },
  scroll: { flex: 1 },
  body: { gap: SPACE[4], paddingBottom: SPACE[4] },
  lines: { gap: SPACE[1], paddingHorizontal: SPACE[1] },
  aisles: { gap: SPACE[4] },
  aisle: { gap: SPACE[2] },
  dimmed: { opacity: 0.6 },
  bottom: { gap: SPACE[2], paddingBottom: SPACE[4] },
  foot: { textAlign: 'center' },
})
