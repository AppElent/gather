/**
 * A done state (APP-1260): a check in the group's `text` beside the words
 * that say what is finished ("Week planned"). The meal planner's header uses
 * it; Groceries' trip end reuses it (APP-1255).
 *
 * `useDoneMoment` notices the moment something becomes done while the person
 * watches: one success haptic, an announcement for VoiceOver and TalkBack,
 * and the check pops in. A screen that opens already done, or a change of
 * `scope` (another week, another list), is not that moment and stays quiet.
 * Under Reduce Motion the check just appears.
 */
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native'

import { haptics } from '../feedback/haptics'
import { UI_ICONS } from '../theme/icons'
import { type ModuleGroup, useTokens } from '../theme/tokens'

/**
 * Whether `done` just turned true within the same `scope`. Plays the haptic
 * and announces `label` once at that moment; `true` until the scope changes,
 * so the check knows to pop. `done` is `undefined` while the data loads.
 */
export function useDoneMoment(
  done: boolean | undefined,
  scope: string,
  label: string,
) {
  const seen = useRef<{ scope: string; done: boolean } | null>(null)
  const [moment, setMoment] = useState<string | null>(null)
  useEffect(() => {
    // Still loading: nothing to start from yet. Loading another scope drops
    // the old start, so coming back to it starts again.
    if (done === undefined) {
      if (seen.current?.scope !== scope) seen.current = null
      return
    }
    const before = seen.current
    seen.current = { scope, done }
    // The first answer for a scope (on open, or another week) is where it
    // starts, not a change.
    if (!before || before.scope !== scope) {
      setMoment(null)
      return
    }
    if (done && !before.done) {
      haptics.setCompleted()
      AccessibilityInfo.announceForAccessibility(label)
      setMoment(scope)
    }
  }, [done, scope, label])
  return moment === scope && done === true
}

/** The check itself, 18 pt in the group's `text`; `pop` scales it in once. */
export function DoneCheck({
  group,
  pop,
  size = 18,
}: {
  group: ModuleGroup
  pop: boolean
  size?: number
}) {
  const tokens = useTokens()
  const scale = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!pop) return
    let cancelled = false
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || cancelled) return
      scale.setValue(0.4)
      Animated.spring(scale, {
        toValue: 1,
        friction: 5,
        tension: 140,
        useNativeDriver: true,
      }).start()
    })
    return () => {
      cancelled = true
    }
  }, [pop, scale])
  return (
    <View
      testID="done-check"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.wrap}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <UI_ICONS.Check
          size={size}
          color={tokens.tintOf(group).text}
          strokeWidth={2.8}
        />
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
})
