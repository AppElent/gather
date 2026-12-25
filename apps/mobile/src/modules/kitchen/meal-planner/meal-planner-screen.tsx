/**
 * The week menu (designs/meal-planner §1, ADR-0027): one section per day,
 * Monday first, one row per enabled meal slot. Tap a meal for its sheet, an
 * empty slot for Pick. Hold a meal and drag it onto another day to move it
 * there, or to swap with the meal already in that slot.
 *
 * Holding a row opens its context menu everywhere else in the app
 * (DESIGN_SYSTEM). Here the approved design gives the hold to dragging, and
 * the meal sheet's move grid is the accessible path to the same thing.
 */

import { addDays, mondayStart, parseIsoDate, todayIn } from '@gather/core/civil-date'
import { offerAfterHandover, offerAfterReplace, type ReplacedMeal } from '@gather/core/groceries'
import type { MealSlot } from '@gather/core/meal-planner'
import { busyEvent, clock, daySlots, dinnersPlanned, eatersOf, eatingLabel, mealIn, mealMeta, shareText, shortDate, summaryLine, weekdayName, weekIsPlanned, weekRange } from '@gather/core/week-menu'
import { cardSlots, draftIn, storedWishes, weekEntries } from '@gather/core/week-menu-plan'
import { useAction, useMutation } from 'convex/react'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  type HostInstance,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import {
  Directions,
  Gesture,
  GestureDetector,
  LegacyScrollView as ScrollView,
} from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, type Id } from '../../../convex/api'
import { useQuery } from '../../../convex/queries'
import { haptics } from '../../../feedback/haptics'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../../i18n'
import { shareSheet } from '../../../observability/presented'
import { moduleSettingsRoute } from '../../../settings/module-pages'
import { UI_ICONS } from '../../../theme/icons'
import {
  RADIUS,
  SIZE,
  SPACE,
  TABULAR,
  TYPE,
  useTokens,
} from '../../../theme/tokens'
import { DoneCheck, useDoneMoment } from '../../../ui/done-state'
import { InsetList, InsetRow } from '../../../ui/inset-list'
import { MenuView } from '../../../ui/menu'
import { ModuleHeaderButtons } from '../../../ui/module-header-buttons'
import { moduleTile } from '../../../ui/module-tile'
import { washScreenOptions } from '../../../ui/screen-header'
import { revealOffset } from '../../../ui/scroll-to-view'
import { isAccessibilityTextSize } from '../../../ui/text-scale'
import { useUndoToast } from '../../../ui/undo-toast'
import { WashHeader } from '../../../ui/wash-header'
import { type ModulePath, moduleHref } from '../../moduleDestination'
import { dayLinkKey, useDayLink } from './day-link'
import { type GroceriesOffMeal, GroceriesOffSheet } from './groceries-off-sheet'
import { MealGroceriesSheet } from './meal-groceries-sheet'
import { MealSheet } from './meal-sheet'
import { OpenEvenings } from './open-evenings'
import { EmptyThumb, GroceriesPill, MealThumb, MemberCoins } from './parts'
import { PickSheet } from './pick-sheet'
import { type PlanOutcome, PlanSheet } from './plan-sheet'
import { DraftCard, ProposalBar, ProposalCard } from './proposal'
import { slotKey, toastClearance, useProposalBar } from './proposal-bar'
import { SwapSheet } from './swap-sheet'
import { useGroupWeek } from './use-group-week'
import type { Draft, PlannedMeal, WeekData } from './week'
import { WeekGroceriesSheet } from './week-groceries-sheet'

/** Eetvoorkeuren, from the bar menu and the button beside Boodschappen. */
const PREFERENCES_PATH: ModulePath = '/all/meal-planner/settings'

/** The width iOS keeps for its back swipe at the left edge. */
const EDGE_SWIPE = 24

/** How far the proposal bar floats over the safe area. */
const PROPOSAL_BAR_GAP = SPACE[3]

type Sheet =
  | { kind: 'meal'; id: Id<'plannedDinners'> }
  | {
      kind: 'pick'
      date: string
      slot: MealSlot
      /** Something else: the meal Pick replaces, keeping its servings. */
      replacing?: Id<'plannedDinners'>
      /** The replaced dish, whose groceries are offered after (APP-2021). */
      offer?: GroceriesOffMeal
      /**
       * From Choose yourself over what Kies left (APP-2023): the dish before
       * Kies, and the dish Kies left (`holds`), for Pick to settle which
       * groceries to offer. Over a proposal there was no dish before Kies.
       */
      handed?: { meal?: GroceriesOffMeal; holds: string }
    }
  /** The week's ingredients onto the grocery list (APP-321). */
  | { kind: 'groceries' }
  /** One meal's Recipe onto the grocery list, at its servings (APP-421). */
  | {
      kind: 'meal-groceries'
      recipeId: string
      servings: number
      meal: { id: string; title: string; date: string }
    }
  /** Plan mijn week's start sheet (APP-319); `only` from "Plan these" (APP-1260). */
  | { kind: 'plan'; only?: string[] }
  /** Iets anders and Nieuw idee for one slot (APP-320). */
  | {
      kind: 'swap'
      date: string
      slot: MealSlot
      /** The planned meal it replaces; none on a proposal's draft slot. */
      replacing?: Id<'plannedDinners'>
      current?: { title: string; prepMinutes?: number }
      offer?: GroceriesOffMeal
    }
  /** Which of a removed or swapped dinner's groceries go too (APP-2021). */
  | { kind: 'groceries-off'; meal: GroceriesOffMeal }

interface Drag {
  meal: PlannedMeal
  /** The lifted row's place in the screen root, for the floating copy. */
  top: number
  height: number
  /** Each day section's top and height in the window. */
  days: Map<string, { y: number; height: number }>
}

