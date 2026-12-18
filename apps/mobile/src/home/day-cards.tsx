/**
 * The household's day on Home (APP-1253, designs/home/home-day_final.md):
 * Tonight on the kitchen wash, and a new Group's setup card. The groceries
 * line is an `InsetRow`.
 */
import { Image } from 'expo-image'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { UI_ICONS } from '../theme/icons'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../theme/tokens'
import { Button } from '../ui/button'
import { ModuleTile, moduleTile } from '../ui/module-tile'

/** Tonight without a photo shows the Meal planner's tile, never a stand-in. */
const MEALS = moduleTile('meal-planner')
/** The photo, as big as a `tile-l`. */
const PHOTO = SIZE.tileL

/** Tonight's planned dinner: one press, to its recipe or the meal itself. */
export function TonightCard({
  title,
  meta,
  imageUrl,
  onPress,
}: {
  title: string
  meta: string
  imageUrl: string | null
  onPress: () => void
}) {
  const tokens = useTokens()
  return (
    <Pressable
      testID="home-tonight"
      accessibilityRole="button"
      accessibilityLabel={[title, meta].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tonight,
        { backgroundColor: tokens.tintOf('kitchen').wash },
        pressed && styles.pressed,
      ]}
    >
      {imageUrl ? (
        <Image
          source={{ uri: imageUrl }}
          style={[styles.photo, { backgroundColor: tokens.surface2 }]}
          contentFit="cover"
          accessibilityIgnoresInvertColors
        />
      ) : MEALS ? (
        <View style={styles.photoColumn}>
          <ModuleTile group={MEALS.group} glyph={MEALS.glyph} size="m" />
        </View>
      ) : null}
      <View style={styles.text}>
        <Text style={[styles.tonightTitle, { color: tokens.ink }]}>
          {title}
        </Text>
        {meta ? (
          <Text style={[styles.meta, { color: tokens.muted }]}>{meta}</Text>
        ) : null}
      </View>
      <UI_ICONS.ChevronRight
        size={17}
        color={tokens.muted}
        strokeWidth={2.2}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  )
}

/** Nothing planned tonight: one sentence and the way to choose. */
export function TonightEmpty({
  label,
  action,
}: {
  label: string
  action: { label: string; onPress: () => void }
}) {
  const tokens = useTokens()
  return (
    <View
      testID="home-tonight"
      style={[
        styles.tonight,
        styles.wrap,
        { backgroundColor: tokens.tintOf('kitchen').wash },
      ]}
    >
      {MEALS ? (
        <ModuleTile group={MEALS.group} glyph={MEALS.glyph} size="m" />
      ) : null}
      <Text style={[styles.sentence, { color: tokens.ink }]}>{label}</Text>
      <Button
        group="kitchen"
        label={action.label}
        onPress={action.onPress}
        testID="home-tonight-choose"
      />
    </View>
  )
}

export interface SetupRow {
  id: string
  title: string
  detail: string
  done: boolean
  onPress: () => void
}

/**
 * A new Group's first steps. Each ticks itself when its data exists; a done
 * step is struck through and no longer pressable. Hide puts the card away for
 * this Member, on every device.
 */
export function SetupCard({
  title,
  progress,
  hide,
  doneLabel,
  rows,
}: {
  title: string
  progress: string
  hide: { label: string; accessibleLabel: string; onHide: () => void }
  doneLabel: string
  rows: readonly SetupRow[]
}) {
  const tokens = useTokens()
  return (
    <View
      testID="home-setup"
      style={[styles.setup, { backgroundColor: tokens.surface }]}
    >
      <View style={styles.setupHeader}>
        <View style={styles.text}>
          <Text
            accessibilityRole="header"
            style={[styles.setupTitle, { color: tokens.ink }]}
          >
            {title}
          </Text>
          <Text style={[styles.meta, { color: tokens.muted }]}>{progress}</Text>
        </View>
        <Pressable
          testID="home-setup-hide"
          accessibilityRole="button"
          accessibilityLabel={hide.accessibleLabel}
          onPress={hide.onHide}
          hitSlop={8}
          style={styles.hide}
        >
          <Text style={[styles.hideText, { color: tokens.ink }]}>
            {hide.label}
          </Text>
        </Pressable>
      </View>
      {rows.map((row, index) => {
        const separator =
          index === 0
            ? null
            : {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: tokens.hair,
              }
        if (row.done) {
          return (
            <View
              key={row.id}
              testID={`home-setup-${row.id}`}
              accessible
              accessibilityLabel={`${row.title}, ${doneLabel}`}
              style={[styles.step, separator]}
            >
              <View style={[styles.check, { backgroundColor: tokens.ink }]}>
                <UI_ICONS.Check size={14} color={tokens.onInk} strokeWidth={3} />
              </View>
              <Text
                style={[styles.stepDone, { color: tokens.muted }]}
              >
                {row.title}
              </Text>
            </View>
          )
        }
        return (
          <Pressable
            key={row.id}
            testID={`home-setup-${row.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${row.title}, ${row.detail}`}
            onPress={row.onPress}
            style={({ pressed }) => [
              styles.step,
              separator,
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.ring, { borderColor: tokens.hairStrong }]} />
            <View style={styles.text}>
              <Text style={[styles.stepTitle, { color: tokens.ink }]}>
                {row.title}
              </Text>
              <Text style={[styles.meta, { color: tokens.muted }]}>
                {row.detail}
              </Text>
            </View>
            <UI_ICONS.ChevronRight
              size={17}
              color={tokens.hairStrong}
              strokeWidth={2.2}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  tonight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: 80,
    padding: SPACE[3],
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  wrap: { flexWrap: 'wrap' },
  pressed: { opacity: 0.7 },
  photo: {
    width: PHOTO,
    height: PHOTO,
    borderRadius: RADIUS.tileL,
    borderCurve: 'continuous',
  },
  photoColumn: {
    width: PHOTO,
    height: PHOTO,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0 },
  tonightTitle: { ...TYPE.bodyStrong },
  meta: { ...TYPE.footnote },
  sentence: { ...TYPE.body, flex: 1, minWidth: 160 },
  setup: {
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
    paddingHorizontal: SPACE[4],
    paddingTop: 14,
    paddingBottom: 6,
    gap: SPACE[1],
  },
  setupHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE[3] },
  setupTitle: { ...TYPE.cardLabel },
  hide: { minHeight: SIZE.hitMin, justifyContent: 'center', paddingHorizontal: SPACE[2] },
  hideText: { ...TYPE.subhead, fontWeight: '600' },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: SIZE.rowMin,
    paddingVertical: 6,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: { width: 24, height: 24, borderRadius: 12, borderWidth: 2 },
  stepTitle: { ...TYPE.subhead },
  stepDone: { ...TYPE.subhead, textDecorationLine: 'line-through', flex: 1 },
})
