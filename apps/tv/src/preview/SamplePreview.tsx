/**
 * Development builds only: the dashboard and picker drawn from fixed sample
 * data, without signing in, for design review screenshots (APP-647). Opened
 * at `gather-dev://preview?screen=dash|empty|offline|picker&lang=nl|en`, or
 * for a whole Metro session with `EXPO_PUBLIC_TV_PREVIEW=dash:nl:light`.
 * A release build renders nothing.
 */
import { addDays, todayIn } from '@gather/core/civil-date'
import { useEffect } from 'react'
import { Appearance, LogBox, View } from 'react-native'
import { setPreviewLocale } from '../i18n'
import { type DashboardData, DashboardView } from '../screens/DashboardScreen'
import { GroupPickerScreen } from '../screens/GroupPickerScreen'

const ZONE = 'Europe/Amsterdam'

function sample(today: string, nl: boolean): DashboardData {
  const L = (dutch: string, english: string) => (nl ? dutch : english)
  const tomorrow = addDays(today, 1)
  const at = (h: number, m = 0) => h * 60 + m
  return {
    today,
    events: [
      { id: 'e1', date: today, title: L('Zwemles', 'Swimming lesson'), allDay: false, startMinutes: at(15, 30), endMinutes: at(16, 30), who: ['Noor'] },
      { id: 'e2', date: today, title: L('Eten', 'Dinner'), allDay: false, startMinutes: at(18), endMinutes: at(19), who: [] },
      { id: 'e3', date: today, title: L('Voetbaltraining', 'Football practice'), allDay: false, startMinutes: at(19, 30), endMinutes: at(21), who: ['Sam'] },
      { id: 'e4', date: today, title: L('Ouderavond school', 'School parents’ evening'), allDay: false, startMinutes: at(20, 30), endMinutes: at(22), who: ['Eric'] },
      { id: 'e5', date: tomorrow, title: L('Oma jarig', 'Grandma’s birthday'), allDay: true, who: [] },
      { id: 'e6', date: tomorrow, title: L('Tandarts', 'Dentist'), allDay: false, startMinutes: at(8, 15), endMinutes: at(9), who: ['Noor'] },
    ],
    meals: [
      { date: today, title: L('Pasta pesto met kip', 'Pesto pasta with chicken'), prepMinutes: 30 },
      { date: addDays(today, 1), title: 'Stamppot' },
      { date: addDays(today, 2), title: 'Wraps' },
      { date: addDays(today, 3), title: 'Curry' },
      { date: addDays(today, 4), title: 'Pizza' },
      { date: addDays(today, 5), title: L('Uit eten', 'Eating out') },
    ],
    groceries: {
      listName: 'Albert Heijn',
      items: [
        { id: 'g1', title: L('Basilicum', 'Basil'), quantity: 1, unit: 'bos' },
        { id: 'g2', title: L('Kipfilet', 'Chicken breast'), quantity: 500, unit: 'g' },
        { id: 'g3', title: L('Melk', 'Milk'), quantity: 2 },
        { id: 'g4', title: L('Wc-papier', 'Toilet paper') },
        { id: 'g5', title: L('Eieren', 'Eggs'), quantity: 10 },
      ],
      more: 6,
    },
    tasks: [
      { id: 't1', title: L('Planten water geven', 'Water the plants'), dueDate: addDays(today, -2) },
      { id: 't2', title: L('Kliko aan de straat', 'Bin out to the street'), dueDate: today },
      { id: 't3', title: L('Gymtas Sam inpakken', 'Pack Sam’s gym bag'), dueDate: today, dueTime: '17:00', assignee: 'Sam' },
      { id: 't4', title: L('Rekening energie', 'Energy bill'), dueDate: today, assignee: 'Eric' },
    ],
    moreTasks: 0,
  }
}

export function SamplePreview({
  screen = 'dash',
  lang = 'nl',
  theme,
}: {
  screen?: string
  lang?: string
  theme?: string
}) {
  setPreviewLocale(lang === 'en' ? 'en' : 'nl')
  useEffect(() => {
    LogBox.ignoreAllLogs()
  }, [])
  useEffect(() => {
    if (theme === 'light' || theme === 'dark') Appearance.setColorScheme(theme)
  }, [theme])
  if (!__DEV__) return <View />
  const nl = lang !== 'en'
  const today = todayIn(ZONE)
  const group = { slug: 'familie-jansen', name: 'Familie Jansen', timeZone: ZONE }
  if (screen === 'picker')
    return (
      <GroupPickerScreen
        groups={[
          { _id: 'a', slug: 'familie-jansen', name: 'Familie Jansen' },
          { _id: 'b', slug: 'texel', name: nl ? 'Vakantiehuis Texel' : 'Holiday home Texel' },
          { _id: 'c', slug: 'club', name: nl ? 'Klaverjasclub' : 'Card club' },
        ]}
        current="familie-jansen"
        me="Eric Jansen"
        onChoose={() => {}}
        onSignOut={() => {}}
      />
    )
  const empty = screen === 'empty'
  const data: DashboardData = empty
    ? { today, events: [], meals: [], groceries: { listName: 'Albert Heijn', items: [], more: 0 }, tasks: [], moreTasks: 0 }
    : sample(today, nl)
  return (
    <DashboardView
      group={group}
      clock={{ today, minutes: 17 * 60 + 42, label: '17:42' }}
      data={data}
      offlineSince={screen === 'offline' ? '17:20' : null}
      onSwitchGroup={() => {}}
    />
  )
}
