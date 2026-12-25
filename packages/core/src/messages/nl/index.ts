import type { Messages } from '../en'
import { auth } from './auth'
import { baby } from './baby'
import { calendar } from './calendar'
import { chores } from './chores'
import { common } from './common'
import { emergencyKit } from './emergencyKit'
import { energy } from './energy'
import { finances } from './finances'
import { legal } from './legal'
import { loyaltyCards } from './loyaltyCards'
import { mcpViews } from './mcpViews'
import { mealPlanner } from './mealPlanner'
import { mealPreferences } from './mealPreferences'
import { modules } from './modules'
import { notes } from './notes'
import { notifications } from './notifications'
import { nutrients } from './nutrients'
import { recipes } from './recipes'
import { settings } from './settings'
import { shell } from './shell'
import { tasks } from './tasks'
import { tastings } from './tastings'
import { tv } from './tv'
import { whatsNew } from './whatsNew'

export const nl = {
  common,
  legal,
  shell,
  modules,
  notes,
  notifications,
  nutrients,
  recipes,
  finances,
  tasks,
  chores,
  baby,
  calendar,
  tastings,
  loyaltyCards,
  emergencyKit,
  energy,
  mealPlanner,
  mealPreferences,
  settings,
  auth,
  mcpViews,
  tv,
  whatsNew,
} satisfies Messages
