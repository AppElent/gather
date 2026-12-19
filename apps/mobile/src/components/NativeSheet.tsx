import {
  BottomSheetModal,
  BottomSheetView,
} from '@expo/ui/community/bottom-sheet'
import { type ReactNode, useEffect, useRef } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'

import { useI18n } from '../i18n'
import { useShakeToReportBlocker } from '../observability/shake-to-report'
import { UI_ICONS } from '../theme/icons'
import { type ModuleGroup, RADIUS, TYPE, useTokens } from '../theme/tokens'
import { type OpenSheet, openSheet } from './openSheets'

export interface NativeSheetProps {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  leading?: ReactNode
  maxHeight?: number
  /** A bounded scroll body needs to fill an explicit sheet detent. */
  fill?: boolean
  /**
   * The sheet's own colour. `surface` by default; `ground` for a sheet whose
   * content is itself `surface` cards and tiles (the quick-actions sheet).
   */
  background?: 'surface' | 'ground'
  /**
   * A form sheet's bar: Cancel on the left, the title centred, the confirming
   * action on the right in the Module's primary colour (the New list sheet).
   * Replaces the close button; Cancel dismisses exactly as it would.
   */
  confirm?: SheetConfirm
  /**
   * The form sheet's bar with Cancel and the title only, for a sheet whose
   * confirming action is its own button at the bottom (Add to groceries).
   */
  cancelBar?: boolean
  /**
   * The form sheet's bar with the title and Done only, for a sheet whose
   * choices take effect as they are made (Grocery lists, APP-313).
   */
  doneBar?: boolean
  /**
   * A write that must not be interrupted is running (Naar AH's push): Cancel
   * is off and the sheet cannot be dragged away.
   */
  locked?: boolean
}

export interface SheetConfirm {
  label: string
  onPress: () => void
  disabled?: boolean
  busy?: boolean
  /** The Module whose primary button this is. */
  group?: ModuleGroup
  testID?: string
}

/**
 * Gather's small content convention around the platform sheet. The presentation,
 * scrim, drag gesture, detents, keyboard, and dismissal all belong to
 * `@expo/ui`'s native BottomSheetModal.
 */
export function NativeSheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
  leading,
  maxHeight,
  fill = false,
  background = 'surface',
  confirm,
  cancelBar = false,
  doneBar = false,
  locked = false,
}: NativeSheetProps) {
  const ref = useRef<BottomSheetModal>(null)
  const closed = useRef(false)
  const registered = useRef<OpenSheet | null>(null)
  const tokens = useTokens()
  const { t } = useI18n()
  const Close = UI_ICONS.X
  // Presented from the root view controller, like Sentry's report form, so a
  // shake while it is up must not open the form (APP-439).
  useShakeToReportBlocker(true)

  const dismiss = () => ref.current?.dismiss()

  useEffect(() => {
    const modal = ref.current
    modal?.present()
    // Listed while up, so a share can close it before the chooser (APP-618).
    // Read the ref when asked: it can still be empty at mount on Android.
    const sheet = openSheet(() => ref.current?.dismiss())
    registered.current = sheet
    return () => {
      sheet.closed()
      modal?.dismiss()
    }
  }, [])

  const handleDismiss = () => {
    registered.current?.closed()
    if (closed.current) return
    closed.current = true
    onClose()
  }

  return (
    <BottomSheetModal
      ref={ref}
      enablePanDownToClose={!locked}
      enableDynamicSizing={maxHeight === undefined}
      snapPoints={maxHeight ? [`${Math.round(maxHeight * 100)}%`] : undefined}
      onDismiss={handleDismiss}
      backgroundStyle={{ backgroundColor: tokens[background] }}
    >
      <BottomSheetView
        style={[
          styles.content,
          fill && styles.fill,
          { paddingTop: Platform.OS === 'ios' ? 8 : 0 },
        ]}
      >
        {doneBar ? (
          <DoneBar title={title} onDone={dismiss} />
        ) : confirm || cancelBar ? (
          <FormBar
            title={title}
            confirm={confirm}
            onCancel={dismiss}
            locked={locked}
          />
        ) : (
        <View style={styles.heading}>
          {leading}
          <View style={styles.headingText}>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={SHEET_HEADING_MAX_SCALE}
              style={[styles.title, { color: tokens.ink }]}
            >
              {title}
            </Text>
            {subtitle ? (
              <Text
                maxFontSizeMultiplier={SHEET_HEADING_MAX_SCALE}
                style={[styles.subtitle, { color: tokens.muted }]}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.common.actions.close}
            onPress={dismiss}
            hitSlop={12}
            style={({ pressed }) => [
              styles.close,
              { backgroundColor: tokens.surface2 },
              pressed && styles.pressed,
            ]}
          >
            <Close size={18} color={tokens.muted} strokeWidth={2.2} />
          </Pressable>
        </View>
        )}
        {children}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </BottomSheetView>
    </BottomSheetModal>
  )
}

function DoneBar({ title, onDone }: { title: string; onDone: () => void }) {
  const tokens = useTokens()
  const { t } = useI18n()
  return (
    <View style={styles.bar}>
      {/* Room opposite Done, so the title sits in the middle. */}
      <View style={styles.barDoneSpacer} />
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[styles.barTitle, styles.barTitleOpen, { color: tokens.ink }]}
      >
        {title}
      </Text>
      <Pressable
        testID="sheet-done"
        accessibilityRole="button"
        accessibilityLabel={t.actions.done}
        onPress={onDone}
        hitSlop={8}
        style={({ pressed }) => [
          styles.barButton,
          styles.barDone,
          { backgroundColor: tokens.surface2 },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.barConfirm, { color: tokens.ink }]}>
          {t.actions.done}
        </Text>
      </Pressable>
    </View>
  )
}

