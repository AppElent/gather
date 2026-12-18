/**
 * The pieces of cooking from the recipe page (APP-1257, design
 * `designs/recipes/cook_final.md`, variant A): the servings stepper or the
 * multiplier beside the Ingredients heading, rows that check off, a step's
 * timer chips, and the dock that keeps running timers in view.
 *
 * A check-off leaves the row where it is, struck through and muted, because a
 * recipe's order matters; the step's number becomes the check disc.
 */
import {
  COOK_MULTIPLIERS,
  type CookMultiplier,
  type CookTimer,
  MAX_SERVINGS,
  MIN_SERVINGS,
  type StepDuration,
  timerClock,
  timersBySoonest,
} from '@gather/core/recipe-cooking'
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'

import { fmt, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SIZE, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { useInsetSeparator } from '../../ui/inset-list'
import { radioProps } from '../../ui/radio-props'
import { RECIPE_UI_ICONS } from './icons'

export function ServingsStepper({
  value,
  onChange,
}: {
  value: number
  onChange: (value: number) => void
}) {
  const tokens = useTokens('kitchen')
  const { t, locale } = useI18n()
  const words = t.recipes.cook
  const shown = plural(locale, value, words.servings)
  const step = (by: number) =>
    onChange(Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, value + by)))
  return (
    <View
      testID="cook-servings"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={words.servingsLabel}
      accessibilityValue={{ text: shown }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) =>
        step(event.nativeEvent.actionName === 'increment' ? 1 : -1)
      }
      style={[styles.pill, { backgroundColor: tokens.surface2 }]}
    >
      <StepButton
        testID="cook-servings-fewer"
        label={words.fewer}
        glyph="minus"
        disabled={value <= MIN_SERVINGS}
        onPress={() => step(-1)}
      />
      <Text
        testID="cook-servings-value"
        style={[styles.servings, { color: tokens.ink }]}
      >
        {shown}
      </Text>
      <StepButton
        testID="cook-servings-more"
        label={words.more}
        glyph="plus"
        disabled={value >= MAX_SERVINGS}
        onPress={() => step(1)}
      />
    </View>
  )
}

function StepButton({
  testID,
  label,
  glyph,
  disabled,
  onPress,
}: {
  testID: string
  label: string
  glyph: 'minus' | 'plus'
  disabled: boolean
  onPress: () => void
}) {
  const tokens = useTokens('kitchen')
  const Glyph = glyph === 'minus' ? UI_ICONS.Minus : UI_ICONS.Plus
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.step,
        { opacity: disabled ? 0.4 : 1 },
        pressed && { backgroundColor: tokens.hair },
      ]}
    >
      <Glyph size={18} color={tokens.ink} strokeWidth={2.6} />
    </Pressable>
  )
}

