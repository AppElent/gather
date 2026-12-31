/**
 * The bar above the iOS decimal keypad, which has no key to leave it: Done,
 * and Next where there is a next field. Android has no such accessory and gets
 * none.
 *
 * The bar is a `KeyboardExtender` from `react-native-keyboard-controller`
 * (APP-755), which React Native 0.88's deprecated `InputAccessoryView` gave way
 * to. It is native: adding or changing it needs a new build, not an update over
 * the air. On iOS 26 the keyboard draws the extender in a glass capsule, so
 * the bar there is transparent; before that it keeps its own surface.
 *
 * `patches/react-native-keyboard-controller@*.patch` sizes the extender with
 * React Native's own window width (APP-2198). The library's width only follows
 * a window resize under a `KeyboardProvider`, which Gather does not mount, so
 * after an iPad rotation or Split View resize Done ended up off-screen. Drop
 * the patch once the library fixes this upstream.
 *
 * Usage: render `accessory` next to the `TextInput` and call `onFocus` and
 * `onBlur` from the field's own. An extender attaches to whichever field
 * begins editing while it is enabled, so each field mounts its own and enables
 * it only while that field has focus.
 *
 * Also pass `key={inputKey}` to the `TextInput`, so a field whose
 * `keyboardType` changes in place remounts with the new keyboard (APP-739).
 * A remount drops focus; a field that is focused then re-focuses through its
 * `autoFocus`, and one without it has to be tapped again, which is rare
 * because the type changes with a sheet or step, not mid-typing.
 */
import { type ReactNode, useCallback, useId, useState } from 'react'
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type TextInputProps,
  View,
} from 'react-native'
import { KeyboardExtender } from 'react-native-keyboard-controller'

import { useI18n } from '../i18n'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../theme/tokens'

/** iOS 26 draws an extender in the keyboard's own glass capsule. */
function keyboardHasGlass() {
  return Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26
}

function KeyboardDoneBar({
  nativeID,
  enabled,
  onNext,
}: {
  nativeID: string
  enabled: boolean
  onNext?: () => void
}) {
  const tokens = useTokens()
  const { t } = useI18n()
  return (
    // The extender is laid out where it is rendered, a screen wide, until it
    // moves into the keyboard; out of the flow it leaves the field its width.
    <View style={styles.holder} pointerEvents="box-none">
    <KeyboardExtender enabled={enabled}>
      <View
        style={[
          styles.accessory,
          keyboardHasGlass()
            ? [styles.inGlass, { backgroundColor: tokens.surface }]
            : {
                backgroundColor: tokens.surface,
                borderTopColor: tokens.hair,
                borderTopWidth: StyleSheet.hairlineWidth,
              },
        ]}
      >
        {onNext ? (
          <Pressable
            testID={`${nativeID}-next`}
            accessibilityRole="button"
            hitSlop={12}
            onPress={onNext}
            style={({ pressed }) => [
              styles.accessoryButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[TYPE.body, { color: tokens.ink }]}>
              {t.actions.next}
            </Text>
          </Pressable>
        ) : (
          <View />
        )}
        <Pressable
          testID={`${nativeID}-done`}
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => Keyboard.dismiss()}
          style={({ pressed }) => [
            styles.accessoryButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>
            {t.actions.done}
          </Text>
        </Pressable>
      </View>
    </KeyboardExtender>
    </View>
  )
}

/**
 * The Done accessory for one field. On iOS with a `decimal-pad` (or other
 * keypad named in `keyboardType` below) `accessory` is the bar, shown while
 * `onFocus` has been called and `onBlur` not since; elsewhere it is null and
 * the two do nothing.
 */
export function useKeyboardDoneBar({
  keyboardType,
  id,
  onNext,
}: {
  keyboardType?: TextInputProps['keyboardType']
  /** A stable id (such as the field's testID); one is generated otherwise. */
  id?: string
  onNext?: () => void
}): {
  accessory: ReactNode
  /** Call from the field's `onFocus`. */
  onFocus: () => void
  /** Call from the field's `onBlur`. */
  onBlur: () => void
  /** A `key` for the `TextInput` that follows `keyboardType`. */
  inputKey: string
} {
  const ownId = useId().replaceAll(':', '')
  const needsBar =
    Platform.OS === 'ios' &&
    (keyboardType === 'decimal-pad' || keyboardType === 'number-pad')
  const inputKey = `keyboard-${keyboardType ?? 'default'}`
  // A remount for a new `keyboardType` may not report a blur, and an extender
  // left enabled would attach to the next field anywhere on screen. So focus
  // is dropped whenever the key changes, and only a new `onFocus` restores it,
  // even when the type changes back (APP-755 review).
  const [focus, setFocus] = useState({ key: inputKey, focused: false })
  if (focus.key !== inputKey) setFocus({ key: inputKey, focused: false })
  const focused = focus.key === inputKey && focus.focused
  const onFocus = useCallback(
    () => setFocus({ key: inputKey, focused: true }),
    [inputKey],
  )
  const onBlur = useCallback(
    () => setFocus((now) => ({ ...now, focused: false })),
    [],
  )
  if (!needsBar) {
    return { accessory: null, onFocus, onBlur, inputKey }
  }
  const nativeID = id ?? `keyboard-done-${ownId}`
  return {
    accessory: (
      <KeyboardDoneBar nativeID={nativeID} enabled={focused} onNext={onNext} />
    ),
    onFocus,
    onBlur,
    inputKey,
  }
}

const styles = StyleSheet.create({
  holder: { position: 'absolute', width: 0, height: 0 },
  // The glass capsule is inset 20 pt from each side while the bar spans the
  // screen beneath it. The bar fills the capsule with the surface colour: the
  // glass alone can be mid-grey behind white labels in dark mode.
  inGlass: {
    marginHorizontal: 20,
    borderRadius: RADIUS.pill,
    borderCurve: 'continuous',
  },
  accessory: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: SIZE.hitMin,
    paddingHorizontal: SPACE[4],
  },
  accessoryButton: {
    paddingVertical: SPACE[2],
    paddingHorizontal: SPACE[1],
  },
  pressed: { opacity: 0.6 },
})