/**
 * Where a sheet's pinned heading stops growing with the text size: the Cancel
 * and title bar, and the plain title with its close button. Past it the title
 * wraps over four lines and breaks long Dutch words mid-word, leaving little
 * of the sheet to scroll (APP-1796).
 */
const SHEET_HEADING_MAX_SCALE = 1.5

function FormBar({
  title,
  confirm,
  onCancel,
  locked,
}: {
  title: string
  confirm?: SheetConfirm
  onCancel: () => void
  locked: boolean
}) {
  const tokens = useTokens()
  const accent = useTokens(confirm?.group)
  const { t } = useI18n()
  const inert = confirm?.disabled || confirm?.busy
  // Cancel at the largest text sizes would leave the title one letter.
  const maxScale = confirm ? undefined : SHEET_HEADING_MAX_SCALE
  return (
    <View style={styles.bar}>
      <Pressable
        testID="sheet-cancel"
        accessibilityRole="button"
        accessibilityLabel={t.common.actions.cancel}
        accessibilityState={{ disabled: locked }}
        disabled={locked}
        onPress={onCancel}
        hitSlop={8}
        style={({ pressed }) => [
          styles.barButton,
          { backgroundColor: tokens.surface2 },
          locked && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <Text
          maxFontSizeMultiplier={maxScale}
          style={[styles.barLabel, { color: tokens.ink }]}
        >
          {t.common.actions.cancel}
        </Text>
      </Pressable>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        maxFontSizeMultiplier={maxScale}
        style={[
          styles.barTitle,
          confirm ? styles.barTitleShared : styles.barTitleOpen,
          { color: tokens.ink },
        ]}
      >
        {title}
      </Text>
      {confirm ? (
        <Pressable
          testID={confirm.testID}
          accessibilityRole="button"
          accessibilityLabel={confirm.label}
          accessibilityState={{ disabled: inert, busy: confirm.busy }}
          disabled={inert}
          onPress={confirm.onPress}
          hitSlop={8}
          style={({ pressed }) => [
            styles.barButton,
            { backgroundColor: accent.accent },
            inert && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.barConfirm, { color: accent.onAccent }]}>
            {confirm.label}
          </Text>
        </Pressable>
      ) : (
        // Room opposite Cancel so a short title sits in the middle; it gives
        // way first when the title needs the width.
        <View style={styles.barSpacer} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 20 },
  fill: { flex: 1 },
  heading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 14,
  },
  headingText: { flex: 1, gap: 2 },
  title: { ...TYPE.title2, letterSpacing: -0.4 },
  subtitle: { ...TYPE.footnote },
  footer: { paddingTop: 4 },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 16,
  },
  barButton: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barTitle: { ...TYPE.bodyStrong, textAlign: 'center' },
  barTitleShared: { flex: 1 },
  barLabel: { ...TYPE.body },
  barConfirm: { ...TYPE.bodyStrong },
  // Its own width first, so the spacer shrinks before the title does.
  barTitleOpen: { flexGrow: 1, flexShrink: 1 },
  barSpacer: { width: 96, flexShrink: 1000 },
  barDone: { minWidth: 64 },
  barDoneSpacer: { width: 64, flexShrink: 1000 },
})