/** ½× · 1× · 2×, for a recipe that does not say how many it serves. */
export function MultiplierPicker({
  value,
  onChange,
}: {
  value: CookMultiplier
  onChange: (value: CookMultiplier) => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const words = t.recipes.cook
  const names: Record<CookMultiplier, string> = {
    0.5: words.half,
    1: words.asWritten,
    2: words.double,
  }
  return (
    <View
      testID="cook-multiplier"
      accessibilityRole={Platform.OS === 'android' ? 'radiogroup' : undefined}
      accessibilityLabel={words.amount}
      style={[styles.pill, { backgroundColor: tokens.surface2 }]}
    >
      {COOK_MULTIPLIERS.map((multiplier) => {
        const selected = multiplier === value
        return (
          <Pressable
            key={multiplier}
            testID={`cook-multiplier-${multiplier}`}
            {...radioProps(selected, t.a11y.radioButton)}
            accessibilityLabel={names[multiplier]}
            onPress={() => onChange(multiplier)}
            style={[
              styles.segment,
              selected && { backgroundColor: tokens.surface },
            ]}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: selected ? tokens.ink : tokens.muted },
              ]}
            >
              {multiplier === 0.5 ? '½×' : `${multiplier}×`}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** "Recipe serves 4. Reset", under the heading while servings differ. */
export function WrittenFor({
  servings,
  onReset,
}: {
  servings: number
  onReset: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const words = t.recipes.cook
  return (
    <View style={styles.writtenFor}>
      <Text style={[styles.footnote, { color: tokens.muted }]}>
        {fmt(words.writtenFor, { count: servings })}
      </Text>
      <Pressable
        testID="cook-servings-reset"
        accessibilityRole="button"
        hitSlop={12}
        onPress={onReset}
      >
        <Text style={[styles.footnoteStrong, { color: tokens.accentText }]}>
          {words.reset}
        </Text>
      </Pressable>
    </View>
  )
}

/** A ring before the ingredient, filled and ticked once checked. */
export function CookIngredientRow({
  text,
  done,
  onPress,
  testID,
}: {
  text: string
  done: boolean
  onPress: () => void
  testID: string
}) {
  const tokens = useTokens('kitchen')
  const separator = useInsetSeparator()
  return (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={text}
      android_ripple={{ color: tokens.surface2 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && Platform.OS !== 'android' && { backgroundColor: tokens.surface2 },
      ]}
    >
      <Disc done={done} />
      <View style={[styles.rowText, separator]}>
        <Text style={[styles.body, doneText(done, tokens)]}>{text}</Text>
      </View>
    </Pressable>
  )
}

/**
 * A step: its number in the disc until checked, its text, and a chip per
 * duration under the text. The chips are their own buttons, so a tap on one
 * starts or stops a timer and does not check the step.
 */
export function CookStepRow({
  number,
  text,
  done,
  durations,
  timer,
  now,
  onPress,
  onStart,
  onStop,
}: {
  number: number
  text: string
  done: boolean
  durations: readonly StepDuration[]
  timer: CookTimer | undefined
  now: number
  onPress: () => void
  onStart: (duration: StepDuration) => void
  onStop: () => void
}) {
  const tokens = useTokens('kitchen')
  const { t } = useI18n()
  const words = t.recipes.cook
  const separator = useInsetSeparator()
  return (
    <View>
      <Pressable
        testID={`cook-step-${number}`}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={fmt(words.step, { step: number, text })}
        android_ripple={{ color: tokens.surface2 }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.row,
          pressed &&
            Platform.OS !== 'android' && { backgroundColor: tokens.surface2 },
        ]}
      >
        <Disc done={done} number={number} />
        <View style={[styles.rowText, separator]}>
          <Text style={[styles.body, doneText(done, tokens)]}>{text}</Text>
        </View>
      </Pressable>
      {durations.length ? (
        <View style={styles.chips}>
          {durations.map((duration, chip) => {
            // One timer per step: it belongs to the chip it was started from.
            const mine = timer?.label === duration.label ? timer : undefined
            const left = mine ? mine.endsAt - now : 0
            return (
              <Pressable
                key={`${duration.index}-${duration.label}`}
                testID={`cook-timer-chip-${number}${chip ? `-${chip + 1}` : ''}`}
                accessibilityRole="button"
                accessibilityLabel={
                  mine
                    ? fmt(words.stopTimer, { step: number })
                    : fmt(words.startTimer, { duration: duration.label })
                }
                onPress={() => (mine ? onStop() : onStart(duration))}
                style={({ pressed }) => [
                  styles.chip,
                  mine
                    ? { backgroundColor: tokens.ink }
                    : { backgroundColor: tokens.surface2 },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <RECIPE_UI_ICONS.Timer
                  size={16}
                  color={mine ? tokens.onInk : tokens.ink}
                  strokeWidth={2.2}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                />
                <Text
                  style={[
                    styles.chipLabel,
                    { color: mine ? tokens.onInk : tokens.ink },
                  ]}
                >
                  {mine
                    ? left > 0
                      ? timerClock(left)
                      : words.chipDone
                    : duration.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

/** The check ring: 24 pt for an ingredient, 28 pt holding a step's number. */
function Disc({ done, number }: { done: boolean; number?: number }) {
  const tokens = useTokens('kitchen')
  return (
    <View
      style={[
        styles.disc,
        number ? styles.stepDisc : styles.ingredientDisc,
        { borderColor: tokens.accentText },
        done && { backgroundColor: tokens.accentText },
      ]}
    >
      {done ? (
        <UI_ICONS.Check
          size={15}
          color={tokens.surface}
          strokeWidth={3.2}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      ) : number ? (
        <Text style={[styles.discNumber, { color: tokens.ink }]}>{number}</Text>
      ) : null}
    </View>
  )
}

function doneText(
  done: boolean,
  tokens: { ink: string; muted: string },
): { color: string; textDecorationLine: 'line-through' | 'none' } {
  return {
    color: done ? tokens.muted : tokens.ink,
    textDecorationLine: done ? 'line-through' : 'none',
  }
}

/**
 * Running timers, soonest first, pinned above the bottom of the screen so
 * they stay in view while the cook scrolls. A finished one says so and
 * waits for OK.
 */
export function CookTimerDock({
  timers,
  now,
  title,
  bottom,
  notificationsOff,
  onStop,
}: {
  timers: readonly CookTimer[]
  now: number
  title: string
  bottom: number
  notificationsOff: boolean
  onStop: (step: number) => void
}) {
  const tokens = useTokens('kitchen')
  const tint = tokens.tintOf('kitchen')
  const { t } = useI18n()
  const words = t.recipes.cook
  if (!timers.length) return null
  return (
    <View
      testID="cook-timer-dock"
      accessibilityLabel={words.timers}
      style={[
        styles.dock,
        {
          bottom,
          backgroundColor: tokens.surface,
          borderColor: tokens.hair,
        },
      ]}
    >
      {timersBySoonest(timers).map((timer, index) => {
        const left = timer.endsAt - now
        const finished = left <= 0
        return (
          <View
            key={timer.step}
            style={[
              styles.dockRow,
              index > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: tokens.hair,
              },
            ]}
          >
            <Text
              style={[styles.dockClock, { color: tokens.ink }]}
              accessibilityElementsHidden={!finished}
            >
              {finished ? '0:00' : timerClock(left)}
            </Text>
            <View style={styles.dockText}>
              <Text
                style={[styles.bodyStrong, { color: tokens.ink }]}
                accessibilityLiveRegion={finished ? 'polite' : 'none'}
              >
                {finished
                  ? fmt(words.timerDone, { step: timer.step })
                  : fmt(words.timerStep, { step: timer.step })}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.footnote, { color: tokens.muted }]}
              >
                {title}
              </Text>
            </View>
            {finished ? (
              <Pressable
                testID={`cook-timer-ok-${timer.step}`}
                accessibilityRole="button"
                onPress={() => onStop(timer.step)}
                style={({ pressed }) => [
                  styles.ok,
                  { backgroundColor: tint.fill },
                  pressed && { opacity: 0.8 },
                ]}
              >
                <Text style={[styles.bodyStrong, { color: tint.on }]}>
                  {words.ok}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                testID={`cook-timer-stop-${timer.step}`}
                accessibilityRole="button"
                accessibilityLabel={fmt(words.stopTimer, { step: timer.step })}
                onPress={() => onStop(timer.step)}
                style={({ pressed }) => [
                  styles.stop,
                  pressed && { backgroundColor: tokens.surface2 },
                ]}
              >
                <UI_ICONS.X size={18} color={tokens.muted} strokeWidth={2.4} />
              </Pressable>
            )}
          </View>
        )
      })}
      {notificationsOff ? (
        <View
          style={[
            styles.dockWarn,
            { borderTopColor: tokens.hair },
          ]}
        >
          <Text style={[styles.footnote, { color: tokens.muted }]}>
            {words.notificationsOff}
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={12}
            onPress={() => void Linking.openSettings().catch(() => {})}
          >
            <Text style={[styles.footnoteStrong, { color: tokens.accentText }]}>
              {t.notifications.permission.openSettings}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 2,
    borderRadius: RADIUS.pill,
  },
  step: {
    width: SIZE.hitMin,
    height: 40,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  servings: { ...TYPE.bodyStrong, ...TABULAR, textAlign: 'center' },
  segment: {
    minWidth: SIZE.hitMin,
    height: 40,
    paddingHorizontal: SPACE[2],
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentLabel: { ...TYPE.bodyStrong, ...TABULAR },
  writtenFor: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACE[2],
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACE[3],
    minHeight: SIZE.rowMin,
    paddingLeft: SPACE[4],
  },
  rowText: {
    flex: 1,
    minHeight: SIZE.rowMin,
    justifyContent: 'center',
    paddingVertical: SPACE[2],
    paddingRight: SPACE[4],
  },
  disc: {
    borderRadius: RADIUS.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Level with the first line of text, however many lines follow.
  ingredientDisc: { width: 24, height: 24, marginTop: 14 },
  stepDisc: { width: 28, height: 28, marginTop: 12 },
  discNumber: { ...TYPE.footnoteStrong, ...TABULAR },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE[2],
    // Under the step's text, past the disc.
    paddingLeft: SPACE[4] + 28 + SPACE[3],
    paddingRight: SPACE[4],
    paddingBottom: SPACE[3],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: SIZE.hitMin,
    paddingHorizontal: 14,
    borderRadius: RADIUS.pill,
  },
  chipLabel: { ...TYPE.bodyStrong, ...TABULAR },
  body: { ...TYPE.body },
  bodyStrong: { ...TYPE.bodyStrong },
  footnote: { ...TYPE.footnote },
  footnoteStrong: { ...TYPE.footnoteStrong },
  dock: {
    position: 'absolute',
    left: SPACE[3],
    right: SPACE[3],
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: SIZE.rowMin + 8,
    paddingLeft: SPACE[4],
    paddingRight: SPACE[2],
  },
  dockClock: { ...TYPE.title2, ...TABULAR, minWidth: 64 },
  dockText: { flex: 1, minWidth: 0 },
  ok: {
    minHeight: SIZE.hitMin,
    minWidth: SIZE.hitMin + 12,
    paddingHorizontal: SPACE[4],
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stop: {
    width: SIZE.hitMin,
    height: SIZE.hitMin,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockWarn: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACE[4],
    paddingVertical: SPACE[3],
    gap: SPACE[1],
  },
})