/** A planned meal as the groceries prompt asks about it: its id and dish. */
function offerFor(meal: PlannedMeal): GroceriesOffMeal {
  return { id: meal._id, dish: meal.dish, title: meal.title }
}

export function MealPlannerScreen() {
  const { group } = useGroup()
  const { t, locale } = useI18n()
  const words = t.mealPlanner
  const tokens = useTokens('kitchen')
  // At the accessibility sizes the words need the whole row.
  const screenSize = useWindowDimensions()
  const bare = isAccessibilityTextSize(screenSize.fontScale)
  // An iPhone SE: an inline title, the wash's summary without its tile, and
  // Plan my week, Groceries and Preferences in one row, so three days sit
  // above the fold (APP-2123).
  const short = screenSize.height < SHORT_SCREEN && !bare
  // There at a larger text size too: tighter gaps and the controls' words
  // grow less (APP-2174).
  const tight = isTight(screenSize)
  const insets = useSafeAreaInsets()
  // iOS rests the content below the see-through header and its expanded large
  // title, at offset -restInset: offset 0 already hides the content's top
  // under the header (APP-1871). The header shrinks as the title collapses,
  // so the tallest height it reported is the rest.
  const headerHeight = useHeaderHeight()
  const restInset = useRef(0)
  if (Platform.OS === 'ios')
    restInset.current = Math.max(restInset.current, headerHeight)
  const viewport = useRef(screenSize.height)
  // A jump that collapses the large title moves the content by the title's
  // height; the first scroll event after it puts the day back. Should that
  // event come before the collapse, the header's new height runs the reveal
  // again.
  const settling = useRef<number | null>(null)
  // The day a link opened on, kept in view until the reader scrolls or turns
  // the week: the header reports its full height only after the days are
  // laid out, and each new height runs the reveal again.
  const reveal = useRef<{ top: number; bottom: number } | null>(null)
  const stopReveal = useCallback(() => {
    reveal.current = null
    settling.current = null
  }, [])
  const tile = moduleTile('meal-planner')
  // Eten vanavond opens the planner on tonight (APP-1261): that day's week,
  // scrolled to the day once it is laid out. Home's Tonight adds the meal,
  // whose sheet then opens over it (APP-1253).
  // Each link carries a new `link` (`plannerDayParams`), so a repeat link for
  // the same day turns back to its week and shows it again (APP-1883).
  const { day, meal, link } = useLocalSearchParams<{
    day?: string
    meal?: string
    link?: string
  }>()
  const openDay = typeof day === 'string' && parseIsoDate(day) ? day : undefined
  const openLink = typeof link === 'string' ? link : undefined
  const dayKey = dayLinkKey(openDay, openLink)
  const [weekStart, setWeekStart] = useGroupWeek(openDay)
  const [seenDay, setSeenDay] = useState(dayKey)
  if (seenDay !== dayKey) {
    setSeenDay(dayKey)
    if (openDay) setWeekStart(mondayStart(openDay))
  }
  const contentTop = useRef(0)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  /** Closes `of` only if it is still the sheet shown: a late close leaves a newer one. */
  const closeOnly = (of: Sheet) => () => setSheet((current) => (current === of ? null : current))
  // A sheet that hands over to the groceries prompt may report its own
  // dismissal after the prompt took its place: only its own kind closes.
  const closeIf = (kind: Sheet['kind']) => () =>
    setSheet((current) => (current?.kind === kind ? null : current))
  // A removal or swap can finish after the person opened another sheet: the
  // groceries prompt then waits until that sheet closes, so it never takes
  // the place of (and the draft in) something else (APP-2021).
  const sheetNow = useRef(sheet)
  sheetNow.current = sheet
  const [waitingOffer, setWaitingOffer] = useState<GroceriesOffMeal | null>(null)
  /** Asks about `meal`'s groceries, in place of the very sheet `from` that let it go, if still open. */
  const offerGroceries = (meal: GroceriesOffMeal, from?: Sheet) => {
    const current = sheetNow.current
    if (!current || current === from) setSheet({ kind: 'groceries-off', meal })
    else setWaitingOffer(meal)
  }
  useEffect(() => {
    if (sheet || !waitingOffer) return
    setSheet({ kind: 'groceries-off', meal: waitingOffer })
    setWaitingOffer(null)
  }, [sheet, waitingOffer])
  /**
   * Once another dish holds its place, the old dish's groceries are offered
   * (APP-2021): the one the server says it replaced (APP-2023).
   */
  const offerAfter = (
    offer: GroceriesOffMeal | undefined,
    dish: string,
    was: ReplacedMeal | null,
    from: Sheet,
    undo?: GroceriesOffMeal['undo'],
  ) => {
    const meal = offerAfterReplace(offer, dish, was)
    if (meal) offerGroceries({ ...meal, undo }, from)
  }
  /** The meal shown, or over a proposal the dinner a Kies put there: `was` names its dish. */
  const shownOr = (shown: GroceriesOffMeal | undefined, id: Id<'plannedDinners'> | undefined) =>
    shown ?? (id ? { id, dish: '', title: '' } : undefined)
  const openMeal = typeof meal === 'string' && meal ? meal : undefined
  const mealKey = openMeal ? `${openMeal}#${openLink ?? ''}` : undefined
  const [seenMeal, setSeenMeal] = useState<string | undefined>(undefined)
  if (mealKey !== seenMeal) {
    setSeenMeal(mealKey)
    if (openMeal)
      setSheet({ kind: 'meal', id: openMeal as Id<'plannedDinners'> })
  }
  const from = weekStart
  const to = addDays(weekStart, 6)
  const data = useQuery(api.mealPlan.week, {
    groupSlug: group.slug,
    from,
    to,
  })
  const move = useMutation(api.mealPlan.move)
  const draftList = useQuery(api.mealPlanDrafts.list, {
    groupSlug: group.slug,
    weekStart,
  })
  const drafts = draftList ?? []
  const acceptDraft = useMutation(api.mealPlanDrafts.accept)
  const acceptAll = useMutation(api.mealPlanDrafts.acceptAll)
  const discard = useMutation(api.mealPlanDrafts.discard)
  const regenerate = useAction(api.mealPlanDrafts.regenerate)
  // The bar, the all-saved tail and "net overgenomen" (`proposal-bar.ts`).
  const {
    showBar,
    fallback,
    justAccepted,
    startAccept,
    close: closeProposal,
  } = useProposalBar(weekStart, drafts)
  const [barHeight, setBarHeight] = useState(0)
  const { show: showToast, toast } = useUndoToast(
    toastClearance(showBar, barHeight, PROPOSAL_BAR_GAP),
  )
  const [regenerating, setRegenerating] = useState<string | null>(null)
  const [accepting, setAccepting] = useState(false)
  // The open evenings the person unfolded, for this week only (APP-1260).
  const [unfolded, setUnfolded] = useState<{ week: string; dates: string[] }>({
    week: weekStart,
    dates: [],
  })
  const today = todayIn(group.timeZone)
  const entries = useMemo(() => {
    if (!data) return []
    const expanded = new Set(unfolded.week === weekStart ? unfolded.dates : [])
    // A link to a day shows that day, never a folded row.
    if (openDay) expanded.add(openDay)
    return weekEntries(data, drafts, weekStart, today, expanded)
  }, [data, drafts, weekStart, today, unfolded, openDay])
  const unfold = (date: string) =>
    setUnfolded((current) => ({
      week: weekStart,
      dates: [...(current.week === weekStart ? current.dates : []), date],
    }))
  const firstDay = entries.find((entry) => entry.kind === 'day')

  const goWeek = useCallback(
    (step: number) => {
      // The revealed day belongs to the week being left.
      stopReveal()
      setWeekStart((start) => addDays(start, step * 7))
    },
    [setWeekStart, stopReveal],
  )
  // A fling across the week turns it, like the round buttons. Vertical
  // scrolling is untouched: a fling only fires on a horizontal flick.
  const fling = useMemo(
    () =>
      Gesture.Race(
        Gesture.Fling()
          .runOnJS(true)
          .direction(Directions.LEFT)
          .onStart(() => goWeek(1)),
        Gesture.Fling()
          .runOnJS(true)
          .direction(Directions.RIGHT)
          // A swipe from the very edge is the system's back gesture.
          .hitSlop({ left: -EDGE_SWIPE })
          .onStart(() => goWeek(-1)),
      ),
    [goWeek],
  )

  // Dragging a meal between days. The lifted row is drawn again, floating,
  // over the screen, because the inset list clips what leaves its corners.
  const rootRef = useRef<HostInstance>(null)
  const scrollRef = useRef<ScrollView>(null)
  // Whether the list is away from rest, by a reveal or the reader's drag: a
  // day in view at rest then jumps back to rest (APP-1880).
  const revealed = useRef(false)
  const revealDay = () => {
    const day = reveal.current
    if (!day) return
    const offset = revealOffset({
      ...day,
      viewport: viewport.current,
      header: restInset.current,
      // Inside the tabs the bottom inset is the tab bar.
      footer: insets.bottom,
    })
    // In view at rest: undo a jump made with a header still too short.
    if (offset === null && !revealed.current) return
    const y = offset ?? -restInset.current
    revealed.current = offset !== null
    settling.current = y
    scrollRef.current?.scrollTo({ y, animated: false })
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: the header's height arriving is the trigger
  useEffect(revealDay, [headerHeight])
  const dayLayout = useDayLink(openDay, openLink, `${group.slug}/${weekStart}`, ({ y, height }) => {
    const top = contentTop.current + y
    reveal.current = { top, bottom: top + height }
    revealDay()
  })
  const dayRefs = useRef(new Map<string, HostInstance | null>())
  const rowRefs = useRef(new Map<string, HostInstance | null>())
  const lift = useRef(new Animated.Value(0)).current
  const [drag, setDrag] = useState<Drag | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const live = useRef({ drag, hover, data })
  live.current = { drag, hover, data }

  const dropTarget = (meal: PlannedMeal, date: string | null) => {
    const week = live.current.data
    if (!week || !date || date === meal.date) return null
    return daySlots(week.preferences, date, week.meals).includes(meal.slot)
      ? date
      : null
  }

  const handlers = useRef({
    begin: (_meal: PlannedMeal) => {},
    move: (_dy: number, _y: number) => {},
    end: (_commit: boolean) => {},
  })
  // Measuring answers later; a finger lifted before then is not a drag.
  const pressing = useRef(false)
  handlers.current = {
    begin: (meal) => {
      const root = rootRef.current
      const row = rowRefs.current.get(meal._id)
      if (!root || !row) return
      pressing.current = true
      root.measureInWindow((_rx, rootY) => {
        row.measureInWindow((_x, y, _w, height) => {
          if (!pressing.current) return
          const bounds = new Map<string, { y: number; height: number }>()
          for (const [date, view] of dayRefs.current)
            view?.measureInWindow((_dx, dy, _dw, dh) =>
              bounds.set(date, { y: dy, height: dh }),
            )
          lift.setValue(0)
          setDrag({ meal, top: y - rootY, height, days: bounds })
          setHover(meal.date)
          haptics.selectionChanged()
        })
      })
    },
    move: (dy, y) => {
      lift.setValue(dy)
      const current = live.current.drag
      if (!current) return
      let over: string | null = null
      for (const [date, box] of current.days)
        if (y >= box.y && y <= box.y + box.height) over = date
      if (over && over !== live.current.hover) {
        setHover(over)
        haptics.selectionChanged()
      }
    },
    end: (commit) => {
      pressing.current = false
      const current = live.current.drag
      const target =
        current && commit ? dropTarget(current.meal, live.current.hover) : null
      setDrag(null)
      setHover(null)
      lift.setValue(0)
      if (!current || !target) return
      move({
        groupSlug: group.slug,
        id: current.meal._id,
        date: target,
        slot: current.meal.slot,
      })
        .then(() => haptics.itemSaved())
        .catch(() => {
          haptics.actionFailed()
          showToast({ message: words.failed })
        })
    },
  }

  const count = data
    ? dinnersPlanned(data, weekStart)
    : { planned: 0, total: 0 }
  const weekPlanned = weekIsPlanned(count)
  // Filling the last open dinner while watching: one haptic, the check pops.
  const popDone = useDoneMoment(
    data ? weekPlanned : undefined,
    `${group.slug}/${weekStart}`,
    words.weekPlanned,
  )
  const memberCount = data?.members.length ?? 0
  const dragTarget = drag ? dropTarget(drag.meal, hover) : null

  const share = () => {
    if (!data) return
    shareSheet({ message: shareText(data, weekStart, words, locale) }).catch(
      () => {},
    )
  }
  const openPreferences = () => {
    router.push(moduleHref(PREFERENCES_PATH))
  }

  const proposalWords = words.proposal
  const onAcceptDraft = (draft: Draft) => {
    const accepted = startAccept()
    acceptDraft({ groupSlug: group.slug, id: draft._id })
      .then((result) => {
        if (result === 'planned') {
          haptics.itemSaved()
          accepted([slotKey(draft)])
          return
        }
        accepted([])
        haptics.actionFailed()
        showToast({
          message: result === 'taken' ? proposalWords.taken : proposalWords.gone,
        })
      })
      .catch(() => {
        accepted([])
        haptics.actionFailed()
        showToast({ message: words.failed })
      })
  }
  const onAcceptAll = () => {
    const accepted = startAccept()
    setAccepting(true)
    acceptAll({ groupSlug: group.slug, weekStart })
      .then((result) => {
        haptics.itemSaved()
        // Only the slots the server planned say "net overgenomen".
        accepted(result.slots.map(slotKey))
        // `skipped` counts only drafts the bar counted.
        if (result.skipped > 0)
          showToast({ message: plural(locale, result.skipped, proposalWords.skipped) })
      })
      .catch(() => {
        accepted([])
        haptics.actionFailed()
        showToast({ message: words.failed })
      })
      .finally(() => setAccepting(false))
  }
  const onDiscard = () => {
    discard({ groupSlug: group.slug, weekStart })
      .then(() => {
        haptics.selectionChanged()
        closeProposal()
        showToast({ message: proposalWords.discarded })
      })
      .catch(() => {
        haptics.actionFailed()
        showToast({ message: words.failed })
      })
  }
  // The server asks with the wishes the proposal keeps (APP-679).
  const onRegenerate = (draft: Draft) => {
    setRegenerating(draft._id)
    regenerate({
      groupSlug: group.slug,
      id: draft._id,
      locale,
    })
      .then((result) => {
        if (result.status === 'limit') {
          haptics.actionFailed()
          setSheet({ kind: 'plan' })
          return
        }
        // `empty`: the slot was filled or turned off meanwhile.
        if (result.status === 'none' || result.status === 'empty') {
          showToast({
            message: fmt(proposalWords.regenerateNone, {
              day: weekdayName(draft.date, locale).toLocaleLowerCase(locale),
            }),
          })
          return
        }
        haptics.itemSaved()
      })
      .catch(() => {
        haptics.actionFailed()
        showToast({ message: words.failed })
      })
      .finally(() => setRegenerating(null))
  }
  const onPlanned = (outcome: PlanOutcome) => {
    if (outcome.status === 'empty') showToast({ message: words.plan.empty })
    // Nothing fitted: the open proposal, if any, stays as it was.
    else if (outcome.count === 0) showToast({ message: words.plan.nothingFits })
    else {
      closeProposal()
      stopReveal()
      scrollRef.current?.scrollTo({ y: -restInset.current, animated: true })
    }
  }

  return (
    <View ref={rootRef} collapsable={false} style={styles.root}>
      <Stack.Screen
        options={{
          ...washScreenOptions(t.modules.byId['meal-planner'].label, !short),
          // iOS 26 pops on a swipe anywhere; here a sideways swipe changes the
          // week, so only the edge swipe goes back.
          fullScreenGestureEnabled: false,
          headerRight: () => (
            <ModuleHeaderButtons
              testID="meal-planner"
              moduleLabel={t.modules.byId['meal-planner'].label}
              settingsHref={moduleSettingsRoute('meal-planner', 'all')}
              before={
            <MenuView
              testID="meal-planner-menu"
              actions={[
                {
                  id: 'share',
                  title: words.share,
                  image: 'square.and.arrow.up' as const,
                },
              ]}
              onPressAction={({ nativeEvent }) => {
                if (nativeEvent.event === 'share') share()
              }}
            >
              <View
                accessible
                accessibilityRole="button"
                accessibilityLabel={words.more}
                style={styles.headerButton}
              >
                <UI_ICONS.Ellipsis
                  size={22}
                  color={tokens.ink}
                  strokeWidth={2.2}
                />
              </View>
            </MenuView>
              }
            />
          ),
        }}
      />
      <GestureDetector gesture={fling}>
        <ScrollView
          ref={scrollRef}
          testID="meal-planner-scroll"
          contentInsetAdjustmentBehavior="automatic"
          scrollEnabled={drag === null}
          // The rest position sits above offset 0 (`restInset`).
          scrollToOverflowEnabled
          scrollEventThrottle={16}
          onScroll={(event) => {
            const target = settling.current
            if (target === null) return
            settling.current = null
            if (Math.abs(event.nativeEvent.contentOffset.y - target) > 1)
              scrollRef.current?.scrollTo({ y: target, animated: false })
          }}
          onScrollBeginDrag={() => {
            stopReveal()
            revealed.current = true
          }}
          onScrollToTop={stopReveal}
          onLayout={(event) => {
            viewport.current = event.nativeEvent.layout.height
          }}
          style={{ backgroundColor: tokens.ground }}
          contentContainerStyle={{
            paddingBottom: insets.bottom + (showBar ? 168 : 72),
          }}
        >
          {tile ? (
            <WashHeader
              compact={short}
              group={tile.group}
              glyph={tile.glyph}
              summary={{
                count: summaryLine(count, words),
                icon: weekPlanned ? (
                  <DoneCheck group="kitchen" pop={popDone} />
                ) : undefined,
                scope: data
                  ? plural(locale, memberCount, words.people)
                  : undefined,
              }}
            />
          ) : null}
          <View
            style={[
              styles.content,
              short && styles.contentShort,
              tight && styles.contentTight,
            ]}
            onLayout={(event) => {
              contentTop.current = event.nativeEvent.layout.y
            }}
          >
            <View style={styles.weekRow}>
              <RoundButton
                label={words.previousWeek}
                testID="meal-planner-previous"
                onPress={() => goWeek(-1)}
              >
                <UI_ICONS.ChevronLeft
                  size={20}
                  color={tokens.ink}
                  strokeWidth={2.2}
                />
              </RoundButton>
              <View
                accessible
                accessibilityRole="header"
                accessibilityLabel={fmt(words.weekLabel, {
                  range: weekRange(weekStart, locale),
                })}
                style={[styles.weekPill, { backgroundColor: tokens.surface }]}
              >
                <Text
                  testID="meal-planner-week"
                  maxFontSizeMultiplier={short ? SHORT_CONTROL_TEXT : 2}
                  style={[styles.weekText, { color: tokens.ink }]}
                >
                  {weekRange(weekStart, locale)}
                </Text>
              </View>
              <RoundButton
                label={words.nextWeek}
                testID="meal-planner-next"
                onPress={() => goWeek(1)}
              >
                <UI_ICONS.ChevronRight
                  size={20}
                  color={tokens.ink}
                  strokeWidth={2.2}
                />
              </RoundButton>
            </View>

            <View style={short ? styles.actions : styles.stack}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={words.plan.open}
                testID="meal-planner-plan"
                disabled={!data}
                onPress={() => setSheet({ kind: 'plan' })}
                style={({ pressed }) => [
                  styles.pill,
                  short && styles.grow,
                  { backgroundColor: tokens.accent },
                  pressed && styles.pressed,
                ]}
              >
                <UI_ICONS.Spark
                  size={18}
                  color={tokens.onAccent}
                  strokeWidth={2}
                />
                <Text
                  maxFontSizeMultiplier={short ? SHORT_CONTROL_TEXT : 2}
                  style={[styles.pillLabel, { color: tokens.onAccent }]}
                >
                  {words.plan.open}
                </Text>
              </Pressable>
              <View style={styles.actions}>
                {short ? (
                  <RoundButton
                    label={words.groceries}
                    testID="meal-planner-groceries"
                    disabled={!data}
                    onPress={() => setSheet({ kind: 'groceries' })}
                    size={SIZE.hitMin}
                  >
                    <UI_ICONS.Cart
                      size={18}
                      color={tokens.ink}
                      strokeWidth={2}
                    />
                  </RoundButton>
                ) : (
                  <GroceriesPill
                    label={words.groceries}
                    disabled={!data}
                    onPress={() => setSheet({ kind: 'groceries' })}
                  />
                )}
                <RoundButton
                  label={words.preferences}
                  testID="meal-planner-preferences"
                  onPress={openPreferences}
                  size={SIZE.hitMin}
                >
                  <UI_ICONS.Sliders
                    size={18}
                    color={tokens.ink}
                    strokeWidth={2}
                  />
                </RoundButton>
              </View>
            </View>

            {data && (drafts.length > 0 || showBar) ? (
              <ProposalCard fallback={fallback} />
            ) : null}

            {data
              ? entries.map((entry) => {
                  if (entry.kind === 'open')
                    return (
                      <OpenEvenings
                        key={`open-${entry.dates[0]}`}
                        dates={entry.dates}
                        onShow={unfold}
                        onPlan={() => setSheet({ kind: 'plan', only: entry.dates })}
                      />
                    )
                  const { date } = entry
                  return (
                  <View
                    key={date}
                    ref={(view) => {
                      dayRefs.current.set(date, view)
                    }}
                    collapsable={false}
                    onLayout={(event) => {
                      const { y, height } = event.nativeEvent.layout
                      dayLayout(date, { y, height })
                    }}
                  >
                    <Day
                      date={date}
                      data={data}
                      whoEats={firstDay?.kind === 'day' && firstDay.date === date}
                      target={dragTarget === date}
                      dragging={drag?.meal._id ?? null}
                      rowRef={(id, view) => rowRefs.current.set(id, view)}
                      onDrag={handlers}
                      onOpen={(meal) => setSheet({ kind: 'meal', id: meal._id })}
                      onPick={(slot) => setSheet({ kind: 'pick', date, slot })}
                      onSwap={(draft) =>
                        setSheet({
                          kind: 'swap',
                          date: draft.date,
                          slot: draft.slot,
                          current: { title: draft.title, prepMinutes: draft.prepMinutes },
                        })
                      }
                      drafts={drafts}
                      justAccepted={justAccepted}
                      regenerating={regenerating}
                      onAcceptDraft={onAcceptDraft}
                      onRegenerate={onRegenerate}
                    />
                  </View>
                  )
                })
              : null}

            {data && data.meals.length > 0 ? (
              <Text style={[styles.footnote, { color: tokens.muted }]}>
                {words.dragHint}
              </Text>
            ) : null}
          </View>
        </ScrollView>
      </GestureDetector>

      {drag ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.ghost,
            {
              top: drag.top,
              minHeight: drag.height,
              backgroundColor: tokens.surface,
              shadowColor: tokens.ink,
              transform: [{ translateY: lift }],
            },
          ]}
        >
          {bare ? null : (
            <MealThumb
              imageUrl={drag.meal.imageUrl}
              quick={!drag.meal.recipeId}
              title={drag.meal.title}
            />
          )}
          <View style={styles.ghostText}>
            <Text style={[styles.slotLabel, { color: tokens.muted }]}>
              {words.slots[drag.meal.slot]}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.mealTitle, { color: tokens.ink }]}
            >
              {drag.meal.title}
            </Text>
          </View>
        </Animated.View>
      ) : null}

      {showBar ? (
        <ProposalBar
          pending={drafts.length}
          bottom={insets.bottom + PROPOSAL_BAR_GAP}
          onHeight={setBarHeight}
          busy={accepting}
          onDiscard={onDiscard}
          onAcceptAll={onAcceptAll}
          onGroceries={() => {
            closeProposal()
            setSheet({ kind: 'groceries' })
          }}
          onDone={closeProposal}
        />
      ) : null}

      {data && sheet?.kind === 'plan' ? (
        <PlanSheet
          key={`${weekStart}-${sheet.only?.join(',') ?? 'week'}`}
          weekStart={weekStart}
          data={data}
          stored={storedWishes(drafts)}
          only={sheet.only}
          onClose={() => setSheet(null)}
          onPlanned={onPlanned}
          onChooseYourself={(date, slot) => setSheet({ kind: 'pick', date, slot })}
          onPreferences={() => {
            setSheet(null)
            openPreferences()
          }}
        />
      ) : null}
      {data && sheet?.kind === 'meal' ? (
        <MealSheet
          key={sheet.id}
          id={sheet.id}
          data={data}
          weekStart={weekStart}
          onClose={closeIf('meal')}
          onSomethingElse={(meal) =>
            setSheet({
              kind: 'swap',
              date: meal.date,
              slot: meal.slot,
              replacing: meal._id,
              current: { title: meal.title, prepMinutes: meal.prepMinutes },
              offer: offerFor(meal),
            })
          }
          onRemoved={(meal) => offerGroceries(meal, sheet)}
          onGroceries={(meal, servings) =>
            meal.recipeId &&
            setSheet({
              kind: 'meal-groceries',
              recipeId: meal.recipeId,
              servings,
              meal: { id: meal._id, title: meal.title, date: meal.date },
            })
          }
          showToast={showToast}
        />
      ) : null}
      {sheet?.kind === 'meal-groceries' ? (
        <MealGroceriesSheet
          key={sheet.recipeId}
          recipeId={sheet.recipeId}
          servings={sheet.servings}
          meal={sheet.meal}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {data && sheet?.kind === 'pick' ? (
        <PickSheet
          key={`${sheet.date}-${sheet.slot}`}
          date={sheet.date}
          slot={sheet.slot}
          replacing={sheet.replacing}
          week={data}
          onClose={closeIf('pick')}
          onReplaced={(dish, was) => {
            const { handed } = sheet
            if (!handed?.meal) {
              // Over a proposal: only a member's dish that Pick replaced.
              if (handed && was?.dish === handed.holds) return
              return offerAfter(shownOr(sheet.offer, sheet.replacing), dish, was, sheet)
            }
            const meal = offerAfterHandover(handed.meal, handed.holds, dish, was)
            // Pick's dish is in the slot now: the swap's Undo has nothing left to undo.
            if (meal) offerGroceries({ ...meal, undo: undefined }, sheet)
          }}
          onLeft={() => {
            if (sheet.handed?.meal) offerGroceries(sheet.handed.meal, sheet)
          }}
          onFailed={() => showToast({ message: words.failed })}
        />
      ) : null}
      {data && sheet?.kind === 'swap' ? (
        <SwapSheet
          key={`${sheet.date}-${sheet.slot}`}
          date={sheet.date}
          slot={sheet.slot}
          replacing={sheet.replacing}
          current={sheet.current}
          data={data}
          onClose={closeIf('swap')}
          onChooseYourself={(replacedBy, was, inSlot, undo) => {
            // Another dish already took the meal's place: Pick settles which
            // groceries to offer once its own write says what it replaced.
            const handedOffer =
              replacedBy !== undefined
                ? offerAfterReplace(shownOr(sheet.offer, inSlot), replacedBy, was ?? null)
                : null
            setSheet({
              kind: 'pick',
              date: sheet.date,
              slot: sheet.slot,
              replacing: inSlot,
              offer: handedOffer ? undefined : sheet.offer,
              ...(replacedBy && (handedOffer || !sheet.offer)
                ? { handed: { meal: handedOffer ? { ...handedOffer, undo } : undefined, holds: replacedBy } }
                : {}),
            })
          }}
          onReplaced={(dish, was, meal, undo) =>
            offerAfter(shownOr(sheet.offer, meal), dish, was, sheet, undo)
          }
          onSaved={(message) => showToast({ message })}
        />
      ) : null}
      {sheet?.kind === 'groceries-off' ? (
        <GroceriesOffSheet
          key={`${sheet.meal.id}-${sheet.meal.dish}`}
          meal={sheet.meal}
          onClose={closeOnly(sheet)}
          onDone={(message, undo) =>
            showToast({ message, ...(undo ? { undo: { label: words.undo, onPress: undo } } : {}) })
          }
        />
      ) : null}
      {data && sheet?.kind === 'groceries' ? (
        <WeekGroceriesSheet
          key={weekStart}
          data={data}
          weekStart={weekStart}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {toast}
    </View>
  )
}

function Day({
  date,
  data,
  whoEats,
  target,
  dragging,
  rowRef,
  onDrag,
  onOpen,
  onPick,
  onSwap,
  drafts,
  justAccepted,
  regenerating,
  onAcceptDraft,
  onRegenerate,
}: {
  date: string
  data: WeekData
  /** The first day shown carries the coins' "Who eats" caption (APP-1260). */
  whoEats: boolean
  target: boolean
  dragging: string | null
  rowRef: (id: string, view: HostInstance | null) => void
  onDrag: React.RefObject<{
    begin: (meal: PlannedMeal) => void
    move: (dy: number, y: number) => void
    end: (commit: boolean) => void
  }>
  onOpen: (meal: PlannedMeal) => void
  onPick: (slot: MealSlot) => void
  /** Iets anders on a proposal's draft. */
  onSwap: (draft: Draft) => void
  drafts: readonly Draft[]
  justAccepted: ReadonlySet<string>
  regenerating: string | null
  onAcceptDraft: (draft: Draft) => void
  onRegenerate: (draft: Draft) => void
}) {
  const { t, locale } = useI18n()
  const words = t.mealPlanner
  const tokens = useTokens('kitchen')
  // At the accessibility sizes the words need the whole row.
  const screenSize = useWindowDimensions()
  const bare = isAccessibilityTextSize(screenSize.fontScale)
  // A proposal shows even in a slot the day is off for (APP-2174).
  const slots = cardSlots(data, drafts, date)
  // On a tight screen a day with one slot leaves out its name: the row's
  // title, or its "Choose" line, says enough (APP-2174).
  const slotLabel = !(isTight(screenSize) && slots.length === 1)
  const dinner = mealIn(data.meals, date, 'dinner')
  const eaters = eatersOf(data, date, 'dinner', dinner?.eaterIds)
  const busy = busyEvent(data.events, date)

  return (
    <View style={styles.day} testID={`meal-day-${date}`}>
      {/* One line, the busy pill truncating, until the accessibility sizes;
          then the heading wraps and the coins move under it. */}
      <View style={[styles.dayHeading, bare && styles.dayHeadingWrap]}>
        <Text accessibilityRole="header" style={styles.dayTitle}>
          <Text style={[styles.weekday, { color: tokens.ink }]}>
            {weekdayName(date, locale)}
          </Text>
          <Text style={[styles.date, { color: tokens.muted }]}>
            {`  ${shortDate(date, locale)}`}
          </Text>
        </Text>
        {busy ? (
          <View
            accessible
            accessibilityLabel={fmt(words.busyLabel, {
              title: busy.title,
              time: clock(busy.startMinutes),
            })}
            style={[styles.busy, { backgroundColor: tokens.surface2 }]}
          >
            <UI_ICONS.Calendar size={13} color={tokens.muted} strokeWidth={2} />
            {/* A long title gives way; the time always shows. */}
            <Text
              numberOfLines={1}
              style={[styles.busyText, { color: tokens.ink }]}
            >
              {busy.title}
            </Text>
            <Text style={[styles.busyTime, { color: tokens.ink }]}>
              {clock(busy.startMinutes)}
            </Text>
          </View>
        ) : null}
        <View style={styles.spacer} />
        {data.members.length > 1 ? (
          <MemberCoins
            members={data.members}
            eaters={eaters}
            label={eatingLabel(data.members, eaters, words, locale)}
            caption={whoEats && !bare ? words.whoEats : undefined}
          />
        ) : null}
      </View>
      <InsetList
        style={
          target
            ? {
                borderWidth: 2,
                borderColor: tokens.tintOf('kitchen').text,
              }
            : undefined
        }
      >
        {slots.map((slot) => {
          const meal = mealIn(data.meals, date, slot)
          const draft = meal ? undefined : draftIn(drafts, date, slot)
          if (draft)
            return (
              <DraftCard
                key={slot}
                draft={draft}
                regenerating={regenerating === draft._id}
                onAccept={() => onAcceptDraft(draft)}
                onSomethingElse={() => onSwap(draft)}
                onRegenerate={() => onRegenerate(draft)}
              />
            )
          if (!meal)
            return (
              <InsetRow
                key={slot}
                testID={`meal-empty-${date}-${slot}`}
                onPress={() => onPick(slot)}
                accessibilityLabel={`${words.slots[slot]}, ${words.choose[slot]}`}
                leading={bare ? undefined : <EmptyThumb />}
              >
                {slotLabel ? (
                  <Text style={[styles.slotLabel, { color: tokens.muted }]}>
                    {words.slots[slot]}
                  </Text>
                ) : null}
                <Text
                  style={[
                    styles.mealTitle,
                    { color: tokens.tintOf('kitchen').text },
                  ]}
                >
                  {words.choose[slot]}
                </Text>
              </InsetRow>
            )
          return (
            <MealRow
              key={slot}
              meal={meal}
              meta={
                justAccepted.has(`${date}|${slot}`)
                  ? `${mealMeta(meal, data, words, locale)} · ${words.proposal.justAccepted}`
                  : mealMeta(meal, data, words, locale)
              }
              slotLabel={slotLabel}
              lifted={dragging === meal._id}
              rowRef={rowRef}
              onDrag={onDrag}
              onOpen={onOpen}
            />
          )
        })}
      </InsetList>
    </View>
  )
}

function MealRow({
  meal,
  meta,
  slotLabel,
  lifted,
  rowRef,
  onDrag,
  onOpen,
}: {
  meal: PlannedMeal
  meta: string
  /** Whether the row names its slot above the title. */
  slotLabel: boolean
  lifted: boolean
  rowRef: (id: string, view: HostInstance | null) => void
  onDrag: React.RefObject<{
    begin: (meal: PlannedMeal) => void
    move: (dy: number, y: number) => void
    end: (commit: boolean) => void
  }>
  onOpen: (meal: PlannedMeal) => void
}) {
  const { t } = useI18n()
  const words = t.mealPlanner
  const tokens = useTokens('kitchen')
  // At the accessibility sizes the words need the whole row.
  const bare = isAccessibilityTextSize(useWindowDimensions().fontScale)
  const latest = useRef(meal)
  latest.current = meal
  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .activateAfterLongPress(350)
        .onStart(() => onDrag.current.begin(latest.current))
        .onUpdate((event) =>
          onDrag.current.move(event.translationY, event.absoluteY),
        )
        // A drag the system cancelled (a call, the app going away) puts the
        // meal back where it was.
        .onFinalize((_event, success) => onDrag.current.end(success)),
    [onDrag],
  )
  return (
    <GestureDetector gesture={gesture}>
      <View
        ref={(view) => rowRef(meal._id, view)}
        collapsable={false}
        style={lifted ? styles.lifted : undefined}
      >
        <InsetRow
          testID={`meal-${meal.date}-${meal.slot}`}
          onPress={() => onOpen(meal)}
          accessibilityLabel={`${words.slots[meal.slot]}, ${meal.title}, ${meta}`}
          leading={
            bare ? undefined : (
              <MealThumb
                imageUrl={meal.imageUrl}
                quick={!meal.recipeId}
                title={meal.title}
              />
            )
          }
          chevron
        >
          {slotLabel ? (
            <Text style={[styles.slotLabel, { color: tokens.muted }]}>
              {words.slots[meal.slot]}
            </Text>
          ) : null}
          <Text style={[styles.mealTitle, { color: tokens.ink }]}>
            {meal.title}
          </Text>
          <Text style={[styles.meta, { color: tokens.muted }]}>{meta}</Text>
        </InsetRow>
      </View>
    </GestureDetector>
  )
}

/** 36 pt visual, 44 pt hit. */
function RoundButton({
  label,
  testID,
  onPress,
  children,
  size = 36,
  disabled = false,
}: {
  label: string
  testID: string
  onPress: () => void
  children: React.ReactNode
  size?: number
  disabled?: boolean
}) {
  const tokens = useTokens()
  const slop = Math.max(0, (SIZE.hitMin - size) / 2)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      hitSlop={slop}
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.round,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tokens.surface,
        },
        pressed && styles.pressed,
      ]}
    >
      {children}
    </Pressable>
  )
}

