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

/**
 * One area per surface, plus two that cut across them.
 *
 * `common` is vocabulary every screen shares. `nutrients` is the nutrient names
 * and where a set of figures came from, read by a recipe's nutrition panel.
 */
export const en = {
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
}

/**
 * The shape every other locale has to have. English is the source language:
 * a string is written here first, and every other locale's file `satisfies`
 * this, so a missing or stray key is a typecheck failure rather than a hole
 * somebody notices in production.
 */
export type Messages = typeof en
