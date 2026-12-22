/**
 * "Also remove 3 groceries?" (APP-2021): after a dinner is taken off the
 * plan or swapped for another dish, the groceries that dish put on the list
 * are listed, all ticked. Only the ticked ones come off: an item only the
 * dish wanted goes, one other dinners or the person also wanted drops to
 * their part. With nothing to offer, the sheet never shows.
 */
import { formatGroceryAmount, type GroceryAmount } from '@gather/core/groceries'
import { useMutation } from 'convex/react'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { NativeSheet } from '../../../components/NativeSheet'
import { api, type Id } from '../../../convex/api'
import { useQuery } from '../../../convex/queries'
import { haptics } from '../../../feedback/haptics'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../../i18n'
import { UI_ICONS } from '../../../theme/icons'
import { RADIUS, SPACE, TABULAR, TYPE, useTokens } from '../../../theme/tokens'
import { Button } from '../../../ui/button'

/** The dinner whose groceries are offered: its id, and the dish it held. */
export interface GroceriesOffMeal {
  id: string
  dish: string
  title: string
}

export function GroceriesOffSheet({
  meal,
  onClose,
  onDone,
}: {
  meal: GroceriesOffMeal
  onClose: () => void
  /** After the list changed, or failed to: a message for the toast. */
  onDone: (message: string) => void
}) {
  const { group } = useGroup()
  const { t, locale } = useI18n()
  const words = t.mealPlanner.groceriesOff
  const tokens = useTokens('kitchen')
  const kitchen = tokens.tintOf('kitchen')
  const args = {
    groupSlug: group.slug,
    mealId: meal.id as Id<'plannedDinners'>,
    dish: meal.dish,
  }
  const offer = useQuery(api.mealGroceries.offer, args)
  const takeOff = useMutation(api.mealGroceries.takeOff)
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)

  // Nothing of this dish is on the list: nothing to ask.
  const empty = offer !== undefined && offer.length === 0
  useEffect(() => {
    if (empty) onClose()
  }, [empty, onClose])
  if (!offer || empty) return null

  const chosen = offer.filter((item) => !kept.has(item.taskId))
  const amountOrOne = (amount: GroceryAmount) =>
    formatGroceryAmount(amount.quantity, amount.unit, locale, t.tasks.grocery.units) ??
    '1'

  const toggle = (taskId: string) => {
    if (busy) return
    haptics.selectionChanged()
    setKept((current) => {
      const next = new Set(current)
      if (next.has(taskId)) next.delete(taskId)
      else next.add(taskId)
      return next
    })
  }

  const submit = () => {
    if (busy || chosen.length === 0) return
    setBusy(true)
    takeOff({
      ...args,
      // What the person saw: an item that changed since is left alone.
      items: chosen.map(({ taskId, listId, quantity, unit, change }) => ({
        taskId,
        listId,
        from: { quantity, unit },
        change,
      })),
    })
      .then(({ skipped }) => {
        haptics.itemSaved()
        onDone(skipped > 0 ? words.changed : words.done)
      })
      .catch(() => {
        haptics.actionFailed()
        onDone(words.failed)
      })
      .finally(onClose)
  }

  return (
    <NativeSheet
      title={plural(locale, offer.length, words.title)}
      subtitle={fmt(words.body, { title: meal.title })}
      onClose={onClose}
      background="ground"
      footer={
        <View style={styles.footer}>
          <Button
            testID="groceries-off-remove"
            group="kitchen"
            label={plural(locale, chosen.length, words.remove)}
            busy={busy}
            disabled={chosen.length === 0}
            onPress={submit}
          />
          <Button
            testID="groceries-off-keep"
            variant="ghost"
            label={words.keep}
            disabled={busy}
            onPress={onClose}
          />
        </View>
      }
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.card, { backgroundColor: tokens.surface }]}>
          {offer.map((item, index) => {
            const on = !kept.has(item.taskId)
            const change =
              item.change.kind === 'remove'
                ? words.removes
                : fmt(words.less, {
                    from: amountOrOne(item),
                    to: amountOrOne(item.change.to),
                  })
            const amount =
              item.change.kind === 'remove'
                ? formatGroceryAmount(item.quantity, item.unit, locale, t.tasks.grocery.units)
                : null
            return (
              <Pressable
                key={item.taskId}
                testID={`groceries-off-${item.title}`}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={[item.title, amount, change].filter(Boolean).join(', ')}
                onPress={() => toggle(item.taskId)}
                style={({ pressed }) => [styles.line, pressed && { backgroundColor: tokens.surface2 }]}
              >
                <View
                  style={[
                    styles.box,
                    {
                      borderColor: on ? kitchen.text : tokens.muted,
                      backgroundColor: on ? kitchen.text : 'transparent',
                    },
                  ]}
                >
                  {on ? <UI_ICONS.Check size={14} color={tokens.ground} strokeWidth={3.2} /> : null}
                </View>
                <View
                  style={[
                    styles.lineContent,
                    index > 0 && [styles.separated, { borderTopColor: tokens.hair }],
                  ]}
                >
                  <View style={styles.grow}>
                    <Text style={[styles.body, { color: on ? tokens.ink : tokens.muted }]}>
                      {item.title}
                    </Text>
                    <Text style={[styles.footnote, { color: tokens.muted }]}>{change}</Text>
                  </View>
                  {amount ? (
                    <Text style={[styles.amount, { color: on ? tokens.ink : tokens.muted }]}>
                      {amount}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            )
          })}
        </View>
      </ScrollView>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  content: { gap: SPACE[4], paddingBottom: SPACE[4] },
  card: { borderRadius: RADIUS.card, paddingLeft: SPACE[4], overflow: 'hidden' },
  separated: { borderTopWidth: StyleSheet.hairlineWidth },
  grow: { flex: 1, minWidth: 0 },
  body: { ...TYPE.body },
  footnote: { ...TYPE.footnote },
  line: { flexDirection: 'row', alignItems: 'center', gap: SPACE[3] },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lineContent: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    paddingVertical: 6,
    paddingRight: SPACE[4],
  },
  amount: { ...TYPE.bodyStrong, ...TABULAR },
  footer: { gap: 6, paddingTop: SPACE[2] },
})