/** Below this window height (an iPhone SE is 667 pt) the week's top tightens. */
const SHORT_SCREEN = 700

/**
 * On a short screen the week pill's and Plan my week's words grow to at most
 * this much, so a larger text size goes to the meals (APP-2174).
 */
const SHORT_CONTROL_TEXT = 1.15

/**
 * A short screen at a larger text size below the accessibility sizes (an
 * iPhone SE at XL to XXXL): the week leaves out what it can spare, so three
 * meals and their meta lines stay above the floating nav (APP-2174).
 */
function isTight({ height, fontScale }: { height: number; fontScale: number }) {
  return height < SHORT_SCREEN && fontScale > 1 && !isAccessibilityTextSize(fontScale)
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: SPACE[4], gap: SPACE[4] },
  contentShort: { gap: SPACE[3] },
  contentTight: { gap: SPACE[2] },
  stack: { gap: SPACE[4] },
  grow: { flexGrow: 1 },
  headerButton: { padding: 6 },
  weekRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[3],
    marginTop: -SPACE[2],
  },
  weekPill: {
    flexShrink: 1,
    minHeight: 36,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[4],
    paddingVertical: SPACE[1],
    justifyContent: 'center',
  },
  weekText: { ...TYPE.bodyStrong, ...TABULAR, textAlign: 'center' },
  round: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: SPACE[2] },
  pill: {
    minHeight: SIZE.hitMin,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[2],
    paddingHorizontal: SPACE[4],
  },
  pillLabel: { ...TYPE.bodyStrong, flexShrink: 1 },
  pressed: { opacity: 0.7 },
  day: { gap: SPACE[2] },
  dayHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    paddingHorizontal: SPACE[1],
  },
  dayHeadingWrap: { flexWrap: 'wrap' },
  dayTitle: { flexShrink: 0 },
  weekday: { ...TYPE.cardLabel },
  date: { ...TYPE.subhead },
  busy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[1],
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[2],
    paddingVertical: 2,
    flexShrink: 1,
  },
  busyText: { ...TYPE.footnoteStrong, flexShrink: 1 },
  busyTime: { ...TYPE.footnoteStrong, ...TABULAR },
  spacer: { flex: 1 },
  slotLabel: { ...TYPE.footnoteStrong },
  mealTitle: { ...TYPE.bodyStrong },
  meta: { ...TYPE.footnote },
  footnote: { ...TYPE.footnote, paddingHorizontal: SPACE[1] },
  lifted: { opacity: 0.35 },
  ghost: {
    position: 'absolute',
    left: SPACE[4],
    right: SPACE[4],
    borderRadius: RADIUS.card,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    paddingHorizontal: SPACE[4],
    paddingVertical: SPACE[2],
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  ghostText: { flex: 1, gap: 2 },
})
